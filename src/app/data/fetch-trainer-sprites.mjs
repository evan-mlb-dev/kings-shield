// Usage:  node src/app/data/fetch-trainer-sprites.mjs
//
// The sprites of the trainers named in trainer-classes.ts, from Pokémon Showdown
// (https://play.pokemonshowdown.com/sprites/trainers/), without the empty space around them, in
// public/images/trainers/.
import { mkdir, writeFile } from 'node:fs/promises';
import { TRAINER_SPRITES } from '../shared/icons/trainer-classes.ts';
import { decode, encode } from './png.mjs';

const SOURCE = 'https://play.pokemonshowdown.com/sprites/trainers/';
const out = new URL('../../../public/images/trainers/', import.meta.url);

function trimmed({ width, height, pixels }) {
  const [xs, ys] = [[], []];
  for (let at = 3; at < pixels.length; at += 4) {
    if (!pixels[at]) continue;
    xs.push(((at - 3) / 4) % width);
    ys.push(Math.floor((at - 3) / 4 / width));
  }
  const [left, right] = [Math.min(...xs), Math.max(...xs) + 1];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys) + 1];
  const lines = [];
  for (let y = top; y < bottom; y++) {
    lines.push(Buffer.of(0), pixels.subarray((y * width + left) * 4, (y * width + right) * 4));
  }
  return encode(Buffer.concat(lines), right - left, bottom - top);
}

await mkdir(out, { recursive: true });
const missing = [];
const left = [...TRAINER_SPRITES];
/** Eight at a time */
const worker = async () => {
  for (let name = left.pop(); name; name = left.pop()) {
    const res = await fetch(`${SOURCE}${name}.png`);
    if (!res.ok) {
      missing.push(name);
      continue;
    }
    const image = trimmed(decode(Buffer.from(await res.arrayBuffer())));
    await writeFile(new URL(`${name}.png`, out), image);
  }
};
await Promise.all(Array.from({ length: 8 }, worker));
console.log(
  `${TRAINER_SPRITES.length - missing.length} sprites. Missing: ${missing.join(', ') || 'none'}`,
);
