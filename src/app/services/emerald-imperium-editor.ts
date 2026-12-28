import { imperiumBallId } from '../shared/balls';
import {
  IMPERIUM_BITS,
  IMPERIUM_DATA_SIZE,
  IMPERIUM_PC,
  IMPERIUM_SHINY,
} from './emerald-imperium-parser';
import { MON, RunAndBunEditor } from './run-and-bun-editor';
import { encodeText, type MonBytes, natureOf, SaveEditError, writableName } from './save-editor';
import type { ParsedPokemon } from './save-file-parser';

/** The language in the low 3 bits, then what a mint changed in the nature */
const NATURE = 0x12;
/** The HP lost in the PC, and in bit 14 whether the shininess is the other way round */
const LOST_HP = 0x1e;
const OTHER_SHININESS = 0x4000;
const BALL = 0x2a;

/** Edits an Emerald Imperium save: Pokémon stored as Run & Bun does, with fewer bits for each number */
export class EmeraldImperiumEditor extends RunAndBunEditor {
  protected override readonly bits = IMPERIUM_BITS;
  protected override readonly pcFirstSection: number = IMPERIUM_PC;
  protected override readonly sectionDataSize: number = IMPERIUM_DATA_SIZE;
  protected override readonly nicknameLength = 12;
  protected readonly shinyOdds: number = IMPERIUM_SHINY;

  override defaultName(speciesId: number): string {
    return writableName(this.lookup.species.get(speciesId)?.name ?? '', 12, encodeText);
  }

  /** The save holds both next to the personality, which stays */
  override setNatureAndShiny(
    mon: ParsedPokemon,
    change: { nature?: number; shiny?: boolean },
  ): ParsedPokemon {
    const nature = change.nature ?? natureOf(mon);
    const shiny = change.shiny ?? mon.isShiny;
    if (!Number.isInteger(nature) || nature < 0 || nature > 24) {
      throw new SaveEditError(`Unknown nature #${nature}.`);
    }
    if (nature === natureOf(mon) && shiny === mon.isShiny) return mon;
    return this.edit(mon, (bytes) => {
      const language = bytes.getU8(NATURE) & 7;
      bytes.setU8(NATURE, language | (((mon.personality % 25) ^ nature) << 3));
      if (shiny !== mon.isShiny) bytes.setU16(LOST_HP, bytes.getU16(LOST_HP) ^ OTHER_SHININESS);
      return { ...mon, nature, isShiny: shiny };
    });
  }

  override setBall(mon: ParsedPokemon, ball: number): ParsedPokemon {
    const id = imperiumBallId(ball);
    if (!id) throw new SaveEditError(`Unknown ball #${ball}.`);
    return this.edit(mon, (bytes) => {
      bytes.setU8(BALL, (bytes.getU8(BALL) & 0xc0) | id);
      return { ...mon, ball };
    });
  }

  /** The last two letters sit above the experience and the ball */
  protected override writeNickname(bytes: MonBytes, encoded: readonly number[]): void {
    super.writeNickname(bytes, encoded.slice(0, 10));
    const [eleventh, twelfth] = encoded.slice(10);
    const experience = bytes.getU32(MON.experience) & ~(0xff << 21);
    bytes.setU32(MON.experience, (experience | (eleventh << 21)) >>> 0);
    bytes.setU16(BALL, (bytes.getU16(BALL) & ~(0xff << 6)) | (twelfth << 6));
  }

  protected override shinyWith(bytes: MonBytes, trainerId: number, secretId: number): boolean {
    const unlike = trainerId ^ secretId ^ bytes.getU16(0) ^ bytes.getU16(2);
    return unlike < this.shinyOdds !== !!(bytes.getU16(LOST_HP) & OTHER_SHININESS);
  }

  protected override heal(bytes: MonBytes): void {
    bytes.setU16(LOST_HP, bytes.getU16(LOST_HP) & OTHER_SHININESS);
    // Its status, above the markings
    bytes.setU8(MON.markings, bytes.getU8(MON.markings) & 15);
  }
}
