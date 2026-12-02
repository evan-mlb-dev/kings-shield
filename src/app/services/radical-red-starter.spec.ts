import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { RADICAL_RED } from '../shared/evolutions';
import { PLAYER_LOOKS } from '../shared/player-looks';
import { linesOf, newDraft } from '../states/starter-draft';
import { writeCharacter } from './radical-red-player';
import { createRadicalRedSave, formsByDex, radicalRedPool } from './radical-red-starter';
import { computeStats } from './save-editor';
import { SaveFileParser } from './save-file-parser';
import { SaveFileWriter } from './save-file-writer';

describe('Radical Red start', () => {
  const template = new Uint8Array(
    readFileSync(resolve(process.cwd(), 'public/radical-red-start.sav')),
  );
  const parser = new SaveFileParser();
  const parse = (data: Uint8Array) => parser.parseSaveFile(data.slice().buffer)!;
  const lookOf = (name: string) => PLAYER_LOOKS.find((l) => l.name === name)!;
  let db: PokemonDb;

  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('radical-red');
  });

  const create = (species: readonly number[], randomAbilities = false) =>
    createRadicalRedSave(
      template,
      { trainerName: 'Zoé 7', species, look: lookOf('Cynthia'), randomAbilities },
      db,
      parser,
    );

  it('starts from a save with no player in it', () => {
    const save = parse(template);
    expect(save).toMatchObject({
      game: 'radical-red',
      trainerName: 'Player',
      trainerId: 0,
      secretId: 0,
      pc: [],
      character: { gender: 'Boy', look: lookOf('Default (Red)') },
    });
    expect(save.team).toHaveLength(1);
    expect(save.randomizer).toMatchObject({ species: true, abilities: false, learnsets: false });
  });

  it('offers fully usable Pokémon, never a legendary, a battle form or the same line twice', () => {
    const pool = radicalRedPool(db);
    const names = pool.map((id) => db.species.get(id)!.name);
    expect(pool.length).toBeGreaterThan(400);
    for (const name of ['Gyarados', 'Garchomp', 'Roaring Moon']) expect(names).toContain(name);
    for (const name of ['Magikarp', 'Mewtwo', 'Zacian', 'Ogerpon', 'Tapu Koko', 'Type: Null'])
      expect(names).not.toContain(name);
    // Palafin, but not its Hero Form
    expect(pool).toContain(864);
    expect(pool).not.toContain(865);
    for (const name of ['Charizard', 'Snorlax', 'Aegislash', 'Greninja', 'Minior'])
      expect(names.filter((n) => n === name)).toHaveLength(1);

    const lineOf = linesOf(formsByDex(db), RADICAL_RED);
    for (let n = 0; n < 50; n++) {
      const { offers } = newDraft('radical-red', pool, lineOf);
      expect(offers).toHaveLength(16);
      expect(new Set(offers.map(lineOf)).size).toBe(16);
    }
  });

  it('gives the player their name, character, trainer ID and 6 Pokémon', () => {
    const species = radicalRedPool(db).slice(20, 26);
    const save = parse(create(species));
    expect(save.trainerName).toBe('Zoé 7');
    expect(save.character).toEqual({ gender: 'Girl', look: lookOf('Cynthia') });
    expect(parse(create(species)).trainerId * 65536 + save.secretId).not.toBe(
      save.trainerId * 65536 + save.secretId,
    );
    expect(save.team.map((p) => p.speciesId)).toEqual(species);
    expect(new Set(save.team.map((p) => p.personality)).size).toBe(6);
    for (const mon of save.team) {
      expect(mon).toMatchObject({ otName: 'Zoé 7', trainerId: save.trainerId, isShiny: false });
    }
    expect(SaveFileWriter.open(create(species)).ok).toBe(true);
  });

  it('has random abilities on demand only', () => {
    const species = radicalRedPool(db).slice(20, 26);
    const options = { species: true, learnsets: false };
    expect(parse(create(species)).randomizer).toMatchObject({ ...options, abilities: false });
    const random = create(species, true);
    expect(parse(random).randomizer).toMatchObject({ ...options, abilities: true });
    expect(SaveFileWriter.open(random).ok).toBe(true);
  });

  it('reads the level cap as the game counts it', () => {
    const opened = SaveFileWriter.open(template);
    if (!opened.ok) throw new Error(opened.reason);
    const { editor } = opened;
    const cap = (...flags: number[]) => {
      for (const flag of flags) {
        const byte = (flag - 0x900) >> 3;
        const at =
          flag < 0x900
            ? editor.sectionOffset(1) + 0xee0 + (flag >> 3)
            : byte < 0xcc
              ? editor.sectionOffset(0) + 0xf24 + byte
              : editor.sectionOffset(4) + 0xd98 + byte - 0xcc;
        editor.bytes[at] |= 1 << (flag & 7);
      }
      return parse(editor.toBytes()).levelCap;
    };
    expect(cap()).toBe(15);
    expect(cap(0x820)).toBe(22); // Brock
    expect(cap(0x201, 0x821)).toBe(34); // Archer, Misty
    expect(cap(0x1034)).toBe(36); // Hardcore
    expect(cap(0x822)).toBe(44); // Lt. Surge
    expect(cap(0x82c)).toBe(100); // The end
  });

  it('works with every Pokémon of the draft', () => {
    const pool = radicalRedPool(db);
    for (let i = 0; i < pool.length; i += 6) {
      const species = pool.slice(i, i + 6);
      const { team } = parse(create(species));
      expect(team.map((p) => p.speciesId)).toEqual(species);
      for (const mon of team) {
        const data = db.species.get(mon.speciesId)!;
        const stats = computeStats(
          data.baseStats,
          mon.ivs,
          mon.evs,
          5,
          db.natures[mon.personality % 25],
        );
        expect(mon.level).toBe(5);
        expect(mon.moves.length).toBeGreaterThan(0);
        expect(mon.stats?.maxHp).toBe(stats.hp);
        expect(mon.currentHp).toBe(stats.hp);
      }
    }
  });

  it('writes a costume as the game does, and nothing else', () => {
    const wear = (names: string[]) => {
      const opened = SaveFileWriter.open(template);
      if (!opened.ok) throw new Error(opened.reason);
      const { editor } = opened;
      for (const name of names)
        writeCharacter(editor.view, (id) => editor.sectionOffset(id), lookOf(name));
      return { editor, bytes: editor.toBytes() };
    };
    const { editor, bytes } = wear(['N']);
    const at = editor.sectionOffset(4);
    const hex = (from: number, to: number) =>
      [...bytes.slice(at + from, at + to)].map((b) => b.toString(16).padStart(2, '0')).join('');
    // As found in saves where the game itself gave this costume
    expect(hex(0xf0a, 0xf1c)).toBe('e601e901e801e701ea01e701e70110000000');
    expect([hex(0xed8, 0xeda), hex(0xf46, 0xf48)]).toEqual(['0a00', 'e701']);
    expect(wear(['N', 'Serena', 'Default (Red)']).bytes).toEqual(template);
  });
});
