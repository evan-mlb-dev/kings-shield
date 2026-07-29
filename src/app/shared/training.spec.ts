import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { createSaveEditor } from '../services/elite-redux-editor';
import { Pokemon } from '../services/pokemon.models';
import { type ParsedPokemon, SaveFileParser, type Stats } from '../services/save-file-parser';
import { SaveFileWriter } from '../services/save-file-writer';
import { describeSpread, maxEv, trainingOf } from './training';

const path = (name: string) => resolve(process.cwd(), 'test-data', name);
const SAVES = {
  'radical-red': path('radical-red/team-level-34.sav'),
  unbound: path('unbound/team-level-100.sav'),
  'elite-redux': path('elite-redux/team-level-16.sav'),
  'renegade-platinum': path('renegade-platinum/random.sav'),
} as const;

const spread = (hp: number, atk: number, def: number, spa: number, spd: number, spe: number) =>
  ({ hp, atk, def, spa, spd, spe }) as Stats;

describe('EVs and IVs', () => {
  it('keeps EVs within 252 a stat and 510 in total', () => {
    expect(maxEv(spread(0, 0, 0, 0, 0, 0), 'atk')).toBe(252);
    expect(maxEv(spread(252, 0, 0, 0, 0, 252), 'atk')).toBe(6);
    expect(maxEv(spread(0, 255, 0, 0, 0, 0), 'atk')).toBe(255);
    expect(describeSpread(spread(0, 0, 0, 0, 0, 0), spread(0, 252, 0, 0, 4, 0))).toBe(
      '252 Atk / 4 SpD',
    );
  });

  describe.skipIf(!Object.values(SAVES).every((p) => existsSync(p)))('in the saves', () => {
    let db: PokemonDb;
    beforeEach(() => (db = TestBed.inject(PokemonDb)));
    afterEach(() => db.useGame('radical-red'));

    const bytes = (game: keyof typeof SAVES) => new Uint8Array(readFileSync(SAVES[game]));
    const parse = (data: Uint8Array) => new SaveFileParser().parseSaveFile(data.slice().buffer)!;

    it('finds out whether the run uses them', () => {
      expect(trainingOf(parse(bytes('radical-red')))).toBeNull();
      expect(trainingOf(parse(bytes('elite-redux')))).toBeNull();
      expect(trainingOf(parse(bytes('unbound')))).toEqual({ evs: true, ivs: 'all' });
      expect(trainingOf(parse(bytes('renegade-platinum')))).toEqual({ evs: true, ivs: 'all' });

      const red = parse(bytes('radical-red'));
      red.pc[0].ivs.atk = 12;
      expect(trainingOf(red)).toEqual({ evs: true, ivs: 'all' });
      const redux = parse(bytes('elite-redux'));
      expect(trainingOf({ ...redux, evsDisabled: false })).toEqual({ evs: true, ivs: 'speed' });
    });

    /** What an edit leaves as it was: everything but the spread and the stats it gives */
    const rest = ({ ivs, evs, stats, currentHp, hiddenPower, ...kept }: ParsedPokemon) => kept;

    it.each(Object.keys(SAVES) as (keyof typeof SAVES)[])(
      'writes them in the team and the PC of %s, and nothing else',
      async (game) => {
        await db.useGame(game);
        const opened = SaveFileWriter.open(bytes(game));
        if (!opened.ok) throw new Error(opened.reason);
        const editor = createSaveEditor(opened.editor, db);
        const before = parse(bytes(game));
        const redux = game === 'elite-redux';
        const ivs = redux ? spread(31, 31, 31, 31, 31, 0) : spread(1, 2, 3, 4, 5, 6);
        const evs = spread(8, 252, 16, 20, 24, 100);
        editor.setSpread(before.team[0], ivs, evs);
        editor.setSpread(before.pc[0], ivs, evs);

        const after = parse(opened.editor.toBytes());
        for (const [was, is] of [
          [before.team[0], after.team[0]],
          [before.pc[0], after.pc[0]],
        ]) {
          expect(is.ivs).toEqual(ivs);
          expect(is.evs).toEqual(evs);
          expect(rest(is)).toEqual(rest(was));
        }
        expect(after.team.slice(1)).toEqual(before.team.slice(1));
        expect(after.pc.slice(1)).toEqual(before.pc.slice(1));
        // Turned off in this run of Elite Redux: kept, but not counted
        const counted = before.evsDisabled ? spread(0, 0, 0, 0, 0, 0) : evs;
        const stats = Pokemon.fromParsed({ ...after.team[0], evs: counted }, db).stats!;
        expect(after.team[0].stats!.maxHp).toBe(stats.hp);
        expect(after.team[0].stats!.atk).toBe(stats.atk);
        expect(after.team[0].stats!.spe).toBe(stats.spe);

        expect(() => editor.setSpread(after.team[0], ivs, spread(252, 252, 252, 0, 0, 0))).toThrow(
          '510',
        );
        expect(() => editor.setSpread(after.team[0], { ...ivs, hp: 32 }, evs)).toThrow('31');
        if (redux) {
          expect(() => editor.setSpread(after.team[0], { ...ivs, atk: 5 }, evs)).toThrow('Speed');
        }
      },
    );
  });
});
