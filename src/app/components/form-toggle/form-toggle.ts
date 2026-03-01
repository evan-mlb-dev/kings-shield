import { Component, ElementRef, inject, input, signal } from '@angular/core';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';

export interface FormOption {
  speciesId: number;
  name: string;
}

/** Elite Redux: shows the forms of a Pokémon. View only, the form cannot be changed. */
@Component({
  selector: 'app-form-toggle',
  imports: [PokemonSprite],
  host: {
    '(document:mousedown)': 'onDocumentClick($event)',
    '(keydown.escape)': 'open.set(false)',
  },
  template: `
    <button
      type="button"
      class="pill"
      title="See its forms"
      [attr.aria-expanded]="open()"
      (click)="toggle()"
    >
      <span aria-hidden="true">⇄</span> Form
    </button>
    @if (open()) {
      <div class="menu" [class.right]="alignRight()" role="list" aria-label="Forms (view only)">
        @for (form of forms(); track form.speciesId) {
          <div
            role="listitem"
            class="option"
            [class.current]="form.speciesId === value()"
            [attr.aria-current]="form.speciesId === value() ? 'true' : null"
          >
            <app-pokemon-sprite [speciesId]="form.speciesId" [name]="form.name" [shiny]="shiny()" />
            {{ form.name }}
          </div>
        }
      </div>
    }
  `,
  styleUrl: './form-toggle.scss',
})
export class FormToggle {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Every form, the base one first */
  readonly forms = input.required<readonly FormOption[]>();
  /** Current species */
  readonly value = input.required<number>();
  readonly shiny = input(false);

  protected readonly open = signal(false);
  /** No room on the right: the list opens to the left */
  protected readonly alignRight = signal(false);

  protected toggle(): void {
    const { left } = this.host.nativeElement.getBoundingClientRect();
    this.alignRight.set(left > innerWidth / 2);
    this.open.update((open) => !open);
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (!this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
}
