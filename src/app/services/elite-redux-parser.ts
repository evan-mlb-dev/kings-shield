import { ELITE_REDUX_CAPS } from '../shared/level-caps';
import { starterChoice } from '../shared/rivals';
import { SEASONS } from '../shared/elite-redux-options';
import mapScripts from '../data/elite-redux/map-scripts.json';
import { type EliteReduxEdition, withEdition } from '../shared/elite-redux-edition';
import type { ParsedPokemon, Stats } from '../models/pokemon/pokemon';
import { BALLS } from '../shared/balls';
import { tintOf } from '../shared/individual-colors';
import type { ParsedSave, RandomizerOptions } from './save-file-parser';

// Elite Redux 2.65 save: one copy of 20 sections in the first 20 sectors (not two blocks of 14).
// Sections 0-1 hold the player, 2-7 the party and the bag, 8-19 the PC. Pokémon are plain bit
// fields: 52 bytes in the PC, 76 in the party.
const SECTOR_SIZE = 0x1000;
/** Bytes of a sector before its footer (ID, checksum, signature, counter) */
export const DATA_SIZE = 0xff4;
const SECTION_COUNT = 20;
/** Same signature as Radical Red: only the section IDs tell the games apart */
const SIGNATURE = 0x08012025;

const PLAYER = 0;
const TRAINER_ID = 0x0a;
const OPTIONS = 0xc88;
/** In the third word of options */
export const EVS_ON = 0x4;
export const EVS_OPTION = OPTIONS + 4;
export const GENDER = 0x08;
/** Season in bits 3 and 4, between the battle shortcut and the colour of the menu */
export const SEASON = 0xcb4;
/** In a Pokémon, with its ball: its trainer is a girl */
export const OT_GENDER_BIT = 0x40;
export const PARTY = 2 * DATA_SIZE + 0x234;
const PC = 8 * DATA_SIZE;

export const BOX_MON_SIZE = 52;
export const PARTY_MON_SIZE = 76;
export const BOX_COUNT = 26;
export const SLOTS_PER_BOX = 30;
export const PC_MONS = PC + 4;
const BOX_NAMES = PC_MONS + BOX_COUNT * SLOTS_PER_BOX * BOX_MON_SIZE;
const BOX_NAME_SIZE = 9;

/** The bag: one "owned" bit per item, items have no quantity */
const ITEM_FLAGS = 2 * DATA_SIZE + 0x40a;
const MAX_ITEM_ID = 2047;

/** Event flags, one bit each */
export const FLAGS = 3 * DATA_SIZE + 0x984;
const FLAG_GAME_CLEAR = 2885;
export const FLAG_AUTOMATIC_SEASON = 3108;
/** Script variables, 16 bits each */
export const VARS = FLAGS + 768;
const VAR_SAVE_VERSION = 0x6a;
const VAR_STARTER = 0x23;
/** One flag per trainer, set once beaten */
const TRAINER_FLAGS = 0x500;
const LAST_TRAINER = 931;
/** Draws the wild Pokémon of a randomized run */
const VAR_RANDOMIZED_SEED = 0x68;
const FLAG_NUZLOCKE = 3101;
/** Every 2.65, the final one included */
const LAST_SAVE_VERSION = 1049;
/** Where the player is: group and number of the map */
const MAP = 2 * DATA_SIZE + 4;
/** Characters of this map (64 of 24 bytes) */
const CHARACTERS = FLAGS - 64 * 24;
const MAP_SCRIPTS = mapScripts as unknown as Readonly<Record<string, [number, number]>>;
/** Addresses of the game itself */
const ROM = 0x08000000;
const ROM_SIZE = 0x02000000;
/** Badges 1 to 8 follow */
const FLAG_FIRST_BADGE = 2889;

const hasFlag = (data: Uint8Array, id: number) =>
  ((data[FLAGS + (id >>> 3)] >>> (id & 7)) & 1) === 1;

