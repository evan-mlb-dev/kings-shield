import { computed, Directive, inject } from '@angular/core';
import { GameStateService, pokemonKey } from '../../states/game-state';
import { PrioritiesState } from '../../states/priorities';

/** A button that removes the priority of every Pokémon of the save */
@Directive({
  selector: 'button[appClearPriorities]',
  host: {
    type: 'button',
    title: 'Remove the priority of every Pokémon, team and PC',
    '[disabled]': '!any()',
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
