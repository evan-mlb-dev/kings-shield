import { A11yModule } from '@angular/cdk/a11y';
import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { Component, inject, signal } from '@angular/core';
import { PrioritiesState, LAST_PRIORITY } from '../../states/priorities';

interface Target {
  key: string;
  name: string;
  x: number;
  y: number;
}

/** Opened by a right-click on a Pokémon: its priority, from 1 to 10 */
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
  host: { '(document:contextmenu)': 'onContextMenu($event)' },
})
export class PriorityMenu {
  protected readonly priorities = inject(PrioritiesState);
  protected readonly target = signal<Target | null>(null);
  protected readonly values = Array.from({ length: LAST_PRIORITY }, (_, i) => i + 1);
  protected readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top' },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom' },
  ];

  open(event: MouseEvent, key: string, name: string): void {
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

  /** A right-click beside the menu only closes it */
  protected onContextMenu(event: MouseEvent): void {
    if ((event.target as Element).classList.contains('cdk-overlay-backdrop')) {
      event.preventDefault();
      this.close();
    }
  }
}
