import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { encountersOf, inStoryOrder, speciesIn } from './encounters';

describe('Encounters', () => {
  let db: PokemonDb;
  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('elite-redux');
  });
  afterEach(() => db.useGame('radical-red'));

  it('list known species, in places with distinct names', () => {
    expect(db.encounters.length).toBeGreaterThan(150);
    const names = db.encounters.map((p) => p.map);
    expect(new Set(names).size).toBe(names.length);
    for (const place of db.encounters) {
      expect(speciesIn(place).size, place.map).toBeGreaterThan(0);
      for (const id of speciesIn(place)) expect(db.species.has(id), place.map).toBe(true);
    }
  });

  it('give the chances of each way', () => {
    const route = db.encounters.find((p) => p.map === 'Route 101')!;
    const total = route.tables.land!.reduce((sum, slot) => sum + slot[3], 0);
    expect(total).toBe(100);
  });

  it('find where a Pokémon is met', () => {
    const found = encountersOf(new Set([25]), db.encounters);
    expect(found).toContainEqual({
      map: 'Petalburg Woods',
      how: 'Honey',
      levels: 'Lv 2-3',
      chance: 60,
    });
  });

  it('has the legendaries of Emerald Kaizo: given, traded or fought once', async () => {
    await db.useGame('emerald-kaizo');
    const ways = (name: string) => {
      const [id] = [...db.species].find(([, s]) => s.name === name)!;
      return encountersOf(new Set([id]), db.encounters).map(({ map, how }) => `${map}: ${how}`);
    };
    expect(ways('Jirachi')).toEqual(['Mossdeep City: Gift']);
    expect(ways('Mewtwo')).toEqual(['Desert Underpass: Static']);
    expect(ways('Moltres')).toEqual(['Rustboro City: Trade for Shedinja']);
    // Each family can be had
    const met = new Set(db.encounters.flatMap((place) => [...speciesIn(place)]));
    const names = ['Articuno', 'Zapdos', 'Mew', 'Raikou', 'Entei', 'Suicune', 'Lugia', 'Ho-Oh'];
    names.push('Celebi', 'Kyogre', 'Groudon', 'Rayquaza', 'Latias', 'Latios', 'Deoxys');
    for (const [id, s] of db.species) if (names.includes(s.name)) expect(met).toContain(id);
  });

  it('puts back together the slots of Emerald Imperium', async () => {
    await db.useGame('emerald-imperium');
    const road = db.encounters.find((place) => place.map === 'Route 101')!;
    expect(road.slots!.land).toHaveLength(12);
    const land = road.tables.land!;
    expect(new Set(land.map(([, , id]) => id)).size).toBe(land.length);
    expect(land.reduce((sum, [, , , chance]) => sum + chance, 0)).toBe(100);
  });

  it('knows the wild Pokémon of the other games, read from their ROMs', async () => {
    const at = (map: string) => db.encounters.find((p) => p.map === map)!;
    const names = (slots: readonly (readonly number[])[] = []) =>
      slots.map(([, , id]) => db.species.get(id)?.name);
    for (const [game, map, method, species] of [
      ['radical-red', 'Route 1', 'night', 'Hoothoot'],
      ['unbound', 'Route 2', 'night', 'Hoothoot'],
      ['renegade-platinum', 'Route 201', 'night', 'Hoothoot'],
    ] as const) {
      await db.useGame(game);
      expect(db.encounters.length).toBeGreaterThan(100);
      const names_ = db.encounters.map((p) => p.map);
      expect(new Set(names_).size).toBe(names_.length);
      const place = at(map);
      expect(place.tables[method]?.length).toBeGreaterThan(0);
      if (species) expect(names(place.tables[method])).toContain(species);
      const unknown = new Set<number>();
      for (const p of db.encounters) {
        for (const slots of Object.values(p.tables)) {
          expect(slots.every(([min, max]) => min <= max)).toBe(true);
          for (const [, , id] of slots) if (!db.species.has(id)) unknown.add(id);
          expect(slots.reduce((sum, s) => sum + s[3], 0)).toBe(100);
        }
      }
      // Radical Red: the Marowak of the Pokémon Tower is not in its public data
      expect(unknown.size).toBeLessThanOrEqual(1);
    }
    // Walking at night only where it differs
    expect(names(at('Route 201').tables.day)).toContain('Pidgey');
  });
});

describe('Story order', () => {
  it('follows a run, the places not listed last', () => {
    const maps = [
      'Victory Road 1F',
      'Tree StageBerries',
      'Route 104',
      'Route 111 Desert',
      'Route 101',
      'Route 111',
    ];
    expect(inStoryOrder(maps.map((map) => ({ map }))).map((p) => p.map)).toEqual([
      'Route 101',
      'Route 104',
      'Route 111',
      'Route 111 Desert',
      'Victory Road 1F',
      'Tree StageBerries',
    ]);
  });
});
