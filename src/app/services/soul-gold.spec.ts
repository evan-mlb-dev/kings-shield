import { TestBed } from '@angular/core/testing';
import hard from '../data/soul-gold/trainers-hard.json';
import trainers from '../data/soul-gold/trainers.json';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { createSaveEditor } from './elite-redux-editor';
import { SaveFileParser } from './save-file-parser';
import { SaveFileWriter, sectionChecksum } from './save-file-writer';
import {
  fromPlain,
  pcOffset,
  SOUL_GOLD_BOXES,
  SOUL_GOLD_MON,
  soulGoldSections,
  soulGoldSize,
  toPlain,
  updatePcChecksums,
} from './soul-gold-format';
import { SOUL_GOLD_CAPS } from './soul-gold-parser';

const KEY = 0xc3e9;
const [CYNDAQUIL, MAREEP, POTION] = [155, 179, 28];
const SLOTS = SOUL_GOLD_BOXES.count * 30;

/** The 96 bytes of a Pokémon in the party, the first 68 in the PC */
function mon(species: number, personality = 0x12345679) {
  const data = new Uint8Array(96);
  const view = new DataView(data.buffer);
  view.setUint32(0, personality, true);
  view.setUint32(4, 0x22221111, true);
  data.fill(0xff, 0x08, 0x14);
  data[0x14] = 2;
  data[0x15] = 2;
  data.fill(0xff, 0x16, 0x1d);
  view.setUint16(0x20, species, true);
  view.setUint16(0x22, 1 << 10, true); // Poké Ball
  view.setUint32(0x24, 200, true);
  view.setUint16(0x2c, 33, true);
  data[0x34] = 35;
  view.setUint32(0x40, 0x3fffffff, true);
  data[0x50] = 5;
  return data;
}

/** A save with its layout, the second of the file: a Cyndaquil in the team, a PC full of Mareep */
function soulGoldSave(
  change: (block1: (at: number) => number, view: DataView) => void = () => {},
  counter = 1,
) {
  const bytes = new Uint8Array(0x20000).fill(0xff);
  const view = new DataView(bytes.buffer);
  const half = counter & 1;
  const start = half * 14;
  const footer = (sector: number, id: number) => {
    bytes.fill(0, sector * 0x1000, (sector + 1) * 0x1000);
    view.setUint16(sector * 0x1000 + 0xff4, id, true);
    view.setUint32(sector * 0x1000 + 0xff8, 0x21325842, true);
    view.setUint32(sector * 0x1000 + 0xffc, counter, true);
  };
  for (let id = 0; id < 14; id++) footer(start + id, id);
  for (const id of [28 + half, 30 + half]) footer(id, id);
  const sections = soulGoldSections(view)!;
  const block1 = (at: number) => sections.get(1 + Math.floor(at / 0xf80))! + (at % 0xf80);

  const trainer = sections.get(0)!;
  bytes.set([0xbb, 0xbc, 0xff], trainer); // AB
  view.setUint32(trainer + 0x0a, 0x22221111, true);
  view.setUint16(trainer + 0xb4, KEY, true);
  bytes[trainer + 0x17] = 1 << 1;
  view.setUint32(block1(0x234), 1, true);
  bytes.set(mon(CYNDAQUIL), block1(0x238));
  for (let at = 0x548; at < 0xf0c; at += 4) view.setUint16(block1(at + 2), KEY, true);
  view.setUint16(block1(0x548), POTION, true);
  view.setUint16(block1(0x54a), KEY ^ 2, true);
  for (let k = 0; k < SLOTS; k++)
    mon(MAREEP, 0x1000 + k)
      .subarray(0, SOUL_GOLD_MON.box)
      .forEach((byte, i) => {
        bytes[pcOffset(sections, SOUL_GOLD_BOXES.first + k * SOUL_GOLD_MON.box + i)] = byte;
      });
  change(block1, view);
  updatePcChecksums(view, sections);
  for (const [id, at] of sections)
    view.setUint16(at + 0xff6, sectionChecksum(view, at, soulGoldSize(id)), true);
  return bytes;
}

const parse = (bytes: Uint8Array) => new SaveFileParser().parseSaveFile(bytes.slice().buffer)!;
const flags = (list: number[], counter?: number) =>
  soulGoldSave((block1, view) => {
    for (const flag of list) {
      const at = block1(0x1898 + (flag >> 3));
      view.setUint8(at, view.getUint8(at) | (1 << (flag & 7)));
    }
    view.setUint16(block1(0x1b40 + 2 * 0x23), 1, true);
  }, counter);

