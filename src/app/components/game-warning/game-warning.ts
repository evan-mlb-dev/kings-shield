import { Component, computed, effect, ElementRef, inject, signal, viewChild } from '@angular/core';
import { ShownGame } from '../../states/shown-game';

/** Asks to show the game of the save again, before editing it with the data of another */
@Component({
  selector: 'app-game-warning',
  template: `
    @if (asking(); as saveGame) {
      <div class="backdrop" (click)="keep()"></div>
      <div
        class="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="game-warning-title"
        aria-describedby="game-warning-text"
      >
        <h2 id="game-warning-title">Not the game of your save</h2>
        <p id="game-warning-text" class="text">
          Your save is from {{ saveGame.label }}, but the site shows {{ shown.label() }}. Edits
          would use the wrong Pokémon, moves and abilities, so the download is off.
        </p>
        <button #back type="button" class="back" (click)="shown.backToSave()">
          Back to {{ saveGame.label }}
        </button>
        <button type="button" class="keep" (click)="keep()">Keep {{ shown.label() }}</button>
      </div>
    }
  `,
  styleUrl: './game-warning.scss',
  host: { '(document:keydown.escape)': 'keep()' },
})
export class GameWarning {
  protected readonly shown = inject(ShownGame);
  /** The game shown the last time it was kept */
  private readonly kept = signal<string | null>(null);
  protected readonly asking = computed(() =>
    this.kept() === this.shown.key() ? null : this.shown.saveGame(),
  );

  private readonly back = viewChild<ElementRef<HTMLButtonElement>>('back');
  private readonly focusOnOpen = effect(() => {
    const button = this.back()?.nativeElement;
    if (button) queueMicrotask(() => button.focus());
  });

  protected keep(): void {
    if (this.asking()) this.kept.set(this.shown.key());
  }
}
