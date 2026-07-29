import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { spriteUrl } from '../shared/icons/pokemon-sprite';
import { personalityForColor, tintChannel } from '../shared/individual-colors';
import { learnableMoves } from '../shared/learnset';
import { createSaveEditor } from './elite-redux-editor';
import { Pokemon } from './pokemon.models';
import { SaveFileParser } from './save-file-parser';
import { SaveFileWriter } from './save-file-writer';

const SAVE = resolve(process.cwd(), 'test-data/elite-redux/team-level-18.sav');

describe.skipIf(!existsSync(SAVE))('Pokémon Elite Redux save', () => {
  const bytes = () => new Uint8Array(readFileSync(SAVE));
  const parse = (data: Uint8Array) => new SaveFileParser().parseSaveFile(data.slice().buffer)!;
  const open = () => {
    const opened = SaveFileWriter.open(bytes());
    if (!opened.ok) throw new Error(opened.reason);
    return { writer: opened.editor, editor: createSaveEditor(opened.editor, db) };
  };
  const idOf = (name: string) => [...db.species].find(([, s]) => s.name === name)![0];
  let db: PokemonDb;

  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('elite-redux');
  });

  afterEach(async () => {
    await db.useGame('radical-red');
  });

  it('reads the team, the PC and the bag', () => {
    const save = parse(bytes());
    expect(save.game).toBe('elite-redux');
    const [toxtricity, monferno] = save.team.map((p) => Pokemon.fromParsed(p, db));
    expect(save.team).toHaveLength(2);
    expect(toxtricity.speciesName).toBe('Toxtricity');
    expect(toxtricity.level).toBe(18);
    expect(toxtricity.heldItem?.name).toBe('Choice Specs');
    expect(monferno.moves.map((m) => m.name)).toContain('Aura Sphere');
    expect(save.pc.map((p) => db.species.get(p.speciesId)?.name)).toEqual([
      'Graveler',
      'Honchkrow',
    ]);
    expect(save.bagItems!.map((id) => db.items.get(id)?.name)).toContain('Life Orb');
  });

  it('counts the chosen ability and the unlocked innates', () => {
    const parsed = parse(bytes()).team[0];
    const mon = Pokemon.fromParsed(parsed, db);
    expect(mon.ability?.name).toBe('Intoxicate');
    expect(mon.innates.map((i) => [i.ability.name, i.unlocked])).toEqual([
      ['Punk Rock', true],
      ['Loud Bang', true],
      ['Water Absorb', false],
    ]);
    const water = db.types.get('Water')!;
    expect(mon.damageTakenFrom(water)).toBe(1);
    expect(Pokemon.fromParsed({ ...parsed, level: 24 }, db).damageTakenFrom(water)).toBe(0);
  });

  it('gives each form its own sprite, stats and learnset', () => {
    const base = idOf('Monferno');
    const redux = idOf('Monferno Redux');
    expect(db.forms.get(base)).toEqual([base, redux]);
    expect(db.spriteId(base)).not.toBe(db.spriteId(redux));
    const moves = (id: number) =>
      learnableMoves(id, 100, null, db)
        .map((l) => l.move.name)
        .sort();
    expect(moves(redux).length).toBeGreaterThan(10);
    expect(moves(redux)).not.toEqual(moves(base));
    // Megas only exist in battle
    expect([...db.forms.keys()].some((id) => / Mega\b/.test(db.species.get(id)!.name))).toBe(false);
  });

  it('works out the stats the game saved', () => {
    const { writer, editor } = open();
    const mon = parse(bytes()).team[1];
    const other = editor.setNatureAndShiny(mon, { nature: (mon.nature! + 1) % 25 });
    editor.setNatureAndShiny(other, { nature: mon.nature });
    expect(writer.toBytes()).toEqual(bytes());
  });

  it('writes every edit, and leaves the rest of the save as it was', () => {
    const { writer, editor } = open();
    const before = parse(bytes());
    const redux = idOf('Monferno Redux');
    let mon = editor.setSpecies(before.team[1], redux);
    mon = editor.setNatureAndShiny(mon, { nature: 3, shiny: true });
    mon = editor.setAbility(mon, 1);
    mon = editor.setBall(mon, 10);
    mon = editor.setFriendship(mon, 255);
    mon = editor.setHeldItem(mon, 273);
    mon = editor.setNickname(mon, 'Twelve chars');
    editor.setMoves(mon, [1, 2]);
    editor.setLevel(mon, 30);

    const after = parse(writer.toBytes());
    expect(after.team[1]).toMatchObject({
      speciesId: redux,
      nature: 3,
      isShiny: true,
      abilitySlot: 1,
      hiddenAbility: false,
      ball: 10,
      friendship: 255,
      heldItem: 273,
      nickname: 'Twelve chars',
      moves: [1, 2],
      level: 30,
      personality: before.team[1].personality,
      evs: before.team[1].evs,
    });
    expect(after.team[0]).toEqual(before.team[0]);
    expect(after.pc).toEqual(before.pc);
    expect(after.bagItems).toEqual(before.bagItems);
  });

  it('keeps the tier of a shiny, and has the sprites of the rare ones', () => {
    const { writer, editor } = open();
    const bulbasaur = idOf('Bulbasaur');
    expect(db.shinyTiers.get(bulbasaur)).toEqual(['rare']);
    expect(spriteUrl(db, bulbasaur, true, 2)).toBe(
      `images/pokemon/elite-redux/rare/${bulbasaur}.png`,
    );
    // No legendary sprite: the usual shiny, as in the game
    expect(spriteUrl(db, bulbasaur, true, 3)).toBe(spriteUrl(db, bulbasaur, true));

    let mon = editor.setNatureAndShiny(parse(bytes()).team[0], { shinyTier: 2 });
    const saved = () => parse(writer.toBytes()).team[0];
    expect(saved()).toMatchObject({ isShiny: true, shinyTier: 2 });
    mon = editor.setNatureAndShiny(mon, { shiny: false });
    expect(saved()).toMatchObject({ isShiny: false, shinyTier: 0 });
    editor.setNatureAndShiny(mon, { shiny: true });
    expect(saved().shinyTier).toBe(2);
  });

  it('reads and changes the individual colors, and nothing else', () => {
    const { writer, editor } = open();
    const before = parse(bytes());
    expect(before.individualColors).toBe(true);
    const mon = before.team[0];
    expect(mon.tint).toEqual({ target: [28, 15, 7], strength: 1 });

    const personality = personalityForColor(mon.personality, [0, 0, 31]);
    editor.setPersonality(mon, personality);
    const after = parse(writer.toBytes());
    const [r, , b] = after.team[0].tint!.target;
    expect([r, b]).toEqual([0, 31]);
    expect(after.team[0]).toEqual({ ...mon, personality, tint: after.team[0].tint });
    // Same gender whatever the ratio of the species
    for (const ratio of [31, 63, 127, 191, 223]) {
      expect((personality & 0xff) < ratio).toBe((mon.personality & 0xff) < ratio);
    }
  });

  it('tints as the game does: 1/16 of the way, in 5-bit steps', () => {
    expect(tintChannel(248, 0, 1)).toBe(232);
    expect(tintChannel(0, 31, 1)).toBe(8);
    expect(tintChannel(128, 16, 1)).toBe(128);
    expect(tintChannel(0, 31, 5)).toBe(72);
  });

  it('counts the Medicine pocket as held items', async () => {
    const { default: data } = await import('../data/elite-redux/game-data.json');
    const pocket = (name: string) =>
      (data.items as { name: string; pocket?: string }[]).find((i) => i.name === name)?.pocket;
    for (const name of ['Throat Spray', 'White Herb', 'Electric Seed', 'Booster Energy']) {
      expect(pocket(name)).toBe('hold');
    }
    expect(pocket('Potion')).toBeUndefined();
  });

  it('links the official Pokémon to Smogon, not the original ones', async () => {
    const { default: data } = await import('../data/elite-redux/game-data.json');
    const smogon = data.smogon as Record<string, { path: string }>;
    expect(smogon['849'].path).toContain('/toxtricity/');
    expect(smogon['1556'].path).toContain('/vulpix-alola/');
    expect(smogon['2609']).toBeUndefined(); // Toxtricity Redux
  });

  it('reads the level cap from the option of the run and the badges', () => {
    const { writer } = open();
    const cap = () => parse(writer.toBytes()).levelCap;
    const setFlag = (id: number) => {
      const position = 0x984 + (id >>> 3);
      writer.bytes[writer.sectionOffset(3) + position] |= 1 << (id & 7);
    };
    expect(cap()).toBe(18); // "More", no badge
    setFlag(2889);
    expect(cap()).toBe(25);
    setFlag(2891); // Third badge, the second one skipped
    expect(cap()).toBe(50);
    setFlag(2885);
    expect(cap()).toBe(100);
  });

  it('moves Pokémon between the team and the PC', () => {
    const { writer, editor } = open();
    const before = parse(bytes());
    editor.setParty([before.pc[0], before.team[0]], before);
    const after = parse(writer.toBytes());
    const ids = (list: { speciesId: number }[]) => list.map((p) => p.speciesId);
    expect(ids(after.team)).toEqual([before.pc[0].speciesId, before.team[0].speciesId]);
    expect(ids(after.pc).sort()).toEqual([before.team[1].speciesId, before.pc[1].speciesId].sort());
    expect(after.team[0].moves).toEqual(before.pc[0].moves);
    expect(after.team[0].level).toBe(Pokemon.fromParsed(before.pc[0], db).level);
  });
});
