import { Component, computed, input, model } from '@angular/core';
import type { MoveCategory, MoveKind } from '../../services/pokemon.models';
import { MoveCategoryIcon } from '../../shared/icons/move-category-icon';
import { TypeIcon } from '../../shared/icons/type-icon';
import { typeColor } from '../../shared/type-colors';

const CATEGORIES: readonly MoveCategory[] = ['physical', 'special', 'status'];

/** What the moves do: label, hint, background and lines of the icon */
const EFFECTS: readonly {
  kind: Exclude<MoveKind, MoveCategory>;
  label: string;
  hint: string;
  color: string;
  path: string;
}[] = [
  {
    kind: 'priority',
    label: 'Priority',
    hint: 'Moves that go first',
    color: '#12808f',
    path: 'M8 3l4 4-4 4M14 3l4 4-4 4M20 3l4 4-4 4',
  },
  {
    kind: 'hazard',
    label: 'Hazards',
    hint: 'Moves that set entry hazards',
    color: '#8a5a2b',
    path: 'M5 11.5l4-7 4 7M12 11.5l4-9 4 9M19 11.5l4-7 4 7',
  },
  {
    kind: 'stats',
    label: 'Stat changes',
    hint: 'Moves that always raise stats or lower those of the foe',
    color: '#b03a6b',
    path: 'M11 11.5v-9M7.5 6L11 2.5 14.5 6M21 2.5v9M17.5 8l3.5 3.5L24.5 8',
  },
  {
    kind: 'terrain',
    label: 'Terrains',
    hint: 'Moves that set a terrain',
    color: '#3f8a3a',
    path: 'M4 11.5h24M8 11.5V7M12 11.5V4M16 11.5V7M20 11.5V4M24 11.5V7',
  },
];

@Component({
  selector: 'app-move-filters',
  imports: [MoveCategoryIcon, TypeIcon],
  templateUrl: './move-filters.html',
  styleUrl: './move-filters.scss',
})
export class MoveFilters {
  /** Types to offer (those of the learnset) */
  readonly types = input.required<readonly string[]>();
  readonly stab = input<readonly string[]>([]);
  readonly type = model<string | null>(null);
  readonly category = model<MoveKind | null>(null);

  protected readonly lastStab = computed(() => {
    const types = this.types();
    const count = types.filter((t) => this.stab().includes(t)).length;
    return count > 0 && count < types.length ? types[count - 1] : null;
  });

  protected readonly categories = CATEGORIES;
  protected readonly effects = EFFECTS;
  protected readonly typeColor = typeColor;

  protected toggleType(type: string): void {
    this.type.update((current) => (current === type ? null : type));
  }

  protected toggleCategory(category: MoveKind): void {
    this.category.update((current) => (current === category ? null : category));
  }
}
