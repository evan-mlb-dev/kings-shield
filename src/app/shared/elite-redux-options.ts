export const TRAINER_GENDERS = ['Boy', 'Girl'] as const;
export type TrainerGender = (typeof TRAINER_GENDERS)[number];
/** In the game's order; Automatic follows the date */
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter', 'Automatic'] as const;
export type Season = (typeof SEASONS)[number];

/** Options of an Elite Redux run that can be changed at any time */
export interface RunOptions {
  gender: TrainerGender;
  season: Season;
  evs: boolean;
  /** Random ones: they can then be picked */
  innates: boolean;
}
