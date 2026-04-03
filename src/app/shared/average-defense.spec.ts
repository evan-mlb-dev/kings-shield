import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { averageDefense, speciesAtLevel } from './average-defense';

describe('averageDefense', () => {
  let db: PokemonDb;
  beforeEach(() => (db = TestBed.inject(PokemonDb)));
  afterEach(() => db.useGame('radical-red'));

  const at = (level: number) => new Set(speciesAtLevel(level, db).map((s) => s.name));

  it('takes the stage each line has reached at that level', () => {
    const [low, mid, high] = [at(10), at(20), at(50)];
    expect(['Bulbasaur', 'Ivysaur', 'Venusaur'].map((n) => low.has(n))).toEqual([
      true,
      false,
      false,
    ]);
    expect(['Bulbasaur', 'Ivysaur', 'Venusaur'].map((n) => mid.has(n))).toEqual([
      false,
      true,
      false,
    ]);
    expect(['Bulbasaur', 'Ivysaur', 'Venusaur'].map((n) => high.has(n))).toEqual([
      false,
      false,
      true,
    ]);
  });

  it('leaves out Mega Evolutions and box legendaries', async () => {
    await db.useGame('elite-redux');
    const names = at(100);
    expect([...names].filter((n) => n.endsWith(' Mega'))).toEqual([]);
    expect(names.has('Mewtwo')).toBe(false);
  });

  it('grows with the level in every game', async () => {
    for (const game of ['radical-red', 'unbound', 'elite-redux', 'renegade-platinum'] as const) {
      await db.useGame(game);
      const values = [10, 16, 30, 50, 100].map((l) => averageDefense(l, db));
      expect([...values].sort((a, b) => a - b)).toEqual(values);
      expect(values[3]).toBeGreaterThan(80);
      expect(values[3]).toBeLessThan(115);
    }
  });
});
