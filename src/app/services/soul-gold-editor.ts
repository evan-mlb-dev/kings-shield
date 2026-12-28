import { EmeraldImperiumEditor } from './emerald-imperium-editor';
import { PARTY } from './run-and-bun-parser';
import { range } from './save-editor';
import { fromPlain, pcOffset, SOUL_GOLD_BOXES, SOUL_GOLD_MON, toPlain } from './soul-gold-format';
import { soulGoldShiny } from './soul-gold-parser';

/** Edits a SoulGold save: the Pokémon of Emerald Imperium, in a shape and in places of its own */
export class SoulGoldEditor extends EmeraldImperiumEditor {
  protected override readonly boxes = SOUL_GOLD_BOXES.count;
  protected override readonly shinyOdds = soulGoldShiny(this.writer.bytes, this.writer.sections);

  protected override readMon(offsets: readonly number[]): Uint8Array {
    return toPlain(this.load(offsets));
  }

  protected override writeMon(offsets: readonly number[], plain: Uint8Array): void {
    this.store(offsets, fromPlain(plain));
  }

  protected override partyOffsets(slot: number): number[] {
    const start = this.writer.sectionOffset(1) + PARTY + (slot - 1) * SOUL_GOLD_MON.party;
    return range(SOUL_GOLD_MON.party).map((i) => start + i);
  }

  protected override boxOffsets(index: number): number[] {
    const start = SOUL_GOLD_BOXES.first + index * SOUL_GOLD_MON.box;
    return range(SOUL_GOLD_MON.box).map((i) => pcOffset(this.writer.sections, start + i));
  }
}
