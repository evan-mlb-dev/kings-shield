import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { learnsetOf } from '../shared/learnset';
import { createSaveEditor } from './elite-redux-editor';
import { EMERALD_KAIZO_CAPS } from './emerald-kaizo-parser';
import trainers from '../data/emerald-kaizo/trainers.json';
import { Pokemon } from './pokemon.models';
import { encodeMon } from './run-and-bun-editor';
import { SaveFileParser } from './save-file-parser';
import { SaveFileWriter, sectionChecksum } from './save-file-writer';

const KEY = 0x5a17c3e9;
const [TREECKO, GROVYLE, MAGNEMITE] = [277, 278, 81];
const BLOCK1 = 1;

/** A save with the layout of Emerald: a Treecko in the team, a Magnemite in the PC, and a bag */
function emeraldSave(change: (block1: (at: number) => number, view: DataView) => void = () => {}) {
  const bytes = new Uint8Array(0x20000).fill(0xff);
  const view = new DataView(bytes.buffer);
  for (let id = 0; id < 14; id++) {
    bytes.fill(0, id * 0x1000, (id + 1) * 0x1000);
    view.setUint16(id * 0x1000 + 0xff4, id, true);
    view.setUint32(id * 0x1000 + 0xff8, 0x08012025, true);
    view.setUint32(id * 0x1000 + 0xffc, 1, true);
  }
  // An address of block 1, over sections 1 to 4
  const block1 = (at: number) => (BLOCK1 + Math.floor(at / 0xf80)) * 0x1000 + (at % 0xf80);

  bytes.set([0xbb, 0xbc, 0xff], 0); // AB
  view.setUint32(0x0a, 0x22221111, true);
  view.setUint32(0xac, KEY, true);
  view.setUint32(block1(0x490), (3000 ^ KEY) >>> 0, true);
  view.setUint16(block1(0x494), KEY & 0xffff, true);

  const mon = (species: number, second: boolean) => {
    const data = new Uint8Array(100);
    const plain = new DataView(data.buffer);
    plain.setUint32(0, 0x12345679, true);
    plain.setUint32(4, 0x22221111, true);
    data.fill(0xff, 0x08, 0x1b);
    plain.setUint16(0x20, species, true);
    plain.setUint32(0x24, 135, true); // Level 5
    plain.setUint16(0x2c, 1, true);
    data[0x34] = 35;
    // Caught in a Poké Ball
    plain.setUint16(0x46, 4 << 11, true);
    plain.setUint32(0x48, ((second ? 0x80000000 : 0) | 0x3fffffff) >>> 0, true);
    data[0x54] = 5;
    return encodeMon(data);
  };
  view.setUint32(block1(0x234), 1, true);
  bytes.set(mon(TREECKO, false), block1(0x238));
  bytes.set(mon(MAGNEMITE, true).subarray(0, 80), 5 * 0x1000 + 4);
  // An Oran Berry in its pocket
  view.setUint16(block1(0x790), 139, true);
  view.setUint16(block1(0x792), 3 ^ (KEY & 0xffff), true);
  change(block1, view);
  for (let id = 0; id < 14; id++) {
    view.setUint16(id * 0x1000 + 0xff6, sectionChecksum(view, id * 0x1000, 0xff0), true);
  }
  return bytes;
}

const parse = (bytes: Uint8Array) => new SaveFileParser().parseSaveFile(bytes.slice().buffer)!;

