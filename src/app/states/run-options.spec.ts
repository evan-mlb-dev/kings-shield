import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { SaveFileParser } from '../services/save-file-parser';
import { SEASONS } from '../shared/elite-redux-options';
import { GameStateService } from './game-state';
import { SaveBytesState } from './save-bytes';
import { SaveEditorSession } from './save-editor-session';

describe('Elite Redux, options of the run', () => {
  let db: PokemonDb;
  let session: SaveEditorSession;

  beforeEach(async () => {
    localStorage.clear();
    db = TestBed.inject(PokemonDb);
    const bytes = new Uint8Array(readFileSync(resolve(process.cwd(), 'public/DEMO-REDUX.sav')));
    const parsed = TestBed.inject(SaveFileParser).parseSaveFile(bytes.slice().buffer)!;
    await db.useGame('elite-redux', parsed.edition);
    TestBed.inject(GameStateService).setPkmnData(parsed);
    TestBed.inject(SaveBytesState).set(bytes);
    session = TestBed.inject(SaveEditorSession);
    TestBed.tick();
  });
  afterEach(async () => {
    await db.useGame('radical-red');
    localStorage.clear();
  });

  const without = () => ({ ...session.save()!, run: null, evsDisabled: null });

  it('changes the gender and the season, and nothing else', () => {
    const before = without();
    expect(session.save()!.run).toEqual({ gender: 'Boy', season: 'Autumn', evs: false });
    session.setRun({ gender: 'Girl' });
    expect(session.save()!.run!.gender).toBe('Girl');
    expect(session.hasChanges()).toBe(true);
    for (const season of SEASONS) {
      session.setRun({ season });
      expect(session.save()!.run).toEqual({ gender: 'Girl', season, evs: false });
    }
    expect(without()).toEqual(before);
    session.setRun({ gender: 'Boy', season: 'Autumn' });
    expect(session.hasChanges()).toBe(false);
  });

  it('counts the EVs in the stats of the party, or not', () => {
    const stats = () => session.save()!.team.map((p) => p.stats!);
    const evs = { hp: 252, atk: 252, def: 4, spe: 0, spa: 0, spd: 0 };
    session.apply(session.save()!.team[1], { evs });
    const before = without();
    const [mon] = session.save()!.team;
    const off = stats();
    session.setRun({ evs: true });
    stats().forEach((now, i) => {
      const { evs } = session.save()!.team[i];
      expect(now.maxHp > off[i].maxHp).toBe(evs.hp >= 8);
      expect(now.atk).toBeGreaterThanOrEqual(off[i].atk);
    });
    expect(stats()).not.toEqual(off);
    expect(session.training()).not.toBeNull();
    // A Pokémon put back as it was still follows the option
    const on = stats();
    session.apply(mon, { level: mon.level! + 1 });
    session.revert(session.save()!.team[0]);
    expect(stats()).toEqual(on);
    session.setRun({ evs: false });
    expect(without()).toEqual(before);
  });
});
