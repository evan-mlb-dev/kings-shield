import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { createStarterSave, isTrainerName, STARTER_SAVE_NAME } from './elite-redux-starter';
import { computeStats, natureOf } from './save-editor';
import { SaveFileParser } from './save-file-parser';
import { SaveFileWriter } from './save-file-writer';

describe('createStarterSave', () => {
  const template = new Uint8Array(
    readFileSync(resolve(process.cwd(), 'public', STARTER_SAVE_NAME)),
  );
  const parser = new SaveFileParser();
  const parse = (data: Uint8Array) => parser.parseSaveFile(data.slice().buffer)!;
  let db: PokemonDb;

  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('elite-redux');
  });
  afterEach(() => db.useGame('radical-red'));

  const create = (species: number[], trainerName = 'Ash') =>
    createStarterSave(template, { trainerName, species }, db, parser);
  const idOf = (name: string) => [...db.species].find(([, s]) => s.name === name)![0];

  it('starts from a save with no player in it', () => {
    const save = parse(template);
    expect(save).toMatchObject({ trainerName: 'Player', trainerId: 0, secretId: 0, pc: [] });
    expect(save.team).toHaveLength(1);
  });

  it('gives the save to the player, with a new trainer ID each time', () => {
    const species = ['Charmander', 'Mewtwo', 'Marowak', 'Luxray'].map(idOf);
    const save = parse(create(species, 'Zoé 7'));
    const again = parse(create(species, 'Zoé 7'));
    expect(save.trainerName).toBe('Zoé 7');
    expect([save.trainerId, save.secretId]).not.toEqual([again.trainerId, again.secretId]);
    expect(save.team.map((p) => p.speciesId)).toEqual(species);
    expect(save.team.map((p) => p.nickname)).toEqual(['Charmander', 'Mewtwo', 'Marowak', 'Luxray']);
    for (const mon of save.team) {
      expect(mon).toMatchObject({
        otName: 'Zoé 7',
        trainerId: save.trainerId,
        secretId: save.secretId,
        level: 5,
        isShiny: false,
      });
    }
    expect(new Set(save.team.map((p) => p.personality)).size).toBe(4);
    // Everything else of the run is untouched
    expect(save).toMatchObject({ pc: [], levelCap: 16 });
    expect(save.bagItems).toEqual(parse(template).bagItems);
    expect(SaveFileWriter.open(create(species)).ok).toBe(true);
  });

  it('works with every Pokémon of the draft', () => {
    expect(db.draftPool.length).toBeGreaterThan(1300);
    for (let i = 0; i < db.draftPool.length; i += 6) {
      const species = db.draftPool.slice(i, i + 6);
      const { team } = parse(create([...species]));
      expect(team.map((p) => p.speciesId)).toEqual(species);
      for (const mon of team) {
        const data = db.species.get(mon.speciesId)!;
        const nature = db.natures[natureOf(mon)];
        const oneHp = data.name.startsWith('Shedinja');
        const expected = computeStats(data.baseStats, mon.ivs, mon.evs, 5, nature, oneHp);
        const { maxHp, ...stats } = mon.stats!;
        expect({ hp: maxHp, ...stats }, data.name).toEqual(expected);
        expect(mon.currentHp, data.name).toBe(maxHp);
        expect(mon.moves.length, data.name).toBeGreaterThan(0);
        expect(mon.nickname, data.name).not.toBe('');
      }
    }
  });

  it('refuses the names the game cannot write', () => {
    expect(['Ash', 'A', '1234567'].every(isTrainerName)).toBe(true);
    expect(['', '  ', '12345678', '火'].some(isTrainerName)).toBe(false);
    expect(() => create([1], 'TooLongName')).toThrow();
  });
});
