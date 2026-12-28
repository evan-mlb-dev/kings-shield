import type { GameId, ParsedSave } from '../services/save-file-parser';
import type { PokemonLookup } from '../services/pokemon.models';
import { progressCaps } from './learnset';
import { EMERALD_IMPERIUM_CAPS } from '../services/emerald-imperium-parser';
import { EMERALD_SEAGLASS_CAPS } from '../services/emerald-seaglass-parser';
import { EMERALD_KAIZO_CAPS } from '../services/emerald-kaizo-parser';
import { RUN_AND_BUN_CAPS } from '../services/run-and-bun-parser';
import { SOUL_GOLD_CAPS } from '../services/soul-gold-parser';

/** Elite Redux: by option of the run (Easy, More, Elite), then by highest badge; the League is the 9th */
export const ELITE_REDUX_CAPS = [
  [20, 28, 44, 55, 65, 80, 90, 100, 100, 100],
  [18, 25, 40, 50, 55, 70, 85, 92, 95, 100],
  [16, 23, 36, 45, 50, 55, 60, 70, 80, 100],
];

/** The level cap options of Elite Redux, in the order of ELITE_REDUX_CAPS */
export const ELITE_REDUX_CAP_OPTIONS = ['Easy', 'More', 'Elite'];

/** Unbound: those of Difficult and above (its save does not tell). Renegade Platinum has none of
 * its own: those players use, the highest level of the next Gym Leader */
const OTHER_CAPS: Partial<Record<GameId, number[]>> = {
  unbound: [20, 26, 32, 36, 40, 45, 52, 57, 61, 75, 100],
  'renegade-platinum': [16, 26, 33, 39, 44, 53, 56, 62, 75, 100],
  'run-and-bun': RUN_AND_BUN_CAPS,
  'emerald-kaizo': EMERALD_KAIZO_CAPS,
  'emerald-imperium': EMERALD_IMPERIUM_CAPS,
  'emerald-seaglass': EMERALD_SEAGLASS_CAPS,
  'soul-gold': SOUL_GOLD_CAPS,
};

/** Level caps of the game one after the other, those of the run when the save tells */
export function levelCapsOf(
  game: GameId,
  save: ParsedSave | null,
  lookup: PokemonLookup,
): number[] {
  const caps =
    game === 'elite-redux'
      ? (save?.game === game && save.levelCaps) || ELITE_REDUX_CAPS[0]
      : (OTHER_CAPS[game] ?? progressCaps(lookup));
  return [...new Set(caps)];
}

/** The cap of the game a level goes with: builds made for close levels are found together */
export function capStep(level: number, caps: readonly number[]): number {
  return caps.find((cap) => cap >= level) ?? 100;
}
