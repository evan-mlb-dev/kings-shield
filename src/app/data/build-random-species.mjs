// Usage:  node src/app/data/build-random-species.mjs <Radical Red 4.1 rom>
//
// The species Radical Red's in-game randomizer draws from, read from your own ROM of the game (not
// provided): one table for the usual mode, and one per step of the run for the scaled one
// (shared/random-species.ts). Each table: [length (16 bits), species (16 bits)...]

import { readFile, writeFile } from 'node:fs/promises';

const [romPath] = process.argv.slice(2);
if (!romPath) throw new Error('Give the ROM of Radical Red 4.1.');
const rom = await readFile(romPath);
const TABLES = {
  all: 0x1163b98,
  badge6: 0x11643aa,
  beforeBadge6: 0x1164b52,
  badge4: 0x1165292,
  badge2: 0x11659a4,
  start: 0x1165e18,
};
const tables = Object.fromEntries(
  Object.entries(TABLES).map(([name, at]) => [
    name,
    Array.from({ length: rom.readUInt16LE(at) }, (_, i) => rom.readUInt16LE(at + 2 + 2 * i)),
  ]),
);
if (tables.all.length !== 1032 || tables.start.length !== 330) throw new Error('Not this version.');
await writeFile(
  new URL('./radical-red/random-species.json', import.meta.url),
  JSON.stringify(tables) + '\n',
);
