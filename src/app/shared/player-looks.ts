import type { TrainerGender } from './elite-redux-options';

/** A costume of Radical Red's player */
export interface PlayerLook {
  name: string;
  gender: TrainerGender;
  /** Graphics of the walking character; the other moves follow it. 0: the usual character */
  id: number;
  /** Back sprite in battle */
  back: number;
  /** Picture on the trainer card */
  card: number;
}

/** In the order and with the names of the game */
export const PLAYER_LOOKS: readonly PlayerLook[] = [
  { name: 'Default (Red)', gender: 'Boy', id: 0, back: 0, card: 0 },
  { name: 'Gold', gender: 'Boy', id: 0x1eb, back: 0x07, card: 0x12 },
  { name: 'Lucas', gender: 'Boy', id: 0x1e1, back: 0x09, card: 0x0f },
  { name: 'N', gender: 'Boy', id: 0x1e6, back: 0x0a, card: 0x10 },
  { name: 'Alain', gender: 'Boy', id: 0x200, back: 0x0b, card: 0x14 },
  { name: 'Nate', gender: 'Boy', id: 0x205, back: 0x11, card: 0x22 },
  { name: 'Cyrus', gender: 'Boy', id: 0x21e, back: 0x13, card: 0x1f },
  { name: 'Default (Leaf)', gender: 'Girl', id: 0, back: 0, card: 0 },
  { name: 'Lyra', gender: 'Girl', id: 0x20a, back: 0x0d, card: 0x15 },
  { name: 'Serena', gender: 'Girl', id: 0x20f, back: 0x14, card: 0x23 },
  { name: 'Geeta', gender: 'Girl', id: 0x214, back: 0x0e, card: 0x16 },
  { name: 'Cynthia', gender: 'Girl', id: 0x219, back: 0x10, card: 0x1e },
  { name: 'Marnie', gender: 'Girl', id: 0x223, back: 0x0f, card: 0x26 },
  { name: 'Elaine', gender: 'Girl', id: 0x228, back: 0x12, card: 0x20 },
];

export const looksOf = (gender: TrainerGender): PlayerLook[] =>
  PLAYER_LOOKS.filter((look) => look.gender === gender);
