import { Component, computed, input } from '@angular/core';
import type { Nature } from '../services/pokemon.models';
import { STAT_LABELS } from './training';

/** "+SpA −Atk", in the red and blue of the nature picker; nothing for a neutral one */
@Component({
  selector: 'app-nature-effect',
  template: `
    @if (stats(); as stats) {
      <span class="up">+{{ stats.up }}</span
      ><span class="down">−{{ stats.down }}</span>
    }
  `,
  styles: `
    :host {
      font-size: 0.9em;
      font-weight: 700;
    }
    .up {
      color: #ff6b5e;
    }
    .down {
      margin-left: 0.3em;
      color: #5ea8ff;
    }
  `,
})
export class NatureEffect {
  readonly nature = input.required<Nature>();

  protected readonly stats = computed(() => {
    const { increasedStat, decreasedStat } = this.nature();
    const label = (stat: string | null) => STAT_LABELS.find(([key]) => key === stat)?.[1];
    const [up, down] = [label(increasedStat), label(decreasedStat)];
    return up && down && up !== down ? { up, down } : null;
  });
}
