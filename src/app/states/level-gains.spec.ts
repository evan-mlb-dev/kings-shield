import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import type { ParsedPokemon, ParsedSave } from '../services/save-file-parser';
import { GameStateService, pokemonKey } from './game-state';
import { LevelGains } from './level-gains';

describe('LevelGains', () => {
  const load = (level: number) => {
    const mon = {
      ...{ location: 'party', slot: 1, personality: 7, trainerId: 1, secretId: 2, level },
      ...{ speciesId: 1, experience: 0, nickname: '', moves: [], ivs: {}, evs: {} },
    } as unknown as ParsedPokemon;
    const save = { game: 'radical-red', team: [mon], pc: [] } as unknown as ParsedSave;
    TestBed.inject(LevelGains);
    TestBed.inject(GameStateService).setPkmnData(save);
    TestBed.tick();
    return TestBed.inject(LevelGains).before(pokemonKey(mon));
  };

  it('remembers the level before the last gain, from a save to the next and over the visits', async () => {
    localStorage.clear();
    await TestBed.inject(PokemonDb).useGame('radical-red');
    expect(load(20)).toBe(20);
    expect(load(24)).toBe(20);
    // The same save again, on another visit
    TestBed.resetTestingModule();
    await TestBed.inject(PokemonDb).useGame('radical-red');
    expect(load(24)).toBe(20);
    expect(load(26)).toBe(24);
    // An older save
    expect(load(20)).toBe(20);
  });
});
