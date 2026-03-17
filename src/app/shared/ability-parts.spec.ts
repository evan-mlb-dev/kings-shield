import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';

describe('abilityParts', () => {
  let db: PokemonDb;
  const parts = (name: string) =>
    [...db.abilities.values()].find((a) => a.name === name)!.parts.map((p) => p.name);

  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('elite-redux');
  });
  afterEach(() => db.useGame('radical-red'));

  it('finds the abilities another one combines', () => {
    expect(parts('Unstable Core')).toEqual(['Power Core', 'Aftermath']);
    expect(parts('Flawless Precision')).toEqual(['Fatal Precision', 'Deadly Precision']);
  });

  it('finds those mixed with other effects', () => {
    expect(parts('Nika')).toEqual(['Iron Fist']);
    expect(parts('Sour Apple')).toEqual(['Corrosion', 'Aroma Veil']);
  });

  it('leaves plain abilities alone', () => {
    expect(parts('Iron Fist')).toEqual([]);
    expect(parts('Power Core')).toEqual([]);
    expect(parts('Violent Rush')).toEqual([]);
  });

  it('puts them in the full description', () => {
    const core = [...db.abilities.values()].find((a) => a.name === 'Unstable Core')!;
    expect(core.fullDescription.split('\n')).toHaveLength(3);
    expect(core.fullDescription).toContain('• Power Core: ');
  });

  it('never lists an ability in itself', () => {
    for (const a of db.abilities.values()) {
      expect(a.parts.map((p) => p.name)).not.toContain(a.name);
      expect(a.parts.length).toBeLessThan(9);
    }
  });
});
