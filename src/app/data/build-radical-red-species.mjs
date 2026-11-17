// Usage:  node src/app/data/build-radical-red-species.mjs <radical red.gba>
//
// What the ROM knows of each species and the dex export does not:
//   radical-red/growth-rates.json   experience curves that are not the official ones
//   radical-red/ability-names.json  abilities that have another name on some species

import { readFile, writeFile } from 'node:fs/promises';
import { reader } from './fire-red-rom.mjs';

if (!process.argv[2]) {
  console.error('Usage: node src/app/data/build-radical-red-species.mjs <radical red.gba>');
  process.exit(1);
}
const rom = await readFile(process.argv[2]);
const { u16, u32, ptr, inRom, text } = reader(rom);
const json = async (name) => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));
const [species, official, abilities] = await Promise.all(
  ['./species.json', './growth-rates.json', './abilities.json'].map(json),
);

/** Where the game reads gBaseStats */
const BASE_STATS = ptr(0x1bc);
const CURVES = ['medium-fast', 'erratic', 'fluctuating', 'medium-slow', 'fast', 'slow'];
/** Radical Red 4.1: species, ability, then the name to show, 8 bytes in all */
const OTHER_NAMES = 0x11248ac;
const OTHER_NAMES_END = 0x1124d00;

const curves = {};
for (const [id, s] of Object.entries(species)) {
  const at = BASE_STATS + 28 * id;
  const { hp, atk, def, spe, spa, spd } = s.baseStats;
  if ([hp, atk, def, spe, spa, spd].some((stat, i) => rom[at + i] !== stat)) {
    throw new Error(`${s.name} (${id}): not its base stats, another version of the game?`);
  }
  const curve = CURVES[rom[at + 19]];
  if (!curve) throw new Error(`${s.name} (${id}): unknown curve ${rom[at + 19]}`);
  if (curve !== official[s.dex]) curves[id] = curve;
}

const joined = new Map(abilities.map((a) => [a.id, a.name.split(' / ')]));
const names = {};
for (let at = OTHER_NAMES; at < OTHER_NAMES_END; at += 4) {
  const [id, ability] = [u16(at), u16(at + 2)];
  if (!species[id] || !inRom(u32(at + 4))) continue;
  const name = text(ptr(at + 4));
  // The first one is the name of the ability everywhere else
  if ((joined.get(ability)?.indexOf(name) ?? -1) < 1) continue;
  (names[id] ??= {})[ability] = name;
}

const write = (name, data) =>
  writeFile(new URL(`./radical-red/${name}`, import.meta.url), JSON.stringify(data) + '\n');
await write('growth-rates.json', curves);
await write('ability-names.json', names);
console.log(`${Object.keys(curves).length} curves, names for ${Object.keys(names).length} species`);
