import { Component, input } from '@angular/core';
import { TypeIcon } from './type-icon';

/**
 * Behind a banner: the symbols of the types in relief, of the same matter as the card
 * (neumorphism). The banner is positioned, and what must be over them too
 */
@Component({
  selector: 'app-type-symbols',
  imports: [TypeIcon],
  template: `
    <!-- Keeps the white drawing of the icon, only told by its light and its shadow -->
    <svg width="0" height="0">
      <filter id="type-relief" color-interpolation-filters="sRGB">
        <feColorMatrix
          values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.06 3.58 0.36 0 -4"
          result="shape"
        />
        <feGaussianBlur in="shape" stdDeviation="4" result="soft" />
        <feOffset in="soft" dx="-4" dy="-4" result="up" />
        <feOffset in="soft" dx="5" dy="5" result="down" />
        <feFlood flood-color="white" flood-opacity="0.16" />
        <feComposite in2="up" operator="in" />
        <feComposite in2="shape" operator="out" result="light" />
        <feFlood flood-color="black" flood-opacity="0.65" />
        <feComposite in2="down" operator="in" />
        <feComposite in2="shape" operator="out" result="shadow" />
        <feFlood flood-color="white" flood-opacity="0.025" />
        <feComposite in2="shape" operator="in" result="face" />
        <feMerge>
          <feMergeNode in="shadow" />
          <feMergeNode in="light" />
          <feMergeNode in="face" />
        </feMerge>
      </filter>
    </svg>
    @for (type of types(); track type) {
      <app-type-icon [name]="type" variant="square" />
    }
  `,
  styles: `
    :host {
      --type-icon-size: var(--symbol-size, 207px);

      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      padding-right: 10px;
      overflow: hidden;
      pointer-events: none;
      border-radius: inherit;
    }

    svg {
      position: absolute;
    }

    app-type-icon {
      flex: none;
      filter: url('#type-relief');

      + app-type-icon {
        margin-left: calc(var(--type-icon-size) * -0.26);
      }
    }
  `,
  host: { 'aria-hidden': 'true' },
})
export class TypeSymbols {
  readonly types = input.required<readonly string[]>();
}
