import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { Pokemon } from './pokemon.models';
import { SaveFileParser } from './save-file-parser';
import { SaveFileWriter } from './save-file-writer';
import { createSaveEditor } from './elite-redux-editor';
import { learnableMoves, progressStage } from '../shared/learnset';
import { experienceForLevel } from '../shared/experience';

const SAVE = resolve(process.cwd(), 'test-data/run&bun/run-and-bun.sav');

describe.skipIf(!existsSync(SAVE))('Pokémon Run & Bun save', () => {
  const bytes = () => new Uint8Array(readFileSync(SAVE));
  let db: PokemonDb;

  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('run-and-bun');
  });

  afterEach(async () => {
    await db.useGame('radical-red');
  });

  it('is told apart from Radical Red, and read with the Run & Bun data', () => {
    const save = new SaveFileParser().parseSaveFile(bytes().buffer)!;
    expect(save.game).toBe('run-and-bun');
    expect(save.team).toHaveLength(1);
    expect(save.boxNames).toHaveLength(14);

    const chimchar = Pokemon.fromParsed(save.team[0], db);
    expect(chimchar.speciesName).toBe('Chimchar');
    expect(chimchar.isEgg).toBe(false);
    expect(chimchar.level).toBe(5);
    // The stored experience follows the curve read from the ROM: level 5, on the way to 6
    const rate = db.species.get(chimchar.speciesId)!.growthRate!;
    expect(chimchar.experience).toBeGreaterThanOrEqual(experienceForLevel(rate, 5));
    expect(chimchar.experience).toBeLessThan(experienceForLevel(rate, 6));
    // The player's: its third ability, told by 2 bits of the ribbons
    expect(chimchar.ability?.name).toBe('Vital Spirit');
    expect(chimchar.moves.map((m) => m.name)).toEqual(['Scratch', 'Leer', 'Ember']);
    expect(chimchar.ivs).toEqual({ hp: 22, atk: 31, def: 7, spe: 4, spa: 30, spd: 31 });
    const learnable = learnableMoves(chimchar.speciesId, 100, null, db).map((m) => m.move.name);
    expect(learnable).toContain('Flame Wheel');
  });

  const open = () => {
    const opened = SaveFileWriter.open(bytes());
    if (!opened.ok) throw new Error(opened.reason);
    return { writer: opened.editor, editor: createSaveEditor(opened.editor, db) };
  };
  const parse = (data: Uint8Array) => new SaveFileParser().parseSaveFile(data.slice().buffer)!;
  const idOf = (name: string) => [...db.species.entries()].find(([, s]) => s.name === name)![0];

  it('is written back byte for byte when nothing changes', () => {
    const { writer } = open();
    expect(writer.toBytes()).toEqual(bytes());
  });

  it('edits a party Pokémon', () => {
    const { writer, editor } = open();
    const [chimchar] = parse(bytes()).team;
    let mon = editor.setSpecies(chimchar, idOf('Infernape'));
    expect(mon.nickname).toBe('Infernape');
    mon = editor.setNatureAndShiny(mon, { nature: 3, shiny: true });
    mon = editor.setAbility(mon, 0);
    mon = editor.setNickname(mon, 'Monkey');
    mon = editor.setHeldItem(mon, 1);
    mon = editor.setFriendship(mon, 255);
    mon = editor.setSpread(mon, { ...mon.ivs, spe: 31 }, { ...mon.evs, spe: 252 });
    editor.setLevel(mon, 50);
    editor.setMoves(mon, [7, 53]);

    const [after] = parse(writer.toBytes()).team;
    expect(after).toMatchObject({
      nickname: 'Monkey',
      speciesId: idOf('Infernape'),
      isShiny: true,
      heldItem: 1,
      friendship: 255,
      level: 50,
      moves: [7, 53],
      abilitySlot: 0,
      hiddenAbility: false,
      isEgg: false,
    });
    expect(after.personality % 25).toBe(3);
    expect(after.ivs.spe).toBe(31);
    expect(after.evs.spe).toBe(252);
    const infernape = Pokemon.fromParsed(after, db);
    expect(infernape.ability?.name).toBe('Blaze');
    expect(after.stats?.maxHp).toBe(infernape.stats?.hp);

    // Back to the loaded save, byte for byte
    editor.restore(after, bytes());
    expect(writer.toBytes()).toEqual(bytes());
  });

  it('sends a Pokémon to the PC and brings a copy into the team', () => {
    const { writer, editor } = open();
    const save = parse(bytes());
    editor.insertCopy(save.team[0], 0x12345678, save);
    const copy = parse(writer.toBytes()).pc.at(-1)!;
    expect(copy).toMatchObject({ speciesId: save.team[0].speciesId, personality: 0x12345678 });

    editor.setParty([copy], parse(writer.toBytes()));
    const after = parse(writer.toBytes());
    expect(after.team).toHaveLength(1);
    expect(after.team[0]).toMatchObject({ personality: 0x12345678, level: 5 });
    expect(after.team[0].currentHp).toBe(after.team[0].stats?.maxHp);
    expect(after.pc.map((p) => p.personality)).toContain(save.team[0].personality);
  });

  it('reads the bag and the level cap of the run', () => {
    const save = parse(bytes());
    const names = save.bagItems!.map((id) => db.items.get(id)?.name);
    expect(names).toEqual(['Endless Candy', 'Repellent']);
    // Nothing beaten yet: the Aqua Grunt of Route 104 holds the first cap
    expect(save.levelCap).toBe(12);
    expect(save.levelCaps?.slice(0, 4)).toEqual([12, 17, 21, 25]);

    // Brawly beaten (trainer 266), in the flags of section 2
    const data = bytes();
    const view = new DataView(data.buffer);
    let section2 = 0;
    for (let at = 0; at < 0x1c000; at += 0x1000) {
      if (
        view.getUint16(at + 0xff4, true) === 2 &&
        view.getUint32(at + 0xffc, true) !== 0xffffffff
      ) {
        section2 = at;
      }
    }
    const flag = 0x500 + 266;
    data[section2 + 0x1614 - 0xf80 + (flag >> 3)] |= 1 << (flag & 7);
    expect(parse(data).levelCap).toBe(25);
    expect(parse(data).beatenTrainers).toEqual([266]);
  });

  it('has the TMs of the game and its tutors, reached along the run', () => {
    const chimchar = idOf('Chimchar');
    const learn = (cap: number) =>
      learnableMoves(chimchar, 100, null, db, progressStage(cap, db)).find(
        (m) => m.move.name === 'Fire Punch',
      )!;
    expect(learnableMoves(chimchar, 100, null, db).map((m) => m.move.name)).toContain(
      'Flamethrower',
    );
    // Taught on Route 118, whose wild Pokémon go with the cap of Maxie
    expect(learn(12)).toMatchObject({ tutorPlace: 'Route 118', note: 'Tutor after Vito' });
    expect(learn(54).note).toBe('Tutor');
  });

  it('has the forms, Megas and wild Pokémon of the game', () => {
    expect(db.species.get(906)?.name).toBe('Venusaur');
    expect(db.megas.get(6)?.size).toBe(2);
    const route = db.encounters.find((p) => p.map === 'Route 101');
    expect(route?.tables.land?.length).toBeGreaterThan(5);
  });
});
