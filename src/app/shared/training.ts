import type { ParsedPokemon, ParsedSave, Stats } from '../services/save-file-parser';

export const MAX_IV = 31;
/** The games stop there: more would not add a point */
export const MAX_EV = 252;
export const MAX_TOTAL_EVS = 510;

export const STAT_LABELS = [
  ['hp', 'HP'],
  ['atk', 'Atk'],
  ['def', 'Def'],
  ['spa', 'SpA'],
  ['spd', 'SpD'],
  ['spe', 'Spe'],
] as const;
export type StatKey = (typeof STAT_LABELS)[number][0];

/** What counts in a run: "speed" when only the Speed IV changes, between 31 and 0 */
export interface Training {
  evs: boolean;
  ivs: 'all' | 'speed';
}

export function evTotal(evs: Readonly<Stats>): number {
  return STAT_LABELS.reduce((sum, [key]) => sum + evs[key], 0);
}

const isTrained = (mon: ParsedPokemon) =>
  evTotal(mon.evs) > 0 || STAT_LABELS.some(([key]) => mon.ivs[key] !== MAX_IV);

/**
 * Whether a run uses EVs and IVs (null: it does not). Elite Redux has an option for EVs, and no IVs
 * of its own. A Radical Red run without them gives every Pokémon 31 IVs and no EV, which is how it
 * is told apart. The other games always have them.
 */
export function trainingOf(save: ParsedSave): Training | null {
  const game = save.game ?? 'radical-red';
  if (game === 'elite-redux') return save.evsDisabled ? null : { evs: true, ivs: 'speed' };
  if (game === 'radical-red' && ![...save.team, ...save.pc].some((p) => !p.isEgg && isTrained(p))) {
    return null;
  }
  return { evs: true, ivs: 'all' };
}

/** Highest EVs a stat can get, with what the others use */
export function maxEv(evs: Readonly<Stats>, stat: StatKey): number {
  const room = MAX_TOTAL_EVS - evTotal(evs) + evs[stat];
  // Some games let it go over 252: what is there stays
  return Math.max(evs[stat], Math.min(MAX_EV, Math.max(0, room)));
}

/** "252 Atk / 4 SpD", "31 HP…": only the stats that changed */
export function describeSpread(before: Readonly<Stats>, after: Readonly<Stats>): string {
  return STAT_LABELS.filter(([key]) => before[key] !== after[key])
    .map(([key, label]) => `${after[key]} ${label}`)
    .join(' / ');
}
