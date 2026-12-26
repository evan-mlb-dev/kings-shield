import { TestBed } from '@angular/core/testing';
import trainers from '../data/emerald-imperium/trainers.json';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { createSaveEditor } from './elite-redux-editor';
import { EMERALD_IMPERIUM_CAPS } from './emerald-imperium-parser';
import { encodeMon } from './run-and-bun-editor';
import { SaveFileParser } from './save-file-parser';
import { SaveFileWriter, sectionChecksum } from './save-file-writer';

const KEY = 0x5a17c3e9;
const SIZE = 0xff4;
const [RHYHORN, FLETCHINDER, MAGNEMITE] = [111, 662, 81];

/** A save with its layout: a Rhyhorn in the team, a Magnemite in the PC, a bag */
function imperiumSave(change: (block1: (at: number) => number, view: DataView) => void = () => {}) {
  const bytes = new Uint8Array(0x20000).fill(0xff);
  const view = new DataView(bytes.buffer);
  for (let id = 0; id < 28; id++) {
    bytes.fill(0, id * 0x1000, (id + 1) * 0x1000);
    view.setUint16(id * 0x1000 + 0xff4, id, true);
    view.setUint32(id * 0x1000 + 0xff8, 0x08012025, true);
    view.setUint32(id * 0x1000 + 0xffc, 1, true);
  }
  // An address of block 1, over sections 1 to 16
  const block1 = (at: number) => (1 + Math.floor(at / SIZE)) * 0x1000 + (at % SIZE);
  bytes.set([0xbb, 0xbc, 0xff], 0); // AB
  view.setUint32(0x0a, 0x22221111, true);
  view.setUint32(0x44, KEY, true);

  const mon = (species: number) => {
    const data = new Uint8Array(100);
    const plain = new DataView(data.buffer);
    plain.setUint32(0, 0x12345679, true);
    plain.setUint32(4, 0x22221111, true);
    data.fill(0xff, 0x08, 0x12);
    data.fill(0xff, 0x14, 0x1b);
    data[0x12] = 2;
    // A Tera type above the species
    plain.setUint16(0x20, species | (5 << 11), true);
    plain.setUint32(0x24, 200, true);
    data[0x2a] = 1; // Poké Ball
    plain.setUint16(0x2c, 33, true);
    data[0x34] = 35;
    plain.setUint32(0x48, 0x3fffffff, true);
    data[0x54] = 5;
    return encodeMon(data);
  };
  view.setUint32(block1(0x234), 1, true);
  bytes.set(mon(RHYHORN), block1(0x238));
  bytes.set(mon(MAGNEMITE).subarray(0, 80), 17 * 0x1000 + 4);
  change(block1, view);
  for (let id = 0; id < 28; id++) {
    view.setUint16(id * 0x1000 + 0xff6, sectionChecksum(view, id * 0x1000, SIZE), true);
  }
  return bytes;
}

const parse = (bytes: Uint8Array) => new SaveFileParser().parseSaveFile(bytes.slice().buffer)!;

describe('Pokémon Emerald Imperium save', () => {
  let db: PokemonDb;
  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('emerald-imperium');
  });
  afterEach(() => db.useGame('radical-red'));

  it('is read: the team, the PC, the ball and the Tera type left aside', () => {
    const save = parse(imperiumSave());
    expect(save).toMatchObject({ game: 'emerald-imperium', trainerId: 0x1111, secretId: 0x2222 });
    expect(save.team).toHaveLength(1);
    expect(save.team[0]).toMatchObject({ speciesId: RHYHORN, level: 5, ball: 3, isShiny: false });
    expect(save.pc[0]).toMatchObject({ speciesId: MAGNEMITE, box: 1, slot: 1 });
  });

  it('knows the Badges, the difficulty and the randomizer', () => {
    expect(parse(imperiumSave())).toMatchObject({ levelCap: 15, difficulty: 'normal' });
    expect(parse(imperiumSave()).randomizer).toMatchObject({ species: false, abilities: false });
    const later = imperiumSave((block1, view) => {
      for (const flag of [0x264, 0x265, 0x500 + 5]) {
        const at = block1(0x19c4 + (flag >> 3));
        view.setUint8(at, view.getUint8(at) | (1 << (flag & 7)));
      }
      view.setUint16(block1(0x1af0 + 2 * 0xdc), 1, true);
      view.setUint16(block1(0x1af0 + 2 * 0x52), 2, true);
    });
    const save = parse(later);
    expect(save.difficulty).toBe('easy');
    expect(save.beatenTrainers).toEqual([5]);
    expect(save.randomizer).toMatchObject({
      ...{ species: true, abilities: true },
      wild: { game: 'emerald-imperium', otId: 0x22221111, mode: 2 },
    });
    expect(trainers.splits.map(({ cap }) => cap)).toEqual(EMERALD_IMPERIUM_CAPS);
  });

  it('is edited, and written back byte for byte when nothing changes', () => {
    const bytes = imperiumSave();
    const opened = SaveFileWriter.open(bytes);
    if (!opened.ok) throw new Error(opened.reason);
    expect(opened.editor.toBytes()).toEqual(bytes);

    const editor = createSaveEditor(opened.editor, db);
    const save = parse(bytes);
    const { personality } = save.pc[0];
    let magnemite = editor.setNatureAndShiny(save.pc[0], { nature: 3, shiny: true });
    magnemite = editor.setTrainerId(magnemite, 7, 8);
    magnemite = editor.setBall(magnemite, 0);
    editor.setNickname(magnemite, 'TwelveLetter');
    let bird = editor.setSpecies(save.team[0], FLETCHINDER);
    bird = editor.setNickname(bird, editor.defaultName(FLETCHINDER));
    editor.setLevel(bird, 16);

    const after = parse(opened.editor.toBytes());
    expect(after.pc[0]).toMatchObject({
      ...{ personality, nature: 3, isShiny: true, trainerId: 7, secretId: 8, ball: 0 },
      ...{ nickname: 'TwelveLetter', experience: save.pc[0].experience },
    });
    expect(after.team[0]).toMatchObject({
      ...{ speciesId: FLETCHINDER, level: 16, ball: 3, nickname: 'Fletchinder' },
    });
  });
});
