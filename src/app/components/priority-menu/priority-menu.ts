import { A11yModule } from '@angular/cdk/a11y';
import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { Component, inject, OnDestroy, signal } from '@angular/core';
import { PrioritiesState, LAST_PRIORITY } from '../../states/priorities';

/** ms a finger stays down before the menu opens */
const LONG_PRESS = 600;

interface Target {
  key: string;
  name: string;
  x: number;
  y: number;
}

/** Opened by a right-click or a long press on a Pokémon: its priority, from 1 to 10 */
@Component({
  selector: 'app-priority-menu',
  imports: [A11yModule, OverlayModule],
  template: `
    @if (target(); as target) {
      <ng-template
        cdkConnectedOverlay
        cdkConnectedOverlayBackdropClass="cdk-overlay-transparent-backdrop"
        [cdkConnectedOverlayOrigin]="target"
        [cdkConnectedOverlayOpen]="true"
        [cdkConnectedOverlayHasBackdrop]="true"
        [cdkConnectedOverlayPositions]="positions"
        [cdkConnectedOverlayPush]="true"
        (backdropClick)="close()"
        (detach)="close()"
      >
        <div
          class="menu"
          role="dialog"
          [attr.aria-label]="'Priority of ' + target.name"
          cdkTrapFocus
          cdkTrapFocusAutoCapture
          (contextmenu)="$event.preventDefault()"
        >
          <p>
            Priority of <strong>{{ target.name }}</strong>
          </p>
          @for (value of values; track value) {
            <button
              type="button"
              [attr.aria-pressed]="value === priorities.of(target.key)"
              (click)="choose(value)"
            >
              {{ value }}
            </button>
          }
          <button type="button" class="none" (click)="choose(0)">No priority</button>
        </div>
      </ng-template>
    }
  `,
  styleUrl: './priority-menu.scss',
  host: {
    '(document:contextmenu)': 'onContextMenu($event)',
    '(document:touchstart)': 'press($event)',
    '(document:touchmove)': 'release()',
    '(document:touchcancel)': 'release()',
    '(document:touchend)': 'lift($event)',
  },
})
export class PriorityMenu implements OnDestroy {
  protected readonly priorities = inject(PrioritiesState);
  protected readonly target = signal<Target | null>(null);
  protected readonly values = Array.from({ length: LAST_PRIORITY }, (_, i) => i + 1);
  protected readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top' },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom' },
  ];

  open(event: MouseEvent, key: string, name: string): void {
    if (!this.priorities.enabled()) return;
    event.preventDefault();
    this.target.set({ key, name, x: event.clientX, y: event.clientY });
  }

  protected choose(priority: number): void {
    this.priorities.set(this.target()!.key, priority);
    this.close();
  }

  protected close(): void {
    this.target.set(null);
  }

  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The finger that opened the menu is still down */
  private held = false;

  /** Safari sends no right-click for a long press on iPhone: this sends it */
  protected press(event: TouchEvent): void {
    this.release();
    this.held = false;
    const { target, touches } = event;
    if (touches.length > 1 || this.target() || !this.priorities.enabled()) return;
    const { clientX, clientY } = touches[0];
    this.timer = setTimeout(() => {
      target!.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY }),
      );
      this.held = !!this.target();
    }, LONG_PRESS);
  }

  protected release(): void {
    clearTimeout(this.timer);
  }

  /** Lifted after a long press: not a click on what is under it */
  protected lift(event: TouchEvent): void {
    this.release();
    if (this.held && event.cancelable) event.preventDefault();
    this.held = false;
  }

  ngOnDestroy(): void {
    this.release();
  }

  /** A right-click beside the menu only closes it */
  protected onContextMenu(event: MouseEvent): void {
    // The browser sent its own
    this.release();
    if (this.held) {
      event.preventDefault();
      return;
    }
    if ((event.target as Element).classList.contains('cdk-overlay-backdrop')) {
      event.preventDefault();
      this.close();
    }
  }
}
