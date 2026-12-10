import { Component, ElementRef, inject, input, model, signal } from '@angular/core';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';
import type { SpriteTint } from '../../shared/individual-colors';
import { SHINY_TIERS } from '../../shared/shiny-tiers';

/** Shiny button of the Elite Redux species that have several shinies: opens their list */
@Component({
  selector: 'app-shiny-tier-toggle',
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
      title="Choose its shininess"
      [attr.aria-expanded]="open()"
      [attr.aria-pressed]="value() > 0"
      (click)="toggle()"
    >
      <span class="star" aria-hidden="true">★</span>
      {{ (value() > 1 && tiers[value()].sprites) || 'Shiny' }}
    </button>
    @if (open()) {
      <div class="menu" [class.right]="alignRight()" role="menu" aria-label="Shininess">
        @for (tier of choices(); track tier) {
          <button
            type="button"
            role="menuitemradio"
            class="option"
            [attr.aria-checked]="tier === value()"
            (click)="pick(tier)"
          >
            <app-pokemon-sprite
              [speciesId]="speciesId()"
              [shiny]="tier > 0"
              [shinyTier]="tier"
              [tint]="tint()"
            />
            {{ tiers[tier].label }}
          </button>
        }
      </div>
    }
  `,
  styleUrls: ['../form-toggle/form-toggle.scss', './shiny-tier-toggle.scss'],
})
export class ShinyTierToggle {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly speciesId = input.required<number>();
  /** Indexes of SHINY_TIERS */
  readonly choices = input.required<readonly number[]>();
  readonly tint = input<SpriteTint | null>(null);
  readonly value = model.required<number>();

  protected readonly tiers = SHINY_TIERS;
  protected readonly open = signal(false);
  protected readonly alignRight = signal(false);

  protected toggle(): void {
    const { left } = this.host.nativeElement.getBoundingClientRect();
    this.alignRight.set(left > innerWidth / 2);
    this.open.update((open) => !open);
  }

  protected pick(tier: number): void {
    this.open.set(false);
    this.value.set(tier);
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (!this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
}
