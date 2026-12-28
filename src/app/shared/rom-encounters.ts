import type { EncounterMethod, EncounterSlot } from './encounters';

// Reads the wild Pokémon of a ROM: used by data/build-encounters.mjs (run by Node, so only types can
// be imported here) and by the Dex, for the ROMs an outside program randomized.

export type RomGame =
  | 'radical-red'
  | 'unbound'
  | 'renegade-platinum'
  | 'run-and-bun'
  | 'emerald-kaizo'
  | 'emerald-imperium'
  | 'emerald-seaglass'
  | 'soul-gold';

export interface RomPlace {
  /** Map of the ROM: "group.number", or the number of its encounter file (Platinum) */
  id: string;
  /** Location ID its Pokémon are met at */
  area: number;
  tables: Partial<Record<EncounterMethod, EncounterSlot[]>>;
}

type Slot = [min: number, max: number, species: number];

// Chance of each slot, in % (FireRed, Platinum)
const LAND = [20, 20, 10, 10, 10, 10, 5, 5, 4, 4, 1, 1];
const WATER = [60, 30, 5, 4, 1];
const RODS_PT = [40, 40, 15, 4, 1];
const RODS: readonly [EncounterMethod, number, number[]][] = [
  ['oldRod', 0, [70, 30]],
  ['goodRod', 2, [60, 20, 20]],
  ['superRod', 5, [40, 40, 15, 4, 1]],
];

/** A species in several slots is listed once, chances added up */
export function mergeSlots(slots: Iterable<EncounterSlot>): EncounterSlot[] {
  const found = new Map<number, [number, number, number, number]>();
  for (const [min, max, id, chance] of slots) {
    const seen = found.get(id);
    if (seen) {
      seen[0] = Math.min(seen[0], min);
      seen[1] = Math.max(seen[1], max);
      seen[3] += chance;
    } else found.set(id, [min, max, id, chance]);
  }
  return [...found.values()].sort((a, b) => b[3] - a[3] || a[0] - b[0]);
}

type Merge = (slots: EncounterSlot[]) => EncounterSlot[];
function tableOf(
  slots: readonly Slot[],
  chances: readonly number[],
  merge: Merge = mergeSlots,
): EncounterSlot[] {
  return merge(
    chances.flatMap((chance, i): EncounterSlot[] => {
      const [low, high, id] = slots[i] ?? [];
      // A few slots of the games give the highest level first
      return id ? [[Math.min(low!, high!), Math.max(low!, high!), id, chance]] : [];
    }),
  );
}

class Rom {
  readonly bytes: Uint8Array;
  readonly view: DataView;

  // No parameter property: Node only strips the types
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  u16(at: number): number {
    return at >= 0 && at <= this.bytes.length - 2 ? this.view.getUint16(at, true) : 0;
  }

  u32(at: number): number {
    return at >= 0 && at <= this.bytes.length - 4 ? this.view.getUint32(at, true) : 0;
  }
}

// ---------- Game Boy Advance ----------
const ROM = 0x08000000;
/** gMapGroups, as Overworld_GetMapHeaderByGroupAndId reads it: FireRed unless the game is here */
const FIRE_RED_GROUPS = 0x5524c;
const MAP_GROUPS: Partial<Record<RomGame, number>> = {
  'run-and-bun': 0xa2ab4,
  'emerald-kaizo': 0x84aa4,
  'emerald-imperium': 0x1879b0,
  'emerald-seaglass': 0x17839c,
  'soul-gold': 0x1bf1f8,
};
/** Chance of the hidden Pokémon, those of the DexNav */
const HIDDEN = [34, 33, 33];

interface Header {
  id: string;
  /** Pointers: land, water, rock smash, fishing */
  tables: number[];
}

/**
 * Every list of gWildMonHeaders of the ROM: [map group, map number, 0, 0, land, water, rock smash,
 * fishing], 0xFF at the end; Emerald Imperium adds the hidden ones, so its headers are longer.
 * SoulGold has these five for each time of the day: morning (used all day), day, evening, night.
 * Each table: [rate, 0, 0, 0, slots]
 */
function headerLists(rom: Rom, size = 20): Header[][] {
  const { bytes } = rom;
  const isPointer = (value: number) => value >= ROM && value < ROM + bytes.length;
  const headerAt = (at: number): Header | null => {
    if (bytes[at] === 0xff || bytes[at + 2] !== 0 || bytes[at + 3] !== 0) return null;
    const tables = Array.from({ length: size / 4 - 1 }, (_, k) => rom.u32(at + 4 + 4 * k));
    const valid = (p: number) => p === 0 || (isPointer(p) && isPointer(rom.u32(p - ROM + 4)));
    return tables.every(valid) ? { id: `${bytes[at]}.${bytes[at + 1]}`, tables } : null;
  };
  // One without any Pokémon can be in a list, not start it: the ROM is full of zeros
  const starts = (at: number) => headerAt(at)?.tables.some(Boolean);
  const lists: Header[][] = [];
  for (let at = 0; at < bytes.length - 100;) {
    if (!(starts(at) && starts(at + size) && starts(at + 2 * size))) {
      at += 4;
      continue;
    }
    const list: Header[] = [];
    for (let header; (header = headerAt(at)); at += size) list.push(header);
    if (bytes[at] === 0xff && list.length >= 5) lists.push(list);
  }
  return lists;
}

