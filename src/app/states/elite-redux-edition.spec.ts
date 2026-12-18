import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { SaveFileParser } from '../services/save-file-parser';
import { EliteReduxEditionState } from './elite-redux-edition';

describe('Elite Redux version of a save', () => {
  const start = () => {
    const bytes = readFileSync(resolve(process.cwd(), 'public/elite-redux-start.sav'));
    return new SaveFileParser().parseSaveFile(new Uint8Array(bytes).buffer)!;
  };
  let db: PokemonDb;
  let editions: EliteReduxEditionState;
  beforeEach(() => {
    localStorage.clear();
    db = TestBed.inject(PokemonDb);
    editions = TestBed.inject(EliteReduxEditionState);
  });
  afterEach(() => db.useGame('radical-red'));

  it('loads the data of this version', async () => {
    expect((await editions.prepare({ ...start(), edition: '2.65-final' })).edition).toBe(
      '2.65-final',
    );
    expect(db.species.get(2352)?.name).toBe('Kliftoff');
    expect(db.abilities.get(1048)?.name).toBe('Insectivore');
    await editions.prepare(start());
    expect(db.species.has(2352)).toBe(false);
    expect(db.abilities.get(1048)?.name).toBe('Insect Eater');
  });

  it('keeps the last version known when the save does not tell', async () => {
    const silent = { ...start(), edition: undefined };
    expect(await editions.prepare(silent)).toMatchObject({
      edition: '2.65-final',
      editionGuessed: true,
    });
    await editions.prepare(start());
    expect(await editions.prepare(silent)).toMatchObject({
      edition: '2.65.5',
      editionGuessed: false,
    });
  });

  it('draws random moves and abilities from those of the version', async () => {
    const save = start();
    save.team[0].randomMoves = { personality: save.team[0].personality };
    const read = await editions.prepare({ ...save, edition: '2.65-final' });
    expect(read.team[0].randomMoves).toEqual({
      personality: save.team[0].personality,
      final: true,
    });
  });
});