describe('Pokémon Emerald Kaizo save', () => {
  let db: PokemonDb;
  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('emerald-kaizo');
  });
  afterEach(() => db.useGame('radical-red'));

  it('is told apart from Run & Bun, which keeps its key elsewhere', () => {
    expect(parse(emeraldSave()).game).toBe('emerald-kaizo');
    const other = emeraldSave((_, view) => view.setUint32(0xac, 0, true));
    expect(parse(other).game).toBe('run-and-bun');
  });

  it('reads the team, the PC, the bag and the starter', () => {
    const save = parse(emeraldSave());
    expect(save).toMatchObject({ trainerId: 0x1111, secretId: 0x2222, gender: 'Boy', starter: 0 });
    expect(save.bagItems!.map((id) => db.items.get(id)?.name)).toEqual(['Oran Berry']);
    const treecko = Pokemon.fromParsed(save.team[0], db);
    expect(treecko).toMatchObject({ speciesName: 'Treecko', level: 5, isEgg: false });
    expect(treecko.ability?.name).toBe('Overgrow');
    expect(save.team[0].ball).toBe(3);
    expect(save.pc).toHaveLength(1);
    expect(save.pc[0]).toMatchObject({ speciesId: MAGNEMITE, box: 1, slot: 1, abilitySlot: 1 });
  });

  it('knows the Badges and the trainers beaten', () => {
    expect(parse(emeraldSave())).toMatchObject({ levelCap: 15, beatenTrainers: [] });
    const later = emeraldSave((block1, view) => {
      for (const flag of [0x867, 0x868, 0x500 + 265, 0x500 + 266]) {
        const at = block1(0x1270 + (flag >> 3));
        view.setUint8(at, view.getUint8(at) | (1 << (flag & 7)));
      }
    });
    expect(parse(later)).toMatchObject({ levelCap: 29, beatenTrainers: [265, 266] });
    expect(trainers.splits.slice(0, 9).map(({ cap }) => cap)).toEqual(EMERALD_KAIZO_CAPS);
  });

  it('is edited, and written back byte for byte when nothing changes', () => {
    const bytes = emeraldSave();
    const opened = SaveFileWriter.open(bytes);
    if (!opened.ok) throw new Error(opened.reason);
    expect(opened.editor.toBytes()).toEqual(bytes);

    const editor = createSaveEditor(opened.editor, db);
    const save = parse(bytes);
    let magnemite = editor.setAbility(save.pc[0], 0);
    magnemite = editor.setBall(magnemite, 0);
    expect(() => editor.setBall(magnemite, 12)).toThrow('Unknown ball');
    editor.setAbility(magnemite, 1);
    const treecko = editor.setSpecies(save.team[0], GROVYLE);
    editor.setLevel(treecko, 16);
    expect(() => editor.setAbility(treecko, 1)).toThrow('does not have this ability');

    const after = parse(opened.editor.toBytes());
    expect(after.pc[0]).toMatchObject({ ball: 0, abilitySlot: 1, isEgg: false });
    expect(after.pc[0].ivs).toEqual(save.pc[0].ivs);
    expect(after.team[0]).toMatchObject({ speciesId: GROVYLE, level: 16, ball: 3 });

    // The only ability of its new species, when it had the second one
    editor.setSpecies(after.pc[0], TREECKO);
    expect(parse(opened.editor.toBytes()).pc[0].abilitySlot).toBe(0);
  });

  it('has the types of its generation, and gives those of today back', async () => {
    const taken = (attacker: string, by: string) =>
      db.types.get(attacker)!.effectivenessAgainst(by);
    expect(db.typeList().map(({ name }) => name)).not.toContain('Fairy');
    expect([taken('Ghost', 'Steel'), taken('Dark', 'Steel')]).toEqual([0.5, 0.5]);
    await db.useGame('radical-red');
    expect(db.typeList()).toHaveLength(18);
    expect([taken('Ghost', 'Steel'), taken('Fairy', 'Dragon')]).toEqual([1, 2]);
  });

  it('has the learnsets and the wild Pokémon of the game', () => {
    const { levelUp, tms } = learnsetOf(TREECKO, db);
    expect(levelUp.length).toBeGreaterThan(5);
    expect(tms.length).toBeGreaterThan(5);
    const route = db.encounters.find((p) => p.map === 'Route 101')!;
    expect(route.tables.land!.length).toBeGreaterThan(5);
    expect(db.locationName(16)).toBe('Route 101');
  });
});
