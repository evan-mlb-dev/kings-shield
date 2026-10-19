/** The sections of the calc, that the player can move */
export const SECTIONS = {
  ready: 'Battle Readiness',
  foes: 'Trainer',
  duel: 'Duel',
  mine: 'Picks',
  field: 'Field',
} as const;
export type SectionId = keyof typeof SECTIONS;
export type ColumnId = 'wide' | 'side' | 'stack';

/** Two columns on a wide screen; one, the stack, on the others: each has its own order */
export interface CalcLayout extends Readonly<Record<ColumnId, readonly SectionId[]>> {
  /** The narrow column on the left */
  readonly flipped: boolean;
}

export const DEFAULT_LAYOUT: CalcLayout = {
  wide: ['ready', 'duel'],
  side: ['foes', 'mine', 'field'],
  stack: ['ready', 'foes', 'mine', 'duel', 'field'],
  flipped: false,
};

/** The usual stack at first, stored along with the columns when only those were moved */
const OLD_STACK: readonly SectionId[] = ['ready', 'foes', 'duel', 'mine', 'field'];
/** Written with the layouts stored since */
const VERSION = 2;

export const storeLayout = (layout: CalcLayout) => JSON.stringify({ ...layout, version: VERSION });

/** Too large for the narrow column */
const WIDE_ONLY: ReadonlySet<SectionId> = new Set(['ready', 'duel']);

const same = (a: readonly string[], b: readonly string[]) => a.join() === b.join();
const isWhole = (ids: readonly SectionId[]) =>
  same([...ids].sort(), (Object.keys(SECTIONS) as SectionId[]).sort());

/** As it was stored; the usual one when it is not whole */
export function parseLayout(stored: string | null): CalcLayout {
  try {
    const kept = JSON.parse(stored ?? '') as CalcLayout & { version?: number };
    const { wide, side, flipped } = kept;
    const stack = !kept.version && same(kept.stack, OLD_STACK) ? DEFAULT_LAYOUT.stack : kept.stack;
    const fits = side.length > 0 && !side.some((id) => WIDE_ONLY.has(id));
    if (fits && isWhole([...wide, ...side]) && isWhole(stack)) {
      return { wide, side, stack, flipped: !!flipped };
    }
  } catch {
    // Nothing stored, or something else
  }
  return DEFAULT_LAYOUT;
}

/** Folded to its title, Battle Readiness leaves room for the field, unless the player chose */
export function shownLayout(layout: CalcLayout, folded: boolean): CalcLayout {
  const usual = same(layout.wide, DEFAULT_LAYOUT.wide) && same(layout.side, DEFAULT_LAYOUT.side);
  return folded && usual
    ? { ...layout, wide: ['ready', 'duel', 'field'], side: ['foes', 'mine'] }
    : layout;
}

export function canEnter(layout: CalcLayout, id: SectionId, column: ColumnId): boolean {
  // The narrow column always keeps one; the large sections bring their whole column with them
  return layout[column].includes(id) || column === 'side' || layout.side.length > 1;
}

/** A section dropped in a column, before the one at this index */
export function moveSection(
  layout: CalcLayout,
  id: SectionId,
  column: ColumnId,
  index: number,
): CalcLayout {
  if (!canEnter(layout, id, column)) return layout;
  if (column === 'side' && WIDE_ONLY.has(id)) return { ...layout, flipped: !layout.flipped };
  const without = (ids: readonly SectionId[]) => ids.filter((other) => other !== id);
  const target = without(layout[column]);
  target.splice(Math.max(0, index), 0, id);
  if (column === 'stack') return { ...layout, stack: target };
  const other = column === 'wide' ? 'side' : 'wide';
  return { ...layout, [other]: without(layout[other]), [column]: target };
}
