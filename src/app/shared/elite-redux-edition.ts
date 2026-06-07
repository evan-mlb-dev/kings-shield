import type { ParsedPokemon } from '../models/pokemon/pokemon';
import type { ParsedSave } from '../services/save-file-parser';

/** The two versions of Elite Redux 2.65 the site has the data of */
export type EliteReduxEdition = '2.65.5' | '2.65-final';

export const EDITION_NAMES: Readonly<Record<EliteReduxEdition, string>> = {
  '2.65.5': '2.65.5.2b',
  '2.65-final': '2.65 final',
};

const RANDOMIZERS = ['randomMoves', 'randomTypes', 'randomAbilities', 'randomInnates'] as const;

/** The save as this version reads it: a random run does not give the same moves in both */
export function withEdition(save: ParsedSave, edition: EliteReduxEdition): ParsedSave {
  const final = edition === '2.65-final';
  const stamp = (mon: ParsedPokemon): ParsedPokemon => {
    const stamped = { ...mon };
    for (const key of RANDOMIZERS) {
      if (!mon[key]) continue;
      const { personality } = mon;
      stamped[key] = final ? { personality, final } : { personality };
    }
    return stamped;
  };
  return { ...save, edition, team: save.team.map(stamp), pc: save.pc.map(stamp) };
}
