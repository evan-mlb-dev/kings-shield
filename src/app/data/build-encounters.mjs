// Usage:  node src/app/data/build-encounters.mjs <radical-red|unbound|renegade-platinum|run-and-bun> <rom>
//
// The wild Pokémon of each map, read from your own ROM of the game (not provided), in the shape of
// the Elite Redux ones (shared/encounters.ts). Only the encounter tables and the place names are
// kept. Unbound gives its maps no names the ROM can tell: they come from ydarissep's Unbound Pokédex.
// Renegade Platinum: run build-renegade-platinum-data.mjs first, its place names are used.

import { mkdir, readFile, writeFile } from 'node:fs/promises';

const [game, romPath] = process.argv.slice(2);
const GAMES = ['radical-red', 'unbound', 'renegade-platinum', 'run-and-bun'];
if (!GAMES.includes(game) || !romPath) throw new Error(`Give the game (${GAMES}) and its ROM.`);
const out = new URL(`./${game}/encounters.json`, import.meta.url);
const rom = await readFile(romPath);
const ROM = 0x08000000;
const u32 = (at) => (at >= 0 && at <= rom.length - 4 ? rom.readUInt32LE(at) : 0);
const isPointer = (value) => value >= ROM && value < ROM + rom.length;

// ---------- Encounter tables ----------
// gWildMonHeaders: [map group, map number, 0, 0, land, water, rock smash, fishing], 0xFF at the end.
// Each table: [rate, 0, 0, 0, slots]; a slot: [min level, max level, species (16 bits)]
const SLOTS = [12, 5, 5, 10];
function headerAt(at) {
  const tables = [0, 1, 2, 3].map((k) => u32(at + 4 + 4 * k));
  const valid = (p) => p === 0 || (isPointer(p) && isPointer(u32(p - ROM + 4)));
  return rom[at + 2] === 0 && rom[at + 3] === 0 && tables.some(Boolean) && tables.every(valid)
    ? { group: rom[at], map: rom[at + 1], tables }
    : null;
}
/** Every list of headers of the ROM (Unbound has one more, for the night) */
function headerLists() {
  const lists = [];
  for (let at = 0; at < rom.length - 100;) {
    if (!(headerAt(at) && headerAt(at + 20) && headerAt(at + 40))) {
      at += 4;
      continue;
    }
    const list = [];
    for (let header; (header = headerAt(at)); at += 20) list.push(header);
    if (rom[at] === 0xff && list.length >= 5) lists.push(list);
  }
  return lists;
}
const slotsOf = (pointer, count) => {
  if (!pointer) return [];
  const at = u32(pointer - ROM + 4) - ROM;
  return Array.from({ length: count }, (_, i) => [
    rom[at + 4 * i],
    rom[at + 4 * i + 1],
    rom.readUInt16LE(at + 4 * i + 2),
  ]);
};

// Chance of each slot, in % (FireRed)
const LAND = [20, 20, 10, 10, 10, 10, 5, 5, 4, 4, 1, 1];
const WATER = [60, 30, 5, 4, 1];
const RODS = {
  oldRod: [0, [70, 30]],
  goodRod: [2, [60, 20, 20]],
  superRod: [5, [40, 40, 15, 4, 1]],
};
/** A species in several slots is listed once, chances added up */
function tableOf(slots, chances) {
  const found = new Map();
  chances.forEach((chance, i) => {
    const [low, high, id] = slots[i] ?? [];
    // A few slots of the games give the highest level first
    const [min, max] = [Math.min(low, high), Math.max(low, high)];
    if (!id) return;
    const seen = found.get(id);
    if (seen) {
      seen[0] = Math.min(seen[0], min);
      seen[1] = Math.max(seen[1], max);
      seen[3] += chance;
    } else found.set(id, [min, max, id, chance]);
  });
  return [...found.values()].sort((a, b) => b[3] - a[3] || a[0] - b[0]);
}
function tablesOf({ tables: [land, water, rock, fish] }, landName = 'land') {
  const tables = {};
  const put = (name, table) => table.length && (tables[name] = table);
  put(landName, tableOf(slotsOf(land, 12), LAND));
  put('water', tableOf(slotsOf(water, 5), WATER));
  put('rock', tableOf(slotsOf(rock, 5), WATER));
  const rods = slotsOf(fish, 10);
  for (const [rod, [from, chances]] of Object.entries(RODS)) {
    put(rod, tableOf(rods.slice(from), chances));
  }
  return tables;
}

