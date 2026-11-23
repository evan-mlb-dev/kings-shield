import { Component, computed, inject, input } from '@angular/core';
import { PrioritiesState } from '../../states/priorities';

/** The priority of a Pokémon, in a corner of its tile; nothing without one */
@Component({
  selector: 'app-priority-badge',
  template: `@if (priority(); as priority) {
    <span role="img" [attr.aria-label]="'Priority ' + priority" [title]="'Priority ' + priority">{{
      priority
    }}</span>
  }`,
  styles: `
    span {
      position: absolute;
      top: 2px;
      right: var(--priority-right, auto);
      left: var(--priority-left, 2px);
      /* Over the star of a shiny */
      z-index: 2;
      display: grid;
      place-items: center;
      min-width: 17px;
      height: 15px;
      padding: 0 3px;
      font-size: 0.62rem;
      font-weight: 700;
      line-height: 1;
      color: #1b1626;
      background: var(--accent);
      clip-path: polygon(
        4px 0,
        100% 0,
        100% calc(100% - 4px),
        calc(100% - 4px) 100%,
        0 100%,
        0 4px
      );
    }
  `,
})
export class PriorityBadge {
  readonly key = input.required<string>();
  private readonly priorities = inject(PrioritiesState);
  protected readonly priority = computed(() => this.priorities.of(this.key()));
}
