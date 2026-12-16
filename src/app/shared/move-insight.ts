import type { Move, Pokemon, PokemonType } from '../services/pokemon.models';
import { hiddenPowerStrength } from './hidden-power';
import { FIXED_DAMAGE, type MoveRule, type RuledMove, ruleApplies } from './move-rules';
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
  power: number | null;
  /** The power depends on the target: this one is against a typical one */
  approximate: boolean;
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
  let stab = ruled.own;
  const item = mon.workingItem;
  for (const { name, rules } of item ? [...mon.activeAbilities, item] : mon.activeAbilities) {
    const effects = effectsOn(ruled, rules, stab);
    if (!effects.length) continue;
    boosts.push({ source: name, text: effects.map(describe).join(', ') });
    for (const rule of effects) {
      if (rule.stab) stab = true;
      if (!rule.when) multiplier *= rule.stab ? STAB : (rule.x ?? 1);
    }
  }
  return { type, power, approximate: !!weight, notes, boosts, multiplier: round(multiplier, 2) };
}

const STAB = 1.5;

/** Rules of an ability or item that make a move better, those that always apply first */
function effectsOn(move: RuledMove, rules: readonly MoveRule[], hasStab: boolean): MoveRule[] {
  const damages = move.category !== 'status' && !FIXED_DAMAGE.has(move.name);
  return rules
    .filter((rule) => {
      if (!ruleApplies(rule, move)) return false;
      if (rule.stab) return damages && !hasStab;
      if (rule.x || rule.own) return damages;
      return !!rule.text;
    })
    .sort((a, b) => Number(!!a.when) - Number(!!b.when));
}

function describe({ x, stab, text, when }: MoveRule): string {
  const effect = stab ? `STAB (×${STAB})` : x ? `×${x}` : text!;
  return when ? `${effect} ${when}` : effect;
}

function round(value: number, digits = 1): number {
  return Math.round(value * 10 ** digits) / 10 ** digits;
}
