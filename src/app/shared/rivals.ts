import type { GameId } from '../services/save-file-parser';
import type { TrainerGender } from './elite-redux-options';

/**
 * Trainers whose team depends on the starter of the player, by the choice the game keeps in the
 * save: Bulbasaur, Squirtle, Charmander / Treecko, Torchic, Mudkip / Turtwig, Chimchar, Piplup;
 * Unbound: Beldum, Larvitar, Gible.
 */
const RIVALS: Partial<Record<GameId, readonly (readonly number[])[]>> = {
  'radical-red': [
    [328, 331, 334, 434, 437, 440],
    [327, 330, 333, 433, 436, 439],
    [326, 329, 332, 432, 435, 438],
  ],
  unbound: [
    [328, 331, 334, 428, 431, 434, 440, 71, 2008, 2027],
    [327, 330, 333, 427, 430, 433, 439, 70, 2009, 2028],
    [326, 329, 332, 426, 429, 432, 438, 69, 2007, 2026],
  ],
  'run-and-bun': [
    [523, 524, 525, 662],
    [526, 527, 528, 663],
    [520, 521, 522, 661],
  ],
  'emerald-kaizo': [
    [523, 592, 524, 525, 662, 532, 153, 533, 534, 665],
    [526, 599, 527, 528, 663, 535, 443, 536, 537, 666],
    [520, 593, 521, 522, 661, 529, 600, 530, 531, 664],
  ],
  // Grass, Fire, Water: the choice is one of 27 starters
  'emerald-imperium': [
    [523, 592, 524, 525, 662, 532, 768, 533, 534, 665],
    [526, 599, 527, 528, 663, 535, 769, 536, 537, 666],
    [520, 593, 521, 522, 661, 529, 600, 530, 531, 664],
  ],
  'emerald-seaglass': [
    [523, 592, 524, 525, 662, 532, 768, 533, 534, 665],
    [526, 599, 527, 528, 663, 535, 769, 536, 537, 666],
    [520, 593, 521, 522, 661, 529, 600, 530, 531, 664],
  ],
  'soul-gold': [
    [558, 351, 749, 621, 623, 622, 624],
    [605, 625, 326, 503, 228, 226, 229],
    [251, 252, 253, 552, 556, 555, 557],
  ],
  'elite-redux': [
    [532, 768, 533, 534, 665, 70, 523, 592, 524, 525, 662, 113],
    [535, 769, 536, 537, 666, 87, 526, 599, 527, 528, 663, 122],
    [529, 600, 530, 531, 664, 63, 520, 593, 521, 522, 661, 104],
  ],
  // The rival has the starter strong against the player's, Dawn or Lucas the last one
  'renegade-platinum': [
    [
      ...[851, 248, 471, 474, 477, 480, 838, 872],
      ...[928, 942, 965, 977, 1056, 931, 945, 968, 980, 1059],
    ],
    [
      ...[852, 249, 472, 475, 478, 481, 839, 873],
      ...[929, 940, 963, 975, 1054, 932, 943, 966, 978, 1057],
    ],
    [
      ...[850, 247, 470, 473, 476, 479, 837, 871],
      ...[930, 941, 964, 976, 1055, 933, 944, 967, 979, 1058],
    ],
  ],
};

/** Met by the player of the other gender only */
const NOT_MET_BY: Record<TrainerGender, RegExp> = {
  Boy: /\b(Brendan|Lucas|Rival Gold)\b/,
  Girl: /\b(May|Dawn|Rival Crystal)\b/,
};

const versionOf = (game: GameId, id: number) =>
  RIVALS[game]?.findIndex((ids) => ids.includes(id)) ?? -1;

/** A rival this player never meets: that of another starter, or of the other gender */
export function isOtherRival(
  game: GameId,
  { ids, name }: { ids: readonly number[]; name: string },
  { starter, gender }: { starter?: number; gender?: TrainerGender },
): boolean {
  const version = versionOf(game, ids[0]);
  // Those of SoulGold have the same team whatever the starter
  if (version < 0 && !/^Rival (Gold|Crystal)$/.test(name)) return false;
  return (
    (version >= 0 && starter !== undefined && version !== starter) ||
    !!(gender && NOT_MET_BY[gender].test(name))
  );
}

/** What the game keeps of the starter: 0 is a choice too, once there is a Pokémon */
export const starterChoice = (value: number, team: readonly unknown[]): number | undefined =>
  value <= 2 && team.length ? value : undefined;

/** The evolutions of the starters of Unbound, in the order of its rivals */
const UNBOUND_STARTERS = [
  [398, 399, 400],
  [246, 247, 248],
  [496, 497, 498],
];

/**
 * Unbound: where it keeps the starter is not known for sure. Told by the rival already beaten, or
 * by the only starter the player has.
 */
export function unboundStarter(
  beaten: Iterable<number>,
  species: readonly number[],
): number | undefined {
  const one = (found: Set<number>) => (found.size === 1 ? [...found][0] : undefined);
  const versions = [...beaten].map((id) => versionOf('unbound', id)).filter((at) => at >= 0);
  const owned = UNBOUND_STARTERS.flatMap((line, at) =>
    line.some((id) => species.includes(id)) ? [at] : [],
  );
  return one(new Set(versions)) ?? one(new Set(owned));
}
