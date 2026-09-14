import naturesJson from '../data/natures.json';
import type { ParsedPokemon, Stats } from '../models/pokemon/pokemon';
import { computeStats } from './battle-stats';

/** Complete changes the stats, types and abilities of many species; Classic does not */
export type PlatinumEdition = 'complete' | 'classic';

export const PLATINUM_EDITION_NAMES: Readonly<Record<PlatinumEdition, string>> = {
  complete: 'Complete',
  classic: 'Classic',
};

type SpeciesTable = Readonly<
  Record<string, { baseStats: Stats; abilityIds: readonly number[] } | undefined>
>;

/** The stats the game stored are those of a Pokémon with these base stats */
function hasStats(mon: ParsedPokemon, base: Stats): boolean {
  const { stats, level } = mon;
  if (!stats || !level) return false;
  const nature = naturesJson[mon.personality % 25];
  const { hp, ...others } = computeStats(base, mon.ivs, mon.evs, level, nature);
  return (
    stats.maxHp === hp &&
    (Object.keys(others) as (keyof typeof others)[]).every((stat) => stats[stat] === others[stat])
  );
}

/**
 * The version a save was played with: nothing says it, but each Pokémon keeps its ability, and
 * those of the party their stats. Undefined: only Pokémon that are the same in both.
 */
export function platinumEditionOf(
  mons: readonly ParsedPokemon[],
  classic: SpeciesTable,
  /** Only the species that are not those of Classic */
  complete: SpeciesTable,
): PlatinumEdition | undefined {
  let votes = 0;
  for (const mon of mons) {
    const [now, before] = [complete[mon.speciesId], classic[mon.speciesId]];
    if (!now || !before) continue;
    const ability = mon.abilityId ?? 0;
    votes += Number(now.abilityIds.includes(ability)) - Number(before.abilityIds.includes(ability));
    votes += Number(hasStats(mon, now.baseStats)) - Number(hasStats(mon, before.baseStats));
  }
  return votes > 0 ? 'complete' : votes < 0 ? 'classic' : undefined;
}
