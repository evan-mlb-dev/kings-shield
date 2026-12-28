import { EDITION_NAMES, type EliteReduxEdition } from '../shared/elite-redux-edition';
import { PLATINUM_EDITION_NAMES, type PlatinumEdition } from '../shared/platinum-edition';
import type { GameId, ParsedSave } from './save-file-parser';

const SHORT_NAMES: Readonly<Record<GameId, string>> = {
  'radical-red': 'Radical Red',
  unbound: 'Unbound',
  'elite-redux': 'Elite Redux',
  'renegade-platinum': 'Renegade Platinum',
  'run-and-bun': 'Run & Bun',
  'emerald-kaizo': 'Emerald Kaizo',
  'emerald-imperium': 'Emerald Imperium',
  'emerald-seaglass': 'Emerald Seaglass',
  'soul-gold': 'SoulGold',
};

/**
 * Elite Redux: the number in the save grows with the versions that change it. Read in the source
 * of the game (CURRENT_GAME_VERSION): 1044 is 2.2.1, 1046 and 1047 are 2.5, 1048 the first betas
 * of 2.65, and 1049 every 2.65 since, the final one included (see elite-redux-parser).
 */
const ELITE_REDUX_LATEST = 1049;

export interface GameVersion {
  game: string;
  /** For narrow screens */
  initials: string;
  /** Null: the save does not tell */
  version: string | null;
  /** The data of the site is made for another version */
  outdated: boolean;
  description: string;
}

function eliteReduxVersion({
  saveVersion: saved,
  edition,
  editionGuessed,
}: Pick<ParsedSave, 'saveVersion' | 'edition' | 'editionGuessed'>): Omit<
  GameVersion,
  'game' | 'initials'
> {
  if (!saved) return { version: null, outdated: false, description: 'version unknown' };
  const of = `save format ${saved}`;
  if (saved > ELITE_REDUX_LATEST) {
    return {
      version: '> 2.65',
      outdated: true,
      description: `newer than 2.65 (${of}), not supported yet: some data may be wrong`,
    };
  }
  if (saved >= 1048) {
    if (!edition || editionGuessed) {
      const data = edition ? `, read as ${EDITION_NAMES[edition as EliteReduxEdition]}` : '';
      const description = `2.65${data}: save next to another character to tell which 2.65 it is`;
      return { version: '2.65', outdated: false, description };
    }
    const version = EDITION_NAMES[edition as EliteReduxEdition];
    return { version, outdated: false, description: `${version} (${of})` };
  }
  return {
    version: saved >= 1046 ? '2.5' : '< 2.5',
    outdated: true,
    description:
      `${saved >= 1046 ? '2.5' : 'older than 2.5'} (${of}): ` +
      'the site has the data of 2.65, some may be wrong',
  };
}

function platinumVersion({
  edition,
  editionGuessed,
}: Pick<ParsedSave, 'edition' | 'editionGuessed'>): Omit<GameVersion, 'game' | 'initials'> {
  if (!edition) return { version: null, outdated: false, description: 'version unknown' };
  const version = PLATINUM_EDITION_NAMES[edition as PlatinumEdition];
  const guess = ', the usual version: your save does not tell. Pick Classic here if you play it';
  return { version, outdated: false, description: version + (editionGuessed ? guess : '') };
}

/** Game recognized in a save, and its version when it has several */
export function gameVersion(
  save: Pick<ParsedSave, 'game' | 'saveVersion' | 'edition' | 'editionGuessed'>,
): GameVersion {
  const id = save.game ?? 'radical-red';
  const game = SHORT_NAMES[id];
  const version =
    id === 'elite-redux'
      ? eliteReduxVersion(save)
      : id === 'renegade-platinum'
        ? platinumVersion(save)
        : { version: null, outdated: false, description: 'this save does not tell its version' };
  const initials = game.replace(/[^A-Z]/g, '');
  return {
    game,
    initials: initials.length > 1 ? initials : game,
    ...version,
    description: `${game}: ${version.description}`,
  };
}
