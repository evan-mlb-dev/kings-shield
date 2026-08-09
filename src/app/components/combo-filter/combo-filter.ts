import { Component, computed, ElementRef, inject, input, model, signal } from '@angular/core';
import type { Ability } from '../../services/pokemon.models';
import { COMBO_SIZE } from '../../shared/elite-redux-combos';
import { AbilitySearch } from '../ability-search/ability-search';

/** Elite Redux: the abilities wanted together, to find the Pokémon that can have them */
@Component({
  selector: 'app-combo-filter',
  imports: [AbilitySearch],
  template: `
    <button
      type="button"
      class="open"
      [class.active]="wanted().length"
      [title]="summary()"
      [attr.aria-expanded]="open()"
      (click)="open.set(!open())"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5L20 20M10.5 8v5M8 10.5h5"
        />
      </svg>
      <span class="summary">{{ summary() || 'Find a combo' }}</span>
    </button>
    @if (open()) {
      <div class="popup" role="dialog" aria-label="Find a combo">
        @if (unrestricted() !== null) {
          <div class="modes" role="radiogroup" aria-label="Abilities to look at">
            @for (mode of modes; track mode.label) {
              <button
                type="button"
                role="radio"
                [attr.aria-checked]="mode.value === unrestricted()"
                (click)="unrestricted.set(mode.value)"
              >
                {{ mode.label }}
              </button>
            }
          </div>
        }
        <p class="hint">
          {{
            unrestricted() === null
              ? 'Builds that have them all, as ability or innates, then every Pokémon that can have them.'
              : unrestricted()
                ? 'Pokémon that can have them all with random abilities and innates, as in the Unrestricted mode of the Save Editor.'
                : 'Pokémon that have them all by themselves: their innates, and one of their abilities.'
          }}
        </p>
        @if (wanted().length) {
          <ul class="wanted">
            @for (ability of wanted(); track ability.id) {
              <li>
                <button
                  type="button"
                  [attr.aria-label]="'Remove ' + ability.name"
                  [title]="ability.description"
                  (click)="remove(ability)"
                >
                  {{ ability.name }} <span aria-hidden="true">✕</span>
                </button>
              </li>
            }
          </ul>
        }
        @if (wanted().length < most) {
          <app-ability-search label="Add one: any name" [abilities]="left()" (pick)="add($event)" />
        }
        <div class="end">
          <span role="status">{{ wanted().length ? count() + ' ' + noun() : '' }}</span>
          <button type="button" class="done" (click)="open.set(false)">Done</button>
        </div>
      </div>
    }
  `,
  styleUrls: ['../combo-search/combo-search.scss', './combo-filter.scss'],
  host: {
    '(document:mousedown)': 'onDocumentClick($event)',
    '(keydown.escape)': 'open.set(false)',
  },
})
export class ComboFilter {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly abilities = input.required<readonly Ability[]>();
  readonly wanted = model.required<readonly Ability[]>();
  /** null: not asked, it looks at builds */
  readonly unrestricted = model<boolean | null>(null);
  /** Found, with the other filters */
  readonly count = input.required<number>();
  readonly noun = input('Pokémon');

  protected readonly modes = [
    { label: 'Legal', value: false },
    { label: 'Unrestricted', value: true },
  ];
  protected readonly most = COMBO_SIZE;
  protected readonly open = signal(false);
  protected readonly summary = computed(() =>
    this.wanted()
      .map((a) => a.name)
      .join(' + '),
  );
  protected readonly left = computed(() =>
    this.abilities().filter((a) => !this.wanted().some((w) => w.id === a.id)),
  );

  protected add(ability: Ability): void {
    this.wanted.update((all) => [...all, ability]);
  }

  protected remove(ability: Ability): void {
    this.wanted.update((all) => all.filter((a) => a.id !== ability.id));
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }
}
