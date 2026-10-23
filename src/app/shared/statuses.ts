import type { GameId } from '../services/save-file-parser';
import { rulesOf } from './calc-rules';
import type { StatusId } from './damage-calc';

export interface StatusInfo {
  id: Exclude<StatusId, ''>;
  name: string;
  color: string;
  /** Drawn on 24 × 24; filled, unless it is a line */
  path: string;
  line?: boolean;
  description: string;
}

/** What each status does, by the rules of the game */
export function statusesOf(game: GameId): StatusInfo[] {
  const old = game === 'renegade-platinum';
  const frostbite = !!rulesOf(game).frostbite || game === 'elite-redux';
  const statuses: StatusInfo[] = [
    {
      id: 'brn',
      name: 'Burned',
      color: '#f0803c',
      path: 'M13 2c1 4 6 6 6 12a7 7 0 0 1-14 0c0-3 2-5 3-7 0 2 1 3 2 3 2-2 2-5 3-8z',
      description: `Its physical moves do half the damage.\nLoses 1/${old ? 8 : 16} of its HP each turn.`,
    },
    {
      id: 'par',
      name: 'Paralyzed',
      color: '#f2ce3e',
      path: 'M13 2 4 14h6l-1 8 10-13h-7z',
      description: `Its Speed is ${old ? 'a quarter of what it was' : 'halved'}.\nOne chance in four that it cannot move, each turn.`,
    },
    {
      id: 'psn',
      name: 'Poisoned',
      color: '#c06be0',
      path: 'M12 2c3 5 7 8 7 13a7 7 0 0 1-14 0c0-5 4-8 7-13z',
      description: 'Loses 1/8 of its HP each turn.',
    },
    {
      id: 'tox',
      name: 'Badly poisoned',
      color: '#a24bd0',
      path:
        'M12 2a9 9 0 0 0-6 15.6V22h3v-3h1.5v3h3v-3H15v3h3v-4.4A9 9 0 0 0 12 2z' +
        'M8.5 9a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM15.5 9a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
      description:
        'Loses 1/16 of its HP the first turn, then 1/16 more each turn: 2/16, 3/16…\nStarts again at 1/16 when it switches out.',
    },
    {
      id: 'slp',
      name: 'Asleep',
      color: '#a9b0c4',
      path: 'M3 4h10v2.5L7 14h6v3H3v-2.5L9 7H3zM15 12h6v2l-3.3 4H21v2.5h-6v-2l3.3-4H15z',
      description: 'Cannot move for a few turns, but with Snore or Sleep Talk.',
    },
    {
      id: 'frz',
      name: frostbite ? 'Frostbite' : 'Frozen',
      color: '#7fd4ee',
      path: 'M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17M9 3.5l3 3 3-3M9 20.5l3-3 3 3',
      line: true,
      description: frostbite
        ? 'Its special moves do half the damage.\nLoses 1/16 of its HP each turn. It can still move.'
        : 'Cannot move until it thaws: one chance in five each turn.\nA Fire move that hits it thaws it at once.',
    },
    {
      id: 'bld',
      name: 'Bleeding',
      color: '#e5484d',
      path: 'M8 2c2.500 4 5 6.500 5 10a5 5 0 0 1-10 0c0-3.500 2.500-6 5-10zM17 11c1.500 2.600 3.500 4 3.500 6.500a3.500 3.500 0 0 1-7 0c0-2.500 2-3.900 3.500-6.500z',
      description: 'Its stat boosts no longer count.\nLoses 1/16 of its HP each turn.',
    },
  ];
  return statuses.filter(({ id }) => id !== 'bld' || game === 'elite-redux');
}
