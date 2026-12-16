import type { Stats } from '../models/pokemon/pokemon';

/** Stats of a Pokémon at a level (Gen 3+ formulas) */
export function computeStats(
  base: Readonly<Stats>,
  ivs: Readonly<Stats>,
  evs: Readonly<Stats>,
  level: number,
  nature: { increasedStat: string | null; decreasedStat: string | null } | null,
  fixedHp = false,
): Stats {
  const core = (stat: keyof Stats) =>
    Math.floor(((2 * base[stat] + ivs[stat] + Math.floor(evs[stat] / 4)) * level) / 100);
  const natured = (stat: keyof Stats) => {
    const value = core(stat) + 5;
    if (nature?.increasedStat === nature?.decreasedStat) return value;
    if (nature?.increasedStat === stat) return Math.floor((value * 110) / 100);
    if (nature?.decreasedStat === stat) return Math.floor((value * 90) / 100);
    return value;
  };
  return {
    hp: fixedHp ? 1 : core('hp') + level + 10,
    atk: natured('atk'),
    def: natured('def'),
    spe: natured('spe'),
    spa: natured('spa'),
    spd: natured('spd'),
  };
}