describe('Pokémon SoulGold save', () => {
  let db: PokemonDb;
  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('soul-gold');
  });
  afterEach(() => db.useGame('radical-red'));

  it('keeps every bit of a Pokémon through the layout of the other games', () => {
    for (const size of [SOUL_GOLD_MON.box, SOUL_GOLD_MON.party])
      for (let seed = 1; seed < 40; seed++) {
        const own = Uint8Array.from({ length: size }, (_, i) => (seed * 97 + i * 61 + i * i) & 255);
        own[0x26] &= 0x1f; // Experience never goes that high
        // Never used by the game
        own.fill(0, 0x44, Math.min(size, 0x4c));
        if (size === SOUL_GOLD_MON.box) own[0x3f] = 0;
        expect(fromPlain(toPlain(own))).toEqual(own);
      }
  });

  it('is read in the first or the second half of the file, its whole PC included', () => {
    for (const counter of [1, 2]) {
      const save = parse(soulGoldSave(undefined, counter));
      expect(save).toMatchObject({ game: 'soul-gold', trainerId: 0x1111, secretId: 0x2222 });
      expect(save.team[0]).toMatchObject({ speciesId: CYNDAQUIL, level: 5, isShiny: false });
      expect(save.pc.length).toBe(SLOTS);
      expect(save.pc.every(({ speciesId }) => speciesId === MAREEP)).toBe(true);
      expect(save.pc.at(-1)).toMatchObject({ box: 21, slot: 30 });
      expect(save.bagItems).toEqual([POTION]);
    }
  });

  it('knows the level cap, the difficulty, the starter and the trainers beaten', () => {
    expect(parse(soulGoldSave())).toMatchObject({ levelCap: 12, difficulty: 'normal' });
    const save = parse(flags([0x993, 0x994, 0x500 + 19]));
    expect(save).toMatchObject({ levelCap: 26, starter: 1, beatenTrainers: [19] });
    const free = soulGoldSave((_, view) => {
      const trainer = soulGoldSections(view)!.get(0)!;
      view.setUint8(trainer + 0x16, 8);
      view.setUint8(trainer + 0x17, 0);
    });
    expect(parse(free)).toMatchObject({ levelCap: 100, difficulty: 'hard' });
    for (const { splits } of [trainers, hard])
      expect(splits.map(({ cap }) => cap)).toEqual(SOUL_GOLD_CAPS);
  });

  it('is edited, and written back byte for byte when nothing changes', () => {
    const bytes = soulGoldSave();
    const opened = SaveFileWriter.open(bytes);
    if (!opened.ok) throw new Error(opened.reason);
    expect(opened.editor.toBytes()).toEqual(bytes);

    const editor = createSaveEditor(opened.editor, db);
    const save = parse(bytes);
    // In each part of the PC, those over two sectors included
    const places = save.pc.filter((_, k) => k % 29 === 0 || k > 500);
    for (const one of places) {
      const changed = editor.setNatureAndShiny(one, { nature: 3, shiny: true });
      editor.setNickname(editor.setBall(changed, 0), 'TwelveLetter');
    }
    editor.setLevel(save.team[0], 16);

    const out = opened.editor.toBytes();
    expect(SaveFileWriter.open(out).ok).toBe(true);
    const after = parse(out);
    expect(after.team[0]).toMatchObject({ speciesId: CYNDAQUIL, level: 16 });
    expect(after.pc.length).toBe(SLOTS);
    after.pc.forEach((one, k) => {
      const changed = k % 29 === 0 || k > 500;
      expect(one.speciesId).toBe(MAREEP);
      expect(one.nickname === 'TwelveLetter' && one.nature === 3 && one.isShiny).toBe(changed);
    });
    // What the game checks before it loads the PC
    const view = new DataView(out.buffer, out.byteOffset);
    const sections = soulGoldSections(view)!;
    const kept = view.getUint32(pcOffset(sections, 8), true);
    updatePcChecksums(view, sections);
    expect(view.getUint32(pcOffset(sections, 8), true)).toBe(kept);
    expect(kept).not.toBe(new DataView(bytes.buffer).getUint32(pcOffset(sections, 8), true));
  });
});
