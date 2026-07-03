import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { DATA_SIZE, FLAGS } from './elite-redux-parser';
import {
  createStarterSave,
  isTrainerName,
  STARTER_SAVE_NAME,
  type StarterRun,
} from './elite-redux-starter';
import { SEASONS } from '../shared/elite-redux-options';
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

  const create = (species: number[], trainerName = 'Ash', more: Partial<StarterRun> = {}) =>
    createStarterSave(
      template,
      { trainerName, species, gender: 'Boy', season: 'Autumn', ...more },
      db,
      parser,
    );
  /** Save data in order, whatever the place of its sections in the file */
  const data = (bytes: Uint8Array) => {
    const opened = SaveFileWriter.open(bytes);
    if (!opened.ok) throw new Error(opened.reason);
    const { view } = opened.editor;
    const byte = (at: number) =>
      view.getUint8(opened.editor.sectionOffset(Math.floor(at / DATA_SIZE)) + (at % DATA_SIZE));
    return {
      byte,
      flag: (id: number) => (byte(FLAGS + (id >> 3)) >> (id & 7)) & 1,
      variable: (id: number) => byte(FLAGS + 768 + id * 2) | (byte(FLAGS + 768 + id * 2 + 1) << 8),
    };
  };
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
    expect(db.draftPool.length).toBeGreaterThan(900);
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

  it('sets the season, without touching the options next to it', () => {
    const before = data(template).byte(0xcb4);
    SEASONS.slice(0, 4).forEach((season, i) => {
      const save = data(create([1], 'Ash', { season }));
      expect((save.byte(0xcb4) >> 3) & 3).toBe(i);
      expect(save.byte(0xcb4) & ~0x18).toBe(before & ~0x18);
      expect(save.flag(3108)).toBe(0);
    });
    expect(data(create([1], 'Ash', { season: 'Automatic' })).flag(3108)).toBe(1);
  });

  it('moves a girl to the other house, with Brendan as her rival', () => {
    const boy = data(create([1]));
    const girl = data(create([1], 'Ash', { gender: 'Girl' }));
    expect([boy.byte(8), boy.byte(9), girl.byte(8), girl.byte(9)]).toEqual([0, 0, 1, 1]);
    // Hidden mother of the player, then of the rival: Brendan's house, May's house
    const houses = (save: typeof boy) => [0x2f6, 0x2f7, 0x310, 0x311].map(save.flag);
    expect(houses(boy)).toEqual([0, 1, 1, 0]);
    expect(houses(girl)).toEqual([1, 0, 0, 1]);
    const story = (save: typeof boy) => [0x10, 0x8c, 0x82, 0x92].map(save.variable);
    expect(story(boy)).toEqual([105, 2, 0, 7]);
    expect(story(girl)).toEqual([100, 0, 2, 7]);
    // Loads the map again where the save is: Route 103, at 9, 3
    const map = 2 * DATA_SIZE;
    expect(Array.from({ length: 8 }, (_, i) => girl.byte(map + 12 + i))).toEqual([
      0, 18, 255, 0, 9, 0, 3, 0,
    ]);
    const trainer = map + 0x238 + 0x32;
    expect([boy.byte(trainer) & 0x40, girl.byte(trainer) & 0x40]).toEqual([0, 0x40]);
    const { team } = parse(create([1, 4], 'Ash', { gender: 'Girl' }));
    expect(team.map((p) => p.speciesId)).toEqual([1, 4]);
  });

  it('refuses the names the game cannot write', () => {
    expect(['Ash', 'A', '1234567'].every(isTrainerName)).toBe(true);
    expect(['', '  ', '12345678', '火'].some(isTrainerName)).toBe(false);
    expect(() => create([1], 'TooLongName')).toThrow();
  });
});
