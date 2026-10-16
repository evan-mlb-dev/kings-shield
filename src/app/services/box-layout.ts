/** Where Radical Red and Unbound keep their 25 PC boxes, from the box table of the Radical Red ROM */
export const BOX_COUNT = 25;
export const SLOTS_PER_BOX = 30;
export const BOX_MON_SIZE = 58;
/** Bytes of the game in each section */
export const SECTION_DATA = 0xff0;

const SECTOR_SIZE = 0x1000;
/** This sector and the next follow the two save blocks: no section ID nor checksum */
const SPARE_SECTOR = 30;

/** From a box on, up to the next line: the section it starts in, and where */
const AREAS = [
  { box: 25, section: 0, start: 0xb0 },
  { box: 23, section: 1, start: 0x1f08 },
  { box: 20, section: SPARE_SECTOR, start: 0xb0c },
  { box: 1, section: 5, start: 4 },
] as const;

/** File offset of every byte of a PC slot: a Pokémon may start in a section and end in the next */
export function boxSlotOffsets(
  sectionOffset: (id: number) => number,
  box: number,
  slot: number,
): number[] {
  const area = AREAS.find((a) => a.box <= box)!;
  const first = area.start + ((box - area.box) * SLOTS_PER_BOX + slot - 1) * BOX_MON_SIZE;
  return Array.from({ length: BOX_MON_SIZE }, (_, i) => {
    const section = area.section + Math.floor((first + i) / SECTION_DATA);
    const base = section >= SPARE_SECTOR ? section * SECTOR_SIZE : sectionOffset(section);
    return base + ((first + i) % SECTION_DATA);
  });
}
