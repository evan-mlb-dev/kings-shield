import type { Move, MoveKind, MoveTraits, Pokemon, PokemonType } from '../services/pokemon.models';
import { hiddenPowerStrength } from './hidden-power';
import { type MoveHits, hitsFactor, hitsLabel, hitsRange } from './move-hits';
import { FIXED_DAMAGE, type MoveRule, type RuledMove, ruleApplies } from './move-rules';
import { isOfKind } from './move-tags';
import { TYPICAL_WEIGHT, battleWeight, weightPower, weightPowerSteps } from './weight-power';

/** What an ability or the item of the user brings to a move */
export interface MoveBoost {
  /** Name of the ability or of the item */
  source: string;
  text: string;
}

/** A move as one Pokémon uses it */
export interface MoveInsight {
  type: PokemonType;
  /** Power of one hit, with the boosts that always apply */
  power: number | null;
  /** "×2", "×2-5", "×1.25": what all the hits make of it (empty: a single hit) */
  hits: string;
  /** Damage of one use, in hits: fewest and most */
  hitRange: readonly [number, number];
  /** Power of all the hits together (their average when the number is random) */
  total: number | null;
  /** The power depends on the target: this one is against a typical one */
  approximate: boolean;
  /** Above 0: goes first. With the abilities that always raise it */
  priority: number;
  /** Why the type or the power is not the one of the move */
  notes: string[];
  boosts: MoveBoost[];
  /** Damage multiplier of the boosts that always apply */
  multiplier: number;
}

export function moveInsight(move: Move, mon: Pokemon): MoveInsight {
  const ruled = mon.ruledMove(move);
  const type = mon.moveType(move);
  const notes: string[] = [];
  let power = move.power;

  if (move.traits.hiddenPower && mon.hiddenPower) {
    notes.push(`${type.name} type for this Pokémon`);
    power ??= hiddenPowerStrength(mon.ivs);
  } else if (ruled.converted) {
    notes.push(`${move.type.name} type made ${type.name} by an ability`);
  }

  const weight = move.traits.byWeight ? battleWeight(mon) : null;
  if (weight) {
    power = weightPower(weight.kg, TYPICAL_WEIGHT);
    const from = weight.reasons.length ? ` (${weight.reasons.join(', ')})` : '';
    notes.push(
      `Weighs ${round(weight.kg)} kg${from}: power ${power} against a ${TYPICAL_WEIGHT} kg target`,
      weightPowerSteps(weight.kg)
        .map((s) => (s.upTo === null ? `${s.power} above` : `${s.power} up to ${round(s.upTo)} kg`))
        .join(' · '),
    );
  } else if (move.traits.byWeight) {
    power = null;
  }

  const boosts: MoveBoost[] = [];
  let multiplier = 1;
  let hits = move.traits.hits;
  let extraHits = 1;
  let priority = move.priority;
  let single = 0;
  let stab = ruled.own;
  const item = mon.workingItem;
  for (const source of item ? [...mon.activeAbilities, item] : mon.activeAbilities) {
    const effects = effectsOn(ruled, source.rules, stab, move.traits);
    if (!effects.length) continue;
    const name = 'label' in source ? source.label : source.name;
    boosts.push({ source: name, text: effects.map(describe).join(', ') });
    for (const rule of effects) {
      if (rule.stab) stab = true;
      if (rule.when) continue;
      priority += addedPriority(rule);
      multiplier *= rule.stab ? STAB : (rule.x ?? 1);
      if (rule.strikes && hits !== 5) hits = rule.strikes;
      if (rule.extraHits && extraHits === 1) extraHits = rule.extraHits;
      if (rule.single) {
        single = rule.single;
        hits = undefined;
      }
    }
  }
  if (single) power = single;
  const base = power;
  // Radical Red: 1 stands for a power that depends on something else
  if (base && base > 1 && multiplier !== 1) {
    power = Math.round(base * multiplier);
    notes.push(`Power ${power}: ${base} ×${round(multiplier, 2)}`);
  }
  const factor = hits ? hitsFactor(hits) : extraHits;
  const total = power && power > 1 ? Math.round(power * factor) : power;
  if (total !== power) notes.push(`${total} in total${hits ? hitsDetail(hits) : ''}`);
  return {
    type,
    power,
    hits: factor === 1 || !power ? '' : hits ? hitsLabel(hits) : `×${extraHits}`,
    hitRange: hits ? hitsRange(hits) : [extraHits, extraHits],
    total,
    approximate: !!weight,
    priority,
    notes,
    boosts,
    multiplier: round(multiplier, 2),
  };
}

/** Radical Red writes a power of 1 when there is none */
export function dealsFixedDamage(move: { name: string; power: number | null }): boolean {
  return FIXED_DAMAGE.has(move.name) && (move.power ?? 0) <= 1;
}

function hitsDetail(hits: MoveHits): string {
  if (hits === 'rising') return ': 3 hits, the 2nd twice and the 3rd three times as strong';
  if (hits === '2-5') return ' on average: 2 to 5 hits';
  if (hits === '4-5') return ' on average: 4 or 5 hits';
  return `: ${hits} hits`;
}

const STAB = 1.5;

/** Rules of an ability or item that make a move better, those that always apply first */
function effectsOn(
  move: RuledMove,
  rules: readonly MoveRule[],
  hasStab: boolean,
  traits: MoveTraits,
): MoveRule[] {
  const damages = move.category !== 'status' && !dealsFixedDamage(move);
  return rules
    .filter((rule) => {
      if (!ruleApplies(rule, move)) return false;
      if (rule.stab) return damages && !hasStab;
      if (rule.x || rule.own) return damages;
      // Skill Link: not the moves with a set number of hits
      if (rule.strikes) return traits.hits === '2-5';
      if (rule.extraHits) return damages && !traits.hits && !traits.single;
      return !!rule.text;
    })
    .sort((a, b) => Number(!!a.when) - Number(!!b.when));
}

/** Prankster, Triage…: "+1 priority" */
function addedPriority(rule: MoveRule): number {
  return Number(/^\+(\d) priority$/.exec(rule.text ?? '')?.[1] ?? 0);
}

function describe({ x, stab, text, when }: MoveRule): string {
  const effect = stab ? `STAB (×${STAB})` : x ? `×${x}` : text!;
  return when ? `${effect} ${when}` : effect;
}

function round(value: number, digits = 1): number {
  return Math.round(value * 10 ** digits) / 10 ** digits;
}

/** The same as isOfKind, with the priority the move has for its user */
export function isOfKindFor(mon: Pokemon | null, move: Move, kind: MoveKind | null): boolean {
  const priority = mon && kind === 'priority' ? moveInsight(move, mon).priority : move.priority;
  return isOfKind(move, kind, priority);
}
