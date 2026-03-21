// Usage:  node src/app/data/build-move-flags.mjs
//
// Categories of moves (punches, bites, sound moves…) that abilities boost, for every game but
// Elite Redux, which has its own. From Pokémon Showdown (MIT) and from the engine of Radical Red
// and Unbound: https://github.com/Skeli789/Complete-Fire-Red-Upgrade

import { writeFile } from 'node:fs/promises';

const SHOWDOWN = 'https://play.pokemonshowdown.com/data/moves.json';
const ENGINE =
  'https://raw.githubusercontent.com/Skeli789/Complete-Fire-Red-Upgrade/master/assembly/data/move_tables.json';
const out = new URL('./move-flags.json', import.meta.url);

async function json(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const FLAGS = ['contact', 'punch', 'bite', 'pulse', 'slicing', 'sound', 'heal'];
const TABLES = {
  gPunchingMoves: 'punch',
  gBitingMoves: 'bite',
  gPulseAuraMoves: 'pulse',
  gSoundMoves: 'sound',
  gSheerForceBoostedMoves: 'sheerForce',
  gPercent25RecoilMoves: 'reckless',
  gPercent33RecoilMoves: 'reckless',
  gPercent50RecoilMoves: 'reckless',
  gTwoToFiveStrikesMoves: 'multiHit',
};
// No table of them anywhere
const KICKS =
  `blazekick doublekick highjumpkick jumpkick lowkick lowsweep megakick rollingkick stomp
  stompingtantrum thunderouskick triplekick tripleaxel tropkick axekick`.split(/\s+/);

const flags = new Map();
const add = (id, flag) => flags.set(id, (flags.get(id) ?? new Set()).add(flag));

for (const [id, move] of Object.entries(await json(SHOWDOWN))) {
  if (move.isZ || move.isMax) continue;
  for (const flag of FLAGS) if (move.flags[flag]) add(id, flag);
  if (move.recoil || move.hasCrashDamage) add(id, 'reckless');
  if (move.secondary || move.secondaries || move.hasSheerForce) add(id, 'sheerForce');
  if (Array.isArray(move.multihit)) add(id, 'multiHit');
}
const tables = await json(ENGINE);
for (const [table, flag] of Object.entries(TABLES)) {
  for (const move of tables[table]) add(norm(move.replace('MOVE_', '')), flag);
}
for (const id of KICKS) add(id, 'kick');

const sorted = [...flags].sort(([a], [b]) => a.localeCompare(b));
await writeFile(out, JSON.stringify(Object.fromEntries(sorted.map(([id, f]) => [id, [...f]]))));
console.log(`${sorted.length} moves`);
