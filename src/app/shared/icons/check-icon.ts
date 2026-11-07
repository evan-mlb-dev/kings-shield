import { Component } from '@angular/core';

/** A check mark cut like a blade, in the colour of the text */
@Component({
  selector: 'app-check-icon',
  template: `<svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M1 11.500 6.500 8.500 10 13.500 20 2 23.500 4 10.500 22Z" />
  </svg>`,
  styles: `
    :host {
      display: inline-flex;
    }

    svg {
      width: var(--check-size, 13px);
      height: var(--check-size, 13px);
      fill: currentcolor;
    }
  `,
})
export class CheckIcon {}
