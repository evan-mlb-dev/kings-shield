import { learnableMoves } from '../shared/learnset';
import { createSaveEditor, ELITE_REDUX_NAME_LENGTH } from './elite-redux-editor';
import { DATA_SIZE, FLAGS, PARTY, PARTY_MON_SIZE, VARS } from './elite-redux-parser';
import type { PokemonLookup } from './pokemon.models';
import { encodeText, SaveEditError } from './save-editor';
import type { ParsedPokemon, SaveFileParser } from './save-file-parser';
import { SaveFileWriter } from './save-file-writer';

/** An Elite Redux run saved before the first battles, with one level 5 Pokémon */
export const STARTER_SAVE_NAME = 'elite-redux-start.sav';
export const TRAINER_NAME_LENGTH = 7;
const POKE_BALL = 0;

// In a party Pokémon
const OT_ID = 0x04;
const OT_NAME = 0x1f;
/** Ball, then the gender of the trainer */
const OT_GENDER = 0x32;
const OT_GENDER_BIT = 0x40;

// The player
const GENDER = 0x08;
const WARP_FLAGS = 0x09;
const CONTINUE_GAME_WARP = 0x01;
/** Season in bits 3 and 4, between the battle shortcut and the colour of the menu */
const SEASON = 0xcb4;

// The map: position, then where the player is and where loading the save takes them
const MAP = 2 * DATA_SIZE;
const CONTINUE_WARP = MAP + 0x0c;

const VAR_RIVAL_SPRITE = 0x10;
const RIVAL_BRENDAN = 100;
const FLAG_AUTOMATIC_SEASON = 3108;
/** What the story tracks apart for the house of Brendan and the one of May */
const HOUSE_FLAGS = [
  [0x2f6, 0x2f7], // mother of the player
  [0x2f9, 0x2fa], // truck
  [0x310, 0x311], // mother of the rival
  [0x2df, 0x2e0], // sibling of the rival
  [0x2f8, 0x2d2], // rival in their bedroom
  [0x331, 0x332], // Poké Ball of the rival
  [0x2e9, 0x2ea], // the player themselves
];
const HOUSE_VARS = [0x8c, 0x82];

export const TRAINER_GENDERS = ['Boy', 'Girl'] as const;
export type TrainerGender = (typeof TRAINER_GENDERS)[number];
/** In the game's order; Automatic follows the date */
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter', 'Automatic'] as const;
export type Season = (typeof SEASONS)[number];

export interface StarterRun {
  trainerName: string;
  species: readonly number[];
  gender: TrainerGender;
  season: Season;
}

/** 1 to 7 characters the game can write */
export function isTrainerName(name: string): boolean {
  return !!name.trim() && encodeText(name, TRAINER_NAME_LENGTH) !== null;
}

const random = (max: number) => crypto.getRandomValues(new Uint32Array(1))[0] % max;

/**
 * The starting save, for a new player: their name, gender and season, a random trainer ID, and the
 * species as their party, at the level of the Pokémon of the save and with the moves they know at that level.
 */
