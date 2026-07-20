import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import type { Ability, Innate } from '../../services/pokemon.models';
import type { AbilityPart } from '../../shared/ability-parts';
import type { ArchetypeId } from '../../shared/archetypes';
import type { Target } from '../../shared/elite-redux-personality';
import type { ComboChoice, Compatible } from '../../states/save-editor-session';
import { AbilitySearch } from '../ability-search/ability-search';
import { ComboSearch } from '../combo-search/combo-search';
import { RandomInnates } from '../random-innates/random-innates';
import { ArchetypeIcon } from '../../shared/icons/archetype-icon';

export interface AbilityChoiceOption {
  choice: number;
  name: string;
  description: string;
  /** The abilities it combines */
  parts?: readonly AbilityPart[];
  archetype?: ArchetypeId | null;
}

/** Choice of the ability that is not one of its own */
export const OTHER_ABILITY = -1;

/** Elite Redux: one ability out of three, plus the innates that are always active */
@Component({
  selector: 'app-ability-panel',
  imports: [AbilitySearch, ArchetypeIcon, ComboSearch, NgTemplateOutlet, RandomInnates],
  template: `
    @if (choosable().length || innatesOffered()) {
      <div class="line">
        <span class="label">Combo</span>
        <div class="list">
          <app-combo-search
            [abilities]="abilities()"
            [find]="combos()"
            [innatesOff]="innatesOffered()"
            (innatesAccept)="innatesAccept.emit()"
            (pick)="comboChange.emit($event)"
          />
        </div>
      </div>
    }
    <div class="line">
      <span class="label">
        <span id="abilities-label">Ability</span>
        @if (mega(); as mega) {
          <b class="mega" [title]="megaHint()">{{ mega.form }}</b>
        }
      </span>
      <div class="list" role="radiogroup" aria-labelledby="abilities-label">
        @if (unrestricted()) {
          <app-ability-search
            [abilities]="abilities()"
            [compatible]="fittingAbilities"
            [value]="value() === OTHER ? (other()?.id ?? null) : null"
            (pick)="otherChange.emit($event)"
          />
        }
        @for (option of shown(); track option.choice) {
          <div class="slot">
            <button
              type="button"
              role="radio"
              class="entry"
              [class.lockable]="lockable('ability') && option.choice === value()"
              [attr.aria-checked]="option.choice === value()"
              [title]="option.description"
              (click)="choose(option.choice)"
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

            @if (lockable('ability') && option.choice === value()) {
              <ng-container
                [ngTemplateOutlet]="lock"
                [ngTemplateOutletContext]="{ $implicit: 'ability', name: option.name }"
              />
            }
          </div>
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
      <div
        class="list"
        [attr.role]="choosable().length ? 'radiogroup' : null"
        [attr.aria-label]="choosable().length ? 'Innate to replace' : null"
      >
        @if (choosable().length) {
          <app-ability-search
            kind="innate"
            [label]="'Innate ' + (slot() + 1) + ': any name'"
            [abilities]="abilities()"
            [compatible]="fittingInnates"
            [value]="replaced()?.ability?.id ?? null"
            (pick)="pickInnate($event)"
          />
          <p class="hint">Select the innate to replace. What is locked stays.</p>
        }
        @if (innatesOffered()) {
          <div class="offer" (keydown.escape)="asking.set(false)" (focusout)="onFocusOut($event)">
            <button
              type="button"
              class="unlock-innates"
              [attr.aria-expanded]="asking()"
              (click)="asking.set(!asking())"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01"
                />
              </svg>
              Choose custom innates
            </button>
            @if (asking()) {
              <app-random-innates [on]="false" (answer)="answer($event)" />
            }
          </div>
          <p class="hint">Turns on random innates for this run.</p>
        }
        @for (innate of innates(); track innate.slot) {
          <div class="slot">
            @if (choosable().includes(innate.slot)) {
              <button
                type="button"
                role="radio"
                class="entry target lockable"
                [class.locked]="!innate.unlocked"
                [attr.aria-checked]="innate.slot === slot()"
                [title]="innate.ability.description"
                (click)="slot.set(innate.slot)"
              >
                <ng-container
                  [ngTemplateOutlet]="card"
                  [ngTemplateOutletContext]="{ $implicit: innate }"
                />
              </button>
              <ng-container
                [ngTemplateOutlet]="lock"
                [ngTemplateOutletContext]="{ $implicit: innate.slot, name: innate.ability.name }"
              />
            } @else {
              <div
                class="entry"
                [class.locked]="!innate.unlocked"
                [title]="innate.ability.description"
              >
                <ng-container
                  [ngTemplateOutlet]="card"
                  [ngTemplateOutletContext]="{ $implicit: innate }"
                />
              </div>
            }
          </div>
        } @empty {
          <span class="none">{{
            innatesKnown() ? 'None' : 'Randomized: see them in the game'
          }}</span>
        }
      </div>
    </div>

    <ng-template #card let-innate>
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
    </ng-template>

    <ng-template #lock let-target let-name="name">
      <button
        type="button"
        class="lock"
        [attr.aria-pressed]="locks().has(target)"
        [attr.aria-label]="'Keep ' + name"
        [title]="
          locks().has(target)
            ? 'Locked: it stays when you pick another one'
            : 'Not locked: it may be drawn again when you pick another one'
        "
        (click)="lockToggle.emit(target)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="5" y="11" width="14" height="9" rx="2" />
          <path
            [attr.d]="locks().has(target) ? 'M8 11V8a4 4 0 0 1 8 0v3' : 'M8 11V7a4 4 0 0 1 7.6-1.7'"
          />
        </svg>
      </button>
    </ng-template>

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

  /** Unrestricted mode: every ability, and the last one given out of its own, first in the list */
  readonly abilities = input<readonly Ability[]>([]);
  readonly other = input<Ability | null>(null);
  readonly unrestricted = input(false);
  readonly otherChange = output<Ability>();
  /** The innates that can be picked: their slots, 0 to 2 */
  readonly choosable = input<readonly number[]>([]);
  /** They can be picked once the run has them random */
  readonly innatesOffered = input(false);
  readonly innatesAccept = output();
  protected readonly asking = signal(false);
  readonly innateChange = output<{ slot: number; ability: Ability }>();
  /** What stays when another one is picked */
  readonly locks = input<ReadonlySet<Target>>(new Set<Target>());
  readonly abilityLockable = input(false);
  readonly lockToggle = output<Target>();
  /** What can be given without losing what is locked; worked out when a list opens */
  readonly compatible = input<(target: Target) => Compatible | null>(() => null);
  /** Every way to have some abilities together */
  readonly combos = input<(ids: readonly number[]) => readonly ComboChoice[]>(() => []);
  readonly comboChange = output<ComboChoice>();
  /** Another Pokémon: back to its first innate */
  readonly owner = input('');

  /** The innate to replace */
  protected readonly slot = linkedSignal<{ owner: string; choosable: readonly number[] }, number>({
    source: () => ({ owner: this.owner(), choosable: this.choosable() }),
    computation: ({ owner, choosable }, previous) =>
      previous?.source.owner === owner && choosable.includes(previous.value)
        ? previous.value
        : (choosable[0] ?? 0),
  });
  protected readonly replaced = computed(() => this.innates().find((i) => i.slot === this.slot()));
  protected readonly fittingAbilities = computed(() => this.compatible()('ability'));
  protected readonly fittingInnates = computed(() => this.compatible()(this.slot()));

  protected lockable(target: Target): boolean {
    return target === 'ability'
      ? this.abilityLockable() && this.choosable().length > 0
      : this.choosable().includes(target);
  }

  /** Then on to the next one that is not locked */
  protected pickInnate(ability: Ability): void {
    const slot = this.slot();
    this.innateChange.emit({ slot, ability });
    const free = this.choosable().filter((s) => s !== slot && !this.locks().has(s));
    this.slot.set(free.find((s) => s > slot) ?? free[0] ?? slot);
  }

  protected readonly shown = computed<readonly AbilityChoiceOption[]>(() => {
    const other = this.other();
    return other ? [{ ...other, choice: OTHER_ABILITY }, ...this.options()] : this.options();
  });

  protected answer(yes: boolean): void {
    this.asking.set(false);
    if (yes) this.innatesAccept.emit();
  }

  protected onFocusOut(event: FocusEvent): void {
    const inside = (event.currentTarget as HTMLElement).contains(event.relatedTarget as Node);
    if (!inside) this.asking.set(false);
  }

  protected readonly OTHER = OTHER_ABILITY;

  protected choose(choice: number): void {
    const other = this.other();
    if (choice === this.value()) return;
    if (choice !== OTHER_ABILITY) this.valueChange.emit(choice);
    else if (other) this.otherChange.emit(other);
  }
}
