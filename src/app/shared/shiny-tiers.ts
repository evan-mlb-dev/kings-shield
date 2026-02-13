export type ShinyTierName = 'rare' | 'legendary';

/** Shininess as Elite Redux stores it (the index); sprites: folder of the tier's own sprites */
export const SHINY_TIERS: readonly { label: string; sprites?: ShinyTierName }[] = [
  { label: 'Normal' },
  { label: 'Shiny' },
  { label: 'Rare shiny', sprites: 'rare' },
  { label: 'Legendary shiny', sprites: 'legendary' },
];
