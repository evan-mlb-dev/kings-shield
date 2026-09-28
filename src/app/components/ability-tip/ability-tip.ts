import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { Component, computed, ElementRef, inject, input, OnDestroy, signal } from '@angular/core';
import type { Ability } from '../../services/pokemon.models';

let nextId = 0;

/** What an ability does, over the element that names it; and whether the calc counts it */
@Component({
  selector: '[app-ability-tip]',
  imports: [OverlayModule],
  template: `
    <ng-content />
    <ng-template
      cdkConnectedOverlay
      [cdkConnectedOverlayOrigin]="host"
      [cdkConnectedOverlayOpen]="open() && !!ability()"
      [cdkConnectedOverlayPositions]="positions"
      [cdkConnectedOverlayPush]="true"
    >
      @if (ability(); as ability) {
        <div
          class="ability-tooltip"
          role="tooltip"
          [id]="id"
          [class.on]="on() === true"
          [class.off]="on() === false"
        >
          <div class="head">
            <b>{{ ability.name }}</b>
            <span class="state">{{ label() }}</span>
          </div>
          @if (ability.description) {
            <p>{{ ability.description }}</p>
          }
          @for (part of ability.parts; track part.name) {
            <p class="part">
              <b>{{ part.name }}</b> {{ part.description }}
            </p>
          }
          @if (hint(); as hint) {
            <p class="hint">{{ hint }}</p>
          }
        </div>
      }
    </ng-template>
  `,
  host: {
    '[attr.aria-describedby]': 'open() ? id : null',
    '(mouseenter)': 'openSoon()',
    '(mouseleave)': 'close()',
    '(focusin)': 'open.set(true)',
    '(focusout)': 'close()',
    '(keydown.escape)': 'close()',
  },
  styles: `
    .ability-tooltip {
      --tip-color: var(--primary-color);

      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 300px;
      padding: 12px 14px;
      font-size: 0.72rem;
      line-height: 1.45;
      color: #e8e8f0;
      pointer-events: none;
      background: var(--bg-dark);
      border: 1px solid color-mix(in srgb, var(--tip-color) 70%, transparent);
      border-top: 3px solid var(--tip-color);
      border-radius: 10px;
      box-shadow: 0 10px 30px rgb(0 0 0 / 60%);

      &.on {
        --tip-color: var(--accent);
      }

      &.off {
        --tip-color: #77778a;
      }
    }

    .head {
      display: flex;
      gap: 8px;
      align-items: center;
      font-size: 0.85rem;
    }

    .state {
      flex-shrink: 0;
      padding: 1px 8px;
      margin-left: auto;
      font-size: 0.65rem;
      text-transform: uppercase;
      background: color-mix(in srgb, var(--tip-color) 45%, transparent);
      border-radius: 999px;
    }

    p {
      margin: 0;
      white-space: pre-line;
    }

    .part {
      padding-left: 8px;
      color: rgb(255 255 255 / 70%);
      border-left: 2px solid rgb(var(--accent-rgb) / 45%);

      b {
        color: var(--accent);
      }
    }

    .hint {
      padding-top: 6px;
      color: var(--accent);
      border-top: 1px solid rgb(255 255 255 / 10%);
    }
  `,
})
export class AbilityTip implements OnDestroy {
  readonly ability = input.required<Ability | null>({ alias: 'app-ability-tip' });
  /** For those the player switches on and off */
  readonly on = input<boolean>();
  /** On, but the other Pokémon is immune to it */
  readonly blocked = input(false);

  protected readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly id = `ability-tip-${nextId++}`;
  protected readonly open = signal(false);
  private timer: ReturnType<typeof setTimeout> | undefined;

  protected readonly label = computed(() => {
    if (this.on() === undefined) return 'Always on';
    if (!this.on()) return 'Off';
    return this.blocked() ? 'Blocked' : 'On';
  });
  protected readonly hint = computed(() => {
    if (this.on() === undefined) return null;
    if (!this.on()) return 'Not counted in the damage. Click to switch it on.';
    return this.blocked()
      ? 'Does nothing: the other Pokémon is immune to it.'
      : 'Counted in the damage. Click to switch it off.';
  });

  /** Above the name: the damage under it stays in view while switching. Below without room */
  protected readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -6 },
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 6 },
  ];

  protected openSoon(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.open.set(true), 350);
  }

  protected close(): void {
    clearTimeout(this.timer);
    this.open.set(false);
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }
}