function levelCap(data: Uint8Array, option: number): number {
  const flag = (id: number) => hasFlag(data, id);
  let badge = flag(FLAG_GAME_CLEAR) ? 9 : 8;
  while (badge > 0 && badge < 9 && !flag(FLAG_FIRST_BADGE + badge - 1)) badge--;
  // The fourth option turns the cap off
  return ELITE_REDUX_CAPS[option]?.[badge] ?? 100;
}

/** Balls in the game's order (enum BALL_*) */
const BALL_ORDER = [
  ...['Poké', 'Great', 'Safari', 'Ultra', 'Master', 'Net', 'Dive', 'Nest', 'Repeat', 'Timer'],
  ...['Luxury', 'Premier', 'Level', 'Lure', 'Moon', 'Friend', 'Love', 'Heavy', 'Fast', 'Sport'],
  ...['Dusk', 'Quick', 'Heal', 'Cherish', 'Park', 'Dream', 'Beast'],
].map((name) => BALLS.indexOf(`${name} Ball`));

/** Elite Redux ball for a ball of shared/balls.ts; -1 when it has none */
export function eliteReduxBall(ball: number): number {
  return BALL_ORDER.indexOf(ball);
}

const DIFFICULTY_ELITE = 2;
const DIFFICULTY_HELL = 3;
/** Levels that unlock the three innates; from the start in the easier modes */
const INNATE_LEVELS: Readonly<Record<number, readonly number[]>> = {
  [DIFFICULTY_ELITE]: [1, 17, 24],
  [DIFFICULTY_HELL]: [10, 17, 24],
};

/**
 * Section ID -> offset in the file; null when this is not an Elite Redux save. Its sections follow
 * each other in the first 20 sectors, all from one save. An old Elite Redux save under a run of
 * another game can have the 20 as well, but not in sequence.
 */
export function eliteReduxSections(view: DataView): Map<number, number> | null {
  if (view.byteLength < SECTION_COUNT * SECTOR_SIZE) return null;
  const first = view.getUint16(DATA_SIZE, true);
  const counter = view.getUint32(DATA_SIZE + 8, true);
  if (first >= SECTION_COUNT) return null;
  const sections = new Map<number, number>();
  for (let i = 0; i < SECTION_COUNT; i++) {
    const offset = i * SECTOR_SIZE;
    const footer = offset + DATA_SIZE;
    const id = (first + i) % SECTION_COUNT;
    if (view.getUint16(footer, true) !== id) return null;
    if (view.getUint32(footer + 4, true) !== SIGNATURE) return null;
    if (view.getUint32(footer + 8, true) !== counter) return null;
    sections.set(id, offset);
  }
  return sections;
}

/** The 20 sections in order, without their footers */
export function eliteReduxData(view: DataView, sections: ReadonlyMap<number, number>): Uint8Array {
  const data = new Uint8Array(SECTION_COUNT * DATA_SIZE);
  for (const [id, offset] of sections) {
    data.set(new Uint8Array(view.buffer, view.byteOffset + offset, DATA_SIZE), id * DATA_SIZE);
  }
  return data;
}

/**
 * Version that last wrote the save. Its number is the same in 2.65.5 and 2.65 final, but the save
 * also keeps the characters of the map the player is on, with the address of their script in the
 * game, written again each time the player continues. The scripts of 2.65 final are about 0x10900
 * bytes further. map-scripts.json has, by map, one of its characters and its address in 2.65.5.2b.
 */
function eliteReduxEdition(
  data: Uint8Array,
  view: DataView,
  mons: readonly ParsedPokemon[],
): EliteReduxEdition | undefined {
  if (eliteReduxSaveVersion(data) > LAST_SAVE_VERSION) return '2.65-final';
  // Pokémon and moves 2.65.5 does not have
  if (mons.some((mon) => isFinalOnly(mon.speciesId) || mon.moves.some((id) => id > 1040))) {
    return '2.65-final';
  }
  const [character, address] = MAP_SCRIPTS[`${data[MAP]}.${data[MAP + 1]}`] ?? [];
  if (character === undefined || address === undefined) return undefined;
  const script = view.getUint32(CHARACTERS + character * 24 + 16, true) - ROM;
  if (script <= 0 || script >= ROM_SIZE) return undefined;
  return script - address > 0x8000 ? '2.65-final' : '2.65.5';
}
const isFinalOnly = (speciesId: number) => speciesId >= 2340 && speciesId <= 2352;

