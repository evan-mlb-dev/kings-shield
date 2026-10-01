import { eliteReduxSections } from './elite-redux-parser';

/** A blank save with these sections, in the order of the sectors */
function saveOf(sections: { id: number; counter: number }[]): DataView {
  const view = new DataView(new ArrayBuffer(0x20000));
  sections.forEach(({ id, counter }, sector) => {
    const footer = sector * 0x1000 + 0xff4;
    view.setUint16(footer, id, true);
    view.setUint32(footer + 4, 0x08012025, true);
    view.setUint32(footer + 8, counter, true);
  });
  return view;
}
/** Each save starts one section further, then goes around */
const slot = (count: number, first: number, counter: number) =>
  Array.from({ length: count }, (_, i) => ({ id: (first + i) % count, counter }));

describe('eliteReduxSections', () => {
  it('finds the 20 sections, whichever comes first', () => {
    const sections = eliteReduxSections(saveOf(slot(20, 13, 4)))!;
    expect(sections.size).toBe(20);
    expect(sections.get(13)).toBe(0);
    expect(sections.get(0)).toBe(7 * 0x1000);
  });

  it('is not fooled by a Radical Red run saved over an old Elite Redux one', () => {
    // Between them, the two games have every section from 0 to 19
    const old = slot(20, 13, 1).slice(0, 14);
    expect(eliteReduxSections(saveOf([...old, ...slot(14, 6, 1)]))).toBeNull();
    // In sequence by chance, but from two different saves
    expect(eliteReduxSections(saveOf([...old, ...slot(14, 7, 3)]))).toBeNull();
  });
});
