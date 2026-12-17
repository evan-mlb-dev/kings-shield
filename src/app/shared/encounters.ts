// Where Pokémon are found, map by map (Elite Redux, from ForwardFeed's dex)

/** Ways to meet wild Pokémon, in the order they are shown */
export const ENCOUNTER_METHODS = [
  ['land', 'Walking'],
  ['water', 'Surfing'],
  ['oldRod', 'Old Rod'],
  ['goodRod', 'Good Rod'],
  ['superRod', 'Super Rod'],
  ['rock', 'Rock Smash'],
  ['honey', 'Honey'],
  ['hidden', 'Hidden'],
] as const;
export type EncounterMethod = (typeof ENCOUNTER_METHODS)[number][0];

/** [lowest level, highest level, species ID, chance in %] */
export type EncounterSlot = readonly [number, number, number, number];

export interface Place {
  map: string;
  tables: Partial<Record<EncounterMethod, readonly EncounterSlot[]>>;
  /** [species ID, 1: a battle (static Pokémon), 0: given (gift, starter, prize)] */
  gifts?: readonly (readonly [number, number])[];
}

/** One way to get a species somewhere */
export interface Encounter {
  map: string;
  how: string;
  /** "Lv 5" or "Lv 5-10", empty for a gift */
  levels: string;
  /** Chance in %, null for a gift or a static Pokémon */
  chance: number | null;
}

export function levelsOf(min: number, max: number): string {
  return min === max ? `Lv ${min}` : `Lv ${min}-${max}`;
}

export const giftLabel = (battle: number) => (battle ? 'Static' : 'Gift');

/** Every place where one of these species can be met or obtained */
export function encountersOf(
  speciesIds: ReadonlySet<number>,
  places: readonly Place[],
): Encounter[] {
  const found: Encounter[] = [];
  for (const place of places) {
    for (const [method, how] of ENCOUNTER_METHODS) {
      for (const [min, max, id, chance] of place.tables[method] ?? []) {
        if (speciesIds.has(id))
          found.push({ map: place.map, how, levels: levelsOf(min, max), chance });
      }
    }
    const given = new Set<string>();
    for (const [id, battle] of place.gifts ?? []) {
      // Listed twice in some places
      const key = `${id}:${battle}`;
      if (given.has(key)) continue;
      given.add(key);
      if (speciesIds.has(id))
        found.push({ map: place.map, how: giftLabel(battle), levels: '', chance: null });
    }
  }
  return found;
}

/** Species met in a place, every way included */
export function speciesIn(place: Place): Set<number> {
  return new Set([
    ...Object.values(place.tables).flatMap((slots) => slots.map((s) => s[2])),
    ...(place.gifts ?? []).map(([id]) => id),
  ]);
}

/**
 * Elite Redux follows Emerald: the places in the order a usual run reaches them. A place goes with
 * the longest name here it starts with ("Route 111 Desert" is later than "Route 111"); places not
 * listed come last.
 */
const STORY_ORDER = [
  'Littleroot Town',
  'Route 101',
  'Oldale Town',
  'Route 103',
  'Route 102',
  'Petalburg City',
  'Route 104',
  'Petalburg Woods',
  'Rustboro City',
  'Route 116',
  'Rusturf Tunnel',
  'Dewford Town',
  'Dewford Meadow',
  'Dewford Manor',
  'Granite Cave',
  'Route 106',
  'Route 109',
  'Slateport City',
  'Route 110',
  'Mauville City',
  'Route 117',
  'Verdanturf Town',
  'Verdanturf Meadow',
  'Route 111',
  'Route 112',
  'Fiery Path',
  'Ember Path',
  'Route 113',
  'Ashen Woods',
  'Fallarbor Town',
  'Route 114',
  'Meteor Falls',
  'Route 115',
  'Jagged Pass',
  'Lavaridge Town',
  'Route 111 Desert',
  'Route 111 Winstrate Familys House',
  'Route 111 Tunnel',
  'Route 111 Ruins Exterior',
  'Route 111 Sunhollow Ruins',
  'Mirage Tower',
  'Petalburg City Gym',
  'Route 105',
  'Route 107',
  'Route 108',
  'Abandoned Ship',
  'Route 110 Trick House End',
  'New Mauville',
  'Route 118',
  'Route 119',
  'Route 120',
  'Scorched Slab',
  'Fortree City',
  'Route 121',
  'Safari Zone',
  'Route 122',
  'Mt Pyre Exterior',
  'Mt Pyre',
  'Mt Pyre Summit',
  'Route 123',
  'Lilycove City',
  'Magma Hideout',
  'Aqua Hideout',
  'Route 124',
  'Underwater Route 124',
  'Mossdeep City',
  'Route 125',
  'Shoal Cave',
  'Route 127',
  'Route 128',
  'Seafloor Cavern',
  'Route 126',
  'Underwater Route 126',
  'Sootopolis City',
  'Cave Of Origin Entrance',
  'Cave Of Origin',
  'Route 129',
  'Route 130',
  'Route 131',
  'Pacifidlog Town',
  'Sky Pillar',
  'Route 132',
  'Route 133',
  'Route 134',
  'Seaspray Cave',
  'Sealed Chamber',
  'Ever Grande City',
  'Victory Road',
  'Evergrande City',
  // After the League
  'Battle Frontier',
  'Artisan Cave',
  'Desert Ruins',
  'Island Cave',
  'Ancient Tomb',
  'Desert Underpass',
  'Sandstrewn Ruins',
  'Southern Island',
  'Marine Cave',
  'Terra Cave',
  'Altering Cave',
  'Faraway Island',
  'Birth Island',
  'Navel Rock',
  'Secret Dungeon',
];

function storyRank(map: string): number {
  let rank = STORY_ORDER.length;
  let length = 0;
  STORY_ORDER.forEach((name, i) => {
    const within = map === name || map.startsWith(`${name} `);
    if (within && name.length > length) [rank, length] = [i, name.length];
  });
  return rank;
}

/** The places in the order a run reaches them, the others after */
export function inStoryOrder<T extends { map: string }>(places: readonly T[]): T[] {
  return places
    .map((place, i) => ({ place, rank: storyRank(place.map), i }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(({ place }) => place);
}
