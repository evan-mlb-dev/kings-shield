// Usage:  node src/app/data/build-encounters.mjs <radical-red|unbound|renegade-platinum|run-and-bun> <rom>
//
// The wild Pokémon of each map, read from your own ROM of the game (not provided), in the shape of
// the Elite Redux ones (shared/encounters.ts). Only the encounter tables and the place names are
// kept. Unbound gives its maps no names the ROM can tell: they come from ydarissep's Unbound Pokédex.
// Renegade Platinum: run build-renegade-platinum-data.mjs first, its place names are used.
// Unbound: also writes unbound/locations.json, the name of each place a Pokémon can be met at.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { romPlaces } from '../shared/rom-encounters.ts';

const [game, romPath] = process.argv.slice(2);
const GAMES = ['radical-red', 'unbound', 'renegade-platinum', 'run-and-bun'];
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
  if (game === 'run-and-bun') {
    const section = sectionNames('Littleroot Town', 'Oldale Town', 8);
    return ({ area, id }) => section(area) ?? `Map ${id}`;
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
  area,
  tables,
}));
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
