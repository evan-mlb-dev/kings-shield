import type { GameId, ParsedSave } from './save-file-parser';

const SHORT_NAMES: Readonly<Record<GameId, string>> = {
  'radical-red': 'Radical Red',
  unbound: 'Unbound',
  'elite-redux': 'Elite Redux',
  'renegade-platinum': 'Renegade Platinum',
};

/**
 * Elite Redux: the number in the save grows with the versions that change it. Read in the source
 * of the game (CURRENT_GAME_VERSION): 1044 is 2.2.1, 1046 and 1047 are 2.5, 1048 the first betas
 * of 2.65, and 1049 every 2.65 since.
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

function eliteReduxVersion(saved: number | undefined): Omit<GameVersion, 'game' | 'initials'> {
  if (!saved) return { version: null, outdated: false, description: 'version unknown' };
  const of = `save format ${saved}`;
  if (saved > ELITE_REDUX_LATEST) {
    return {
      version: '> 2.65',
      outdated: true,
      description: `newer than 2.65 (${of}), not supported yet: some data may be wrong`,
    };
  }
  if (saved >= 1048) return { version: '2.65', outdated: false, description: `2.65 (${of})` };
  return {
    version: saved >= 1046 ? '2.5' : '< 2.5',
    outdated: true,
    description:
      `${saved >= 1046 ? '2.5' : 'older than 2.5'} (${of}): ` +
      'the site has the data of 2.65, some may be wrong',
  };
}

/** Game recognized in a save, and its version when the save has it: only Elite Redux does */
export function gameVersion(save: Pick<ParsedSave, 'game' | 'saveVersion'>): GameVersion {
  const id = save.game ?? 'radical-red';
  const game = SHORT_NAMES[id];
  const version =
    id === 'elite-redux'
      ? eliteReduxVersion(save.saveVersion)
      : { version: null, outdated: false, description: 'this save does not tell its version' };
  const initials = game.replace(/[^A-Z]/g, '');
  return {
    game,
    initials: initials.length > 1 ? initials : game,
    ...version,
    description: `${game}: ${version.description}`,
  };
}
