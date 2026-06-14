import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { evolutionsOf } from '../shared/evolutions';
import { learnableMoves, ownedTmNumbers } from '../shared/learnset';
import { createSaveEditor } from './elite-redux-editor';
import {
  decodeMon,
  decodePlatinumText,
  encodeMon,
  encodePlatinumText,
  speciesWithForm,
  storedSpecies,
} from './platinum-format';
import { Pokemon } from './pokemon.models';
import { computeStats } from './save-editor';
import { type ParsedPokemon, SaveFileParser } from './save-file-parser';
import { SaveFileWriter } from './save-file-writer';

const SAVE = resolve(process.cwd(), 'test-data/Renegade platinum random.sav');

let db: PokemonDb;
const idOf = (name: string) => [...db.species].find(([, s]) => s.name === name)![0];

describe('Platinum Pokémon format', () => {
  it('gives back the same Pokémon for every order of its parts', () => {
    for (let order = 0; order < 32; order++) {
      const plain = Uint8Array.from({ length: 236 }, (_, i) => (i * 37 + order) & 0xff);
      new DataView(plain.buffer).setUint32(0, ((order << 13) | 0x1234) >>> 0, true);
      const decoded = decodeMon(encodeMon(plain))!;
      expect([...decoded.subarray(8)]).toEqual([...plain.subarray(8)]);
    }
  });

  it('refuses a damaged Pokémon', () => {
    const stored = encodeMon(Uint8Array.from({ length: 136 }, (_, i) => i));
    stored[50] ^= 0xff;
    expect(decodeMon(stored)).toBeNull();
  });

  it('writes names the game can show', () => {
    const codes = encodePlatinumText("Farfetch'd", 10)!;
    expect(codes).toHaveLength(11);
    const view = new DataView(new ArrayBuffer(22));
    codes.forEach((code, i) => view.setUint16(i * 2, code, true));
    expect(decodePlatinumText(view, 0, 22)).toBe("Farfetch'd");
    expect(encodePlatinumText('ポケモン', 10)).toBeNull();
    expect(encodePlatinumText('ElevenChars', 10)).toBeNull();
  });

  it('tells the forms with stats of their own apart', () => {
    expect(speciesWithForm(479, 2)).toBe(504);
    expect(speciesWithForm(422, 1)).toBe(422);
    expect(storedSpecies(504)).toEqual({ species: 479, form: 2 });
    expect(storedSpecies(25)).toEqual({ species: 25, form: null });
  });
});

describe('Renegade Platinum data', () => {
  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('renegade-platinum');
  });

  afterEach(async () => {
    await db.useGame('radical-red');
  });

  it('has the types, abilities and moves of the hack', () => {
    expect(db.species.get(idOf('Clefairy'))?.types.map((t) => t.name)).toEqual(['Fairy']);
    const starly = db.species.get(idOf('Starly'))!;
    expect(starly.abilityIds.map((id) => db.abilities.get(id)?.name)).toEqual([
      undefined,
      'Reckless',
      'Keen Eye',
    ]);
    const moonblast = [...db.moves.values()].find((m) => m.name === 'Moonblast')!;
    expect([moonblast.type.name, moonblast.power, moonblast.category]).toEqual([
      'Fairy',
      95,
      'special',
    ]);
  });

  it('has the learnsets of the hack, TMs and tutors included', () => {
    const moves = learnableMoves(idOf('Piplup'), 8, new Set([13]), db);
    const note = (name: string) => moves.find((m) => m.move.name === name);
    expect(note('Bubble Beam')).toMatchObject({ level: 17, available: false });
    expect(note('Bubble')).toMatchObject({ level: 5, available: true });
    expect(note('Ice Beam')).toMatchObject({ tm: 13, available: true });
    expect(note('Icy Wind')?.tutorPlace).toBe('Route 212');
  });

  it('describes the evolutions of this generation', () => {
    const how = (name: string) => evolutionsOf(idOf(name), db).map((e) => [e.name, e.how]);
    expect(how('Piplup')[0]).toEqual(['Prinplup', 'Level 16']);
    expect(how('Kirlia')).toContainEqual(['Gallade', 'Use Dawn Stone (male)']);
  });
});

