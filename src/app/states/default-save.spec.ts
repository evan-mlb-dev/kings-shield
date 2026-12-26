import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { SaveFileParser } from '../services/save-file-parser';
import { loadDefaultSave } from './default-save';
import { GameStateService } from './game-state';
import { SaveBytesState } from './save-bytes';

describe('Demo save', () => {
  const file = (name: string) =>
    new Uint8Array(readFileSync(resolve(process.cwd(), 'public', name)));
  const visit = async (name: string | null, edited = false, online = true) => {
    localStorage.clear();
    const state = TestBed.inject(GameStateService);
    if (name) {
      const bytes = file('DEMO-REDUX.sav');
      state.setSaveName(name);
      state.setPkmnData(new SaveFileParser().parseSaveFile(bytes.slice().buffer)!);
      TestBed.inject(SaveBytesState).set(bytes, edited);
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        online ? new Response(file(decodeURIComponent(url))) : new Response(null, { status: 503 }),
      ),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await TestBed.runInInjectionContext(loadDefaultSave);
    return [state.saveName(), state.pkmnData()?.game];
  };
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    TestBed.inject(PokemonDb).useGame('radical-red');
    localStorage.clear();
  });

  it('is loaded on a first visit', async () => {
    expect(await visit(null)).toEqual(['DEMO SAVE R&B.sav', 'run-and-bun']);
  });

  it.each(['DEMO-REDUX.sav', 'TEST-SAVE.sav'])('takes the place of %s', async (old) => {
    expect(await visit(old)).toEqual(['DEMO SAVE R&B.sav', 'run-and-bun']);
  });

  it('is brought up to date, and leaves the team alone when it already is', async () => {
    // Under its name, but with other bytes
    expect(await visit('DEMO SAVE R&B.sav')).toEqual(['DEMO SAVE R&B.sav', 'run-and-bun']);
    const state = TestBed.inject(GameStateService);
    const shiny = state.team().filter((mon) => mon.isShiny);
    expect(shiny.map((mon) => mon.nickname)).toEqual(['Scizor', 'Togekiss', 'Lopunny']);
    state.removeFromTeam(state.team()[0]);
    await TestBed.runInInjectionContext(loadDefaultSave);
    expect(state.team()).toHaveLength(5);
  });

  it('leaves the saves of the player', async () => {
    expect(await visit('mine.sav')).toEqual(['mine.sav', 'elite-redux']);
  });

  it('leaves an old demo they edited', async () => {
    expect(await visit('DEMO-REDUX.sav', true)).toEqual(['DEMO-REDUX.sav', 'elite-redux']);
  });

  it('keeps the old demo when the new one cannot be read', async () => {
    expect(await visit('DEMO-REDUX.sav', false, false)).toEqual(['DEMO-REDUX.sav', 'elite-redux']);
  });
});
