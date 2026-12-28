import { sectionChecksum } from './section-checksum';

// Pokémon SoulGold (pokeemerald-expansion 1.15) keeps two saves of 14 sections, as Emerald does, with
// a signature of its own. Its 21 boxes do not fit in sections 5 to 13: the rest is after block 1 in
// section 4, and in two of the last four sectors of the file, a pair for each save. Its Pokémon are
// neither encrypted nor the size of the others. Read in the code of 1.2.1.
const SIGNATURE = 0x21325842;
const SECTOR = 0x1000;
const SECTIONS = 14;
const [ID, CHECKSUM, SIGNATURE_AT, COUNTER] = [0xff4, 0xff6, 0xff8, 0xffc];
/** Of the two sectors after the sections: the numbers of the first save, the second has the next ones */
const [LAST_PART, MIDDLE_PART] = [28, 30];
/** The names of these two in the map of the sections, whichever save it is */
export const [PC_LAST, PC_MIDDLE] = [28, 30];

export const SOUL_GOLD_DATA = 0xf80;
/** Bytes of data that count in the checksum of each section */
export const soulGoldSize = (section: number) =>
  section === 0 ? 0xb30 : section === 4 ? 0xdd4 : SOUL_GOLD_DATA;

/** The sections of the newest save, and the two sectors of the end of its PC; null: not this game */
export function soulGoldSections(view: DataView): Map<number, number> | null {
  if (view.byteLength < 32 * SECTOR) return null;
  let best: { counter: number; sections: Map<number, number> } | null = null;
  for (const block of [0, 1]) {
    const sections = new Map<number, number>();
    let counter = 0;
    for (let i = 0; i < SECTIONS; i++) {
      const at = (block * SECTIONS + i) * SECTOR;
      const id = view.getUint16(at + ID, true);
      if (view.getUint32(at + SIGNATURE_AT, true) !== SIGNATURE || id >= SECTIONS) continue;
      sections.set(id, at);
      counter = view.getUint32(at + COUNTER, true);
    }
    if (sections.size !== SECTIONS || (best && counter <= best.counter)) continue;
    for (const part of [LAST_PART, MIDDLE_PART]) {
      const id = part + (counter & 1);
      const at = id * SECTOR;
      if (
        view.getUint32(at + SIGNATURE_AT, true) === SIGNATURE &&
        view.getUint16(at + ID, true) === id &&
        view.getUint32(at + COUNTER, true) === counter
      )
        sections.set(part, at);
    }
    best = { counter, sections };
  }
  return best?.sections ?? null;
}

// ---------- The PC ----------
const PC_SIZE = 0xa9c0;
export const SOUL_GOLD_BOXES = { count: 21, first: 0x194, names: 0xa8ec, nameSize: 9 };
/** From where to where in the PC, the section it is in, and what to take off to have the place there */
const PC_PARTS: readonly (readonly [end: number, section: number, less: number])[] = [
  ...Array.from({ length: 9 }, (_, i) => [(i + 1) * 0xf80, 5 + i, i * 0xf80] as const),
  [0x9b00, PC_MIDDLE, 0x8b80],
  [0xa298, 4, 0x94e6],
  [PC_SIZE, PC_LAST, 0xa28c],
];

/** Where a byte of the PC is in the file */
export function pcOffset(sections: ReadonlyMap<number, number>, position: number): number {
  const [, section, less] = PC_PARTS.find(([end]) => position < end)!;
  return sections.get(section)! + position - less;
}

/** The checksums the game keeps inside of the PC, besides those of the sectors */
export function updatePcChecksums(view: DataView, sections: ReadonlyMap<number, number>): void {
  let sum = 0;
  for (let at = 0x10; at < PC_SIZE; at += 4)
    sum = (sum + view.getUint32(pcOffset(sections, at), true)) >>> 0;
  const store = (at: number, value: number) => {
    const half = ((value >>> 16) + (value & 0xffff)) & 0xffff;
    view.setUint16(at, half, true);
    view.setUint16(at + 2, ~half & 0xffff, true);
  };
  store(pcOffset(sections, 8), sum);
  const last = sections.get(PC_LAST)!;
  view.setUint16(last + 8, sectionChecksum(view, last + 0xc, 0xd68 - 0xc), true);
  view.setUint16(last + 10, ~view.getUint16(last + 8, true) & 0xffff, true);
}

