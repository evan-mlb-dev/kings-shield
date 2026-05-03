import { Component, computed, input } from '@angular/core';
import { ARCHETYPES, type ArchetypeId } from '../archetypes';

/** Icon of the archetype of an ability, with its name and meaning on hover */
@Component({
  selector: 'app-archetype-icon',
  template: `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path [attr.d]="shown().path" />
    </svg>
  `,
  host: {
    role: 'img',
    '[attr.aria-label]': 'shown().label',
    '[title]': "shown().label + ': ' + shown().hint",
    '[style.background]': 'shown().color',
  },
  styles: `
    :host {
      box-sizing: border-box;
      display: inline-flex;
      flex-shrink: 0;
      width: var(--archetype-icon-size, 18px);
      height: var(--archetype-icon-size, 18px);
      padding: 2px;
      vertical-align: middle;
      border-radius: 5px;
    }

    svg {
      width: 100%;
      height: 100%;
      fill: none;
      stroke: white;
      stroke-width: 2.2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class ArchetypeIcon {
  readonly archetype = input.required<ArchetypeId>();

  protected readonly shown = computed(() => ARCHETYPES[this.archetype()]);
}
