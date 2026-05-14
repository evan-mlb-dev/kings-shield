import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { Pokemon } from '../services/pokemon.models';
import type { ParsedPokemon } from '../services/save-file-parser';
import { bestItems, MAX_BEST_ITEMS } from './best-items';
import { buildsOf } from './builds';
import { dexEntries } from './dex';

describe('Best items', () => {
  let db: PokemonDb;
  beforeEach(() => {
    db = TestBed.inject(PokemonDb);
  });
  afterEach(() => db.useGame('radical-red'));

  const monOf = (speciesId: number, abilitySlot = 0) =>
    Pokemon.fromParsed(
      {
        speciesId,
        abilitySlot,
        moves: [],
        ivs: {},
        evs: {},
        level: 100,
        experience: 0,
        personality: 0,
        location: 'box',
        slot: 1,
      } as unknown as ParsedPokemon,
      db,
    );
  const names = (id: number, slot = 0) => bestItems(monOf(id, slot), db).map((b) => b.item.name);

  it('follow the species, its ability and its Megas', () => {
    expect(names(25)[0]).toBe('Light Ball');
    expect(names(1)[0]).toBe('Eviolite');
    expect(names(6).slice(0, 2)).toEqual(['Charzardite X', 'Charzardite Y']);
    expect(names(184, 1)[0]).toBe('Choice Band'); // Azumarill, Huge Power
    expect(names(307, 1)[0]).toBe('Toxic Orb'); // Breloom, Poison Heal
    expect(names(227)).not.toContain('Life Orb'); // Skarmory
    expect(names(303)).not.toContain('Life Orb'); // Shedinja
  });

  it('go on with what the bag has', () => {
    const idOf = (name: string) => [...db.items.values()].find((i) => i.name === name)!.id;
    const bag = new Set([idOf('Sitrus Berry'), idOf('Lum Berry'), idOf('Potion')]);
    const found = bestItems(monOf(248), db, false, bag).map((b) => b.item.name);
    expect(found.slice(0, 3)).toEqual(names(248));
    expect(found.slice(3)).toEqual(['Sitrus Berry', 'Lum Berry']);
  });

  it('start with those of the recommended builds (Elite Redux)', async () => {
    await db.useGame('elite-redux');
    for (const { id, name } of dexEntries(db)) {
      const [build] = buildsOf(id, db);
      const mon = monOf(id);
      if (!build || mon.activeAbilities.some((a) => a.name === 'Klutz')) continue;
      expect(bestItems(mon, db)[0].item.name, name).toBe(build.item.name);
    }
  });

  for (const game of ['radical-red', 'unbound', 'elite-redux', 'renegade-platinum'] as const) {
    it(`are found for every Pokémon (${game})`, async () => {
      await db.useGame(game);
      const few: string[] = [];
      for (const { id, name } of dexEntries(db)) {
        const mon = monOf(id);
        if (mon.activeAbilities.some((a) => a.name === 'Klutz')) continue;
        const items = bestItems(mon, db).map((b) => b.item.id);
        const count = new Set(items).size;
        if (count < 2 || count > MAX_BEST_ITEMS || count !== items.length) few.push(name);
      }
      expect(few).toEqual([]);
    });
  }
});
