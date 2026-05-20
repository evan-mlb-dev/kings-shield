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

  it('are empty for the other games', async () => {
    await db.useGame('radical-red');
    expect(db.encounters).toEqual([]);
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
