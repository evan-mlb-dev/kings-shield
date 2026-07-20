import { Component, computed, ElementRef, inject, input, output, signal } from '@angular/core';
import type { Ability } from '../../services/pokemon.models';
import type { Target } from '../../shared/elite-redux-personality';
import type { ComboChoice } from '../../states/save-editor-session';
import { AbilitySearch } from '../ability-search/ability-search';
import { RandomInnates } from '../random-innates/random-innates';

/** The ability and the three innates */
const MOST = 4;

/** Elite Redux: abilities wanted together, in any order, then the ways this Pokémon can have them */
@Component({
  selector: 'app-combo-search',
  imports: [AbilitySearch, RandomInnates],
  template: `
    <button type="button" class="open" [attr.aria-expanded]="open()" (click)="open.set(!open())">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5L20 20M10.5 8v5M8 10.5h5"
        />
      </svg>
      Find a combo
    </button>
    @if (open() && innatesOff()) {
      <app-random-innates [on]="false" (answer)="answer($event)" />
    } @else if (open()) {
      <div class="popup" role="dialog" aria-label="Find a combo">
        <p class="hint">Pick 2 to 4 abilities, in any order: ability or innate does not matter.</p>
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
        <div class="found" aria-live="polite">
          @if (wanted().length > 1) {
            @for (combo of found(); track $index) {
              <button
                type="button"
                class="combo"
                [disabled]="combo.current"
                (click)="choose(combo)"
              >
                @for (part of combo.parts; track part.target) {
                  <span class="part" [class.asked]="part.wanted">
                    <i>{{ place(part.target) }}</i> <b>{{ part.name }}</b>
                  </span>
                }
                @if (combo.current) {
                  <em>It has this one</em>
                }
              </button>
            } @empty {
              <p class="none">
                This Pokémon cannot have them together. Remove one, or try another Pokémon or the
                other gender: your picks stay here.
              </p>
            }
          }
        </div>
      </div>
    }
  `,
  styleUrl: './combo-search.scss',
  host: {
    '(document:mousedown)': 'onDocumentClick($event)',
    '(keydown.escape)': 'open.set(false)',
  },
})
export class ComboSearch {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly abilities = input.required<readonly Ability[]>();
  /** Only called with two or more, once the list is open */
  readonly find = input.required<(ids: readonly number[]) => readonly ComboChoice[]>();
  readonly pick = output<ComboChoice>();
  /** The innates are not random yet: asks first */
  readonly innatesOff = input(false);
  readonly innatesAccept = output();

  protected readonly most = MOST;
  protected readonly open = signal(false);
  /** Kept from one Pokémon to the next, to look for one that can have them */
  protected readonly wanted = signal<readonly Ability[]>([]);
  protected readonly left = computed(() =>
    this.abilities().filter((a) => !this.wanted().some((w) => w.id === a.id)),
  );
  protected readonly found = computed(() => this.find()(this.wanted().map((a) => a.id)));

  protected place(target: Target): string {
    return target === 'ability' ? 'Ability' : `Innate ${target + 1}`;
  }

  /** Then straight on to the search */
  protected answer(yes: boolean): void {
    if (yes) this.innatesAccept.emit();
    else this.open.set(false);
  }

  protected add(ability: Ability): void {
    this.wanted.update((all) => [...all, ability]);
  }

  protected remove(ability: Ability): void {
    this.wanted.update((all) => all.filter((a) => a.id !== ability.id));
  }

  protected choose(combo: ComboChoice): void {
    this.open.set(false);
    this.pick.emit(combo);
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }
}
