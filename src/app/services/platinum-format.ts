// Pokémon Platinum save (Renegade Platinum keeps it): 512 KB, two copies of two blocks. The
// general block holds the player, the party and the bag; the storage block holds the PC. Each ends
// with a footer (two counters, size, date code, CRC). Pokémon are 136 bytes in the PC and 236 in
// the party, encrypted, with their four 32-byte parts shuffled by the personality value.

export const SAVE_SIZE = 0x80000;
/** Emulators add a few bytes after the save (DeSmuME: 122) */
const MAX_TRAILER = 0x400;
const COPY_SIZE = 0x40000;
const FOOTER_SIZE = 0x14;
const SIGNATURES = [0x20060623, 0x20070903];

export const GENERAL = 0;
export const STORAGE = 1;
/** Start and size of each block in a copy, by block ID */
const BLOCKS = [
  { start: 0, size: 0xcf2c },
  { start: 0xcf2c, size: 0x121e4 },
] as const;

// General block
export const TRAINER_NAME = 0x68;
export const TRAINER_ID = 0x78;
export const GENDER = 0x80;
export const PARTY_COUNT = 0x9c;
export const PARTY = 0xa0;
export const ITEMS_POCKET = { at: 0x630, slots: 165 };
export const TM_POCKET = { at: 0x98c, slots: 100 };
export const BERRIES_POCKET = { at: 0xbec, slots: 64 };
/** The variable of the starter: its number in the Pokédex */
export const STARTER = 0xe0c;

// Storage block
export const PC_MONS = 4;
export const BOX_COUNT = 18;
export const SLOTS_PER_BOX = 30;
export const BOX_MON_SIZE = 136;
export const PARTY_MON_SIZE = 236;
export const BOX_NAMES = PC_MONS + BOX_COUNT * SLOTS_PER_BOX * BOX_MON_SIZE;
export const BOX_NAME_SIZE = 40;

/** A decrypted Pokémon, parts in order */
export const MON = {
  checksum: 0x06,
  species: 0x08,
  heldItem: 0x0a,
  otId: 0x0c,
  experience: 0x10,
  friendship: 0x14,
  ability: 0x15,
  language: 0x17,
  /** HP, Atk, Def, Spe, SpA, SpD */
  evs: 0x18,
  moves: 0x28,
  pp: 0x30,
  ppUps: 0x34,
  /** IVs (5 bits each, EV order), egg, nicknamed */
  ivWord: 0x38,
  /** Bit 0 event, 1-2 gender, 3-7 form */
  form: 0x40,
  metLocation: 0x46,
  nickname: 0x48,
  otName: 0x68,
  ball: 0x83,
  // Party only
  level: 0x8c,
  currentHp: 0x8e,
  maxHp: 0x90,
  /** Atk, Def, Spe, SpA, SpD */
  stats: 0x92,
} as const;
export const NICKNAMED = 0x80000000;
export const NICKNAME_LENGTH = 10;
export const MAX_SPECIES = 493;

/** Forms with stats of their own: [ID in the game's tables and in the app, species, form] */
const FORMS: readonly (readonly [number, number, number])[] = [
  ...([1, 2, 3].map((f) => [495 + f, 386, f]) as [number, number, number][]),
  ...([1, 2].map((f) => [498 + f, 413, f]) as [number, number, number][]),
  [501, 487, 1],
  [502, 492, 1],
  ...([1, 2, 3, 4, 5].map((f) => [502 + f, 479, f]) as [number, number, number][]),
];

export function speciesWithForm(species: number, form: number): number {
  return FORMS.find(([, s, f]) => s === species && f === form)?.[0] ?? species;
}

/** Species and form to store for an ID of the app; form null: whatever it already is */
export function storedSpecies(id: number): { species: number; form: number | null } {
  const found = FORMS.find(([formId]) => formId === id);
  return found ? { species: found[1], form: found[2] } : { species: id, form: null };
}

const CRC_TABLE = Uint16Array.from({ length: 256 }, (_, byte) => {
  let crc = byte << 8;
  for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
  return crc;
});

function crc16(view: DataView, start: number, end: number): number {
  let crc = 0xffff;
  for (let i = start; i < end; i++) {
    crc = ((crc << 8) & 0xffff) ^ CRC_TABLE[(crc >>> 8) ^ view.getUint8(i)];
  }
  return crc;
}

const footerOf = (id: number, offset: number) => offset + BLOCKS[id].size - FOOTER_SIZE;

/** Offset in the file of the latest valid copy of each block; null: not a Platinum save */
export function platinumBlocks(view: DataView): Map<number, number> | null {
  if (view.byteLength < SAVE_SIZE || view.byteLength > SAVE_SIZE + MAX_TRAILER) return null;
  const blocks = new Map<number, number>();
  for (const id of [GENERAL, STORAGE]) {
    let best: { offset: number; major: number; minor: number } | null = null;
    for (const copy of [0, COPY_SIZE]) {
      const offset = copy + BLOCKS[id].start;
      const footer = footerOf(id, offset);
      if (view.getUint32(footer + 8, true) !== BLOCKS[id].size) continue;
      if (!SIGNATURES.includes(view.getUint32(footer + 12, true))) continue;
      if (view.getUint16(footer + 18, true) !== crc16(view, offset, footer)) continue;
      const major = view.getUint32(footer, true);
      const minor = view.getUint32(footer + 4, true);
      if (!best || major > best.major || (major === best.major && minor > best.minor)) {
        best = { offset, major, minor };
      }
    }
    if (!best) return null;
    blocks.set(id, best.offset);
  }
  return blocks;
}

