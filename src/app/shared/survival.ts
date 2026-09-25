/** What decides whether a Pokémon outlives a hit that takes all its HP */
interface FatalHit {
  item: string;
  /** Those of the target that the attacker does not ignore */
  abilities: readonly string[];
  /** How many times the move hits */
  hits: number;
  /** The target has all its HP, hazards counted */
  full: boolean;
  /** Not very effective */
  resisted?: boolean;
  fog?: boolean;
  electric?: boolean;
}

const HANGS_ON = 'survives with 1 HP';
const COMES_BACK = 'comes back with a quarter of its HP';

/** They work whatever the number of hits */
const ABSORBS: Readonly<Record<string, string>> = {
  Disguise: 'takes the first hit',
  Patchwork: 'takes the first hit',
  'Ice Face': 'takes the first hit',
  Gallantry: 'no damage from the first hit',
  'Cheating Death': 'no damage from the first two hits',
  Coward: 'protected on the turn it enters',
  'Phoenix Down': 'comes back with half its HP',
};

/** What saves the target of a one-hit KO, and how; empty when nothing does */
export function savedBy(hit: FatalHit): string {
  const { item, abilities, full, fog, electric } = hit;
  // The hits after the first one take the last HP
  const once = hit.hits < 2;
  const has = (name: string) => abilities.includes(name);
  if (once && full && item === 'Focus Sash') return `${item}: ${HANGS_ON}`;
  const endures =
    once &&
    ((full && ['Sturdy', 'Immovable Object'].find(has)) ||
      (hit.resisted && ['Survivor Bias'].find(has)) ||
      ['Lucky Halo'].find(has));
  if (endures) return `${endures}: ${HANGS_ON}`;
  const absorbs = abilities.find((name) => ABSORBS[name]);
  if (absorbs) return `${absorbs}: ${ABSORBS[absorbs]}`;
  if (fog && has('Shallow Grave')) return `Shallow Grave: ${COMES_BACK}`;
  if (electric && has('Backup Power')) return `Backup Power: ${COMES_BACK}`;
  return once && item === 'Focus Band' ? `${item}: may survive with 1 HP` : '';
}
