import { TestBed } from '@angular/core/testing';
import names from '../data/elite-redux/ability-archetypes.json';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { ARCHETYPES } from './archetypes';

describe('Ability archetypes', () => {
  let db: PokemonDb;
  beforeEach(() => (db = TestBed.inject(PokemonDb)));
  afterEach(() => db.useGame('radical-red'));

  it('are given to every ability and innate of Elite Redux', async () => {
    await db.useGame('elite-redux');
    const used = new Set(
      [...db.species.values()].flatMap((s) => [...s.abilityIds, ...(s.innateIds ?? [])]),
    );
    const without = [...used].filter((id) => id && !db.abilities.get(id)?.archetype);
    expect(without.map((id) => db.abilities.get(id)?.name ?? id)).toEqual([]);
  });

  it('are one per ability, of an ability that exists', async () => {
    await db.useGame('elite-redux');
    expect(Object.keys(names).sort()).toEqual(Object.keys(ARCHETYPES).sort());
    const all = Object.values(names).flat();
    expect(all.filter((name, i) => all.indexOf(name) !== i)).toEqual([]);
    const known = new Set([...db.abilities.values()].map((a) => a.name));
    expect(all.filter((name) => !known.has(name))).toEqual([]);
  });

  it('do not show in the other games', async () => {
    await db.useGame('radical-red');
    expect([...db.abilities.values()].some((a) => a.archetype)).toBe(false);
  });
});