export function updatePlatinumChecksums(view: DataView, blocks: ReadonlyMap<number, number>): void {
  for (const [id, offset] of blocks) {
    const footer = footerOf(id, offset);
    view.setUint16(footer + 18, crc16(view, offset, footer), true);
  }
}

/** Part stored at each position, by personality */
const PART_ORDERS = [
  ...['0123', '0132', '0213', '0231', '0312', '0321', '1023', '1032', '1203', '1230', '1302'],
  ...['1320', '2013', '2031', '2103', '2130', '2301', '2310', '3012', '3021', '3102', '3120'],
  ...['3201', '3210'],
].map((order) => [...order].map(Number));
/** The parts start after the personality value and the checksum */
const PARTS = 8;
const PART_SIZE = 32;

/** XORs 16-bit words with the game's random number sequence (its own inverse) */
function crypt(view: DataView, start: number, end: number, seed: number): void {
  let state = seed;
  for (let i = start; i < end; i += 2) {
    state = (Math.imul(state, 0x41c64e6d) + 0x6073) >>> 0;
    view.setUint16(i, view.getUint16(i, true) ^ (state >>> 16), true);
  }
}

function reorder(data: Uint8Array, personality: number, store: boolean): void {
  const source = data.slice(PARTS, BOX_MON_SIZE);
  PART_ORDERS[((personality >>> 13) & 31) % 24].forEach((part, position) => {
    const [from, to] = store ? [part, position] : [position, part];
    data.set(source.subarray(from * PART_SIZE, (from + 1) * PART_SIZE), PARTS + to * PART_SIZE);
  });
}

function checksumOf(view: DataView): number {
  let sum = 0;
  for (let i = PARTS; i < BOX_MON_SIZE; i += 2) sum = (sum + view.getUint16(i, true)) & 0xffff;
  return sum;
}

/** Plain copy of a stored Pokémon (136 or 236 bytes); null when its checksum is wrong */
export function decodeMon(stored: Uint8Array): Uint8Array | null {
  const data = stored.slice();
  const view = new DataView(data.buffer);
  const personality = view.getUint32(0, true);
  const checksum = view.getUint16(MON.checksum, true);
  crypt(view, PARTS, BOX_MON_SIZE, checksum);
  if (checksumOf(view) !== checksum) return null;
  if (data.length > BOX_MON_SIZE) crypt(view, BOX_MON_SIZE, data.length, personality);
  reorder(data, personality, false);
  return data;
}

/** The bytes to store for a plain Pokémon; all zeros gives an empty slot */
export function encodeMon(plain: Uint8Array): Uint8Array {
  const data = plain.slice();
  const view = new DataView(data.buffer);
  const personality = view.getUint32(0, true);
  const checksum = checksumOf(view);
  view.setUint16(MON.checksum, checksum, true);
  reorder(data, personality, true);
  crypt(view, PARTS, BOX_MON_SIZE, checksum);
  if (data.length > BOX_MON_SIZE) crypt(view, BOX_MON_SIZE, data.length, personality);
  return data;
}

const TEXT_END = 0xffff;
const SYMBOLS: Readonly<Record<string, number>> = {
  '!': 0x1ab,
  '?': 0x1ac,
  ',': 0x1ad,
  '.': 0x1ae,
  '…': 0x1af,
  '/': 0x1b1,
  '‘': 0x1b2,
  '’': 0x1b3,
  "'": 0x1b3,
  '“': 0x1b4,
  '”': 0x1b5,
  '♂': 0x1bb,
  '♀': 0x1bc,
  '-': 0x1be,
  ':': 0x1c4,
  ' ': 0x1de,
  é: 0x188,
};
const SYMBOL_OF = new Map(Object.entries(SYMBOLS).map(([symbol, code]) => [code, symbol]));
SYMBOL_OF.set(SYMBOLS["'"], "'");

const RANGES = [
  { first: '0', code: 0x121, count: 10 },
  { first: 'A', code: 0x12b, count: 26 },
  { first: 'a', code: 0x145, count: 26 },
];

export function decodePlatinumText(view: DataView, at: number, size: number): string {
  let text = '';
  for (let i = 0; i + 1 < size; i += 2) {
    const code = view.getUint16(at + i, true);
    if (code === TEXT_END) break;
    const found = RANGES.find((r) => code >= r.code && code < r.code + r.count);
    text += found
      ? String.fromCharCode(found.first.charCodeAt(0) + code - found.code)
      : (SYMBOL_OF.get(code) ?? '?');
  }
  return text;
}

/** Character codes of a text, with its end mark; null when the game cannot write it */
export function encodePlatinumText(text: string, maxLength: number): number[] | null {
  if (text.length > maxLength) return null;
  const codes: number[] = [];
  for (const char of text) {
    const found = RANGES.find((r) => {
      const distance = char.charCodeAt(0) - r.first.charCodeAt(0);
      return distance >= 0 && distance < r.count;
    });
    const code = found
      ? found.code + char.charCodeAt(0) - found.first.charCodeAt(0)
      : SYMBOLS[char];
    if (code === undefined) return null;
    codes.push(code);
  }
  while (codes.length <= maxLength) codes.push(TEXT_END);
  return codes;
}
