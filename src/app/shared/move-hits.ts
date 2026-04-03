/**
 * Hits of one use of a move: a set number, a random one, or three that get stronger (Triple Axel:
 * once, twice, then three times its power).
 */
export type MoveHits = number | '2-5' | '4-5' | 'rising';

/** Power of all the hits together, for a power of 1 */
export function hitsFactor(hits: MoveHits): number {
  if (hits === '2-5') return 3; // On average
  if (hits === '4-5') return 4.5;
  return hits === 'rising' ? 6 : hits;
}

/** "×2", "×2-5" */
export function hitsLabel(hits: MoveHits): string {
  return `×${hits === 'rising' ? hitsFactor(hits) : hits}`;
}

/** Names as keys: the games do not agree on spaces and capitals */
const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

const HITS = new Map<string, MoveHits>([
  ...[
    ...['Bonemerang', 'Double Hit', 'Double Iron Bash', 'Double Kick', 'Dragon Darts'],
    ...['Dual Chop', 'Dual Wingbeat', 'Gear Grind', 'Tachyon Cutter', 'Twin Beam', 'Twineedle'],
  ].map((name) => [key(name), 2] as const),
  ['surgingstrikes', 3],
  ['tripledive', 3],
  ['populationbomb', 10],
  ['triplekick', 'rising'],
  ['tripleaxel', 'rising'],
]);

/** Hits of a move in the games that stay close to the official ones (undefined: one) */
export function officialHits(move: string, flags: readonly string[] = []): MoveHits | undefined {
  return HITS.get(key(move)) ?? (flags.includes('multiHit') ? '2-5' : undefined);
}

/** Moves Parental Bond leaves alone: those that take two turns, and the list of the engine */
const SINGLE = new Set(
  [
    ...['Fling', 'Self-Destruct', 'Explosion', 'Misty Explosion', 'Final Gambit', 'Endeavor'],
    ...['Uproar', 'Ice Ball', 'Rollout', 'Fly', 'Dig', 'Dive', 'Bounce', 'Shadow Force'],
    ...['Phantom Force', 'Sky Drop', 'Solar Beam', 'Solar Blade', 'Skull Bash', 'Sky Attack'],
    ...['Meteor Beam', 'Razor Wind', 'Freeze Shock', 'Ice Burn', 'Electro Shot'],
  ].map(key),
);

export function neverHitsAgain(move: string): boolean {
  return SINGLE.has(key(move));
}

/** Fewest and most hits of one use, counted in hits of the first one's strength */
export function hitsRange(hits: MoveHits): [number, number] {
  if (hits === '2-5') return [2, 5];
  if (hits === '4-5') return [4, 5];
  const factor = hitsFactor(hits);
  return [factor, factor];
}
