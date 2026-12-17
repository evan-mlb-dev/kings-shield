import type {
  AbilityEffect,
  PokemonLookup,
  PokemonType,
  SpeciesEntry,
} from '../services/pokemon.models';
import type { Stats } from '../services/save-file-parser';

export interface DexEntry {
  id: number;
  dex: number;
  name: string;
  types: readonly string[];
  stats: Readonly<Stats>;
  total: number;
  species: SpeciesEntry;
  /** Other species IDs that only look different */
  lookalikes: readonly number[];
}

export function statTotal(stats: Readonly<Stats>): number {
  return stats.hp + stats.atk + stats.def + stats.spa + stats.spd + stats.spe;
}

/**
 * Every species of the loaded game in Pokédex order, forms after the usual one. Those with the same
 * name, types, stats and abilities only look different (Unown, Pikachu's caps): listed once.
 */
export function dexEntries(lookup: PokemonLookup): DexEntry[] {
  const entries = new Map<string, DexEntry & { lookalikes: number[] }>();
  for (const [id, species] of lookup.species) {
    if (!species.dex) continue; // Eggs and unused slots
    const { name, dex, baseStats: stats } = species;
    const types = species.types.map((t) => t.name);
    const key = JSON.stringify([
      dex,
      name,
      types,
      Object.values(stats),
      species.abilityIds,
      species.innateIds,
    ]);
    const same = entries.get(key);
    if (same) same.lookalikes.push(id);
    else {
      const total = statTotal(stats);
      entries.set(key, { id, dex, name, types, stats, total, species, lookalikes: [] });
    }
  }
  return [...entries.values()].sort((a, b) => a.dex - b.dex || a.id - b.id);
}

export interface MatchupGroup {
  multiplier: number;
  /** "×4", "×½"… */
  label: string;
  types: string[];
}

const FRACTIONS: Readonly<Record<number, string>> = { 0.5: '½', 0.25: '¼', 0.125: '⅛' };

/** What hurts a Pokémon more or less than usual, worst first */
export function matchups(
  types: readonly PokemonType[],
  effects: readonly AbilityEffect[],
  table: ReadonlyMap<string, PokemonType>,
): MatchupGroup[] {
  const defending = new Set(types.map((t) => t.name));
  for (const effect of effects) if (effect.adds) defending.add(effect.adds);
  const groups = new Map<number, string[]>();
  for (const attacker of table.values()) {
    if (attacker.name === '???') continue;
    let multiplier = [...defending].reduce((m, t) => m * attacker.effectivenessAgainst(t), 1);
    for (const effect of effects) multiplier *= effect.takes?.[attacker.name] ?? 1;
    multiplier = Math.round(multiplier * 1000) / 1000;
    if (multiplier !== 1) {
      groups.set(multiplier, [...(groups.get(multiplier) ?? []), attacker.name]);
    }
  }
  return [...groups]
    .sort(([a], [b]) => b - a)
    .map(([multiplier, names]) => ({
      multiplier,
      label: `×${FRACTIONS[multiplier] ?? Math.round(multiplier * 100) / 100}`,
      types: names,
    }));
}