/** Number of the version that last wrote the save */
export function eliteReduxSaveVersion(data: Uint8Array): number {
  const at = VARS + VAR_SAVE_VERSION * 2;
  return data[at] | (data[at + 1] << 8);
}

export function parseEliteRedux(
  data: Uint8Array,
  decodeText: (bytes: Uint8Array) => string,
): ParsedSave {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const otId = view.getUint32(PLAYER + TRAINER_ID, true);

  const difficulty = view.getUint16(OPTIONS, true) >>> 12;
  const flags = view.getUint16(OPTIONS + 2, true);
  const flag = (bit: number) => ((flags >>> bit) & 1) === 1;
  const randomizer: RandomizerOptions = {
    innates: flag(3),
    species: flag(4) || flag(8),
    abilities: flag(5),
    learnsets: flag(6),
    types: flag(7),
    restricted: false,
    // Without the option of all Pokémon, that of the legendaries is the "Scaled" one: weighted by
    // area, not worked out
    ...(flag(4) && {
      wild: {
        game: 'elite-redux' as const,
        seed: view.getUint16(VARS + 2 * VAR_RANDOMIZED_SEED, true),
        legendaries: flag(8),
        final: false,
      },
    }),
  };
  const run: Pick<ParsedPokemon, 'innateLevels'> = {
    innateLevels: INNATE_LEVELS[difficulty] ?? [1, 1, 1],
  };

  const individualColors = ((view.getUint16(OPTIONS + 4, true) >>> 4) & 1) === 1;

  const readMon = (offset: number): ParsedPokemon | null => {
    const speciesId = view.getUint16(offset + 0x10, true);
    if (speciesId === 0) return null;
    const personality = view.getUint32(offset, true);
    const monOtId = view.getUint32(offset + 0x04, true);
    const first = view.getUint32(offset + 0x08, true); // move 1 (11 bits), experience (21)
    const second = view.getUint32(offset + 0x0c, true); // moves 2-3, friendship (8)
    const third = view.getUint32(offset + 0x10, true); // species (16), move 4, Hidden Power type (5)
    const misc = view.getUint32(offset + 0x14, true);
    const last = data[offset + 0x32];
    const moves = [first & 0x7ff, second & 0x7ff, (second >>> 11) & 0x7ff, (third >>> 16) & 0x7ff];
    const ability = misc >>> 30;
    const isAlpha = second >>> 31 === 1;
    const iv = 31;
    const ivs: Stats = {
      hp: iv,
      atk: iv,
      def: iv,
      spe: (last >>> 5) & 1 ? 0 : iv,
      spa: iv,
      spd: iv,
    };
    return {
      location: 'box',
      slot: 0,
      personality,
      ...(randomizer.learnsets ? { randomMoves: { personality } } : {}),
      ...(randomizer.types ? { randomTypes: { personality } } : {}),
      ...(randomizer.abilities ? { randomAbilities: { personality } } : {}),
      ...(randomizer.innates ? { randomInnates: { personality } } : {}),
      trainerId: monOtId & 0xffff,
      secretId: monOtId >>> 16,
      nickname: decodeText(data.subarray(offset + 0x26, offset + 0x32)),
      otName: decodeText(data.subarray(offset + 0x1f, offset + 0x26)),
      language: (misc >>> 16) & 0x7,
      speciesId,
      heldItem: misc & 0x3ff,
      experience: first >>> 11,
      friendship: (second >>> 22) & 0xff,
      ball: BALL_ORDER[last & 0x1f],
      moves: moves.filter((m) => m > 0),
      pp: [],
      ppBonuses: 0,
      evs: {
        hp: data[offset + 0x18],
        atk: data[offset + 0x19],
        def: data[offset + 0x1a],
        spe: data[offset + 0x1b],
        spa: data[offset + 0x1c],
        spd: data[offset + 0x1d],
      },
      ivs,
      nature: (misc >>> 10) & 0x1f,
      hiddenPower: third >>> 27,
      isEgg: ((misc >>> 15) & 1) === 1,
      // Third choice: what the app calls the hidden ability
      abilitySlot: ability === 1 ? 1 : 0,
      hiddenAbility: ability === 2,
      isShiny: ((misc >>> 26) & 0x3) !== 0,
      shinyTier: (misc >>> 26) & 0x3,
      isAlpha,
      tint: tintOf(personality, individualColors, isAlpha),
      metLocation: data[offset + 0x1e],
      ...run,
    };
  };

  const team: ParsedPokemon[] = [];
  const count = Math.min(data[PARTY], 6);
  for (let i = 0; i < count; i++) {
    const offset = PARTY + 4 + i * PARTY_MON_SIZE;
    const mon = readMon(offset);
    if (!mon) continue;
    const u16 = (at: number) => view.getUint16(offset + at, true);
    team.push({
      ...mon,
      location: 'party',
      slot: i + 1,
      level: data[offset + 0x3c],
      currentHp: u16(0x3e),
      stats: {
        maxHp: u16(0x40),
        atk: u16(0x42),
        def: u16(0x44),
        spe: u16(0x46),
        spa: u16(0x48),
        spd: u16(0x4a),
      },
    });
  }

  const pc: ParsedPokemon[] = [];
  for (let k = 0; k < BOX_COUNT * SLOTS_PER_BOX; k++) {
    const mon = readMon(PC_MONS + k * BOX_MON_SIZE);
    if (!mon) continue;
    const box = Math.floor(k / SLOTS_PER_BOX) + 1;
    pc.push({ ...mon, box, slot: (k % SLOTS_PER_BOX) + 1 });
  }

  const boxNames = Array.from({ length: BOX_COUNT }, (_, i) => {
    const offset = BOX_NAMES + i * BOX_NAME_SIZE;
    return decodeText(data.subarray(offset, offset + BOX_NAME_SIZE));
  });

  const owned: number[] = [];
  for (let id = 1; id <= MAX_ITEM_ID; id++) {
    if ((data[ITEM_FLAGS + (id >>> 3)] >>> (id & 7)) & 1) owned.push(id);
  }

  const edition = eliteReduxEdition(data, view, [...team, ...pc]);
  const gender = data[GENDER] === 1 ? 'Girl' : 'Boy';
  const save: ParsedSave = {
    game: 'elite-redux',
    team,
    pc,
    trainerName: decodeText(data.subarray(PLAYER, PLAYER + 8)),
    trainerId: otId & 0xffff,
    secretId: otId >>> 16,
    boxNames,
    // Sorted into pockets with the item data (SaveEditorSession)
    tmCase: owned,
    bagItems: owned,
    individualColors,
    saveVersion: eliteReduxSaveVersion(data),
    levelCap: levelCap(data, flags & 0x7),
    levelCaps: ELITE_REDUX_CAPS[flags & 0x7],
    starter: starterChoice(view.getUint16(VARS + 2 * VAR_STARTER, true), team),
    gender,
    beatenTrainers: Array.from({ length: LAST_TRAINER }, (_, i) => i + 1).filter((id) =>
      hasFlag(data, TRAINER_FLAGS + id),
    ),
    evsDisabled: (view.getUint16(EVS_OPTION, true) & EVS_ON) === 0,
    run: {
      gender,
      season: hasFlag(data, FLAG_AUTOMATIC_SEASON)
        ? 'Automatic'
        : SEASONS[(data[SEASON] >>> 3) & 0x3],
      evs: (view.getUint16(EVS_OPTION, true) & EVS_ON) !== 0,
      innates: randomizer.innates === true,
    },
    randomizer,
    nuzlocke: ((data[FLAGS + (FLAG_NUZLOCKE >> 3)] >> (FLAG_NUZLOCKE & 7)) & 1) === 1,
  };
  return edition ? withEdition(save, edition) : save;
}
