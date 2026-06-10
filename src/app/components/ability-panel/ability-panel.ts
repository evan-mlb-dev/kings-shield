import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import type { Innate } from '../../services/pokemon.models';
import type { AbilityPart } from '../../shared/ability-parts';
import type { ArchetypeId } from '../../shared/archetypes';
import { ArchetypeIcon } from '../../shared/icons/archetype-icon';

export interface AbilityChoiceOption {
  choice: number;
  name: string;
  description: string;
  /** The abilities it combines */
  parts?: readonly AbilityPart[];
  archetype?: ArchetypeId | null;
}

/** Elite Redux: one ability out of three, plus the innates that are always active */
@Component({
  selector: 'app-ability-panel',
  imports: [NgTemplateOutlet, ArchetypeIcon],
  template: `
    <div class="line">
      <span class="label">
        <span id="abilities-label">Ability</span>
        @if (mega(); as mega) {
          <b class="mega" [title]="megaHint()">{{ mega.form }}</b>
        }
      </span>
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
            <b>
              @if (option.archetype; as archetype) {
                <app-archetype-icon [archetype]="archetype" />
              }
              {{ option.name }}
            </b>
            <ng-container
              [ngTemplateOutlet]="text"
              [ngTemplateOutletContext]="{ $implicit: option.description, parts: option.parts }"
            />
          </button>
        }
      </div>
    </div>
    <div class="line">
      <span class="label">
        <span title="Always active, on top of the chosen ability">Innates</span>
        @if (mega(); as mega) {
          <b class="mega" [title]="megaHint()">{{ mega.form }}</b>
        }
      </span>
      <div class="list">
        @for (innate of innates(); track $index) {
          <div class="entry" [class.locked]="!innate.unlocked" [title]="innate.ability.description">
            <b>
              @if (innate.ability.archetype; as archetype) {
                <app-archetype-icon [archetype]="archetype" />
              }
              {{ innate.ability.name }}
              @if (!innate.unlocked) {
                <span class="unlock">Level {{ innate.level }}</span>
              }
            </b>
            <ng-container
              [ngTemplateOutlet]="text"
              [ngTemplateOutletContext]="{
                $implicit: innate.ability.description,
                parts: innate.ability.parts,
              }"
            />
          </div>
        } @empty {
          <span class="none">{{
            innatesKnown() ? 'None' : 'Randomized: see them in the game'
          }}</span>
        }
      </div>
    </div>

    <ng-template #text let-description let-parts="parts">
      <span class="description">{{ description }}</span>
      @for (part of parts; track part.name) {
        <span class="part"
          ><i>{{ part.name }}</i> {{ part.description }}</span
        >
      }
    </ng-template>
  `,
  styleUrl: './ability-panel.scss',
})
export class AbilityPanel {
  readonly options = input.required<readonly AbilityChoiceOption[]>();
  readonly value = input.required<number>();
  readonly innates = input.required<readonly Innate[]>();
  readonly innatesKnown = input(true);
  /** What its item makes it in battle: the abilities and innates are then those of this form */
  readonly mega = input<{ name: string; form: string } | null>(null);
  protected readonly megaHint = computed(
    () => `Those of ${this.mega()?.name}, once it has changed in battle with its item`,
  );
  readonly valueChange = output<number>();
}