function gbaTables(
  rom: Rom,
  [land, water, rock, fish, hidden = 0]: number[],
  landName: EncounterMethod,
  merge?: Merge,
) {
  // A slot: [min level, max level, species (16 bits)]
  const slotsOf = (pointer: number, count: number): Slot[] => {
    if (!pointer) return [];
    const at = rom.u32(pointer - ROM + 4) - ROM;
    return Array.from({ length: count }, (_, i): Slot => {
      const slot = at + 4 * i;
      return [rom.bytes[slot], rom.bytes[slot + 1], rom.u16(slot + 2)];
    });
  };
  const tables: RomPlace['tables'] = {};
  const put = (name: EncounterMethod, table: EncounterSlot[]) => {
    if (table.length) tables[name] = table;
  };
  put(landName, tableOf(slotsOf(land, 12), LAND, merge));
  put('water', tableOf(slotsOf(water, 5), WATER, merge));
  put('rock', tableOf(slotsOf(rock, 5), WATER, merge));
  put('hidden', tableOf(slotsOf(hidden, 3), HIDDEN, merge));
  const rods = slotsOf(fish, 10);
  for (const [rod, from, chances] of RODS) put(rod, tableOf(rods.slice(from), chances, merge));
  return tables;
}

function gbaPlaces(rom: Rom, game: RomGame): RomPlace[] {
  const hidden = game === 'emerald-imperium' || game === 'emerald-seaglass';
  const lists = headerLists(rom, game === 'soul-gold' ? 84 : hidden ? 24 : 20);
  const main = lists.reduce((a, b) => (b.length > a.length ? b : a), []);
  const groups = rom.u32(MAP_GROUPS[game] ?? FIRE_RED_GROUPS) - ROM;
  const areaOf = (id: string) => {
    const [group, map] = id.split('.').map(Number);
    // Unbound scrambles the pointers to its groups
    const maps = rom.u32(groups + 4 * group) ^ (game === 'unbound' ? 0xb749de : 0);
    const header = rom.u32(maps - ROM + 4 * map) - ROM;
    // SoulGold has more than 256 places
    return game === 'soul-gold' ? rom.u16(header + 0x14) : rom.bytes[header + 0x14];
  };
  const others = lists
    .filter((list) => list !== main)
    .map((list) => new Map(list.map(({ id, tables }) => [id, tables])));
  // Radical Red looks in its list of the hour first (17:00 to 4:00, then the rest of the day, in the
  // order of the ROM), and in the list of FireRed's tables for the ways it does not have.
  // Unbound has one more list, for the night.
  const [nights, days] =
    game === 'radical-red' ? others : game === 'unbound' ? [others[0], undefined] : [];
  if (game === 'radical-red' && !days) return [];
  // Its randomizer draws slot by slot: they stay apart, in their order (see mergedPlaces)
  const merge = game === 'emerald-imperium' ? (slots: EncounterSlot[]) => slots : undefined;
  return main.flatMap(({ id, tables: listed }) => {
    // Emerald Seaglass has the hidden ones before the fish
    const [land, water, rock, hiddenOnes, fish] = listed;
    const usual = game === 'emerald-seaglass' ? [land, water, rock, fish, hiddenOnes] : listed;
    const at = (list?: Map<string, number[]>) => usual.map((t, i) => list?.get(id)?.[i] || t);
    const day = gbaTables(rom, at(days), 'day', merge);
    // shortcut: two maps have other fish or surf at night, only those of the day are given
    const nightLand = (game === 'soul-gold' && listed[15]) || at(nights)[0];
    const night = gbaTables(rom, [nightLand, 0, 0, 0], 'night', merge);
    const { day: byDay, ...rest } = day;
    const same = JSON.stringify(byDay) === JSON.stringify(night.night);
    const tables = same ? { ...(byDay && { land: byDay }), ...rest } : { ...day, ...night };
    const area = areaOf(id);
    // SoulGold has a list for a map that is not there
    return area !== undefined && Object.keys(tables).length ? [{ id, area, tables }] : [];
  });
}

