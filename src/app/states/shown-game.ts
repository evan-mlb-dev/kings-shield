import { computed, inject, Injectable } from '@angular/core';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { EDITION_NAMES, type EliteReduxEdition } from '../shared/elite-redux-edition';
import { GAME_NAMES, type GameId } from '../services/save-file-parser';
import { GameStateService } from './game-state';

export interface GameChoice {
  key: string;
  game: GameId;
  edition?: EliteReduxEdition;
  label: string;
}

/** Every game and version the site has the data of */
export const GAME_CHOICES: readonly GameChoice[] = [
  { key: 'radical-red', game: 'radical-red', label: GAME_NAMES['radical-red'] },
  { key: 'unbound', game: 'unbound', label: GAME_NAMES.unbound },
  ...(['2.65-final', '2.65.5'] as const).map((edition) => ({
    key: `elite-redux ${edition}`,
    game: 'elite-redux' as const,
    edition,
    label: `Elite Redux ${EDITION_NAMES[edition]}`,
  })),
  { key: 'renegade-platinum', game: 'renegade-platinum', label: GAME_NAMES['renegade-platinum'] },
  { key: 'run-and-bun', game: 'run-and-bun', label: GAME_NAMES['run-and-bun'] },
];

const keyOf = (game: GameId, edition: EliteReduxEdition | null | undefined) =>
  game === 'elite-redux' ? `elite-redux ${edition ?? '2.65.5'}` : game;

/** The game whose data the site shows: the one of the save, or another to look at its Dex */
@Injectable({ providedIn: 'root' })
export class ShownGame {
  private readonly db = inject(PokemonDb);
  private readonly gameState = inject(GameStateService);

  readonly key = computed(() => keyOf(this.db.game(), this.db.edition()));
  readonly label = computed(() => GAME_CHOICES.find((c) => c.key === this.key())?.label ?? '');

  /** The game and version of the loaded save, when the site shows another */
  readonly saveGame = computed(() => {
    const save = this.gameState.pkmnData();
    if (!save) return null;
    const key = keyOf(save.game ?? 'radical-red', save.edition);
    return key === this.key() ? null : GAME_CHOICES.find((c) => c.key === key)!;
  });

  show(key: string): Promise<void> {
    const choice = GAME_CHOICES.find((c) => c.key === key);
    return choice ? this.db.useGame(choice.game, choice.edition) : Promise.resolve();
  }

  backToSave(): Promise<void> {
    const game = this.saveGame();
    return game ? this.show(game.key) : Promise.resolve();
  }
}
