/** What an ability is about: each one has a single archetype, its main use */
export interface Archetype {
  label: string;
  hint: string;
  /** Background of the icon */
  color: string;
  /** Lines of the icon, in a 24 × 24 box */
  path: string;
}

export const ARCHETYPES = {
  // Weather and field
  rain: {
    label: 'Rain',
    hint: 'sets the rain or uses it',
    color: '#2f6fc4',
    path: 'M7 13a4 4 0 0 1 .5-8A5 5 0 0 1 17 6.5a3.3 3.3 0 0 1 0 6.5zM8 17l-1 3M12.5 17l-1 3M17 17l-1 3',
  },
  sun: {
    label: 'Sun',
    hint: 'sets the sun or uses it',
    color: '#d9791a',
    path: 'M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4',
  },
  sand: {
    label: 'Sand',
    hint: 'sets the sandstorm or uses it',
    color: '#a5803a',
    path: 'M2.5 20c4.5-8 7.5-8 10.5-3 2.5-3.5 5-3.5 8.5 3zM4 9h9M9 4.5h10M17 9h3',
  },
  hail: {
    label: 'Hail',
    hint: 'sets the hail or uses it',
    color: '#3a9ab8',
    path: 'M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4L12 6.5 14.5 4M9.5 20l2.5-2.5 2.5 2.5',
  },
  fog: {
    label: 'Fog',
    hint: 'sets the fog or uses it',
    color: '#6f7488',
    path: 'M3 6h12M8 10h13M3 14h14M9 18h11',
  },
  terrain: {
    label: 'Terrain & Rooms',
    hint: 'sets, uses or clears terrains, rooms and gravity',
    color: '#3f8a3a',
    path: 'M12 4l9 5-9 5-9-5zM3 14.5l9 5 9-5',
  },

  // Families of moves
  punch: {
    label: 'Punch & Kick',
    hint: 'boosts punching and kicking moves',
    color: '#b5482a',
    path: 'M6 12V8.5a1.7 1.7 0 0 1 3.4 0V7a1.7 1.7 0 0 1 3.4 0v.5a1.7 1.7 0 0 1 3.4 0V9a1.6 1.6 0 0 1 3 1v4c0 4-2.5 6.5-6.5 6.5S6 18 6 14v-2h5a1.8 1.8 0 0 1 0 3.6H9.5',
  },
  bite: {
    label: 'Bite',
    hint: 'boosts biting moves',
    color: '#8c3b4a',
    path: 'M4 4.5l2.7 5.5 2.6-5.5L12 10l2.7-5.5 2.6 5.5L20 4.5M4 19.5L6.7 14l2.6 5.5L12 14l2.7 5.5 2.6-5.5 2.7 5.5',
  },
  blade: {
    label: 'Blade',
    hint: 'boosts slashing moves',
    color: '#4d7a8c',
    path: 'M20 4l-1 5-9 9-4-4 9-9zM4 12l8 8M8 16l-4 4',
  },
  horn: {
    label: 'Horn & Hammer',
    hint: 'boosts horn, drill and hammer moves',
    color: '#8a6a3c',
    path: 'M20.5 3.5L3.5 13l7.5 7.5zM9 10l5 5M13.5 7.5l3 3',
  },
  cannon: {
    label: 'Cannon & Arrow',
    hint: 'boosts pulse, beam, arrow and throwing moves',
    color: '#3560a8',
    path: 'M3 8h6l3.5 2v4L9 16H3zM16 12h5.5M16 8l4-2.5M16 16l4 2.5',
  },
  sound: {
    label: 'Sound & Dance',
    hint: 'boosts sound and dance moves',
    color: '#8a46b0',
    path: 'M9 18V6l11-2v12M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M20 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  },
  wind: {
    label: 'Wind & Light',
    hint: 'boosts wind, wing and light moves, or sets Tailwind',
    color: '#5486c9',
    path: 'M3 9h11a3 3 0 1 0-3-3M3 13.5h15a3 3 0 1 1-3 3M3 18h7',
  },
  contact: {
    label: 'Contact',
    hint: 'boosts contact or physical moves',
    color: '#a34a2c',
    path: 'M8 4c0 6-1.5 11-4 16M14 4c0 6-1.5 11-4 16M20 4c0 6-1.5 11-4 16',
  },
  multihit: {
    label: 'Multi-Hit',
    hint: 'makes moves hit several times',
    color: '#a83a6e',
    path: 'M4 4h9v9H4zM11 17v3h9v-9h-3',
  },

  // Offense
  type: {
    label: 'Type Mastery',
    hint: 'boosts or changes the moves of a type',
    color: '#7b5fe0',
    path: 'M12 3l2.7 5.7 6.3.8-4.6 4.3 1.2 6.2-5.6-3-5.6 3 1.2-6.2L3 9.5l6.3-.8z',
  },
  typechange: {
    label: 'Type Change',
    hint: 'adds or changes the type of a Pokémon',
    color: '#2a8c86',
    path: 'M4 10a8 8 0 0 1 14-3l2 2M20 4v5h-5M20 14a8 8 0 0 1-14 3l-2-2M4 20v-5h5',
  },
  power: {
    label: 'Power',
    hint: 'changes how hard its moves hit',
    color: '#c0392f',
    path: 'M3.5 9.5v5M7 6v12M17 6v12M20.5 9.5v5M7 12h10',
  },
  crit: {
    label: 'Crit & Accuracy',
    hint: 'more critical hits or fewer misses',
    color: '#b8862b',
    path: 'M5 12a7 7 0 1 0 14 0 7 7 0 1 0-14 0M12 2.5v6M12 15.5v6M2.5 12h6M15.5 12h6',
  },
  recoil: {
    label: 'Recoil',
    hint: 'works with moves that cost HP',
    color: '#a85a32',
    path: 'M9 4L4 9l5 5M4 9h10a5.5 5.5 0 0 1 0 11h-4',
  },
  followup: {
    label: 'Bonus Attack',
    hint: 'attacks on entry or after another move, for free',
    color: '#d0562b',
    path: 'M12 2.5l2.3 5L19.5 5l-2 5.5 4.5 3-5.5 1L16 20.5 12 16.5 8 20.5l-.5-6-5.5-1 4.5-3-2-5.5 5.2 2.5z',
  },

  // Tempo
  speed: {
    label: 'Speed & Priority',
    hint: 'raises its Speed or lets it move first',
    color: '#12808f',
    path: 'M5 5l7 7-7 7M13 5l7 7-7 7',
  },
  setup: {
    label: 'Setup',
    hint: 'raises its stats, or works with stat changes',
    color: '#2f8f5b',
    path: 'M12 20V5M6 11l6-6 6 6',
  },
  snowball: {
    label: 'Snowball',
    hint: 'gets stronger with each KO',
    color: '#1f9a72',
    path: 'M5 20v-4M10 20v-8M15 20V8M20 20V4',
  },

  // Defense
  bulk: {
    label: 'Bulk',
    hint: 'takes less damage',
    color: '#4668a0',
    path: 'M12 3l8 3v6c0 5-3.5 7.5-8 9-4.5-1.5-8-4-8-9V6z',
  },
  immunity: {
    label: 'Immunity',
    hint: 'ignores or absorbs some moves or effects',
    color: '#5b6cb8',
    path: 'M3.5 12a8.5 8.5 0 1 0 17 0 8.5 8.5 0 1 0-17 0M6 6l12 12',
  },
  sustain: {
    label: 'Sustain',
    hint: 'heals HP or status',
    color: '#c24a78',
    path: 'M12 20C6.5 16 3.5 13 3.5 9a4.3 4.3 0 0 1 8.5-1.5A4.3 4.3 0 0 1 20.5 9c0 4-3 7-8.5 11z',
  },
  counter: {
    label: 'Counter',
    hint: 'answers when it is hit',
    color: '#85632f',
    path: 'M20 3.5v17M4 5l12 7-9 6.5M6.5 13.5l.5 5 5 .3',
  },

  // Status
  burn: {
    label: 'Burn',
    hint: 'burns, or is stronger with a burn',
    color: '#cf4a1d',
    path: 'M12 3c1 4 5.5 6 5.5 11a5.5 5.5 0 0 1-11 0c0-2.5 1.5-4 2.5-5.5 0 2 1 3 2 3C12.5 9 11.5 6 12 3z',
  },
  poison: {
    label: 'Poison',
    hint: 'poisons, or is stronger with poison',
    color: '#8b3fae',
    path: 'M8.5 3h7M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3M7.5 14.5h9',
  },
  paralysis: {
    label: 'Paralysis',
    hint: 'paralyzes',
    color: '#b3910f',
    path: 'M13.5 2.5L5 14h6l-1 7.5L19 10h-6.5z',
  },
  frostbite: {
    label: 'Frostbite',
    hint: 'causes frostbite',
    color: '#3487c2',
    path: 'M9.5 13.5V5.5a2.5 2.5 0 0 1 5 0v8a4.5 4.5 0 1 1-5 0zM12 9v8',
  },
  bleed: {
    label: 'Bleed',
    hint: 'makes foes bleed, or is stronger when they do',
    color: '#a32035',
    path: 'M12 3c-3 4.5-6 7.2-6 11a6 6 0 0 0 12 0c0-3.8-3-6.5-6-11z',
  },
  sleep: {
    label: 'Sleep',
    hint: 'puts to sleep, or works with sleep',
    color: '#5a5f9c',
    path: 'M4 5h8l-8 9h8M14.5 12.5H21L14.5 20H21',
  },
  mind: {
    label: 'Confusion, Charm & Fear',
    hint: 'confuses, infatuates or scares',
    color: '#c04f9c',
    path: 'M12 12.5a2 2 0 0 1 2 2c0 2-1.5 3-3.5 3A5 5 0 0 1 5.5 12 6.8 6.8 0 0 1 12.5 5 7.5 7.5 0 0 1 20 12.5c0 3-1 5.5-3 7.5',
  },

  // Disruption
  chip: {
    label: 'Passive Damage',
    hint: 'foes lose HP turn after turn',
    color: '#6d4a7d',
    path: 'M6 3h12M6 21h12M7.5 3c0 5 4.5 6 4.5 9s-4.5 4-4.5 9M16.5 3c0 5-4.5 6-4.5 9s4.5 4 4.5 9',
  },
  debuff: {
    label: 'Debuff',
    hint: 'lowers the stats of foes',
    color: '#b03a6b',
    path: 'M12 4v15M6 13l6 6 6-6',
  },
  breaker: {
    label: 'Breaker',
    hint: 'ignores or stops abilities, boosts and moves of foes',
    color: '#7a4a4a',
    path: 'M11 3.5L4 6v6c0 5 3.5 7.5 8 9l-1.5-6 3.5-3-3.5-3zM15.5 4.5L20 6v6c0 3.5-1.8 5.8-4.5 7.5',
  },
  trap: {
    label: 'Trap',
    hint: 'keeps foes in, or forces them out',
    color: '#59606e',
    path: 'M5.5 11h13v9.5h-13zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11',
  },
  hazard: {
    label: 'Hazards',
    hint: 'sets or clears entry hazards',
    color: '#8a5a2b',
    path: 'M2 19.5l4.5-9 4.5 9M8.5 14L12 4.5l3.5 9.5M13 19.5l4.5-9 4.5 9',
  },

  // Support and the rest
  ally: {
    label: 'Ally Support',
    hint: 'helps its ally or the team',
    color: '#3c8f7c',
    path: 'M5.5 8a3 3 0 1 0 6 0 3 3 0 1 0-6 0M2.5 20c0-4 2.5-6 6-6s6 2 6 6M15 5a3 3 0 0 1 0 6M17.5 14.5c2.5.7 4 2.5 4 5.5',
  },
  item: {
    label: 'Items & Berries',
    hint: 'works with the items of both sides',
    color: '#9a6b1f',
    path: 'M5.5 8h13L20 20.5H4zM8.5 11V7a3.5 3.5 0 0 1 7 0v4',
  },
  form: {
    label: 'Form Change',
    hint: 'turns into something else, or leaves the field',
    color: '#9152c7',
    path: 'M12 7v13M12 11C9.5 3.5 3 4 3.5 8.5c.3 3 4 4 8.5 3.5M12 11c2.5-7.5 9-7 8.5-2.5-.3 3-4 4-8.5 3.5M12 13c-4-.3-7 2-6 4.5s5 1.5 6-2.5M12 13c4-.3 7 2 6 4.5s-5 1.5-6-2.5',
  },
  last: {
    label: 'Last Gasp',
    hint: 'acts when it faints',
    color: '#4a4a55',
    path: 'M6 20.5V10a6 6 0 0 1 12 0v10.5M3.5 20.5h17M12 8v7M9.5 10.5h5',
  },
} as const satisfies Record<string, Archetype>;

export type ArchetypeId = keyof typeof ARCHETYPES;

/** Ability name -> its archetype, from the list of names of each archetype */
export function archetypesByAbility(
  names: Partial<Record<ArchetypeId, readonly string[]>>,
): Map<string, ArchetypeId> {
  return new Map(
    (Object.keys(names) as ArchetypeId[]).flatMap((id) =>
      (names[id] ?? []).map((name) => [name, id] as const),
    ),
  );
}
