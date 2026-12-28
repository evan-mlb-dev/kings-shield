import { EmeraldImperiumEditor } from './emerald-imperium-editor';
import { SEAGLASS_SHINY } from './emerald-seaglass-parser';

/** Edits an Emerald Seaglass save: the Pokémon of Emerald Imperium in the sections of Emerald */
export class EmeraldSeaglassEditor extends EmeraldImperiumEditor {
  protected override readonly pcFirstSection = 5;
  protected override readonly sectionDataSize = 0xf80;
  protected override readonly shinyOdds = SEAGLASS_SHINY;
}
