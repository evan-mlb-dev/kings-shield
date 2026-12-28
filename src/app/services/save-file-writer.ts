import { DATA_SIZE, eliteReduxSections } from './elite-redux-parser';
import { imperiumSections } from './emerald-imperium-parser';
import { emeraldGame } from './emerald-kaizo-parser';
import { platinumBlocks, SAVE_SIZE, updatePlatinumChecksums } from './platinum-format';
import { GAME_SIGNATURES } from './save-file-parser';
import { sectionChecksum } from './section-checksum';
import {
  PC_LAST,
  PC_MIDDLE,
  soulGoldSections,
  soulGoldSize,
  updatePcChecksums,
} from './soul-gold-format';
const SECTION_SIZE = 0x1000;
const SECTIONS_PER_BLOCK = 14;
const BLOCK_SIZE = SECTIONS_PER_BLOCK * SECTION_SIZE;
const ID_OFFSET = 0xff4;
const CHECKSUM_OFFSET = 0xff6;
const SIGNATURE_OFFSET = 0xff8;
const INDEX_OFFSET = 0xffc;
const MIN_SAVE_SIZE = 2 * BLOCK_SIZE;

const SECTION_13_SIZES = Array.from({ length: (0x52c - 0x450) / 4 + 1 }, (_, i) => 0x450 + i * 4);

// The largest first: both fit while the end is empty, and what is written there has to count
const CHECKSUM_SIZES: Readonly<Record<number, readonly number[]>> = {
  0: [0xf24],
  1: [0xff0, 0xf80],
  2: [0xff0, 0xf80],
  3: [0xff0, 0xf80],
  4: [0xd98],
  5: [0xff0, 0xf80],
  6: [0xff0, 0xf80],
  7: [0xff0, 0xf80],
  8: [0xff0, 0xf80],
  9: [0xff0, 0xf80],
  10: [0xff0, 0xf80],
  11: [0xff0, 0xf80],
  12: [0xff0, 0xf80],
  13: SECTION_13_SIZES,
};

export { sectionChecksum };

export type SaveOpenResult = { ok: true; editor: SaveFileWriter } | { ok: false; reason: string };

export class SaveFileWriter {
  readonly bytes: Uint8Array;
  readonly view: DataView;

  private constructor(
    bytes: Uint8Array,
    /** Section ID -> offset in the file, for the active block */
    readonly sections: ReadonlyMap<number, number>,
    private readonly checksumSizes: ReadonlyMap<number, number>,
    readonly isEliteRedux: boolean,
    /** Two blocks (general, storage) instead of sections */
    readonly isPlatinum = false,
    /** The game, when it has the Emerald layout and encrypted Pokémon */
    readonly emerald: ReturnType<typeof emeraldGame> | 'emerald-imperium' | 'soul-gold' = null,
  ) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  static open(original: Uint8Array): SaveOpenResult {
    if (original.length < MIN_SAVE_SIZE) {
      return { ok: false, reason: 'This file is too small to be a Radical Red save.' };
    }
    const bytes = original.slice();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    if (original.length >= SAVE_SIZE) {
      const blocks = platinumBlocks(view);
      return blocks
        ? { ok: true, editor: new SaveFileWriter(bytes, blocks, new Map(), false, true) }
        : { ok: false, reason: 'No valid save block found in this file.' };
    }

    const soulGold = soulGoldSections(view);
    if (soulGold) return SaveFileWriter.openSoulGold(bytes, view, soulGold);

    const imperium = imperiumSections(view);
    const eliteRedux = imperium ? null : eliteReduxSections(view);
    const oneBlock = eliteRedux ?? imperium;
    const sections = oneBlock ?? activeSections(view);
    if (!sections) {
      return { ok: false, reason: 'No complete save block found in this file.' };
    }
    // The game clears each section before writing it: the zeros after its data change nothing
    const emerald = imperium
      ? 'emerald-imperium'
      : eliteRedux
        ? null
        : emeraldGame(bytes, sections);

    // Emerald Seaglass leaves a byte after the data of its first section
    const emeraldSizes = emerald === 'emerald-seaglass' ? [0xf80] : [0xff0];
    const sizes = new Map<number, number>();
    for (const [id, offset] of sections) {
      const stored = view.getUint16(offset + CHECKSUM_OFFSET, true);
      const size = (
        oneBlock ? [DATA_SIZE] : emerald ? emeraldSizes : (CHECKSUM_SIZES[id] ?? [])
      ).find((s) => sectionChecksum(view, offset, s) === stored);
      if (size === undefined) {
        return {
          ok: false,
          reason: `Section ${id} has a checksum this editor does not understand: editing is disabled to protect the save.`,
        };
      }
      sizes.set(id, size);
    }
    return {
      ok: true,
      editor: new SaveFileWriter(bytes, sections, sizes, !!eliteRedux, false, emerald),
    };
  }

  private static openSoulGold(
    bytes: Uint8Array,
    view: DataView,
    sections: ReadonlyMap<number, number>,
  ): SaveOpenResult {
    if (!sections.has(PC_LAST) || !sections.has(PC_MIDDLE))
      return { ok: false, reason: 'The PC of this save is not complete: save once more in game.' };
    const sizes = new Map([...sections.keys()].map((id) => [id, soulGoldSize(id)]));
    for (const [id, offset] of sections)
      if (
        sectionChecksum(view, offset, sizes.get(id)!) !==
        view.getUint16(offset + CHECKSUM_OFFSET, true)
      )
        return {
          ok: false,
          reason: `Section ${id} has a wrong checksum: editing is disabled to protect the save.`,
        };
    return {
      ok: true,
      editor: new SaveFileWriter(bytes, sections, sizes, false, false, 'soul-gold'),
    };
  }

  /** Offset in the file of a section of the active block */
  sectionOffset(id: number): number {
    const offset = this.sections.get(id);
    if (offset === undefined) throw new Error(`Section ${id} not found`);
    return offset;
  }

  updateChecksums(): void {
    if (this.isPlatinum) {
      updatePlatinumChecksums(this.view, this.sections);
      return;
    }
    if (this.emerald === 'soul-gold') updatePcChecksums(this.view, this.sections);
    for (const [id, offset] of this.sections) {
      const size = this.checksumSizes.get(id)!;
      this.view.setUint16(offset + CHECKSUM_OFFSET, sectionChecksum(this.view, offset, size), true);
    }
  }

  toBytes(): Uint8Array {
    this.updateChecksums();
    return this.bytes.slice();
  }
}

function activeSections(view: DataView): Map<number, number> | null {
  let best: { index: number; sections: Map<number, number> } | null = null;
  for (let block = 0; block < 2; block++) {
    const sections = new Map<number, number>();
    let index = 0;
    for (let i = 0; i < SECTIONS_PER_BLOCK; i++) {
      const offset = block * BLOCK_SIZE + i * SECTION_SIZE;
      const id = view.getUint16(offset + ID_OFFSET, true);
      if (!GAME_SIGNATURES.has(view.getUint32(offset + SIGNATURE_OFFSET, true))) continue;
      if (id >= SECTIONS_PER_BLOCK) continue;
      sections.set(id, offset);
      index = view.getUint32(offset + INDEX_OFFSET, true);
    }
    if (sections.size !== SECTIONS_PER_BLOCK) continue;
    if (!best || index > best.index) best = { index, sections };
  }
  return best?.sections ?? null;
}
