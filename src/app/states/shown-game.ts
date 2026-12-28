import { computed, inject, Injectable } from '@angular/core';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { EDITION_NAMES } from '../shared/elite-redux-edition';
import type { GameEdition } from '../shared/game-edition';
import { PLATINUM_EDITION_NAMES } from '../shared/platinum-edition';
import { GAME_NAMES, type GameId } from '../services/save-file-parser';
import { GameEditionState } from './game-edition';
import { GameStateService } from './game-state';

export interface GameChoice {
  key: string;
  game: GameId;
  edition?: GameEdition;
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
  ...(['complete', 'classic'] as const).map((edition) => ({
    key: `renegade-platinum ${edition}`,
    game: 'renegade-platinum' as const,
    edition,
    label: `${GAME_NAMES['renegade-platinum']} ${PLATINUM_EDITION_NAMES[edition]}`,
  })),
  { key: 'run-and-bun', game: 'run-and-bun', label: GAME_NAMES['run-and-bun'] },
  { key: 'emerald-kaizo', game: 'emerald-kaizo', label: GAME_NAMES['emerald-kaizo'] },
  { key: 'emerald-imperium', game: 'emerald-imperium', label: GAME_NAMES['emerald-imperium'] },
  { key: 'emerald-seaglass', game: 'emerald-seaglass', label: GAME_NAMES['emerald-seaglass'] },
  { key: 'soul-gold', game: 'soul-gold', label: GAME_NAMES['soul-gold'] },
];

const keyOf = (game: GameId, edition: GameEdition | null | undefined) => {
  if (game === 'elite-redux') return `elite-redux ${edition ?? '2.65.5'}`;
  return game === 'renegade-platinum' ? `${game} ${edition ?? 'classic'}` : game;
};

/** The game whose data the site shows: the one of the save, or another to look at its Dex */
@Injectable({ providedIn: 'root' })
export class ShownGame {
  private readonly db = inject(PokemonDb);
  private readonly gameState = inject(GameStateService);
  private readonly editions = inject(GameEditionState);

  readonly key = computed(() => keyOf(this.db.game(), this.db.edition()));
  readonly label = computed(() => GAME_CHOICES.find((c) => c.key === this.key())?.label ?? '');

  /** The game and version of the loaded save, when the site shows another */
  readonly saveGame = computed(() => {
    const save = this.gameState.pkmnData();
    if (!save) return null;
    const key = keyOf(save.game ?? 'radical-red', save.edition);
    return key === this.key() ? null : GAME_CHOICES.find((c) => c.key === key)!;
  });

  /** A Renegade Platinum save does not name its version: the one picked is also that of the save */
  async show(key: string): Promise<void> {
    const choice = GAME_CHOICES.find((c) => c.key === key);
    if (!choice) return;
    await this.db.useGame(choice.game, choice.edition);
    const save = this.gameState.pkmnData();
    if (save?.game !== 'renegade-platinum' || choice.game !== save.game) return;
    if (choice.edition !== save.edition || save.editionGuessed)
      this.gameState.replaceSaveData(this.editions.pick(save, choice.edition!), new Map());
  }

  backToSave(): Promise<void> {
    const game = this.saveGame();
    return game ? this.show(game.key) : Promise.resolve();
  }
}
