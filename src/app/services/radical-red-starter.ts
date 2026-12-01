import { dexEntries } from '../shared/dex';
import type { PlayerLook } from '../shared/player-looks';
import { startingMoves } from './elite-redux-starter';
import type { PokemonLookup } from './pokemon.models';
import { writeCharacter } from './radical-red-player';
import { SaveEditError, SaveEditor } from './save-editor';
import type { SaveFileParser } from './save-file-parser';
import { SaveFileWriter } from './save-file-writer';

const START_LEVEL = 5;
/** Base stat total under which a Pokémon is not offered, even when it evolves into a strong one */
const MIN_DRAFT_TOTAL = 400;

const PARTY_COUNT = 0x34;
const PARTY_LIST = 0x38;
const PARTY_MON_SIZE = 100;
const POKE_BALL = 3;

/** Flag 0x942 of the game, in the first section */
const RANDOM_ABILITIES = { at: 0xf2c, bit: 1 << 2 };

const span = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Pokédex numbers of the legendary and mythical Pokémon */
const LEGENDARY = new Set([
  ...[144, 145, 146, 150, 151, 243, 244, 245, 249, 250, 251],
  ...[...span(377, 386), ...span(480, 494), ...span(638, 649), ...span(716, 721)],
  ...[772, 773, ...span(785, 792), 800, 801, 802, 807, 808, 809, ...span(888, 898), 905],
  ...[...span(1001, 1004), 1007, 1008, ...span(1014, 1017), 1024, 1025],
]);

/** Species that only exist in battle */
const BATTLE_FORMS = new Set([
  ...span(869, 919), // Megas and Primals
  ...[1233, 1236, 1238, 1239, 1241, 1242, ...span(1248, 1254), 1256, 1259, 1260, 1291], // Gigantamax
  751, // Cherrim in the sun
  ...[737, 1227], // Darmanitan, Zen Mode
  833, // Aegislash, Blade Forme
  839, // Ash-Greninja
  865, // Palafin, Hero Form
  ...[1047, 1293], // Wishiwashi, School Form
  ...span(1065, 1071), // Minior without its shell
  1072, // Mimikyu, busted
  ...[1190, 1191], // Cramorant with a catch
  1201, // Eiscue, Noice Face
  1203, // Morpeko, Hangry Mode
]);

/** What the draft can offer; without its experience curve, a level cannot be written */
export function radicalRedPool(lookup: PokemonLookup): number[] {
  return dexEntries(lookup)
    .filter(
      ({ id, dex, total, species }) =>
        total >= MIN_DRAFT_TOTAL &&
        species.growthRate &&
        !LEGENDARY.has(dex) &&
        !BATTLE_FORMS.has(id),
    )
    .map(({ id }) => id);
}

/** Species of the same Pokédex number, for the draft: forms of each other */
export function formsByDex(lookup: PokemonLookup): Map<number, number[]> {
  const byDex = new Map<number, number[]>();
  for (const [id, { dex }] of lookup.species) {
    if (dex) byDex.set(dex, [...(byDex.get(dex) ?? []), id]);
  }
  return new Map([...byDex.values()].flatMap((ids) => ids.map((id) => [id, ids] as const)));
}

const random = (max: number) => crypto.getRandomValues(new Uint32Array(1))[0] % max;

/**
 * The starting save, for a new player: their name and character, a random trainer ID (the seed of
 * the randomizer), and the species as their party, with the moves they know at that level.
 */
export function createRadicalRedSave(
  template: Uint8Array,
  run: {
    trainerName: string;
    species: readonly number[];
    look: PlayerLook;
    randomAbilities: boolean;
  },
  lookup: PokemonLookup,
  parser: SaveFileParser,
): Uint8Array {
  const { trainerName, species, look, randomAbilities } = run;
  if (species.length < 1 || species.length > 6) {
    throw new SaveEditError('The team needs 1 to 6 Pokémon.');
  }
  const opened = SaveFileWriter.open(template);
  if (!opened.ok) throw new SaveEditError(opened.reason);
  const writer = opened.editor;
  const editor = new SaveEditor(writer, lookup);
  const trainerId = 1 + random(0xffff);
  const secretId = 1 + random(0xffff);
  editor.setPlayerTrainerId(trainerId, secretId);
  editor.setPlayerName(trainerName);
  writeCharacter(writer.view, (id) => writer.sectionOffset(id), look);
  const options = writer.sectionOffset(0) + RANDOM_ABILITIES.at;
  if (randomAbilities) writer.bytes[options] |= RANDOM_ABILITIES.bit;
  else writer.bytes[options] &= ~RANDOM_ABILITIES.bit;

  // Every Pokémon starts as a copy of the one in the save, then changes species
  const party = writer.sectionOffset(1);
  const model = writer.bytes.slice(party + PARTY_LIST, party + PARTY_LIST + PARTY_MON_SIZE);
  const personalities = new Set<number>();
  while (personalities.size < species.length) personalities.add(1 + random(0xffffffff));
  [...personalities].forEach((personality, slot) => {
    const at = party + PARTY_LIST + slot * PARTY_MON_SIZE;
    writer.bytes.set(model, at);
    writer.view.setUint32(at, personality, true);
    writer.view.setUint32(at + 4, ((secretId << 16) | trainerId) >>> 0, true);
  });
  writer.view.setUint8(party + PARTY_COUNT, species.length);

  const copies = parser.parseSaveFile(writer.toBytes().buffer as ArrayBuffer)?.team;
  if (copies?.length !== species.length) {
    throw new SaveEditError('The starting save is unreadable.');
  }
  copies.forEach((copy, slot) => {
    const id = species[slot];
    editor.setOwnerName(copy, trainerName, look.gender);
    let mon = editor.setSpecies(copy, id);
    editor.setLevel(mon, START_LEVEL);
    mon = editor.setNickname(mon, editor.defaultName(id));
    mon = editor.setAbility(mon, 0);
    mon = editor.setNatureAndShiny(mon, { nature: random(25), shiny: false });
    mon = editor.setBall(mon, POKE_BALL);
    editor.setMoves(mon, startingMoves(id, START_LEVEL, lookup, copy.randomMoves));
  });
  return writer.toBytes();
}