describe.skipIf(!existsSync(SAVE))('Renegade Platinum save', () => {
  const bytes = () => new Uint8Array(readFileSync(SAVE));
  const parse = (data: Uint8Array) => new SaveFileParser().parseSaveFile(data.slice().buffer)!;
  const open = () => {
    const opened = SaveFileWriter.open(bytes());
    if (!opened.ok) throw new Error(opened.reason);
    return { writer: opened.editor, editor: createSaveEditor(opened.editor, db) };
  };
  const names = (mons: ParsedPokemon[]) => mons.map((p) => db.species.get(p.speciesId)?.name);
  const expectedStats = (p: ParsedPokemon) => {
    const { hp, ...others } = computeStats(
      db.species.get(p.speciesId)!.baseStats,
      p.ivs,
      p.evs,
      p.level!,
      db.natures[p.personality % 25],
    );
    return { maxHp: hp, ...others };
  };

  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('renegade-platinum');
  });

  afterEach(async () => {
    await db.useGame('radical-red');
  });

  it('reads the team, the PC and the places', () => {
    const save = parse(bytes());
    expect(save.game).toBe('renegade-platinum');
    expect(names(save.team)).toEqual(['Piplup', 'Eevee', 'Bidoof', 'Starly', 'Zigzagoon']);
    expect(names(save.pc)).toEqual(['Chimchar', 'Turtwig']);
    expect(save.pc.map((p) => [p.box, p.slot])).toEqual([
      [1, 1],
      [18, 1],
    ]);
    expect(save.boxNames[0]).toMatch(/^BOX ?1$/i);
    const piplup = Pokemon.fromParsed(save.team[0], db);
    expect(piplup.level).toBe(9);
    expect(piplup.ability?.name).toBe('Torrent');
    expect(piplup.moves.map((m) => m.name)).toEqual(['Pound', 'Growl', 'Bubble', 'Water Sport']);
    expect(save.bagItems!.map((id) => db.items.get(id)?.name)).toContain('Repel');
    expect(ownedTmNumbers(save.tmCase!, db).size).toBe(save.tmCase!.length);
    for (const p of [...save.team, ...save.pc]) {
      expect(db.locationName(p.metLocation)).not.toContain('#');
    }
  });

  it('works out the stats the game stored', () => {
    for (const p of parse(bytes()).team) expect(p.stats).toEqual(expectedStats(p));
  });

  it('leaves an unchanged save byte for byte', () => {
    const { writer } = open();
    expect(writer.toBytes()).toEqual(bytes());
  });

  it('refuses a save with a damaged block, and keeps the other copy', () => {
    const data = bytes();
    data[0x100] ^= 0xff;
    expect(names(parse(data).team)).toEqual(['Piplup']);
    data[0x40100] ^= 0xff;
    expect(new SaveFileParser().parseSaveFile(data.buffer)).toBeNull();
  });

  it('edits a party Pokémon', () => {
    const { writer, editor } = open();
    const [piplup, eevee] = parse(bytes()).team;
    let mon = editor.setSpecies(piplup, idOf('Empoleon'));
    expect(mon.nickname).toBe('Empoleon');
    mon = editor.setNatureAndShiny(mon, { nature: 15, shiny: true });
    mon = editor.setNickname(mon, 'Pingu');
    mon = editor.setBall(mon, 12);
    mon = editor.setHeldItem(mon, 234);
    mon = editor.setFriendship(mon, 255);
    editor.setLevel(mon, 50);
    editor.setMoves(mon, [57, 58]);

    const after = parse(writer.toBytes()).team;
    expect(after[0]).toMatchObject({
      nickname: 'Pingu',
      speciesId: idOf('Empoleon'),
      isShiny: true,
      ball: 12,
      heldItem: 234,
      friendship: 255,
      level: 50,
      moves: [57, 58],
      ivs: piplup.ivs,
      abilitySlot: piplup.abilitySlot,
    });
    expect(after[0].personality % 25).toBe(15);
    expect(after[0].stats).toEqual(expectedStats(after[0]));
    expect(after[1]).toEqual(eevee);

    // Back to the loaded save, byte for byte
    editor.restore(after[0], bytes());
    expect(writer.toBytes()).toEqual(bytes());
  });

  it('stores forms and the ability with the species', () => {
    const { writer, editor } = open();
    const [chimchar] = parse(bytes()).pc;
    editor.setSpecies(chimchar, 503);
    const plain = decodeMon(writer.bytes.slice(...slotOf(0)))!;
    expect(plain[0x08] | (plain[0x09] << 8)).toBe(479);
    expect(plain[0x40] >>> 3).toBe(1);
    expect(db.abilities.get(plain[0x15])?.name).toBe('Levitate');
    expect(parse(writer.toBytes()).pc[0].speciesId).toBe(503);
  });

  it('gives any ability, until it evolves', () => {
    const { writer, editor } = open();
    const [piplup, eevee] = parse(bytes()).team;
    const levitate = [...db.abilities.values()].find((a) => a.name === 'Levitate')!;
    editor.setAnyAbility(piplup, levitate.id);
    const after = parse(writer.toBytes()).team;
    expect(after[0]).toEqual({ ...piplup, abilityId: levitate.id });
    expect(after[1]).toEqual(eevee);
    expect(Pokemon.fromParsed(after[0], db).ability?.name).toBe('Levitate');
    expect(() => editor.setAnyAbility(piplup, 999)).toThrow('Unknown ability');

    editor.setSpecies(after[0], idOf('Prinplup'));
    const evolved = Pokemon.fromParsed(parse(writer.toBytes()).team[0], db);
    expect(evolved.ability?.name).toBe('Torrent');
  });

  it('follows a new trainer ID, shininess kept', () => {
    const { writer, editor } = open();
    const save = parse(bytes());
    editor.setPlayerTrainerId(12345, 54321);
    editor.setTrainerId(save.team[0], 12345, 54321);
    const after = parse(writer.toBytes());
    expect([after.trainerId, after.secretId]).toEqual([12345, 54321]);
    expect(after.team[0]).toMatchObject({ trainerId: 12345, secretId: 54321, isShiny: false });
  });

  it('moves Pokémon between the party and the PC', () => {
    const { writer, editor } = open();
    const save = parse(bytes());
    const [chimchar, turtwig] = save.pc;
    editor.setParty([chimchar, save.team[1], turtwig], save);
    const after = parse(writer.toBytes());
    expect(names(after.team)).toEqual(['Chimchar', 'Eevee', 'Turtwig']);
    expect(names(after.pc).sort()).toEqual(['Bidoof', 'Piplup', 'Starly', 'Zigzagoon']);
    expect(after.team[0].stats).toEqual(expectedStats(after.team[0]));
    expect(after.team[0].currentHp).toBe(after.team[0].stats!.maxHp);
    expect(after.team[1]).toEqual({ ...save.team[1], slot: 2 });
  });

  /** Start and end in the file of a PC slot of the latest copy (the first one here) */
  const slotOf = (index: number): [number, number] => {
    const start = 0xcf2c + 4 + index * 136;
    return [start, start + 136];
  };

  it('stores each ability in the slot the personality gives', () => {
    const save = bytes();
    for (const [index, name] of [
      [0, 'Chimchar'],
      [17 * 30, 'Turtwig'],
    ] as const) {
      const plain = decodeMon(save.slice(...slotOf(index)))!;
      const [, first, second] = db.species.get(idOf(name))!.abilityIds;
      expect(plain[0x15]).toBe((plain[0] & 1 && second) || first);
    }
  });
});
