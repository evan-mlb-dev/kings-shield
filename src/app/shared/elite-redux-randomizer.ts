// In-game randomizer of Elite Redux.

export interface EliteReduxRandomizer {
  personality: number;
  /** 2.65 final: more moves and abilities to draw from */
  final?: boolean;
}

/** MOVES_COUNT of version 2.65.5: every move from 1 to 1040 can come out */
const MOVES_COUNT = 1041;
const MOVES_COUNT_FINAL = 1044;
/** Never given: Dark Void, and Airborne Slam (EFFECT_PLACEHOLDER) */
const NEVER = new Set([464, 931]);

/** ISO_RANDOMIZE1 */
export const lcg = (value: number) => (Math.imul(1103515245, value) + 24691) >>> 0;
/** The value before: 4005161829 is the inverse of 1103515245 modulo 2^32 */
export const inverseLcg = (value: number) => Math.imul(4005161829, value - 24691) >>> 0;

/** The move the Pokémon learns in place of this one */
export function randomizeEliteReduxMove(
  moveId: number,
  speciesId: number,
  { personality, final }: EliteReduxRandomizer,
): number {
  if (moveId === 0) return moveId;
  const count = final ? MOVES_COUNT_FINAL : MOVES_COUNT;
  let seed = (moveId ^ lcg(speciesId) ^ personality) >>> 0;
  let move: number;
  do {
    seed = lcg(seed);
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
  let seed = (type ^ lcg(speciesId) ^ personality ^ (first ? 1 : 0)) >>> 0;
  let random: number;
  do {
    seed = lcg(seed);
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

const LAST_ABILITY = 1083;
const LAST_ABILITY_FINAL = 1119;
/**
 * randomizerBanned in src/abilities.cc, checked in the game: never given, never replaced.
 * Form changes and abilities tied to one species.
 */
const BANNED_ABILITIES = new Set([
  0, 25, 36, 59, 121, 122, 161, 167, 176, 208, 209, 210, 211, 225, 241, 248, 258, 266, 267, 369,
  455, 530, 561, 563, 669, 693, 734, 746, 774, 776, 778, 779, 785, 791, 828, 884, 885, 949, 1079,
]);

/** last: last ability ID of the version; 2.65 final also bans 440 */
export const isBannedAbility = (abilityId: number, last: number) =>
  BANNED_ABILITIES.has(abilityId) || (abilityId === 440 && last >= LAST_ABILITY_FINAL);

/** RandomizeAbility and RandomizeInnate */
export function drawAbility(
  abilityId: number,
  speciesId: number,
  personality: number,
  last: number,
): number {
  if (isBannedAbility(abilityId, last)) return abilityId;
  let seed = (abilityId ^ lcg(speciesId) ^ personality) >>> 0;
  let ability: number;
  do {
    seed = lcg(seed);
    ability = ((seed >>> 16) % last) + 1;
  } while (isBannedAbility(ability, last));
  return ability;
}

export const randomizeEliteReduxAbility = (
  abilityId: number,
  speciesId: number,
  { personality, final }: EliteReduxRandomizer,
): number =>
  drawAbility(abilityId, speciesId, personality, final ? LAST_ABILITY_FINAL : LAST_ABILITY);
