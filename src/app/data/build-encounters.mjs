// Usage:  node src/app/data/build-encounters.mjs <radical-red|unbound|renegade-platinum|run-and-bun|emerald-kaizo|
//                                                emerald-imperium|emerald-seaglass|soul-gold> <rom>
//
// The wild Pokémon of each map, read from your own ROM of the game (not provided), in the shape of
// the Elite Redux ones (shared/encounters.ts). Only the encounter tables and the place names are
// kept. Unbound gives its maps no names the ROM can tell: they come from ydarissep's Unbound Pokédex.
// Renegade Platinum: run build-renegade-platinum-data.mjs first, its place names are used.
// Emerald Kaizo, Imperium, Seaglass, SoulGold: run build-<game>-data.mjs first, its names of the Pokémon are used.
// Unbound: also writes unbound/locations.json, the name of each place a Pokémon can be met at.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { romPlaces } from '../shared/rom-encounters.ts';

const [game, romPath] = process.argv.slice(2);
const GAMES = [
  ...['radical-red', 'unbound', 'renegade-platinum', 'run-and-bun', 'emerald-kaizo'],
  ...['emerald-imperium', 'emerald-seaglass', 'soul-gold'],
];
if (!GAMES.includes(game) || !romPath) throw new Error(`Give the game (${GAMES}) and its ROM.`);
const out = new URL(`./${game}/encounters.json`, import.meta.url);
const rom = await readFile(romPath);
const ROM = 0x08000000;
const u32 = (at) => (at >= 0 && at <= rom.length - 4 ? rom.readUInt32LE(at) : 0);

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

/** The names by map section, found by the first two: FireRed's (4 bytes each), Emerald's (8 bytes) */
function sectionNames(first, second, size) {
  const named = (at) => textAt(u32(at) - ROM) === first && textAt(u32(at + size) - ROM) === second;
  let names = 0;
  while (names < rom.length - 16 && !named(names)) names += 4;
  if (!named(names)) throw new Error('Place names not found.');
  return (section) => textAt(u32(names + size * section) - ROM);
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
  return new Map(list.map((e) => [`${e.mapGroup}.${e.mapNum}`, words(e.mapName)]));
}

/** Name of a place of the ROM */
async function placeNames() {
  if (game === 'renegade-platinum') return ({ area }) => locations[area];
  if (game === 'run-and-bun' || game === 'soul-gold') {
    const section = sectionNames('Littleroot Town', 'Oldale Town', 8);
    return ({ area, id }) => section(area) ?? `Map ${id}`;
  }
  if (game.startsWith('emerald')) {
    // In capitals in Emerald
    const section = sectionNames('LITTLEROOT TOWN', 'OLDALE TOWN', 8);
    const title = (name) => name?.toLowerCase().replace(/(^|[ -])[a-z]/g, (s) => s.toUpperCase());
    return ({ area, id }) => title(section(area)) ?? `Map ${id}`;
  }
  // FireRed's map sections start at 0x58
  if (game === 'radical-red') {
    const section = sectionNames('Pallet Town', 'Viridian City', 4);
    return ({ area, id }) => section(area - 0x58) ?? `Map ${id}`;
  }
  const section = sectionNames('Frozen Heights', 'Bellin Town', 4);
  const all = Array.from({ length: 109 }, (_, i) => [0x58 + i, section(i)]);
  await writeFile(
    new URL('./unbound/locations.json', import.meta.url),
    JSON.stringify(Object.fromEntries(all)) + '\n',
  );
  const names = await unboundNames();
  return ({ area, id }) => {
    const name = names.get(id);
    return name && name !== 'Unknown' ? name : (section(area - 0x58) ?? `Map ${id}`);
  };
}

const { locations } =
  game === 'renegade-platinum'
    ? JSON.parse(
        await readFile(new URL('./renegade-platinum/game-data.json', import.meta.url), 'utf8'),
      )
    : {};
const places = romPlaces(rom, game, (id) => id in locations);
if (!places.length) throw new Error('No encounter table found.');
const nameOf = await placeNames();
const encounters = places.map(({ id, area, tables }) => ({
  map: nameOf({ id, area }),
  ...(game === 'emerald-imperium' && { id }),
  area,
  tables,
}));
const u16 = (at) => rom.readUInt16LE(at);
const ptr = (at) => u32(at) - ROM;
const has = (at, ...bytes) => bytes.every((byte, i) => rom[at + i] === byte);
if (game === 'emerald-kaizo') await addKaizoGifts();
if (game === 'emerald-imperium') await addImperiumGifts();
if (game === 'emerald-seaglass') await addSeaglassGifts();
if (game === 'soul-gold') await addSoulGoldGifts();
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

/**
 * The scripts of the maps, in the order of the ROM. A command belongs to the map whose script starts
 * last before it: all are laid out map by map. Those moved to another map left a copy out of reach in
 * the first one, which has a lower number.
 */
