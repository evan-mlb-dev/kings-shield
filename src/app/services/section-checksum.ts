/** The checksum of a section of a Game Boy Advance save: its words added up, then both halves */
export function sectionChecksum(view: DataView, offset: number, size: number): number {
  let sum = 0;
  for (let i = 0; i < size; i += 4) sum = (sum + view.getUint32(offset + i, true)) >>> 0;
  return ((sum >>> 16) + (sum & 0xffff)) & 0xffff;
}
