import type { GameId } from '../services/save-file-parser';

// Where Pokémon are found, map by map. Elite Redux: from ForwardFeed's dex; the others: from the ROM

/** Ways to meet wild Pokémon, in the order they are shown */
export const ENCOUNTER_METHODS = [
  ['land', 'Walking'],
  ['day', 'Walking (day)'],
  ['night', 'Walking (night)'],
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
  /** Location ID of the Pokémon met there; unset for Elite Redux (see inArea) */
  area?: number;
  tables: Partial<Record<EncounterMethod, readonly EncounterSlot[]>>;
  /** Emerald Imperium: the map, and its slots one by one, for its randomizer */
  id?: string;
  slots?: Place['tables'];
  /**
   * [species ID, 1: a battle (static Pokémon), 0: given (gift, starter, prize), what to call it
   * when it is neither: "Trade for Shedinja"]
   */
  gifts?: readonly (readonly [id: number, battle: number, label?: string])[];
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

export const giftLabel = (battle: number, label?: string) => label ?? (battle ? 'Static' : 'Gift');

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
    for (const [id, battle, label] of place.gifts ?? []) {
      // Listed twice in some places
      const key = `${id}:${battle}`;
      if (given.has(key)) continue;
      given.add(key);
      if (speciesIds.has(id))
        found.push({ map: place.map, how: giftLabel(battle, label), levels: '', chance: null });
    }
  }
  return found;
}

const words = (name: string) =>
  name
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, '')
    .split(' ');

/**
 * Whether Pokémon met in this place say they come from this location. Elite Redux only gives names:
 * "Granite Cave B1F" is in "Granite Cave".
 */
