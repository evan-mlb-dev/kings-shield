import type { Move, Pokemon } from '../services/pokemon.models';
import { dealsFixedDamage, moveInsight } from './move-insight';
import { type AttackStat, ruleApplies } from './move-rules';

const STAT_NAMES: Readonly<Record<AttackStat, string>> = {
  atk: 'Atk',
  def: 'Def',
  spa: 'SpA',
  spd: 'SpD',
  spe: 'Spe',
};

/** HP a move takes from a target, or why there is no number */
export type MoveDamage =
  { min: number; max: number; stat: string; detail: string } | { reason: string };

/** HP taken from a target with this Def / Sp. Def that neither resists the move nor is weak to it */
export function moveDamage(move: Move, mon: Pokemon, defense: number): MoveDamage {
  if (move.category === 'status') return { reason: 'No damage' };
  const { stats, level } = mon;
  if (!stats || !level) return { reason: 'Unknown stats' };

  const fixed = dealsFixedDamage(move) ? fixedDamage(move.name, level) : null;
  if (fixed) return { min: fixed, max: fixed, stat: '', detail: `Always ${fixed} HP` };
  if (move.name === 'Foul Play') return { reason: "Uses the target's Atk" };

  const insight = moveInsight(move, mon);
  // 1: a power that depends on something else (Radical Red)
  if (!insight.power || insight.power <= 1) return { reason: 'Depends on the battle' };

  const ruled = mon.ruledMove(move);
  const rules = mon.activeAbilities
    .flatMap((a) => a.rules)
    .filter((rule) => !rule.when && ruleApplies(rule, ruled));
  const physical = ruled.category === 'physical';
  const resolve = (stat: AttackStat | 'bulk'): AttackStat =>
    stat === 'bulk' ? (physical ? 'def' : 'spd') : stat;
  const main =
    move.name === 'Body Press'
      ? 'def'
      : resolve(rules.find((r) => r.uses)?.uses ?? (physical ? 'atk' : 'spa'));
  const plus =
    move.name === 'Body Press' ? [] : rules.flatMap((r) => (r.plus ? [resolve(r.plus)] : []));
  const attack = plus.reduce((sum, stat) => sum + Math.floor(stats[stat] / 5), stats[main]);

  const base =
    Math.floor(
      Math.floor(((Math.floor((2 * level) / 5) + 2) * insight.power * attack) / defense) / 50,
    ) + 2;
  // A STAB given by an ability is already in the power
  const stab = ruled.own ? (rules.some((r) => r.fullStab) ? 2 : 1.5) : 1;
  const crit = move.traits.crits ? 1.5 : 1;
  const hit = Math.max(1, Math.floor(base * stab * crit));
  const [fewest, most] = insight.hitRange;

  const stat = [STAT_NAMES[main], ...plus.map((s) => `20% ${STAT_NAMES[s]}`)].join(' + ');
  const detail = [
    `Power ${insight.power}`,
    `${stat} ${attack}`,
    ...(stab > 1 ? [`STAB ×${stab}`] : []),
    ...(crit > 1 ? ['always a critical hit ×1.5'] : []),
    ...(insight.hits ? [`hits ${insight.hits}`] : []),
    ...(insight.approximate ? ['power against a typical weight'] : []),
  ].join(' · ');
  return {
    min: Math.floor(Math.max(1, Math.floor(hit * 0.85)) * fewest),
    max: Math.floor(hit * most),
    stat: `${STAT_NAMES[main]} ${attack}`,
    detail,
  };
}

function fixedDamage(name: string, level: number): number | null {
  if (name === 'Seismic Toss' || name === 'Night Shade') return level;
  if (name === 'Sonic Boom' || name === 'Sonicboom') return 20;
  return name === 'Dragon Rage' ? 40 : null;
}
