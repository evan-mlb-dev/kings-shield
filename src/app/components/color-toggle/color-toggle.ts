import { Component, ElementRef, inject, input, output, signal } from '@angular/core';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';
import type { SpriteTint } from '../../shared/individual-colors';

export interface ColorOption {
  name: string;
  /** Personality that gives this color */
  personality: number;
  tint: SpriteTint;
  current: boolean;
}

/** Elite Redux: the Individual Colors a Pokémon can have */
@Component({
  selector: 'app-color-toggle',
  imports: [PokemonSprite],
  host: {
    '(document:mousedown)': 'onDocumentClick($event)',
    '(keydown.escape)': 'open.set(false)',
  },
  template: `
    <button
      type="button"
      class="pill"
      aria-haspopup="menu"
      title="Change its colors"
      [attr.aria-expanded]="open()"
      (click)="toggle()"
    >
      <span aria-hidden="true">◐</span> Colors
    </button>
    @if (open()) {
      <div class="menu" [class.right]="alignRight()" role="menu" aria-label="Colors">
        @if (colors().length) {
          <div class="colors">
            @for (color of colors(); track color.name) {
              <button
                type="button"
                role="menuitemradio"
                class="option color"
                [attr.aria-checked]="color.current"
                (click)="pick(color)"
              >
                <app-pokemon-sprite
                  [speciesId]="speciesId()"
                  [name]="color.name"
                  [shiny]="shiny()"
                  [shinyTier]="shinyTier()"
                  [tint]="color.tint"
                />
                {{ color.name }}
              </button>
            }
          </div>
        }
        @if (note(); as note) {
          <p class="note">{{ note }}</p>
        }
      </div>
    }
  `,
  styleUrls: ['../form-toggle/form-toggle.scss', './color-toggle.scss'],
})
export class ColorToggle {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly speciesId = input.required<number>();
  readonly colors = input.required<readonly ColorOption[]>();
  readonly note = input<string | null>(null);
  readonly shiny = input(false);
  readonly shinyTier = input(1);
  readonly colorChange = output<ColorOption>();

  protected readonly open = signal(false);
  /** No room on the right: the list opens to the left */
  protected readonly alignRight = signal(false);

  protected toggle(): void {
    const { left } = this.host.nativeElement.getBoundingClientRect();
    this.alignRight.set(left > innerWidth / 2);
    this.open.update((open) => !open);
  }

  /** Stays open: several colors can be tried in a row */
  protected pick(color: ColorOption): void {
    if (!color.current) this.colorChange.emit(color);
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (!this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
}
