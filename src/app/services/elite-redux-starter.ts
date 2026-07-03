import { learnableMoves } from '../shared/learnset';
import { createSaveEditor, ELITE_REDUX_NAME_LENGTH } from './elite-redux-editor';
import type { Season, TrainerGender } from '../shared/elite-redux-options';
import { OT_GENDER_BIT, PARTY, PARTY_MON_SIZE } from './elite-redux-parser';
import { EliteReduxRun } from './elite-redux-run';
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
  const data = new EliteReduxRun(writer);
  const read = (at: number) => data.read(at);
  const write = (at: number, bytes: ArrayLike<number>) => data.write(at, bytes);
  const u32 = (value: number) => [0, 8, 16, 24].map((shift) => (value >>> shift) & 0xff);

  const editor = createSaveEditor(writer, lookup);
  const trainerId = 1 + random(0xffff);
  const secretId = 1 + random(0xffff);
  editor.setPlayerTrainerId(trainerId, secretId);
  // The player's name has an end mark, the one of a Pokémon's trainer does not need it
  const name = encodeText(trainerName, TRAINER_NAME_LENGTH)!;
  write(0, [...name, 0xff]);

  // The save is the one of a boy
  data.setSeason(season);
  data.setGender(gender);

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