export function createStarterSave(
  template: Uint8Array,
  run: StarterRun,
  lookup: PokemonLookup,
  parser: SaveFileParser,
): Uint8Array {
  const { trainerName, species, gender, season } = run;
  if (!isTrainerName(trainerName)) {
    throw new SaveEditError(
      `"${trainerName}" cannot be a trainer name: 1 to ${TRAINER_NAME_LENGTH} letters, digits, spaces or simple symbols.`,
    );
  }
  if (species.length < 1 || species.length > 6) {
    throw new SaveEditError('The team needs 1 to 6 Pokémon.');
  }
  const opened = SaveFileWriter.open(template);
  if (!opened.ok) throw new SaveEditError(opened.reason);
  const writer = opened.editor;
  const { view } = writer;
  // Positions in the save data, which runs from a section to the next
  const offset = (at: number) =>
    writer.sectionOffset(Math.floor(at / DATA_SIZE)) + (at % DATA_SIZE);
  const write = (at: number, bytes: ArrayLike<number>) =>
    Array.from(bytes).forEach((b, i) => view.setUint8(offset(at + i), b));
  const read = (at: number) => view.getUint8(offset(at));
  const u32 = (value: number) => [0, 8, 16, 24].map((shift) => (value >>> shift) & 0xff);

  const editor = createSaveEditor(writer, lookup);
  const trainerId = 1 + random(0xffff);
  const secretId = 1 + random(0xffff);
  editor.setPlayerTrainerId(trainerId, secretId);
  // The player's name has an end mark, the one of a Pokémon's trainer does not need it
  const name = encodeText(trainerName, TRAINER_NAME_LENGTH)!;
  write(0, [...name, 0xff]);

  const flag = (id: number) => (read(FLAGS + (id >> 3)) >> (id & 7)) & 1;
  const setFlag = (id: number, on: number) => {
    const at = FLAGS + (id >> 3);
    write(at, [(read(at) & ~(1 << (id & 7))) | (on << (id & 7))]);
  };
  setFlag(FLAG_AUTOMATIC_SEASON, season === 'Automatic' ? 1 : 0);
  if (season !== 'Automatic') {
    write(SEASON, [(read(SEASON) & ~0x18) | (SEASONS.indexOf(season) << 3)]);
  }

  // The save is the one of a boy. A girl lives in the other house and has the other rival
  if (gender === 'Girl') {
    write(GENDER, [1]);
    for (const [brendan, may] of HOUSE_FLAGS) {
      const [a, b] = [flag(brendan), flag(may)];
      setFlag(brendan, b);
      setFlag(may, a);
    }
    const [a, b] = HOUSE_VARS.map((id) => [read(VARS + id * 2), read(VARS + id * 2 + 1)]);
    write(VARS + HOUSE_VARS[0] * 2, b);
    write(VARS + HOUSE_VARS[1] * 2, a);
    write(VARS + VAR_RIVAL_SPRITE * 2, [RIVAL_BRENDAN, 0]);
    // The save also holds the characters on screen: have the game load the map again, same place
    write(CONTINUE_WARP, [read(MAP + 4), read(MAP + 5), 0xff, 0]);
    write(CONTINUE_WARP + 4, [read(MAP), read(MAP + 1), read(MAP + 2), read(MAP + 3)]);
    write(WARP_FLAGS, [read(WARP_FLAGS) | CONTINUE_GAME_WARP]);
  }

  // Every Pokémon starts as a copy of the one in the save, then changes species
  const first = PARTY + 4;
  const model = Uint8Array.from({ length: PARTY_MON_SIZE }, (_, i) => read(first + i));
  if (gender === 'Girl') model[OT_GENDER] |= OT_GENDER_BIT;
  const personalities = new Set<number>();
  while (personalities.size < species.length) personalities.add(1 + random(0xffffffff));
  [...personalities].forEach((personality, slot) => {
    const at = first + slot * PARTY_MON_SIZE;
    write(at, model);
    write(at, u32(personality));
    write(at + OT_ID, u32(((secretId << 16) | trainerId) >>> 0));
    write(at + OT_NAME, name);
  });
  write(PARTY, [species.length]);

  const copies = parser.parseSaveFile(writer.toBytes().buffer as ArrayBuffer)?.team;
  if (copies?.length !== species.length)
    throw new SaveEditError('The starting save is unreadable.');
  copies.forEach((copy, slot) => {
    const id = species[slot];
    let mon = editor.setSpecies(copy, id);
    const base = lookup.species.get(lookup.forms?.get(id)?.[0] ?? id)!.name;
    mon = editor.setNickname(mon, base.slice(0, ELITE_REDUX_NAME_LENGTH).trim());
    mon = editor.setAbility(mon, 0);
    mon = editor.setNatureAndShiny(mon, { nature: random(25), shinyTier: 0 });
    mon = editor.setBall(mon, POKE_BALL);
    editor.setMoves(mon, startingMoves(id, copy.level!, lookup, copy.randomMoves));
  });
  return writer.toBytes();
}

/** The last four moves learned by level, as a wild Pokémon */
export function startingMoves(
  speciesId: number,
  level: number,
  lookup: PokemonLookup,
  randomMoves?: ParsedPokemon['randomMoves'],
): number[] {
  const learned = learnableMoves(speciesId, level, null, lookup, null, randomMoves)
    .filter((l) => l.level !== null && l.level <= level)
    // Level 0: learned when evolving
    .sort((a, b) => a.level! - b.level!);
  return learned.slice(-4).map((l) => l.move.id);
}
