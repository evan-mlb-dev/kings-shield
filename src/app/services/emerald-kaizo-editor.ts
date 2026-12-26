import { MON, RunAndBunEditor } from './run-and-bun-editor';
import { type AbilityChoice, SaveEditError } from './save-editor';
import type { ParsedPokemon } from './save-file-parser';
import { EMERALD_BALL_COUNT } from '../shared/balls';

/** In the word of the IVs */
const SECOND_ABILITY = 0x80000000;
const BALL_BIT = 11;

/** Edits an Emerald Kaizo save: Pokémon stored as Run & Bun does, but for the ability and the ball */
export class EmeraldKaizoEditor extends RunAndBunEditor {
  override setAbility(mon: ParsedPokemon, ability: AbilityChoice): ParsedPokemon {
    const abilityIds = this.lookup.species.get(mon.speciesId)?.abilityIds ?? [];
    if (![0, 1].includes(ability) || !abilityIds[1 + ability]) {
      throw new SaveEditError('This species does not have this ability.');
    }
    return this.edit(mon, (bytes) => {
      const others = bytes.getU32(MON.ivWord) & ~SECOND_ABILITY;
      bytes.setU32(MON.ivWord, (others | (ability ? SECOND_ABILITY : 0)) >>> 0);
      return { ...mon, abilitySlot: ability };
    });
  }

  override setSpecies(mon: ParsedPokemon, speciesId: number): ParsedPokemon {
    const edited = super.setSpecies(mon, speciesId);
    // The game gives no ability at all to a second one its species does not have
    const second = this.lookup.species.get(speciesId)?.abilityIds?.[2];
    return edited.abilitySlot && !second ? this.setAbility(edited, 0) : edited;
  }

  override setBall(mon: ParsedPokemon, ball: number): ParsedPokemon {
    if (!Number.isInteger(ball) || ball < 0 || ball >= EMERALD_BALL_COUNT) {
      throw new SaveEditError(`Unknown ball #${ball}.`);
    }
    return this.edit(mon, (bytes) => {
      const others = bytes.getU16(MON.origins) & ~(15 << BALL_BIT);
      bytes.setU16(MON.origins, others | ((ball + 1) << BALL_BIT));
      return { ...mon, ball };
    });
  }
}
