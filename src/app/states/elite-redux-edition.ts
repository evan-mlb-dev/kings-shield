import { inject, Injectable } from '@angular/core';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import type { ParsedSave } from '../services/save-file-parser';
import { type EliteReduxEdition, withEdition } from '../shared/elite-redux-edition';

const STORAGE_KEY = 'king_shield_elite_redux_editions';

const runOf = (save: ParsedSave) => `${save.trainerId}-${save.secretId}`;

function read(): Record<string, EliteReduxEdition> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

/** Which version of Elite Redux the loaded save is read with */
@Injectable({ providedIn: 'root' })
export class EliteReduxEditionState {
  private readonly db = inject(PokemonDb);

  /**
   * Loads the data of the game of a save, and of its version. Most saves tell it; for the others,
   * it is the last one known for this run, then the newest.
   */
  async prepare(save: ParsedSave): Promise<ParsedSave> {
    if (save.game !== 'elite-redux') {
      await this.db.useGame(save.game ?? 'radical-red');
      return save;
    }
    const known = save.edition ?? read()[runOf(save)];
    const edition = known ?? '2.65-final';
    await this.db.useGame('elite-redux', edition);
    if (known && !save.editionGuessed) this.remember(save, known);
    return { ...withEdition(save, edition), editionGuessed: !known || !!save.editionGuessed };
  }

  private remember(save: ParsedSave, edition: EliteReduxEdition): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...read(), [runOf(save)]: edition }));
    } catch {
      // Storage unavailable: only matters for the saves that do not tell their version
    }
  }
}
