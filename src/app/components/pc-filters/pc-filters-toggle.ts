import { Component, inject } from '@angular/core';
import { PcFiltersState } from '../../states/pc-filters';

/** Folds the filters by type: apart from them, to sit under the title of the PC */
@Component({
  selector: 'app-pc-filters-toggle',
  template: `
    <button
      type="button"
      class="toggle"
      [class.folded]="!state.typesOpen()"
      [attr.aria-expanded]="state.typesOpen()"
      [title]="state.typesOpen() ? 'Hide the type filters' : 'Filter by type'"
      (click)="state.toggleTypes()"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      Filters
    </button>
  `,
  styleUrl: './pc-filters-toggle.scss',
})
export class PcFiltersToggle {
  protected readonly state = inject(PcFiltersState);
}
