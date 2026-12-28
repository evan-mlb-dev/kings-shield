import { TestBed } from '@angular/core/testing';
import trainers from '../data/emerald-seaglass/trainers.json';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { createSaveEditor } from './elite-redux-editor';
import { EMERALD_SEAGLASS_CAPS } from './emerald-seaglass-parser';
import { encodeMon } from './run-and-bun-editor';
import { SaveFileParser } from './save-file-parser';
import { SaveFileWriter, sectionChecksum } from './save-file-writer';

const KEY = 0x5a17c3e9;
const SIZE = 0xf80;
const [TREECKO, MAGNEMITE, POTION] = [252, 81, 28];

/** A save with its layout: a Treecko in the team, a Magnemite in the PC, a Potion */
function seaglassSave(change: (block1: (at: number) => number, view: DataView) => void = () => {}) {
  const bytes = new Uint8Array(0x20000).fill(0xff);
  const view = new DataView(bytes.buffer);
  for (let id = 0; id < 14; id++) {
    bytes.fill(0, id * 0x1000, (id + 1) * 0x1000);
    view.setUint16(id * 0x1000 + 0xff4, id, true);
    view.setUint32(id * 0x1000 + 0xff8, 0x08012025, true);
    view.setUint32(id * 0x1000 + 0xffc, 1, true);
  }
  // An address of block 1, over sections 1 to 4
  const block1 = (at: number) => (1 + Math.floor(at / SIZE)) * 0x1000 + (at % SIZE);
  bytes.set([0xbb, 0xbc, 0xff], 0); // AB
  view.setUint32(0x0a, 0x22221111, true);
  view.setUint32(0xac, KEY, true);

  const mon = (species: number) => {
    const data = new Uint8Array(100);
    const plain = new DataView(data.buffer);
    plain.setUint32(0, 0x12345679, true);
    plain.setUint32(4, 0x22221111, true);
    data.fill(0xff, 0x08, 0x12);
    data.fill(0xff, 0x14, 0x1b);
    data[0x12] = 2;
    plain.setUint16(0x20, species, true);
    plain.setUint32(0x24, 200, true);
    data[0x2a] = 1; // Poké Ball
    plain.setUint16(0x2c, 33, true);
    data[0x34] = 35;
    plain.setUint32(0x48, 0x3fffffff, true);
    data[0x54] = 5;
    return encodeMon(data);
  };
  view.setUint32(block1(0x234), 1, true);
  bytes.set(mon(TREECKO), block1(0x238));
  bytes.set(mon(MAGNEMITE).subarray(0, 80), 5 * 0x1000 + 4);
  view.setUint32(block1(0x490), KEY ^ 3000, true);
  view.setUint16(block1(0x494), KEY & 0xffff, true);
  // Every slot hides its quantity, the empty ones too
  for (let at = 0x560; at < 0x998; at += 4) view.setUint16(block1(at + 2), KEY & 0xffff, true);
  view.setUint16(block1(0x560), POTION, true);
  view.setUint16(block1(0x562), (KEY & 0xffff) ^ 2, true);
  change(block1, view);
  for (let id = 0; id < 14; id++) {
    view.setUint16(id * 0x1000 + 0xff6, sectionChecksum(view, id * 0x1000, 0xff0), true);
  }
  return bytes;
}

const parse = (bytes: Uint8Array) => new SaveFileParser().parseSaveFile(bytes.slice().buffer)!;
const flags = (list: number[]) =>
  seaglassSave((block1, view) => {
    for (const flag of list) {
      const at = block1(0x13c0 + (flag >> 3));
      view.setUint8(at, view.getUint8(at) | (1 << (flag & 7)));
    }
    view.setUint16(block1(0x14ec + 2 * 0xf7), 1, true);
  });

describe('Pokémon Emerald Seaglass save', () => {
  let db: PokemonDb;
  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('emerald-seaglass');
  });
  afterEach(() => db.useGame('radical-red'));

  it('is told from Emerald Kaizo by its longer bag', () => {
    const save = parse(seaglassSave());
    expect(save).toMatchObject({ game: 'emerald-seaglass', trainerId: 0x1111, secretId: 0x2222 });
    expect(save.team[0]).toMatchObject({ speciesId: TREECKO, level: 5, ball: 3, isShiny: false });
    expect(save.pc[0]).toMatchObject({ speciesId: MAGNEMITE, box: 1, slot: 1 });
    expect(save.bagItems).toEqual([POTION]);
    // Emerald leaves zeros after its own bag
    const kaizo = seaglassSave((block1, view) => {
      for (let at = 0x848; at < 0x998; at += 4) view.setUint32(block1(at), 0, true);
    });
    expect(parse(kaizo).game).toBe('emerald-kaizo');
  });

  it('knows the level cap, the difficulty and the trainers beaten', () => {
    expect(parse(seaglassSave())).toMatchObject({ levelCap: 100, difficulty: 'normal' });
    expect(parse(flags([0x266])).levelCap).toBe(15);
    const save = parse(flags([0x266, 0x867, 0x868, 0x500 + 265]));
    expect(save).toMatchObject({ levelCap: 24, difficulty: 'hard', beatenTrainers: [265] });
    expect(trainers.splits.map(({ cap }) => cap)).toEqual(EMERALD_SEAGLASS_CAPS);
  });

  it('is edited, and written back byte for byte when nothing changes', () => {
    const bytes = seaglassSave();
    const opened = SaveFileWriter.open(bytes);
    if (!opened.ok) throw new Error(opened.reason);
    expect(opened.editor.toBytes()).toEqual(bytes);

    const editor = createSaveEditor(opened.editor, db);
    const save = parse(bytes);
    let magnemite = editor.setNatureAndShiny(save.pc[0], { nature: 3, shiny: true });
    magnemite = editor.setBall(magnemite, 0);
    editor.setNickname(magnemite, 'TwelveLetter');
    editor.setLevel(save.team[0], 16);

    const after = parse(opened.editor.toBytes());
    expect(after.pc[0]).toMatchObject({
      ...{ nature: 3, isShiny: true, ball: 0, nickname: 'TwelveLetter' },
    });
    expect(after.team[0]).toMatchObject({ speciesId: TREECKO, level: 16 });
  });
});
