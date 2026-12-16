import type { Move, Pokemon, PokemonType } from '../services/pokemon.models';
import { hiddenPowerStrength } from './hidden-power';
import { TYPICAL_WEIGHT, battleWeight, weightPower, weightPowerSteps } from './weight-power';

/** A move as one Pokémon uses it */
export interface MoveInsight {
  type: PokemonType;
  power: number | null;
  /** The power depends on the target: this one is against a typical one */
  approximate: boolean;
  /** Why the type or the power is not the one of the move */
  notes: string[];
}

export function moveInsight(move: Move, mon: Pokemon): MoveInsight {
  const type = mon.moveType(move);
  const notes: string[] = [];
  let power = move.power;

  if (move.traits.hiddenPower && mon.hiddenPower) {
    notes.push(`${type.name} type for this Pokémon`);
    power ??= hiddenPowerStrength(mon.ivs);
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
  return { type, power, approximate: !!weight, notes };
}

function round(kg: number): number {
  return Math.round(kg * 10) / 10;
}
