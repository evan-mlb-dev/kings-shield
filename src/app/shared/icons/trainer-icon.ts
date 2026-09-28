import { Component, computed, input } from '@angular/core';
import type { Trainer } from '../../states/calc';
import { trainerClass } from './trainer-classes';

/** A trainer as the games draw them, whole in its frame */
@Component({
  selector: 'app-trainer-icon',
  template: `<img [src]="'images/trainers/' + kind().sprite + '.png'" alt="" loading="lazy" />`,
  host: { '[class.special]': 'kind().special' },
  styles: `
    :host {
      display: inline-flex;
      flex-shrink: 0;
      width: var(--trainer-size, 48px);
      height: var(--trainer-size, 48px);
      overflow: hidden;
      background: rgb(255 255 255 / 7%);
      border-radius: 6px;
    }

    :host(.special) {
      background: rgb(255 215 102 / 14%);
      box-shadow: inset 0 0 0 1px var(--accent-deep);
    }

    img {
      width: 100%;
      height: 100%;
      box-sizing: border-box;
      padding: 3px;
      object-fit: contain;
    }
  `,
})
export class TrainerIcon {
  readonly trainer = input.required<Trainer>();
  protected readonly kind = computed(() => trainerClass(this.trainer().name, this.trainer().woman));
}
