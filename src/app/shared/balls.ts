// Ball a Pokémon was caught in. CFRU (Radical Red, Unbound) keeps it in its own byte, numbered as
// below (enum BallTypes, include/new/catching.h); the vanilla origins bits stay at 0.
export const BALLS: readonly string[] = [
  'Master Ball',
  'Ultra Ball',
  'Great Ball',
  'Poké Ball',
  'Safari Ball',
  'Net Ball',
  'Dive Ball',
  'Nest Ball',
  'Repeat Ball',
  'Timer Ball',
  'Luxury Ball',
  'Premier Ball',
  'Dusk Ball',
  'Heal Ball',
  'Quick Ball',
  'Cherish Ball',
  'Park Ball',
  'Fast Ball',
  'Level Ball',
  'Lure Ball',
  'Heavy Ball',
  'Love Ball',
  'Friend Ball',
  'Moon Ball',
  'Sport Ball',
  'Beast Ball',
  'Dream Ball',
];

/** Balls an Emerald Pokémon can be in: the list up to the Premier Ball */
export const EMERALD_BALL_COUNT = 12;

/** Balls a Platinum Pokémon can be in: the list up to the Cherish Ball */
export const PLATINUM_BALL_COUNT = 16;

/** The balls of Emerald Imperium, numbered from 1 in the order of its items */
const IMPERIUM_BALLS = [
  ...['Poké', 'Great', 'Ultra', 'Master', 'Premier', 'Heal', 'Net', 'Nest', 'Dive', 'Dusk'],
  ...['Timer', 'Quick', 'Repeat', 'Luxury', 'Level', 'Lure', 'Moon', 'Friend', 'Love', 'Fast'],
  ...['Heavy', 'Dream', 'Safari', 'Sport', 'Park', 'Beast', 'Cherish'],
].map((name) => BALLS.indexOf(`${name} Ball`));

export const imperiumBall = (id: number): number | undefined => IMPERIUM_BALLS[id - 1];
export const imperiumBallId = (ball: number): number => IMPERIUM_BALLS.indexOf(ball) + 1;

export function ballName(ball: number): string {
  return BALLS[ball] ?? `Ball #${ball}`;
}