// ---------- Renegade Platinum (Nintendo DS) ----------
/** A file of the ROM, by its path */
function ndsFile(rom: Rom, path: string): Uint8Array | null {
  const fnt = rom.u32(0x40);
  const fat = rom.u32(0x48);
  let folder = 0;
  for (const part of path.split('/')) {
    let at = fnt + rom.u32(fnt + 8 * folder);
    let id = rom.u16(fnt + 8 * folder + 4);
    for (;;) {
      const length = rom.bytes[at] & 0x7f;
      if (!length) return null;
      const name = String.fromCharCode(...rom.bytes.subarray(at + 1, at + 1 + length));
      const isFolder = rom.bytes[at] >= 0x80;
      at += 1 + length;
      if (name === part) {
        if (!isFolder) return rom.bytes.subarray(rom.u32(fat + 8 * id), rom.u32(fat + 8 * id + 4));
        folder = rom.u16(at) & 0xfff;
        break;
      }
      if (isFolder) at += 2;
      else id++;
    }
  }
  return null;
}

function narc(file: Uint8Array): Rom[] {
  const b = new Rom(file);
  const names = 16 + b.u32(20);
  const data = names + b.u32(names + 4) + 8;
  return Array.from(
    { length: b.u16(24) },
    (_, i) => new Rom(file.subarray(data + b.u32(28 + 8 * i), data + b.u32(32 + 8 * i))),
  );
}

function platinumPlaces(rom: Rom, isLocation: (id: number) => boolean): RomPlace[] {
  const archive = ndsFile(rom, 'fielddata/encountdata/pl_enc_data.narc');
  if (!archive) return [];
  const files = narc(archive);
  // Map headers in arm9, 24 bytes each: encounter file at 0x0E, location at 0x12
  const arm9 = new Rom(rom.bytes.subarray(rom.u32(0x20), rom.u32(0x20) + rom.u32(0x2c)));
  const fits = (at: number) => {
    const file = arm9.u16(at + 0x0e);
    return (file === 0xffff || file < files.length) && isLocation(arm9.bytes[at + 0x12]);
  };
  let headers = 0;
  let most = 0;
  for (let at = 0; at < arm9.bytes.length - 24 * 400; at += 2) {
    let n = 0;
    while (at + 24 * (n + 1) <= arm9.bytes.length && fits(at + 24 * n)) n++;
    if (n > most) [most, headers] = [n, at];
  }
  if (most < 400) return [];
  // Several maps share a file: the first gives its location
  const areas = new Map<number, number>();
  for (let i = 0; i < most; i++) {
    const file = arm9.u16(headers + 24 * i + 0x0e);
    if (file !== 0xffff && !areas.has(file)) areas.set(file, arm9.bytes[headers + 24 * i + 0x12]);
  }
  return [...areas].flatMap(([file, area]) => {
    const b = files[file];
    const word = (i: number) => b.u32(4 * i);
    // Grass: [level, species] x 12, then the species of the day and of the night in slots 3 and 4
    const grass = Array.from({ length: 12 }, (_, i): Slot => {
      const level = word(1 + 2 * i);
      return [level, level, word(2 + 2 * i)];
    });
    const timed = (first: number) =>
      grass.map((slot, i): Slot =>
        i === 2 || i === 3 ? [slot[0], slot[1], word(first + i - 2)] : slot,
      );
    // Water and rods: rate, then [max level, min level, 0, 0, species (32 bits)] x 5
    const water = (start: number) =>
      Array.from({ length: 5 }, (_, i): Slot => {
        const at = 4 * start + 4 + 8 * i;
        return [b.bytes[at + 1], b.bytes[at], word(start + 2 + 2 * i)];
      });
    const tables: RomPlace['tables'] = {};
    const put = (name: EncounterMethod, table: EncounterSlot[]) => {
      if (table.length) tables[name] = table;
    };
    const day = tableOf(timed(27), LAND);
    const night = tableOf(timed(29), LAND);
    if (JSON.stringify(day) === JSON.stringify(night)) put('land', tableOf(grass, LAND));
    else {
      put('day', day);
      put('night', night);
    }
    put('water', tableOf(water(51), WATER));
    put('rock', tableOf(water(62), WATER));
    put('oldRod', tableOf(water(73), WATER));
    put('goodRod', tableOf(water(84), RODS_PT));
    put('superRod', tableOf(water(95), RODS_PT));
    return Object.keys(tables).length ? [{ id: String(file), area, tables }] : [];
  });
}

/** The places with wild Pokémon, always in the same order for a game; none: not a ROM of it */
export function romPlaces(
  bytes: Uint8Array,
  game: RomGame,
  isLocation: (id: number) => boolean,
): RomPlace[] {
  const rom = new Rom(bytes);
  return game === 'renegade-platinum' ? platinumPlaces(rom, isLocation) : gbaPlaces(rom, game);
}
