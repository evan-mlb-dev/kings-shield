import { Component, computed, input, output } from '@angular/core';
import type { Pokemon } from '../../services/pokemon.models';
import { type LearnableMove, tmLabel } from '../../shared/learnset';
import { MoveRow } from '../move-row/move-row';

/** A move of the recommended build the Pokémon does not know: shown, but not in the save */
@Component({
  selector: 'app-move-reminder',
  imports: [MoveRow],
  template: `
    @let wanted = learnable();
    <app-move-row [move]="wanted.move" [mon]="mon()" [hint]="title()" [compact]="true" />
    @if (wanted.available) {
      <button type="button" class="badge learn" [title]="title()" (click)="learn.emit()">
        Learn
      </button>
    } @else {
      <span class="badge" role="note" [title]="title()" [attr.aria-label]="title()"
        >⚠ {{ when() }}</span
      >
    }
    <button
      type="button"
      class="dismiss"
      title="Remove this reminder"
      [attr.aria-label]="'Remove the reminder of ' + wanted.move.name"
      (click)="dismiss.emit()"
    >
      ×
    </button>
  `,
  styles: `
    :host {
      display: flex;
      gap: 6px;
      align-items: center;
      min-height: 32px;
    }

    app-move-row {
      flex: 1;
      min-width: 0;
      min-height: inherit;
      filter: grayscale(1);
      opacity: 0.45;
    }

    .badge {
      box-sizing: border-box;
      flex-shrink: 0;
      width: 66px;
      padding: 3px 0;
      font: inherit;
      font-size: 0.62rem;
      font-weight: 700;
      color: #f0c060;
      text-align: center;
      white-space: nowrap;
      background: rgb(240 192 96 / 14%);
      border: 1px solid rgb(240 192 96 / 55%);
      border-radius: 999px;
    }

    .learn {
      color: #0d2b14;
      cursor: pointer;
      background: #7ee08a;
      border-color: #7ee08a;
    }

    .dismiss {
      padding: 0 2px;
      font: inherit;
      font-size: 0.95rem;
      line-height: 1;
      color: inherit;
      cursor: pointer;
      background: none;
      border: none;
      opacity: 0.5;

      &:hover {
        color: #ff8a82;
        opacity: 1;
      }
    }
  `,
})
export class MoveReminder {
  readonly learnable = input.required<LearnableMove>();
  readonly mon = input<Pokemon | null>(null);
  /** It can have it now, and the player wants it */
  readonly learn = output<void>();
  readonly dismiss = output<void>();

  /** The first way to get it: "Lv 45", "TM12", "Tutor" */
  protected readonly when = computed(() => {
    const { level, tm } = this.learnable();
    if (level) return `Lv ${level}`;
    return tm ? tmLabel(tm) : 'Tutor';
  });

  protected readonly title = computed(() => {
    const { move, available, note, tutorPlace } = this.learnable();
    return available
      ? `${move.name} can be learned now (${note})`
      : `Reminder only: ${move.name} is not on the Pokémon, nor in the save. Not yet: ${note}` +
          (tutorPlace ? ` (${tutorPlace})` : '');
  });
}