function mapScripts(GROUPS, FIRST, LAST) {
  const scripts = [];
  const groups = [];
  const isGroup = (at) => ptr(at) > LAST && ptr(at) < GROUPS;
  // SoulGold has an empty group before its last one
  for (let at = GROUPS; isGroup(at) || isGroup(at + 4); at += 4) groups.push(ptr(at));
  groups.forEach((group, g) => {
    const end = groups.slice(g + 1).find((next) => next > 0) ?? GROUPS;
    for (let n = 0; group > 0 && group + 4 * n < end; n++) {
      const header = ptr(group + 4 * n);
      const map = {
        id: `${g}.${n}`,
        area: game === 'soul-gold' ? u16(header + 0x14) : rom[header + 0x14],
      };
      const add = (at) => at >= FIRST && at < LAST && scripts.push({ at, ...map });
      add(ptr(header + 8));
      const events = ptr(header + 4);
      if (events < FIRST) continue;
      const [people, , steps, signs] = [0, 1, 2, 3].map((k) => ptr(events + 4 + 4 * k));
      for (let i = 0; i < rom[events]; i++) add(ptr(people + 24 * i + 16));
      for (let i = 0; i < rom[events + 2]; i++) add(ptr(steps + 16 * i + 12));
      for (let i = 0; i < rom[events + 3]; i++)
        if (rom[signs + 12 * i + 5] < 5) add(ptr(signs + 12 * i + 8));
    }
  });
  return scripts.sort((a, b) => a.at - b.at);
}

function putGift({ id, area }, gift) {
  const map = nameOf({ id, area });
  const i = places.findIndex((place) => place.id === id);
  let place = encounters[i] ?? encounters.find((other) => other.map === map);
  if (!place) encounters.push((place = { map, area, tables: {} }));
  place.gifts ??= [];
  if (!place.gifts.some(([other]) => other === gift[0])) place.gifts.push(gift);
}

async function speciesOf(folder) {
  const file = new URL(`./${folder}/game-data.json`, import.meta.url);
  return JSON.parse(await readFile(file, 'utf8')).species;
}

/**
 * The Pokémon of the events: species, level and item in variables, then what makes them. Trades:
 * [name, species (at `given`), …, species asked for (at 56)], 60 bytes each
 */
function eventOrTrade(at, script, species, trades, given) {
  const [mon, level] = [u16(at + 3), u16(at + 8)];
  if (has(at, 0x16, 4, 0x80) && has(at + 5, 0x16, 5, 0x80) && [0x1e2, 0x103].includes(u16(at + 16)))
    if (species[mon] && level >= 30 && level <= 100) putGift(script, [mon, 1]);
  if (has(at, 0x16, 8, 0x80) && u16(at + 3) < 4 && has(at + 5, 0x19, 4, 0x80, 8, 0x80)) {
    const trade = trades + 60 * u16(at + 3);
    const label = `Trade for ${species[u16(trade + 56)].name}`;
    putGift(script, [u16(trade + given), 0, label]);
  }
}

/** Emerald Kaizo hides its legendaries in the scripts of Emerald: given, traded or fought once */
async function addKaizoGifts() {
  const species = await speciesOf('emerald-kaizo');
  const [FIRST, LAST] = [0x1dc000, 0x2d0000];
  const scripts = mapScripts(0x486578, FIRST, LAST);
  // The starters are in the code of the game: Treecko, Torchic, Mudkip, on Route 101
  for (let i = 0; i < 3; i++) putGift({ id: '0.16', area: 16 }, [u16(0x5b1df8 + 2 * i), 0]);
  let next = 0;
  for (let at = FIRST; at < LAST; at++) {
    while (scripts[next + 1]?.at <= at) next++;
    const [id, level] = [u16(at + 1), rom[at + 3]];
    const real = species[id] && level >= 1 && level <= 100 && u16(at + 4) < 377;
    // givemon: species, level, item, then zeros; giveegg, then the text of the egg
    if (has(at, 0x79) && real && !rom.subarray(at + 6, at + 15).some(Boolean))
      putGift(scripts[next], [id, 0]);
    if (has(at, 0x7a) && species[id] && has(at + 3, 0x6c, 0x02)) putGift(scripts[next], [id, 0]);
    // setwildbattle, then a sound, a flag or a variable
    if (has(at, 0xb6) && real && [0x30, 0x29, 0x16].includes(rom[at + 6]))
      putGift(scripts[next], [id, 1]);
    eventOrTrade(at, scripts[next], species, 0x338ed0, 12);
  }
}

