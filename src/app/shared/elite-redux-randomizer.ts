// Elite Redux in-game randomizer (options picked at the start of a run). No stored seed: each
// Pokémon gets its own moves from its species and its personality value
// (RandomizeMoves in src/pokemon.c, https://github.com/uepoch/eliteredux-source).
// Same for its types, abilities and innates (RandomizeType, RandomizeAbility, RandomizeInnate).
// Checked against a 2.65 save: the moves, types, abilities and innates the game shows are the ones
// worked out here.

export interface EliteReduxRandomizer {
  /** Personality value of the Pokémon */
  personality: number;
  /** 2.65 final: more moves and abilities to draw from */
  final?: boolean;
}

/** MOVES_COUNT of version 2.65.5: every move from 1 to 1040 can come out */
const MOVES_COUNT = 1041;
const MOVES_COUNT_FINAL = 1044;
/** Never given: Dark Void, and Airborne Slam (EFFECT_PLACEHOLDER) */
const NEVER = new Set([464, 931]);

/** ISO_RANDOMIZE1 of the game, on 32 bits */
const next = (value: number) => (Math.imul(1103515245, value) + 24691) >>> 0;

/** The move the Pokémon learns in place of this one */
export function randomizeEliteReduxMove(
  moveId: number,
  speciesId: number,
  { personality, final }: EliteReduxRandomizer,
): number {
  if (moveId === 0) return moveId;
  const count = final ? MOVES_COUNT_FINAL : MOVES_COUNT;
  let seed = (moveId ^ next(speciesId) ^ personality) >>> 0;
  let move: number;
  do {
    // RandRangeDeterministic(1, MOVES_COUNT - 1)
    seed = next(seed);
    move = ((seed >>> 16) % (count - 1)) + 1;
  } while (NEVER.has(move));
  return move;
}

/** Type numbers of the game (TYPE_MYSTERY is 9, never given) */
const TYPES = [
  'Normal',
  'Fighting',
  'Flying',
  'Poison',
  'Ground',
  'Rock',
  'Bug',
  'Ghost',
  'Steel',
  'Mystery',
  'Fire',
  'Water',
  'Grass',
  'Electric',
  'Psychic',
  'Ice',
  'Dragon',
  'Dark',
  'Fairy',
];
const MYSTERY = 9;

/** RandomizeType: never the type it replaces */
function randomizeType(type: number, speciesId: number, personality: number, first: boolean) {
  let seed = (type ^ next(speciesId) ^ personality ^ (first ? 1 : 0)) >>> 0;
  let random: number;
  do {
    // RandRangeDeterministic(0, NUMBER_OF_MON_TYPES - 2), with 20 types
    seed = next(seed);
    random = (seed >>> 16) % TYPES.length;
  } while (random === MYSTERY || random === type);
  return random;
}

/**
 * The types the Pokémon has in a run with random types, by name. Each type of the species is
 * replaced; a single type counts twice, so the Pokémon usually ends up with two.
 */
export function randomizeEliteReduxTypes(
  types: readonly string[],
  speciesId: number,
  { personality }: EliteReduxRandomizer,
): string[] {
  const [first, second = first] = types.map((name) => TYPES.indexOf(name));
  if (first === undefined || first < 0 || second < 0) return [...types];
  const one = TYPES[randomizeType(first, speciesId, personality, true)];
  const two = TYPES[randomizeType(second, speciesId, personality, false)];
  return one === two ? [one] : [one, two];
}

/** ABILITIES_COUNT of version 2.65.5 */
const ABILITIES_COUNT = 1084;
const ABILITIES_COUNT_FINAL = 1120;
/**
 * randomizerBanned in src/abilities.cc, checked in the game: never given, never replaced.
 * Form changes and abilities tied to one species.
 */
const BANNED_ABILITIES = new Set([
  0, 25, 36, 59, 121, 122, 161, 167, 176, 208, 209, 210, 211, 225, 241, 248, 258, 266, 267, 369,
  455, 530, 561, 563, 669, 693, 734, 746, 774, 776, 778, 779, 785, 791, 828, 884, 885, 949, 1079,
]);

const BANNED_ABILITIES_FINAL = new Set([...BANNED_ABILITIES, 440]);

/** The ability or innate the Pokémon has in place of this one (RandomizeAbility, RandomizeInnate) */
export function randomizeEliteReduxAbility(
  abilityId: number,
  speciesId: number,
  { personality, final }: EliteReduxRandomizer,
): number {
  const banned = final ? BANNED_ABILITIES_FINAL : BANNED_ABILITIES;
  const count = final ? ABILITIES_COUNT_FINAL : ABILITIES_COUNT;
  if (banned.has(abilityId)) return abilityId;
  let seed = (abilityId ^ next(speciesId) ^ personality) >>> 0;
  let ability: number;
  do {
    // RandRangeDeterministic(1, ABILITIES_COUNT - 1)
    seed = next(seed);
    ability = ((seed >>> 16) % (count - 1)) + 1;
  } while (banned.has(ability));
  return ability;
}
