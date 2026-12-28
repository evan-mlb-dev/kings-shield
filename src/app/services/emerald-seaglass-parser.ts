import { starterChoice } from '../shared/rivals';
import { expansionMon } from './emerald-imperium-parser';
import { readEmerald } from './run-and-bun-parser';
import type { ParsedSave } from './save-file-parser';

// Emerald Seaglass (pokeemerald-expansion 1.9) keeps the sections of Pokémon Emerald, with a longer
// bag, and stores its Pokémon as Emerald Imperium does. Read in the code of 3.0.
const SECTION_SIZE = 0xf80;
/** In section 0: its low half hides the quantities of the bag */
const KEY = 0xac;
const GENDER = 0x08;
// Block 1, from section 1 on
/** [u16 item, u16 quantity ^ key]: every pocket, one after the other */
const BAG = 0x560;
const BAG_END = 0x998;
/** Where the bag of Emerald ends */
const EMERALD_BAG_END = 0x848;
const MAX_ITEM = 828;
const MAX_QUANTITY = 999;
const FLAGS = 0x13c0;
const TRAINER_FLAGS = 0x500;
/** Numbers of the trainers: 1 to this one */
const TRAINERS = 854;
/** The level caps are an option, on at first */
const CAPS_ON = 0x266;
const VARS = 0x14ec;
/** 1: the levels of the trainers are higher */
const HARD = 0xf7;

/** [flag, cap]: the first flag that is not set gives the cap */
const CAPS: readonly (readonly [number, number])[] = [
  [0x867, 15], // Roxanne
  [0x868, 19], // Brawly
  [0x869, 24], // Wattson
  [0x86a, 29], // Flannery
  [0x86b, 31], // Norman
  [0x86c, 33], // Winona
  [0x86d, 42], // Tate & Liza
  [0x86e, 46], // Juan
  [0x87f, 58], // The League
];
const LAST_CAP = 100;
export const EMERALD_SEAGLASS_CAPS = [...CAPS.map(([, cap]) => cap), LAST_CAP];

/** Shiny Pokémon are twice as common as in Emerald: 16 in 65536 */
export const SEAGLASS_SHINY = 16;

// Made on demand: the parsers import each other
const format = () => ({
  pcSections: [5, 6, 7, 8, 9, 10, 11, 12, 13],
  dataSize: SECTION_SIZE,
  own: expansionMon(SEAGLASS_SHINY),
});

/**
 * Whether a save with the Emerald layout has the longer bag of this game: its slots go on where
 * Emerald has other things, which are no quantities hidden by the key
 */
export function hasSeaglassBag(bytes: Uint8Array, sections: ReadonlyMap<number, number>): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const key = view.getUint16(sections.get(0)! + KEY, true);
  const block = sections.get(1)!;
  for (let at = EMERALD_BAG_END; at < BAG_END; at += 4) {
    const item = view.getUint16(block + at, true);
    const quantity = view.getUint16(block + at + 2, true) ^ key;
    if (item >= MAX_ITEM || quantity > MAX_QUANTITY || !item !== !quantity) return false;
  }
  return true;
}

export function parseEmeraldSeaglass(
  bytes: Uint8Array,
  sections: ReadonlyMap<number, number>,
  decode: (text: Uint8Array) => string,
): ParsedSave {
  const { block1, save } = readEmerald(bytes, sections, decode, format());
  const block = new DataView(block1.buffer);
  const trainer = sections.get(0)!;
  const key = new DataView(bytes.buffer, bytes.byteOffset).getUint16(trainer + KEY, true);
  const hasFlag = (flag: number) => ((block1[FLAGS + (flag >> 3)] >> (flag & 7)) & 1) === 1;
  const variable = (id: number) => block.getUint16(VARS + 2 * id, true);

  const owned: number[] = [];
  for (let at = BAG; at < BAG_END; at += 4) {
    const item = block.getUint16(at, true);
    if (item && (block.getUint16(at + 2, true) ^ key) > 0) owned.push(item);
  }
  const cap = CAPS.find(([flag]) => !hasFlag(flag))?.[1] ?? LAST_CAP;

  return {
    game: 'emerald-seaglass',
    ...save,
    // Every pocket together: the TMs, and the items to hold sorted by their pocket
    tmCase: owned,
    bagItems: owned,
    levelCap: hasFlag(CAPS_ON) ? cap : LAST_CAP,
    levelCaps: EMERALD_SEAGLASS_CAPS,
    gender: bytes[trainer + GENDER] ? 'Girl' : 'Boy',
    difficulty: variable(HARD) === 1 ? 'hard' : 'normal',
    starter: starterChoice(variable(0x23), save.team),
    beatenTrainers: Array.from({ length: TRAINERS }, (_, i) => i + 1).filter((id) =>
      hasFlag(TRAINER_FLAGS + id),
    ),
  };
}