// ---------- Names of the maps ----------
const CHARS = {
  ...{ 0x00: ' ', 0x1b: 'é', 0xab: '!', 0xac: '?', 0xad: '.', 0xae: '-', 0xb0: '…' },
  ...{ 0xb3: "'", 0xb4: "'", 0xb8: ',', 0xba: '/', 0xf0: ':' },
};
for (let i = 0; i < 26; i++)
  [CHARS[0xbb + i], CHARS[0xd5 + i]] = [65 + i, 97 + i].map((c) => String.fromCharCode(c));
for (let i = 0; i < 10; i++) CHARS[0xa1 + i] = String(i);
function textAt(at) {
  let text = '';
  for (let c; (c = rom[at]) !== 0xff; at++) {
    if (!(c in CHARS) || text.length > 30) return null;
    text += CHARS[c];
  }
  return text;
}

/** Radical Red keeps the tables of FireRed: map headers by group, names by map section */
function kantoNames() {
  // The names by map section, from Pallet Town (0x58): found by their first two
  const named = (at) =>
    textAt(u32(at) - ROM) === 'Pallet Town' && textAt(u32(at + 4) - ROM) === 'Viridian City';
  let names = 0;
  while (names < rom.length - 8 && !named(names)) names += 4;
  // gMapGroups, as Overworld_GetMapHeaderByGroupAndId reads it
  const groups = u32(0x5524c) - ROM;
  if (!named(names) || !isPointer(groups + ROM)) throw new Error('Map tables not found.');
  return ({ group, map }) => {
    const header = u32(u32(groups + 4 * group) - ROM + 4 * map) - ROM;
    return textAt(u32(names + 4 * (rom[header + 0x14] - 0x58)) - ROM) ?? `Map ${group}.${map}`;
  };
}

/** Run & Bun keeps the tables of Emerald: names by map section, 8 bytes each, from Littleroot */
function hoennNames() {
  const named = (at) =>
    textAt(u32(at) - ROM) === 'Littleroot Town' && textAt(u32(at + 8) - ROM) === 'Oldale Town';
  let names = 0;
  while (names < rom.length - 16 && !named(names)) names += 4;
  // gMapGroups, as Overworld_GetMapHeaderByGroupAndId of Run & Bun 1.07 reads it
  const groups = u32(0xa2ab4) - ROM;
  if (!named(names) || !isPointer(groups + ROM)) throw new Error('Map tables not found.');
  return ({ group, map }) => {
    const header = u32(u32(groups + 4 * group) - ROM + 4 * map) - ROM;
    return textAt(u32(names + 8 * rom[header + 0x14]) - ROM) ?? `Map ${group}.${map}`;
  };
}

async function unboundNames() {
  const url =
    'https://raw.githubusercontent.com/ydarissep/Unbound-Pokedex/main/src/locations/encounters.json';
  const list = await (await fetch(url)).json();
  const words = (name) =>
    name
      .split('_')
      .map((w) => (/^(B?\d+F|[A-Z]\d?)$/.test(w) ? w : w[0] + w.slice(1).toLowerCase()))
      .join(' ');
  const names = new Map(list.map((e) => [`${e.mapGroup}.${e.mapNum}`, words(e.mapName)]));
  return ({ group, map }) => names.get(`${group}.${map}`) ?? `Map ${group}.${map}`;
}

// ---------- Places ----------
async function gbaEncounters() {
  const lists = headerLists();
  const [main, night] = [...lists].sort((a, b) => b.length - a.length);
  if (!main) throw new Error('No encounter table found.');
  const nameOf =
    game === 'unbound'
      ? await unboundNames()
      : game === 'run-and-bun'
        ? hoennNames()
        : kantoNames();
  const atNight = new Map(
    (game === 'unbound' ? (night ?? []) : []).map((h) => [`${h.group}.${h.map}`, h]),
  );
  return main.flatMap((header) => {
    const dark = atNight.get(`${header.group}.${header.map}`);
    const tables = {
      ...tablesOf(header, dark ? 'day' : 'land'),
      ...(dark && tablesOf({ tables: [dark.tables[0], 0, 0, 0] }, 'night')),
    };
    return Object.keys(tables).length ? [{ map: nameOf(header), tables }] : [];
  });
}

