import type { Move, Pokemon, PokemonType } from '../services/pokemon.models';
import { hiddenPowerStrength } from './hidden-power';

/** A move as one Pokémon uses it */
export interface MoveInsight {
  type: PokemonType;
  power: number | null;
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
  return { type, power, notes };
}
