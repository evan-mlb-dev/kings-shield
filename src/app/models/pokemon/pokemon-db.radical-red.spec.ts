import { TestBed } from '@angular/core/testing';
import { PokemonDb } from './pokemon-db';

describe('Radical Red species', () => {
  const db = () => TestBed.inject(PokemonDb);
  const find = (name: string) => [...db().species].find(([, s]) => s.name === name)!;

  it('has every experience curve', () => {
    expect([...db().species.values()].filter((s) => !s.growthRate)).toEqual([]);
  });

  it('names an ability as the game does for each species', () => {
    const label = (name: string) => {
      const [id, species] = find(name);
      return species.abilityIds.filter((a) => a).map((a) => db().abilityOf(id, a)!.label);
    };
    expect(label('Rayquaza')).toEqual(['Air Lock']);
    expect(label('Psyduck')).toContain('Cloud Nine');
    expect(label('Golisopod')).toEqual(['Emergency Exit']);
    expect(label('Wimpod')).toContain('Wimp Out');
    // The rules still find it under every name
    const [id, { abilityIds }] = find('Rayquaza');
    const airLock = abilityIds.find((a) => a)!;
    expect(db().abilityOf(id, airLock)!.name).toBe('Cloud Nine / Air Lock');
  });
});