// ---------- Renegade Platinum (Nintendo DS) ----------
/** A file of the ROM, by its path */
function ndsFile(path) {
  const fnt = u32(0x40);
  const fat = u32(0x48);
  let folder = 0;
  for (const part of path.split('/')) {
    let at = fnt + u32(fnt + 8 * folder);
    let id = rom.readUInt16LE(fnt + 8 * folder + 4);
    for (;;) {
      const length = rom[at] & 0x7f;
      if (!length) throw new Error(`${path} not found`);
      const name = rom.toString('latin1', at + 1, at + 1 + length);
      const isFolder = rom[at] >= 0x80;
      at += 1 + length;
      if (name === part) {
        if (isFolder) folder = rom.readUInt16LE(at) & 0xfff;
        else return rom.subarray(u32(fat + 8 * id), u32(fat + 8 * id + 4));
        break;
      }
      if (isFolder) at += 2;
      else id++;
    }
  }
}
function narc(path) {
  const b = ndsFile(path);
  const count = b.readUInt16LE(24);
  const names = 16 + b.readUInt32LE(20);
  const data = names + b.readUInt32LE(names + 4) + 8;
  return Array.from({ length: count }, (_, i) =>
    b.subarray(data + b.readUInt32LE(28 + 8 * i), data + b.readUInt32LE(32 + 8 * i)),
  );
}

async function platinumEncounters() {
  const data = new URL('./renegade-platinum/game-data.json', import.meta.url);
  const { locations } = JSON.parse(await readFile(data, 'utf8'));
  const files = narc('fielddata/encountdata/pl_enc_data.narc');
  // Map headers in arm9, 24 bytes each: encounter file at 0x0E, place name at 0x12
  const arm9 = rom.subarray(u32(0x20), u32(0x20) + u32(0x2c));
  const fits = (at) => {
    const file = arm9.readUInt16LE(at + 0x0e);
    return (file === 0xffff || file < files.length) && arm9[at + 0x12] in locations;
  };
  let headers = 0;
  let most = 0;
  for (let at = 0; at < arm9.length - 24 * 400; at += 2) {
    let n = 0;
    while (at + 24 * (n + 1) <= arm9.length && fits(at + 24 * n)) n++;
    if (n > most) [most, headers] = [n, at];
  }
  if (most < 400) throw new Error('Map headers not found.');
  // Several maps share a file: the first gives its name
  const nameOf = new Map();
  for (let i = 0; i < most; i++) {
    const file = arm9.readUInt16LE(headers + 24 * i + 0x0e);
    if (file !== 0xffff && !nameOf.has(file))
      nameOf.set(file, locations[arm9[headers + 24 * i + 0x12]]);
  }
  const WATER_PT = [60, 30, 5, 4, 1];
  const RODS_PT = [40, 40, 15, 4, 1];
  return [...nameOf].flatMap(([file, map]) => {
    const b = files[file];
    const word = (i) => b.readUInt32LE(4 * i);
    // Grass: [level, species] x 12, then the species of the day and of the night in slots 3 and 4
    const grass = Array.from({ length: 12 }, (_, i) => [
      word(1 + 2 * i),
      word(1 + 2 * i),
      word(2 + 2 * i),
    ]);
    const timed = (first) =>
      grass.map((slot, i) => (i === 2 || i === 3 ? [slot[0], slot[1], word(first + i - 2)] : slot));
    // Water and rods: rate, then [max level, min level, 0, 0, species (32 bits)] x 5
    const water = (start) =>
      Array.from({ length: 5 }, (_, i) => [
        b[4 * start + 4 + 8 * i + 1],
        b[4 * start + 4 + 8 * i],
        word(start + 2 + 2 * i),
      ]);
    const tables = {};
    const put = (name, table) => table.length && (tables[name] = table);
    const day = tableOf(timed(27), LAND);
    const night = tableOf(timed(29), LAND);
    if (JSON.stringify(day) === JSON.stringify(night)) put('land', tableOf(grass, LAND));
    else [put('day', day), put('night', night)];
    put('water', tableOf(water(51), WATER_PT));
    put('rock', tableOf(water(62), WATER_PT));
    put('oldRod', tableOf(water(73), WATER_PT));
    put('goodRod', tableOf(water(84), RODS_PT));
    put('superRod', tableOf(water(95), RODS_PT));
    return Object.keys(tables).length ? [{ map, tables }] : [];
  });
}

const encounters =
  game === 'renegade-platinum' ? await platinumEncounters() : await gbaEncounters();
// Floors of a cave share a name: numbered, in the order of the game
const count = new Map();
for (const { map } of encounters) count.set(map, (count.get(map) ?? 0) + 1);
const numbered = new Map();
for (const place of encounters) {
  if (count.get(place.map) === 1) continue;
  const n = (numbered.get(place.map) ?? 0) + 1;
  numbered.set(place.map, n);
  place.map += ` (${n})`;
}

await mkdir(new URL('./', out), { recursive: true });
await writeFile(out, JSON.stringify(encounters) + '\n');
console.log(`${encounters.length} places with wild Pokémon`);
