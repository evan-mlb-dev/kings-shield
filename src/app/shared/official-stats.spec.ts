import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import type { GameId, Stats } from '../services/save-file-parser';
import { statChanges } from './official-stats';

const NONE: Stats = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };

describe('statChanges', () => {
  let db: PokemonDb;
  beforeEach(() => (db = TestBed.inject(PokemonDb)));
  afterEach(() => db.useGame('radical-red'));

  /** The change of the nth species with this name */
  const changesIn = async (game: GameId) => {
    await db.useGame(game);
    const changes = statChanges(db.species, game);
    return (name: string, nth = 0) => {
      const ids = [...db.species].filter(([, s]) => s.name === name).map(([id]) => id);
      return changes.get(ids.sort((a, b) => a - b)[nth]);
    };
  };

  it('compares with the generation of the base game', async () => {
    const platinum = await changesIn('renegade-platinum');
    expect(platinum('Swellow')).toEqual({ ...NONE, spa: 25 });
    // The later games have this one too, Platinum does not
    expect(platinum('Beedrill')).toEqual({ ...NONE, atk: 10 });
    expect(platinum('Rotom', 1)).toBeUndefined();
    const kaizo = await changesIn('emerald-kaizo');
    expect(kaizo('Tangela')).toEqual({ ...NONE, spd: 60 });
    expect(kaizo('Bulbasaur')).toBeUndefined();
  });

  it('leaves out what an official game had: older stats, sizes, forms, shortened names', async () => {
    const unbound = await changesIn('unbound');
    for (const name of ['Cresselia', 'Zacian', 'Aegislash', 'Gourgeist', 'Minior'])
      expect(unbound(name), name).toBeUndefined();
    const runAndBun = await changesIn('run-and-bun');
    expect(runAndBun('Corvknight')).toBeUndefined();
    expect(runAndBun('Charizard', 1)).toBeUndefined();
  });

  it('compares a form with its own, and nothing with the forms of the hack', async () => {
    const radicalRed = await changesIn('radical-red');
    expect(radicalRed('Spinda')).toEqual({ hp: 20, atk: 20, def: 20, spa: 20, spd: 20, spe: 20 });
    expect(radicalRed('Dodrio', 1)).toBeUndefined();
    const redux = await changesIn('elite-redux');
    expect(redux('Gigalith')).toEqual({ ...NONE, atk: -75, spa: 75 });
    expect(redux('Phantowl')).toBeUndefined();
  });
});