/** Emerald Imperium: its commands give a Pokémon through two functions of the code */
async function addImperiumGifts() {
  const species = await speciesOf('emerald-imperium');
  const [FIRST, LAST] = [0x280000, 0x3a0000];
  const scripts = mapScripts(0xfc2f74, FIRST, LAST);
  // The 27 starters, in the house of Littleroot Town
  for (let i = 0; i < 27; i++) putGift({ id: '1.5', area: 0 }, [u16(0xde1084 + 2 * i), 0]);
  const GIVERS = [0x8203ab1, 0x82036b5];
  let next = 0;
  for (let at = FIRST; at < LAST; at++) {
    while (scripts[next + 1]?.at <= at) next++;
    // [callnative, function, side, slot, species, level, what else is set (32 bits)]
    if (has(at, 0x23) && GIVERS.includes(u32(at + 1)) && has(at + 5, 0, 6)) {
      const id = u16(at + 7);
      if (species[id] && !u16(at + 11)) putGift(scripts[next], [id, 0]);
      // The Game Corner: the one picked in a list, [0xe4, text, species] each, 127 to leave
      if (id === 0x8005)
        for (let row = at - 200; row < at; row++)
          if (has(row, 0xe4) && u32(row + 1) > ROM + FIRST && u16(row + 5) !== 127)
            putGift(scripts[next], [u16(row + 5), 0]);
    }
    const id = u16(at + 1);
    if (has(at, 0x7a) && species[id] && has(at + 3, 0x6c, 0x02)) putGift(scripts[next], [id, 0]);
    // setwildbattle, without an item nor a second Pokémon
    if (has(at, 0xb6) && species[id] && rom[at + 3] >= 20 && rom[at + 3] <= 100)
      if (!rom.subarray(at + 4, at + 11).some(Boolean)) putGift(scripts[next], [id, 1]);
    eventOrTrade(at, scripts[next], species, 0xec0cfc, 14);
  }
}

/** Emerald Seaglass: the events of Emerald, a Pokémon is given through a function of the code */
async function addSeaglassGifts() {
  const species = await speciesOf('emerald-seaglass');
  // Further on: the codes of the Mystery Gift, which have no place
  const [FIRST, LAST] = [0x270000, 0x30fd00];
  const scripts = mapScripts(0xb45148, FIRST, LAST);
  for (let i = 0; i < 3; i++) putGift({ id: '0.16', area: 16 }, [u16(0x9606c8 + 2 * i), 0]);
  let next = 0;
  for (let at = FIRST; at < LAST; at++) {
    while (scripts[next + 1]?.at <= at) next++;
    const given = has(at, 0x23) && u32(at + 1) === 0x81f2175 && has(at + 5, 0, 6);
    if (given && species[u16(at + 7)]) putGift(scripts[next], [u16(at + 7), 0]);
    const id = u16(at + 1);
    if (has(at, 0x7a) && species[id] && has(at + 3, 0x6c, 0x02)) putGift(scripts[next], [id, 0]);
    // setwildbattle, without an item nor a second Pokémon
    if (has(at, 0xb6) && species[id] && rom[at + 3] >= 20 && rom[at + 3] <= 100)
      if (!rom.subarray(at + 4, at + 11).some(Boolean)) putGift(scripts[next], [id, 1]);
    eventOrTrade(at, scripts[next], species, 0xa3db30, 14);
  }
}

/** SoulGold: a Pokémon is given by a function of the code, a legendary fought from the events */
async function addSoulGoldGifts() {
  const species = await speciesOf('soul-gold');
  const [FIRST, LAST] = [0x2dd000, 0x4c5000];
  // Before the maps: the events of the ship, of the phone and of the Frontier
  const MAPS = 0x320000;
  const [GIVER, LEGENDARY] = [0xa23e75d, [0x158, 0x201]];
  const scripts = mapScripts(0x15cc3a8, FIRST, LAST);
  const LAB = '1.5';
  // The six prizes of the Game Corner: [compare, variable, species, jump, where], 11 bytes each
  for (let i = 0; i < 6; i++) putGift({ id: '5.13', area: 198 }, [u16(0x3bb1e8 + 11 * i), 0]);
  let next = 0;
  for (let at = FIRST; at < LAST; at++) {
    while (scripts[next + 1]?.at <= at) next++;
    const script = scripts[next];
    if (at < MAPS && script.id !== LAB) continue;
    if (has(at, 0x23) && u32(at + 1) === GIVER && has(at + 5, 0, 6) && species[u16(at + 7)])
      putGift(script, [u16(at + 7), 0]);
    const id = u16(at + 1);
    // setwildbattle, without an item nor a second Pokémon
    if (has(at, 0xb6) && species[id] && rom[at + 3] >= 20 && rom[at + 3] < 100)
      if (!rom.subarray(at + 4, at + 11).some(Boolean)) putGift(script, [id, 1]);
    const [mon, level] = [u16(at + 3), u16(at + 8)];
    if (has(at, 0x16, 4, 0x80) && has(at + 5, 0x16, 5, 0x80) && level >= 20 && level <= 100) {
      const special = at + (rom[at + 10] === 0x16 ? 15 : 10);
      if (species[mon] && rom[special] === 0x25 && LEGENDARY.includes(u16(special + 1)))
        putGift(script, [mon, 1]);
    }
  }
}

await mkdir(new URL('./', out), { recursive: true });
await writeFile(out, JSON.stringify(encounters) + '\n');
console.log(`${encounters.length} places with wild Pokémon`);
