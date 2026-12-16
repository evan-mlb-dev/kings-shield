import type { Stats } from '../services/save-file-parser';

/** Types in the games' order */
const TYPES = [
  ...['Normal', 'Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel', '???'],
  ...['Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark', 'Fairy'],
];
const MYSTERY = 9;

/** One bit of each IV put together, HP first */
function ivBits(ivs: Stats, bit: number): number {
  return [ivs.hp, ivs.atk, ivs.def, ivs.spe, ivs.spa, ivs.spd].reduce(
    (sum, iv, i) => sum | (((iv >>> bit) & 1) << i),
    0,
  );
}

/** Type of Hidden Power: stored in the save by Elite Redux, worked out from the IVs elsewhere */
export function hiddenPowerType(ivs: Stats, stored?: number): string | null {
  if (stored !== undefined) return TYPES[stored] ?? null;
  const type = Math.floor((ivBits(ivs, 0) * 15) / 63) + 1;
  return TYPES[type >= MYSTERY ? type + 1 : type];
}

/** Power of Hidden Power in the games where it depends on the IVs: 30 to 70 */
export function hiddenPowerStrength(ivs: Stats): number {
  return Math.floor((ivBits(ivs, 1) * 40) / 63) + 30;
}
