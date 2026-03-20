// Usage:  node src/app/data/build-weights.mjs
//
// Weights (kg) of Radical Red and Unbound species, for the moves whose power depends on them.
// From Pokémon Showdown (MIT): https://github.com/smogon/pokemon-showdown
// Elite Redux has its own weights, in its game data.

import { readFile, writeFile } from 'node:fs/promises';

const DEX = 'https://play.pokemonshowdown.com/data/pokedex.json';
const out = new URL('./weights.json', import.meta.url);

const res = await fetch(DEX);
if (!res.ok) throw new Error(`${DEX}: HTTP ${res.status}`);
const forms = new Map();
for (const s of Object.values(await res.json())) {
  if (!(s.num > 0) || !s.weightkg) continue;
  forms.set(s.num, [...(forms.get(s.num) ?? []), s]);
}

const local = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];

/** Forms have no name of their own in these games: the closest types and stats tell them apart */
function weightOf(species) {
  const distance = (form) =>
    STATS.reduce((sum, k) => sum + Math.abs(form.baseStats[k] - species.baseStats[k]), 0) +
    (form.types.join() === species.types.join() ? 0 : 1000);
  const list = forms.get(species.dex) ?? [];
  return list.reduce((best, f) => (distance(f) < distance(best) ? f : best), list[0])?.weightkg;
}

const weights = {};
for (const [game, species] of [
  ['radical-red', await local('./species.json')],
  ['unbound', (await local('./unbound/game-data.json')).species],
]) {
  const entries = Object.entries(species).map(([id, s]) => [id, weightOf(s)]);
  weights[game] = Object.fromEntries(entries.filter(([, w]) => w));
  console.log(`${game}: ${Object.keys(weights[game]).length} of ${entries.length} species`);
}
await writeFile(out, JSON.stringify(weights));
