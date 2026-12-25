import { computed, Directive, inject } from '@angular/core';
import { GameStateService, pokemonKey } from '../../states/game-state';
import { PrioritiesState } from '../../states/priorities';

/** Removes the priority of every Pokémon of the save. Without any, only its room stays */
@Directive({
  selector: 'button[appClearPriorities]',
  host: {
    type: 'button',
    title: 'Remove the priority of every Pokémon, team and PC',
    '[style.visibility]': "any() ? null : 'hidden'",
    '[style.display]': "priorities.enabled() ? null : 'none'",
    '(click)': 'priorities.clear(keys())',
  },
})
export class ClearPriorities {
  private readonly gameState = inject(GameStateService);
  protected readonly priorities = inject(PrioritiesState);
  protected readonly keys = computed(() =>
    [...this.gameState.team(), ...this.gameState.pc(), ...this.gameState.fainted()].map(pokemonKey),
  );
  protected readonly any = computed(() => this.priorities.any(this.keys()));
}
