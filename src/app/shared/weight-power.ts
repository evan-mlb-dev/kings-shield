import type { Pokemon } from '../services/pokemon.models';

/** Half of the fully grown Pokémon weigh less than this (kg) */
export const TYPICAL_WEIGHT = 50;

/** Abilities that change the weight of their owner */
const ABILITIES: Readonly<Record<string, number>> = {
  'Heavy Metal': 2,
  'Light Metal': 0.5,
  // Elite Redux
  'Lead Coat': 3,
  'Chrome Coat': 3,
  'Terastal Treasure': 3,
};
const FLOAT_STONE = 'Float Stone';

/** How many times heavier than the target -> power of Heavy Slam and Heat Crash */
const STEPS = [
  [5, 120],
  [4, 100],
  [3, 80],
  [2, 60],
] as const;
const MIN_POWER = 40;

/** Weight in battle, and what changed it */
export function battleWeight(mon: Pokemon): { kg: number; reasons: string[] } | null {
  if (!mon.weight) return null;
  let kg = mon.weight;
  const reasons: string[] = [];
  for (const { name } of mon.activeAbilities) {
    const factor = ABILITIES[name];
    if (!factor) continue;
    kg *= factor;
    reasons.push(`${name} ×${factor}`);
  }
  if (mon.heldItem?.name === FLOAT_STONE) {
    kg /= 2;
    reasons.push(`${FLOAT_STONE} ×0.5`);
  }
  return { kg, reasons };
}

export function weightPower(user: number, target: number): number {
  return STEPS.find(([times]) => user >= times * target)?.[1] ?? MIN_POWER;
}

/** Heaviest target for each power, the last one having no limit */
export function weightPowerSteps(user: number): { power: number; upTo: number | null }[] {
  return [
    ...STEPS.map(([times, power]) => ({ power, upTo: user / times })),
    { power: MIN_POWER, upTo: null },
  ];
}
