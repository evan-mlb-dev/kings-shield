import { Component } from '@angular/core';

/** After the name of King's Shield: only the builds that come with the site have it */
@Component({
  selector: 'app-official-badge',
  template: `
    <svg viewBox="0 0 24 24" role="img" aria-label="Official">
      <title>Official: made by King's Shield</title>
      <path class="shape" stroke-width="2" d="M12 2 21 5v7c0 5-4 8.5-9 10-5-1.5-9-5-9-10V5z" />
      <path fill="none" stroke="white" stroke-width="2.6" d="m7.5 12 3.200 3.200 5.800-6.400" />
    </svg>
  `,
  styles: `
    :host {
      display: inline-flex;
      vertical-align: -0.2em;
    }
    .shape {
      fill: var(--primary-color);
      stroke: var(--accent);
    }
    svg {
      width: 1.25em;
      height: 1.25em;
    }
  `,
})
export class OfficialBadge {}
