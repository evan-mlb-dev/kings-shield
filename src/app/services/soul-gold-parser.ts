import { starterChoice } from '../shared/rivals';
import { expansionMon } from './emerald-imperium-parser';
import { PARTY, PARTY_COUNT, readMon } from './run-and-bun-parser';
import type { ParsedPokemon, ParsedSave } from './save-file-parser';
import {
  PC_LAST,
  PC_MIDDLE,
  pcOffset,
  SOUL_GOLD_BOXES,
  SOUL_GOLD_DATA,
  SOUL_GOLD_MON,
  toPlain,
} from './soul-gold-format';

// Section 0: the trainer
const GENDER = 0x08;
const TRAINER_ID = 0x0a;
/** Bit 3: the Hard mode */
const DIFFICULTY = 0x16;
/** Bits 1 to 3: no level cap, a soft one, a hard one */
const CAP_KIND = 0x17;
/** Its low half hides the quantities of the bag */
const KEY = 0xb4;
// Block 1, from section 1 on
/** [u16 item, u16 quantity ^ key]: every pocket, one after the other */
const BAG = 0x548;
const BAG_END = 0xf0c;
const FLAGS = 0x1898;
const TRAINER_FLAGS = 0x500;
/** The last number of the trainers met: past them, flags of the game */
const TRAINERS = 950;
const VARS = 0x1b40;
/** 0 Grass, 1 Fire, 2 Water */
const STARTER = 0x23;
/** Shiny Pokémon are half as common when it is set */
const RARE_SHINY = 0x95e;

/** [flag, cap]: the first flag that is not set gives the cap */
const CAPS: readonly (readonly [number, number])[] = [
  [0x993, 12], // Falkner
  [0x994, 19], // Bugsy
  [0x995, 26], // Whitney
  [0x996, 34], // Morty
  [0xa1d, 42], // Chuck, Jasmine or Pryce, in any order
  [0xa1e, 45],
  [0xa1f, 48],
  [0x948, 55], // Archer, Radio Tower
  [0x99a, 58], // Clair
  [0x2af, 62], // Ho-Oh or Lugia
  [0xa19, 70], // The League
];
const LAST_CAP = 100;
export const SOUL_GOLD_CAPS = [...CAPS.map(([, cap]) => cap), LAST_CAP];

const flagIn = (byteAt: (at: number) => number, flag: number) =>
  ((byteAt(FLAGS + (flag >> 3)) >> (flag & 7)) & 1) === 1;

/** Out of 65536, how many Pokémon are shiny in this save */
export function soulGoldShiny(bytes: Uint8Array, sections: ReadonlyMap<number, number>): number {
  const byteAt = (at: number) =>
    bytes[sections.get(1 + Math.floor(at / SOUL_GOLD_DATA))! + (at % SOUL_GOLD_DATA)];
  return flagIn(byteAt, RARE_SHINY) ? 256 : 512;
}

export function parseSoulGold(
  bytes: Uint8Array,
  sections: ReadonlyMap<number, number>,
  decode: (text: Uint8Array) => string,
): ParsedSave {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const trainer = sections.get(0)!;
  const block1 = new Uint8Array(4 * SOUL_GOLD_DATA);
  for (let i = 0; i < 4; i++) {
    const at = sections.get(1 + i)!;
    block1.set(bytes.subarray(at, at + SOUL_GOLD_DATA), i * SOUL_GOLD_DATA);
  }
  const block = new DataView(block1.buffer);
  const own = expansionMon(soulGoldShiny(bytes, sections));

  const monIn = (stored: Uint8Array): ParsedPokemon | null => {
    const plain = toPlain(stored);
    const party = stored.length === SOUL_GOLD_MON.party;
    const data = new DataView(plain.buffer, 0x20, 48);
    const mon = readMon(plain, 0, data, 'GAEM', party, decode, own);
    // The number of the place has a ninth bit, next to the moves
    return mon && { ...mon, metLocation: stored[0x2a] | ((stored[0x32] & 0x40) << 2) };
  };

  const team: ParsedPokemon[] = [];
  for (let i = 0; i < Math.min(block.getUint32(PARTY_COUNT, true), 6); i++) {
    const at = PARTY + i * SOUL_GOLD_MON.party;
    const mon = monIn(block1.subarray(at, at + SOUL_GOLD_MON.party));
    if (mon) team.push({ ...mon, slot: i + 1 });
  }

  // A game never saved twice has no sector yet for the end of its PC
  const hasPc = sections.has(PC_LAST) && sections.has(PC_MIDDLE);
  const fromPc = (at: number, size: number) =>
    Uint8Array.from({ length: size }, (_, i) => bytes[pcOffset(sections, at + i)]);
  const { count, first, names, nameSize } = SOUL_GOLD_BOXES;
  const pc: ParsedPokemon[] = [];
  for (let k = 0; hasPc && k < count * 30; k++) {
    const mon = monIn(fromPc(first + k * SOUL_GOLD_MON.box, SOUL_GOLD_MON.box));
    if (mon) pc.push({ ...mon, box: Math.floor(k / 30) + 1, slot: (k % 30) + 1 });
  }
  const boxNames = Array.from({ length: hasPc ? count : 0 }, (_, i) =>
    decode(fromPc(names + i * nameSize, nameSize)).trim(),
  );

  const hasFlag = (flag: number) => flagIn((at) => block1[at], flag);
  const key = view.getUint16(trainer + KEY, true);
  const owned: number[] = [];
  for (let at = BAG; at < BAG_END; at += 4) {
    const item = block.getUint16(at, true);
    if (item && (block.getUint16(at + 2, true) ^ key) > 0) owned.push(item);
  }
  const cap = CAPS.find(([flag]) => !hasFlag(flag))?.[1] ?? LAST_CAP;
  const otId = view.getUint32(trainer + TRAINER_ID, true);

  return {
    game: 'soul-gold',
    team,
    pc,
    trainerName: decode(bytes.subarray(trainer, trainer + 7)),
    trainerId: otId & 0xffff,
    secretId: otId >>> 16,
    boxNames,
    // Every pocket together: the TMs, and the items to hold sorted by their pocket
    tmCase: owned,
    bagItems: owned,
    levelCap: (bytes[trainer + CAP_KIND] >> 1) & 7 ? cap : LAST_CAP,
    levelCaps: SOUL_GOLD_CAPS,
    gender: bytes[trainer + GENDER] ? 'Girl' : 'Boy',
    difficulty: bytes[trainer + DIFFICULTY] & 8 ? 'hard' : 'normal',
    starter: starterChoice(block.getUint16(VARS + 2 * STARTER, true), team),
    beatenTrainers: Array.from({ length: TRAINERS }, (_, i) => i + 1).filter((id) =>
      hasFlag(TRAINER_FLAGS + id),
    ),
  };
}
