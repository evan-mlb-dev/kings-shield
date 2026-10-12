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
    kind: 'ailment',
    label: 'Status conditions',
    hint: 'Moves that always burn, poison, paralyze, put to sleep…',
    color: '#7d3fa8',
    // A drop of poison and two bubbles
    path: 'M16 2c-2 2.8-3.7 4.6-3.7 6.6a3.7 3.7 0 0 0 7.4 0C19.7 6.6 18 4.8 16 2zM6.5 9a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 1 0-2.6 0M23 5a1.3 1.3 0 1 0 2.6 0 1.3 1.3 0 1 0-2.6 0',
  },
  {
    kind: 'stats',
    label: 'Stat changes',
    hint: 'Moves that always raise stats or lower those of the foe',
    color: '#b03a6b',
    path: 'M11 11.5v-9M7.5 6L11 2.5 14.5 6M21 2.5v9M17.5 8l3.5 3.5L24.5 8',
  },
  {
    kind: 'field',
    label: 'Weather and terrains',
    hint: 'Moves that set a weather or a terrain',
    color: '#3f8a3a',
    // A sun over the ground
    path: 'M4 12h24M11.5 12a4.5 4.5 0 0 1 9 0M16 1.5v3M8 4l2.2 2.2M24 4l-2.2 2.2',
  },
  {
    kind: 'stall',
    label: 'Stall',
    hint: 'Moves that heal, protect, set a screen or a substitute',
    color: '#3d63a8',
    // A shield with a cross
    path: 'M16 1l5.5 1.7v3.6c0 3-2.2 5.2-5.5 6.5-3.3-1.3-5.5-3.5-5.5-6.5V2.7zM16 4v5M13.5 6.5h5',
  },
];

export const MOVE_KINDS: readonly MoveKind[] = [...CATEGORIES, ...EFFECTS.map(({ kind }) => kind)];

@Component({
  selector: 'app-move-filters',
  imports: [MoveCategoryIcon, TypeIcon],
  templateUrl: './move-filters.html',
  styleUrl: './move-filters.scss',
})
export class MoveFilters {
  /** Types to offer (those of the learnset) */
  readonly types = input.required<readonly string[]>();
  /** Categories and effects to offer; every one when missing */
  readonly kinds = input<ReadonlySet<MoveKind> | null>(null);
  readonly stab = input<readonly string[]>([]);
  /** Number of types to keep room for, so that the height stays the same with fewer of them */
  readonly reserved = input(0);
  readonly type = model<string | null>(null);
  readonly category = model<MoveKind | null>(null);

  protected readonly lastStab = computed(() => {
    const types = this.types();
    const count = types.filter((t) => this.stab().includes(t)).length;
    return count > 0 && count < types.length ? types[count - 1] : null;
  });

  protected readonly fillers = computed(() =>
    Array.from({ length: Math.max(0, this.reserved() - this.types().length) }, (_, i) => i),
  );

  protected readonly categories = computed(() => CATEGORIES.filter((c) => this.offers(c)));
  protected readonly effects = computed(() => EFFECTS.filter(({ kind }) => this.offers(kind)));
  /** The one selected stays, to be turned off */
  private offers(kind: MoveKind): boolean {
    return this.kinds()?.has(kind) !== false || this.category() === kind;
  }
  protected readonly typeColor = typeColor;

  protected toggleType(type: string): void {
    this.type.update((current) => (current === type ? null : type));
  }

  protected toggleCategory(category: MoveKind): void {
    this.category.update((current) => (current === category ? null : category));
  }
}
