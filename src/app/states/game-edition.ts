import { inject, Injectable } from '@angular/core';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import type { ParsedSave } from '../services/save-file-parser';
import { type EliteReduxEdition, withEdition } from '../shared/elite-redux-edition';
import type { GameEdition } from '../shared/game-edition';
import { type PlatinumEdition, platinumEditionOf } from '../shared/platinum-edition';

const STORAGE_KEYS = {
  'elite-redux': 'king_shield_elite_redux_editions',
  'renegade-platinum': 'king_shield_renegade_platinum_editions',
} as const;
type EditionGame = keyof typeof STORAGE_KEYS;

const runOf = (save: ParsedSave) => `${save.trainerId}-${save.secretId}`;

function read(game: EditionGame): Record<string, GameEdition | undefined> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS[game]) ?? '{}');
  } catch {
    return {};
  }
}

/** Which version of its game the loaded save is read with: Elite Redux, Renegade Platinum */
@Injectable({ providedIn: 'root' })
export class GameEditionState {
  private readonly db = inject(PokemonDb);

  /** Loads the data of the game of a save, and of its version */
  async prepare(save: ParsedSave): Promise<ParsedSave> {
    if (save.game === 'renegade-platinum') return this.preparePlatinum(save);
    if (save.game !== 'elite-redux') {
      await this.db.useGame(save.game ?? 'radical-red');
      return save;
    }
    // Most saves tell it; for the others, it is the last one known for this run, then the newest
    const known = (save.edition ?? read('elite-redux')[runOf(save)]) as
      EliteReduxEdition | undefined;
    const edition = known ?? '2.65-final';
    await this.db.useGame('elite-redux', edition);
    if (known && !save.editionGuessed) this.remember('elite-redux', save, known);
    return { ...withEdition(save, edition), editionGuessed: !known || !!save.editionGuessed };
  }

  /** The version picked for this run, then the one its Pokémon tell, then the usual one */
  private async preparePlatinum(save: ParsedSave): Promise<ParsedSave> {
    const known = read('renegade-platinum')[runOf(save)] ?? (await this.platinumEdition(save));
    const edition = known ?? 'complete';
    await this.db.useGame('renegade-platinum', edition);
    return { ...save, edition, editionGuessed: !known };
  }

  private async platinumEdition(save: ParsedSave): Promise<PlatinumEdition | undefined> {
    const [classic, complete] = await Promise.all([
      import('../data/renegade-platinum/game-data.json'),
      import('../data/renegade-platinum/complete.json'),
    ]);
    const mons = [...save.team, ...save.pc];
    return platinumEditionOf(mons, classic.default.species, complete.default.species);
  }

  /** Renegade Platinum: the player tells which version this run is played with */
  pick(save: ParsedSave, edition: GameEdition): ParsedSave {
    this.remember('renegade-platinum', save, edition);
    return { ...save, edition, editionGuessed: false };
  }

  private remember(game: EditionGame, save: ParsedSave, edition: GameEdition): void {
    try {
      const editions = { ...read(game), [runOf(save)]: edition };
      localStorage.setItem(STORAGE_KEYS[game], JSON.stringify(editions));
    } catch {
      // Storage unavailable: only matters for the saves that do not tell their version
    }
  }
}