export function inArea(place: Place, locationId: number, locationName: string): boolean {
  if (place.area !== undefined) return place.area === locationId;
  const name = words(place.map);
  return words(locationName).every((word, i) => word === name[i]);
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

/** Radical Red follows FireRed */
const KANTO_ORDER = [
  'Pallet Town',
  'Route 1',
  'Viridian City',
  'Route 22',
  'Route 2',
  'Viridian Forest',
  'Pewter City',
  'Route 3',
  'Mt. Moon',
  'Route 4',
  'Cerulean City',
  'Route 24',
  'Route 25',
  'Route 5',
  'Route 6',
  'Vermilion City',
  'S.S. Anne',
  'Route 11',
  "Diglett's Cave",
  'Route 9',
  'Route 10',
  'Rock Tunnel',
  'Power Plant',
  'Lavender Town',
  'Route 8',
  'Route 7',
  'Celadon City',
  'Pokémon Tower',
  'Route 12',
  'Route 13',
  'Route 14',
  'Route 15',
  'Route 16',
  'Route 17',
  'Route 18',
  'Fuchsia City',
  'Safari Zone',
  'Route 19',
  'Route 20',
  'Seafoam Islands',
  'Cinnabar Island',
  'Pokémon Mansion',
  'Route 21',
  'One Island',
  'Kindle Road',
  'Treasure Beach',
  'Mt. Ember',
  'Cape Brink',
  'Bond Bridge',
  'Berry Forest',
  'Three Isle Port',
  'Route 23',
  'Victory Road',
  // After the League
  'Cerulean Cave',
  'Four Island',
  'Icefall Cave',
  'Five Island',
  'Resort Gorgeous',
  'Water Labyrinth',
  'Five Isle Meadow',
  'Memorial Pillar',
  'Lost Cave',
  'Outcast Island',
  'Green Path',
  'Water Path',
  'Ruin Valley',
  'Pattern Bush',
  'Altering Cave',
  'Trainer Tower',
  'Canyon Entrance',
  'Sevault Canyon',
  'Tanoby Ruins',
];

/** Renegade Platinum follows Platinum */
const SINNOH_ORDER = [
  'Twinleaf Town',
  'Route 201',
  'Lake Verity',
  'Route 202',
  'Route 203',
  'Oreburgh Gate',
  'Oreburgh Mine',
  'Route 204',
  'Ravaged Path',
  'Valley Windworks',
  'Route 205',
  'Eterna Forest',
  'Old Chateau',
  'Eterna City',
  'Route 211',
  'Route 206',
  'Wayward Cave',
  'Route 207',
  'Mt. Coronet',
  'Route 208',
  'Route 209',
  'Solaceon Ruins',
  'Route 210',
  'Route 215',
  'Route 214',
  'Maniac Tunnel',
  'Ruin Maniac Cave',
  'Valor Lakefront',
  'Route 213',
  'Route 212',
  'Trophy Garden',
  'Great Marsh',
  'Pastoria City',
  'Celestic Town',
  'Fuego Ironworks',
  'Route 218',
  'Canalave City',
  'Iron Island',
  'Lake Valor',
  'Route 216',
  'Route 217',
  'Acuity Lakefront',
  'Lake Acuity',
  'Snowpoint Temple',
  'Route 222',
  'Sunyshore City',
  'Route 223',
  'Pokémon League',
  'Victory Road',
  // After the League
  'Route 219',
  'Route 220',
  'Route 221',
  'Route 224',
  'Route 225',
  'Route 226',
  'Route 227',
  'Stark Mountain',
  'Route 228',
  'Route 229',
  'Route 230',
  'Resort Area',
  'Sendoff Spring',
  'Turnback Cave',
];

/** SoulGold: Johto and the places it adds, then Kanto */
const JOHTO_ORDER = [
  'New Bark Town',
  'Route 29',
  'Cherrygrove City',
  'Route 30',
  'Route 31',
  'Violet City',
  'Sprout Tower',
  'Route 32',
  'Ruins of Alph',
  'Union Cave',
  'Route 33',
  'Azalea Town',
  'Slowpoke Well',
  'Ilex Forest',
  'Route 34',
  'Goldenrod City',
  'Route 35',
  'National Park',
  'Route 36',
  'Route 37',
  'Ecruteak City',
  'Burned Tower',
  'Route 38',
  'Route 39',
  'Olivine City',
  'Lighthouse',
  'Battle Factory',
  'Route 40',
  'Route 41',
  'Cianwood City',
  'Cliff Cave',
  'Route 47',
  'Route 48',
  'Safari Zone Gate',
  'Safari Zone',
  'Route 49',
  'Railway Cave',
  'Vajra Desert West',
  'Snowtop Mountain',
  'South Johto Sea',
  'South Shore',
  'Lost Woods',
  'Route 42',
  'Mt Mortar',
  'Mahogany Town',
  'Route 43',
  'Lake of Rage',
  'Rocket Hideout',
  'Route 44',
  'Ice Path',
  'Blackthorn City',
  "Dragon's Den",
  'Route 45',
  'Route 46',
  'Dark Cave',
  'Whirl Islands',
  'Tin Tower',
  'Embedded Tower',
  'Kitakami Border',
  'Kitakami Village',
  'Kitakami Mountain',
  'Nameless Cave',
  'Southern Passage',
  'Southern Sidepath',
  'Abandoned Lab',
  'Tohjo Pass',
  'Route 27',
  'Tohjo Falls',
  'Route 26',
  'Victory Road',
  'Indigo Plateau',
  'Vermilion City',
  'Saffron City',
  'Route 10',
  'Route 19',
  'Route 25',
  'Seafoam Islands',
  'Route 28',
  'Mt. Silver',
  'Route 50',
  'Vajra Desert East',
  'Vajra Pyramid',
  'Rinto Village',
  'Meteor Island',
  'Faraway Island',
  'Dream Garden',
  'Spear Pillar',
];

/** The order of each game; none: the order of the game's own tables */
export const STORY_ORDERS: Partial<Record<GameId, readonly string[]>> = {
  'radical-red': KANTO_ORDER,
  'elite-redux': STORY_ORDER,
  'renegade-platinum': SINNOH_ORDER,
  'run-and-bun': STORY_ORDER,
  'emerald-kaizo': STORY_ORDER,
  'emerald-imperium': STORY_ORDER,
  'emerald-seaglass': STORY_ORDER,
  'soul-gold': JOHTO_ORDER,
};

function storyRank(map: string, order: readonly string[]): number {
  let rank = order.length;
  let length = 0;
  order.forEach((name, i) => {
    const within = map === name || map.startsWith(`${name} `);
    if (within && name.length > length) [rank, length] = [i, name.length];
  });
  return rank;
}

/** The places in the order a run reaches them, the others after */
export function inStoryOrder<T extends { map: string }>(
  places: readonly T[],
  order: readonly string[] = STORY_ORDER,
): T[] {
  return places
    .map((place, i) => ({ place, rank: storyRank(place.map, order), i }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(({ place }) => place);
}
