import { Component, computed, input } from '@angular/core';

/** "+10" in red or "-5" in blue: what the hack changes in a base stat; empty when it does not */
@Component({
  selector: 'app-stat-change',
  template: `{{ text() }}`,
  styles: `
    :host {
      font-size: 0.92em;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      color: #ff6b5e;
      white-space: nowrap;
    }

    :host(.down) {
      color: #5ea8ff;
    }
  `,
  host: {
    '[class.down]': 'change() < 0',
    '[title]': 'title()',
  },
})
export class StatChange {
  readonly value = input.required<number>();
  readonly change = input(0);

  protected readonly text = computed(() => {
    const change = this.change();
    return change ? `${change > 0 ? '+' : '-'}${Math.abs(change)}` : '';
  });
  protected readonly title = computed(() =>
    this.change() ? `Official: ${this.value() - this.change()}` : '',
  );
}