// ---------- The Pokémon ----------
/** A Pokémon in the PC, then in the party */
export const SOUL_GOLD_MON = { box: 68, party: 96 };
/** The same once written the way of the other games (see RunAndBunEditor): sizes in the PC and party */
const PLAIN = { box: 80, party: 100 };

/** What is the same in both: [place here, place there, bytes] */
const SAME: readonly (readonly [number, number, number])[] = [
  [0x00, 0x00, 18], // Personality, trainer IDs, the first ten letters of the name
  [0x14, 0x12, 2], // Language and nature, egg
  [0x16, 0x14, 7], // Name of the trainer
  [0x1d, 0x1b, 1], // Markings, status
  [0x1e, 0x1e, 4], // HP lost, shininess; species, Tera type
  [0x27, 0x28, 2], // PP Ups, friendship
  [0x29, 0x44, 3], // Pokérus, place and level it was met at
  [0x2c, 0x2c, 4], // The first two moves
  [0x38, 0x38, 8], // EVs, ribbons
  [0x40, 0x48, 4], // IVs
];
/** Status, level, mail, HP and stats, in the party only */
const PARTY_DATA = [0x4c, 0x50, 20] as const;
/** Free there: the bits next to the last two moves, and those next to the PP */
const [MOVE_BITS, PP_BITS] = [0x40, 0x1c];

const viewOf = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.length);

/** A Pokémon of SoulGold, as the other games on pokeemerald-expansion have theirs once decrypted */
export function toPlain(own: Uint8Array): Uint8Array {
  const party = own.length > SOUL_GOLD_MON.box;
  const plain = new Uint8Array(party ? PLAIN.party : PLAIN.box);
  const [from, to] = [viewOf(own), viewOf(plain)];
  for (const [here, there, size] of party ? [...SAME, PARTY_DATA] : SAME)
    plain.set(own.subarray(here, here + size), there);
  const item = from.getUint16(0x22, true);
  to.setUint16(0x22, item & 0x3ff, true);
  const experience = from.getUint32(0x24, true) & 0x1fffff;
  to.setUint32(0x24, (experience | (own[0x12] << 21)) >>> 0, true);
  to.setUint16(0x2a, (item >>> 10) | (own[0x13] << 6), true);
  const moves = from.getUint32(0x30, true);
  to.setUint16(0x30, moves & 0x7ff, true);
  to.setUint16(0x32, (moves >>> 11) & 0x7ff, true);
  to.setUint32(0x4c, (moves & 0x60000000) >>> 0, true);
  to.setUint32(MOVE_BITS, (moves & 0x9fc00000) >>> 0, true);
  const pp = from.getUint32(0x34, true);
  for (let i = 0; i < 4; i++) plain[0x34 + i] = (pp >>> (7 * i)) & 0x7f;
  plain[PP_BITS] = pp >>> 28;
  return plain;
}

export function fromPlain(plain: Uint8Array): Uint8Array {
  const party = plain.length > PLAIN.box;
  const own = new Uint8Array(party ? SOUL_GOLD_MON.party : SOUL_GOLD_MON.box);
  const [from, to] = [viewOf(plain), viewOf(own)];
  for (const [here, there, size] of party ? [...SAME, PARTY_DATA] : SAME)
    own.set(plain.subarray(there, there + size), here);
  const ball = from.getUint16(0x2a, true);
  to.setUint16(0x22, (from.getUint16(0x22, true) & 0x3ff) | ((ball & 0x3f) << 10), true);
  const experience = from.getUint32(0x24, true);
  own[0x12] = experience >>> 21;
  own[0x13] = ball >>> 6;
  to.setUint16(0x24, experience & 0xffff, true);
  own[0x26] = (experience >>> 16) & 0x1f;
  const [third, fourth] = [from.getUint16(0x30, true), from.getUint16(0x32, true)];
  const others = from.getUint32(MOVE_BITS, true) | (from.getUint32(0x4c, true) & 0x60000000);
  to.setUint32(0x30, (others | (third & 0x7ff) | ((fourth & 0x7ff) << 11)) >>> 0, true);
  const pp = [0, 1, 2, 3].reduce((all, i) => all | ((plain[0x34 + i] & 0x7f) << (7 * i)), 0);
  to.setUint32(0x34, (pp | (plain[PP_BITS] << 28)) >>> 0, true);
  return own;
}
