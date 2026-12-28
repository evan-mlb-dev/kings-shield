import { IMPERIUM_MODES } from '../shared/imperium-randomizer';
import { starterChoice } from '../shared/rivals';
import { imperiumBall } from '../shared/balls';
import { eliteReduxSections } from './elite-redux-parser';
import { type MonFormat, readEmerald } from './run-and-bun-parser';
import type { ParsedSave } from './save-file-parser';

// Emerald Imperium (pokeemerald-expansion 1.10) keeps one save of 28 sections instead of two of 14:
// 0 is the trainer, 1 to 16 the game, 17 to 27 the PC. Read in the code of 1.3.1.
const SECTION_COUNT = 28;
export const IMPERIUM_DATA_SIZE = 0xff4;
export const IMPERIUM_PC = 17;

/** In section 0: its low half hides the quantities of the bag */
const KEY = 0x44;
const GENDER = 0x08;
// Block 1, from section 1 on
/** [u16 item, u16 quantity ^ key]: every pocket, one after the other */
const BAG = 0x560;
const BAG_END = 0x1020;
const FLAGS = 0x19c4;
const TRAINER_FLAGS = 0x500;
/** Numbers of the trainers: 1 to this one */
const TRAINERS = 860;
const RANDOM_SPECIES = 0x264;
const RANDOM_ABILITIES = 0x265;
const VARS = 0x1af0;
/** Which of its ways the randomizer draws the species */
const RANDOM_MODE = 0x52;
/** 1: the bosses have two levels less */
const EASY = 0xdc;

/** [flag, cap]: the first flag that is not set gives the cap */
const CAPS: readonly (readonly [number, number])[] = [
  [0x867, 15], // Roxanne
  [0xd3, 20], // Rival, Rustboro City
  [0x868, 25], // Brawly
  [0x384, 30], // Aqua Grunts, Museum
  [0x2d, 32], // Rival, Route 110
  [0x869, 34], // Wattson
  [0x8b, 44], // Maxie, Mt. Chimney
  [0x86a, 47], // Flannery
  [0x38, 56], // Trick House
  [0x86b, 59], // Norman
  [0x6e, 64], // Rival, Route 119
  [0x86c, 68], // Winona
  [0x43, 71], // Dawn, Lilycove City
  [0x70, 74], // Archie, Aqua Hideout
  [0x86d, 76], // Tate & Liza
  [0x81, 80], // Archie, Seafloor Cavern
  [0x86e, 82], // Juan
  [0x7e, 84], // Wally, Victory Road
  [0x87f, 85], // The League
];
const LAST_CAP = 100;
export const EMERALD_IMPERIUM_CAPS = [...CAPS.map(([, cap]) => cap), LAST_CAP];

/** Its Pokémon: several numbers share their bits with something else */
export const IMPERIUM_BITS = { species: 11, heldItem: 10, experience: 21, moves: 11, pp: 7 };
const low = (value: number, bits: number) => value & (2 ** bits - 1);

/** The Pokémon of pokeemerald-expansion since 1.8; out of 65536, how many are shiny */
export const expansionMon =
  (shinyOdds: number): MonFormat['own'] =>
  ({ view, data, at: { G, A, M }, party, personality, unlike, decode }) => {
    const moves = [0, 1, 2, 3].map((i) =>
      low(data.getUint16(A + 2 * i, true), IMPERIUM_BITS.moves),
    );
    const ability = (data.getUint32(M + 8, true) >>> 29) & 3;
    // Names have up to 12 letters: the last two sit above the experience and the ball, 0 for none
    const letters = Array.from({ length: 10 }, (_, i) => view.getUint8(0x08 + i));
    const more = [data.getUint32(G + 4, true) >>> 21, data.getUint16(G + 10, true) >>> 6];
    for (const letter of more) letters.push(letter & 0xff || 0xff);
    return {
      nickname: decode(Uint8Array.from(letters)),
      speciesId: low(data.getUint16(G, true), IMPERIUM_BITS.species),
      heldItem: low(data.getUint16(G + 2, true), IMPERIUM_BITS.heldItem),
      experience: low(data.getUint32(G + 4, true), IMPERIUM_BITS.experience),
      moves: moves.filter(Boolean),
      pp: party
        ? moves.flatMap((move, i) =>
            move ? [low(data.getUint8(A + 8 + i), IMPERIUM_BITS.pp)] : [],
          )
        : [],
      language: view.getUint8(0x12) & 7,
      // A mint changes these bits, not the personality
      nature: (personality % 25) ^ (view.getUint8(0x12) >> 3),
      isShiny: unlike < shinyOdds !== !!(view.getUint8(0x1f) & 0x40),
      isEgg: (view.getUint8(0x13) & 4) !== 0,
      abilitySlot: ability === 1 ? 1 : 0,
      hiddenAbility: ability === 2,
      ball: imperiumBall(data.getUint8(G + 10) & 0x3f),
    };
  };
/** Shiny Pokémon are more common than usual: 36 in 65536 */
export const IMPERIUM_SHINY = 36;

const FORMAT: MonFormat = {
  pcSections: Array.from({ length: SECTION_COUNT - IMPERIUM_PC }, (_, i) => IMPERIUM_PC + i),
  dataSize: IMPERIUM_DATA_SIZE,
  own: expansionMon(IMPERIUM_SHINY),
};

/** The sections of a save of this game; null: it is not one */
export const imperiumSections = (view: DataView) => eliteReduxSections(view, SECTION_COUNT);

export function parseEmeraldImperium(
  bytes: Uint8Array,
  sections: ReadonlyMap<number, number>,
  decode: (text: Uint8Array) => string,
): ParsedSave {
  const { block1, save } = readEmerald(bytes, sections, decode, FORMAT);
  const block = new DataView(block1.buffer);
  const trainer = sections.get(0)!;
  const key = new DataView(bytes.buffer, bytes.byteOffset).getUint16(trainer + KEY, true);
  const hasFlag = (flag: number) => ((block1[FLAGS + (flag >> 3)] >> (flag & 7)) & 1) === 1;

  const variable = (id: number) => block.getUint16(VARS + 2 * id, true);
  const mode = IMPERIUM_MODES.find((known) => known === variable(RANDOM_MODE));
  const random = hasFlag(RANDOM_SPECIES);

  const owned: number[] = [];
  for (let at = BAG; at < BAG_END; at += 4) {
    const item = block.getUint16(at, true);
    if (item && (block.getUint16(at + 2, true) ^ key) > 0) owned.push(item);
  }

  return {
    game: 'emerald-imperium',
    ...save,
    // Every pocket together: the TMs, and the items to hold sorted by their pocket
    tmCase: owned,
    bagItems: owned,
    levelCap: CAPS.find(([flag]) => !hasFlag(flag))?.[1] ?? LAST_CAP,
    levelCaps: EMERALD_IMPERIUM_CAPS,
    gender: bytes[trainer + GENDER] ? 'Girl' : 'Boy',
    difficulty: variable(EASY) === 1 ? 'easy' : 'normal',
    starter: starterChoice(variable(0x23), save.team),
    randomizer: {
      species: random,
      learnsets: false,
      abilities: hasFlag(RANDOM_ABILITIES),
      restricted: false,
      ...(random &&
        mode !== undefined && {
          wild: {
            game: 'emerald-imperium',
            otId: ((save.secretId << 16) | save.trainerId) >>> 0,
            mode,
          },
        }),
    },
    beatenTrainers: Array.from({ length: TRAINERS }, (_, i) => i + 1).filter((id) =>
      hasFlag(TRAINER_FLAGS + id),
    ),
  };
}
