import { DEFAULT_LAYOUT, moveSection, parseLayout, shownLayout, storeLayout } from './calc-layout';

describe('Layout of the calc', () => {
  it('moves a section in its column, or to the other one', () => {
    expect(moveSection(DEFAULT_LAYOUT, 'duel', 'wide', 0).wide).toEqual(['duel', 'ready']);
    const moved = moveSection(DEFAULT_LAYOUT, 'field', 'wide', 1);
    expect(moved.wide).toEqual(['ready', 'field', 'duel']);
    expect(moved.side).toEqual(['foes', 'mine']);
    expect(moved.stack).toEqual(DEFAULT_LAYOUT.stack);
    expect(moveSection(DEFAULT_LAYOUT, 'mine', 'stack', 0).stack[0]).toBe('mine');
  });

  it('exchanges the columns when a large section goes to the narrow one', () => {
    const moved = moveSection(DEFAULT_LAYOUT, 'duel', 'side', 1);
    expect(moved).toEqual({ ...DEFAULT_LAYOUT, flipped: true });
  });

  it('never empties the narrow column', () => {
    const alone = { ...DEFAULT_LAYOUT, wide: ['ready', 'duel', 'foes', 'mine'], side: ['field'] };
    expect(moveSection(alone as never, 'field', 'wide', 0)).toBe(alone);
  });

  it('reads back what was stored, and nothing broken', () => {
    const moved = moveSection(DEFAULT_LAYOUT, 'field', 'wide', 1);
    expect(parseLayout(storeLayout(moved))).toEqual(moved);
    // The first usual stack follows the new one, unless the player chose it since
    const old = { ...moved, stack: ['ready', 'foes', 'duel', 'mine', 'field'] as const };
    expect(parseLayout(JSON.stringify(old))).toEqual(moved);
    expect(parseLayout(storeLayout(old))).toEqual(old);
    expect(parseLayout(null)).toBe(DEFAULT_LAYOUT);
    expect(parseLayout('{"wide":["ready"],"side":["foes"],"stack":[]}')).toBe(DEFAULT_LAYOUT);
  });

  it('gives the field the room of a folded Battle Readiness, unless the player chose', () => {
    expect(shownLayout(DEFAULT_LAYOUT, true).wide).toContain('field');
    const chosen = moveSection(DEFAULT_LAYOUT, 'field', 'side', 0);
    expect(shownLayout(chosen, true)).toBe(chosen);
  });
});
