import type { PokemonLookup, SpeciesEntry } from '../services/pokemon.models';
import { computeStats } from './battle-stats';
import { evolutionsOf } from './evolutions';

const ALL = (n: number) => ({ hp: n, atk: n, def: n, spe: n, spa: n, spd: n });
const IVS = ALL(31);
const EVS = ALL(0);
/** Box legendaries and the like */
const MAX_TOTAL = 600;
const BATTLE_ONLY = /\b(Mega|Primal|Gigantamax|Gmax|Eternamax)\b/;

/**
 * Pokémon as they are at a level: neither those still to evolve to, nor those that have evolved
 * by then. Evolutions without a level (stones, friendship…) keep both.
 */
export function speciesAtLevel(level: number, lookup: PokemonLookup): SpeciesEntry[] {
  const tooEarly = new Set<number>();
  const evolved = new Set<number>();
  for (const id of lookup.species.keys())
    for (const evolution of evolutionsOf(id, lookup)) {
      if (evolution.level === null) continue;
      if (evolution.level > level) tooEarly.add(evolution.speciesId);
      else evolved.add(id);
    }

  const seen = new Set<string>();
  return [...lookup.species].flatMap(([id, species]) => {
    const { baseStats: base, name } = species;
    if (!base || tooEarly.has(id) || evolved.has(id) || BATTLE_ONLY.test(name)) return [];
    const total = base.hp + base.atk + base.def + base.spa + base.spd + base.spe;
    if (!total || total > MAX_TOTAL) return [];
    // Forms that only change the looks count once
    const key = [name.split(' ')[0], ...Object.values(base)].join();
    if (seen.has(key)) return [];
    seen.add(key);
    return [species];
  });
}

/** Average of the Def and Sp. Def of the Pokémon at a level: perfect IVs, no EVs, neutral nature */
export function averageDefense(level: number, lookup: PokemonLookup): number {
  const pool = speciesAtLevel(level, lookup);
  if (!pool.length) return 1;
  const sum = pool.reduce((total, { baseStats }) => {
    const { def, spd } = computeStats(baseStats, IVS, EVS, level, null);
    return total + (def + spd) / 2;
  }, 0);
  return Math.max(1, Math.round(sum / pool.length));
}
