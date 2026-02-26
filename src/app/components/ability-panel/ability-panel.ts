import { Component, input, output } from '@angular/core';
import type { Innate } from '../../services/pokemon.models';

export interface AbilityChoiceOption {
  choice: number;
  name: string;
  description: string;
}

/** Elite Redux: one ability out of three, plus the innates that are always active */
@Component({
  selector: 'app-ability-panel',
  template: `
    <div class="line">
      <span class="label" id="abilities-label">Ability</span>
      <div class="list" role="radiogroup" aria-labelledby="abilities-label">
        @for (option of options(); track option.choice) {
          <button
            type="button"
            role="radio"
            class="entry"
            [attr.aria-checked]="option.choice === value()"
            [title]="option.description"
            (click)="valueChange.emit(option.choice)"
          >
            <b>{{ option.name }}</b>
            <span class="description">{{ option.description }}</span>
          </button>
        }
      </div>
    </div>
    <div class="line">
      <span class="label" title="Always active, on top of the chosen ability">Innates</span>
      <div class="list">
        @for (innate of innates(); track $index) {
          <div
            class="entry innate"
            [class.locked]="!innate.unlocked"
            [title]="innate.ability.description"
          >
            <b>
              {{ innate.ability.name }}
              @if (!innate.unlocked) {
                <span class="unlock">Level {{ innate.level }}</span>
              }
            </b>
            <span class="description">{{ innate.ability.description }}</span>
          </div>
        } @empty {
          <span class="none">{{
            innatesKnown() ? 'None' : 'Randomized: see them in the game'
          }}</span>
        }
      </div>
    </div>
  `,
  styleUrl: './ability-panel.scss',
})
export class AbilityPanel {
  readonly options = input.required<readonly AbilityChoiceOption[]>();
  readonly value = input.required<number>();
  readonly innates = input.required<readonly Innate[]>();
  readonly innatesKnown = input(true);
  readonly valueChange = output<number>();
}
