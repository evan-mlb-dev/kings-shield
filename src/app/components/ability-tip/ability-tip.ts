import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { Component, computed, ElementRef, inject, input, OnDestroy, signal } from '@angular/core';
import { type Tip, TipCard } from '../tip-card/tip-card';

/** ms the pointer stays before it shows: long enough to cross the page without any */
const DELAY = 525;

let nextId = 0;

/** What an ability, an item, a move, a status, a weather or a terrain does, over the element that names it; and whether the calc counts it */
@Component({
  selector: '[app-ability-tip]',
  imports: [OverlayModule, TipCard],
  template: `
    <ng-content />
    <ng-template
      cdkConnectedOverlay
      [cdkConnectedOverlayOrigin]="host"
      [cdkConnectedOverlayOpen]="open() && !!about()"
      [cdkConnectedOverlayPositions]="positions"
      [cdkConnectedOverlayPush]="true"
    >
      @if (about(); as about) {
        <app-tip-card [id]="id" [about]="about" [label]="label()" [hint]="hint()" [on]="on()" />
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
})
export class AbilityTip implements OnDestroy {
  readonly about = input.required<Tip | null>({ alias: 'app-ability-tip' });
  /** Said of those that are not switched */
  readonly state = input('Always on');
  /** For those the player switches on and off */
  readonly on = input<boolean>();
  /** On, but the other Pokémon is immune to it */
  readonly blocked = input(false);

  protected readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly id = `ability-tip-${nextId++}`;
  protected readonly open = signal(false);
  private timer: ReturnType<typeof setTimeout> | undefined;

  protected readonly label = computed(() => {
    if (this.on() === undefined) return this.state();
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
    this.timer = setTimeout(() => this.open.set(true), DELAY);
  }

  protected close(): void {
    clearTimeout(this.timer);
    this.open.set(false);
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }
}
