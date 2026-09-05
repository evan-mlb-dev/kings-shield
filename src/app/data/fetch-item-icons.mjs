// Usage:  node src/app/data/fetch-item-icons.mjs   (after the build-*-data scripts)
//
// Icons of the items the first set (public/images/items/<Radical Red ID>.png) does not have:
// - Radical Red: its dex, https://github.com/JwowSquared/Radical-Red-Pokedex
// - Elite Redux: the image and palette its configuration gives to each item
//   (https://github.com/mattfleu99/er-config), from https://github.com/uepoch/eliteredux-source
// - Unbound and Renegade Platinum: https://github.com/PokeAPI/sprites, then Elite Redux's
// Those that are not Radical Red's are saved in public/images/items/extra/, and the `itemIcons` of
// each game-data.json says which one an item shows.

import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { decode, encode } from './png.mjs';

const RAW = 'https://raw.githubusercontent.com/';
const RR_ICONS = `${RAW}JwowSquared/Radical-Red-Pokedex/master/graphics/items/`;
const ER_GRAPHICS = `${RAW}uepoch/eliteredux-source/upcoming/graphics/items/`;
const ER_CONFIG = `${RAW}mattfleu99/er-config/upcoming/items/`;
const ER_DEX = `${RAW}ForwardFeed/ER-nextdex/main/static/js/data/gameDataV2.65.5.json`;
const POKEAPI = `${RAW}PokeAPI/sprites/master/sprites/items/`;
const iconDir = new URL('../../../public/images/items/', import.meta.url);
const extraDir = new URL('extra/', iconDir);
const SIZE = 30;

/** Radical Red items the first set has no icon for */
const RR_MISSING = [
  55,
  87,
  362,
  363,
  372,
  375,
  483,
  484,
  598,
  625,
  ...Array.from({ length: 19 }, (_, i) => 728 + i),
  749,
];

/** Names that differ from one source to another, and the closest icon of items that have none */
const ALIASES = {
  'elite-redux': { 'Salamencite R': 'Salamencite', 'Metagrossite R': 'Metagrossite' },
  unbound: {
    'Enigma Berry Old': 'Enigma Berry',
    Leek: 'Leek Stick',
    'Link Stone': 'Link Cable',
    'Dream Mist': 'Dream Patch',
    // Question marks in PokeAPI
    'Mega Anklet': 'Mega Bracelet',
    'Mega Bonnet': 'Mega Bracelet',
    'Mega Earing': 'Mega Bracelet',
    'Mega Pendant': 'Mega Bracelet',
    'Max Powder': 'Max Mushrooms',
    'Oddish Leaf': 'Petilil Leaf',
    'Hisui Rock': 'Icy Rock',
    'Quest Log': 'Journal',
    Uniform: 'Contest Costume--Jacket',
  },
  'renegade-platinum': {
    'Parlyz Heal': 'Paralyze Heal',
    'X Special': 'X Sp. Atk',
    'GS Ball': 'Poke Ball',
    'Odd Invitation': 'Letter',
  },
};

async function get(url) {
  const res = await fetch(url);
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}
const norm = (s) =>
  s
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const slug = (s) =>
  s
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, '')
    .replace(/ +/g, '-');

// ---------- PNG ----------
/** An image too big for the frame, made smaller (each pixel: the average of those it covers) */
function shrunk(image) {
  const ratio = Math.max(image.width, image.height) / 28;
  if (Math.max(image.width, image.height) <= SIZE) return image;
  const width = Math.max(1, Math.round(image.width / ratio));
  const height = Math.max(1, Math.round(image.height / ratio));
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0, 0];
      let count = 0;
      for (let sy = Math.floor(y * ratio); sy < Math.min(image.height, (y + 1) * ratio); sy++) {
        for (let sx = Math.floor(x * ratio); sx < Math.min(image.width, (x + 1) * ratio); sx++) {
          const at = (sy * image.width + sx) * 4;
          const alpha = image.pixels[at + 3];
          for (let c = 0; c < 3; c++) sum[c] += image.pixels[at + c] * alpha;
          sum[3] += alpha;
          count++;
        }
      }
      const colour = sum.slice(0, 3).map((c) => (sum[3] ? Math.round(c / sum[3]) : 0));
      pixels.set([...colour, count ? Math.round(sum[3] / count) : 0], (y * width + x) * 4);
    }
  }
  return { width, height, pixels };
}

/** The image in the middle of a 30 × 30 one, the size of the first set */
function framed(image) {
  const { width, height, pixels } = shrunk(image);
  const left = Math.floor((SIZE - width) / 2);
  const top = Math.floor((SIZE - height) / 2);
  const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [tx, ty] = [x + left, y + top];
      if (tx < 0 || ty < 0 || tx >= SIZE || ty >= SIZE) continue;
      pixels.copy(
        raw,
        ty * (SIZE * 4 + 1) + 1 + tx * 4,
        (y * width + x) * 4,
        (y * width + x + 1) * 4,
      );
    }
  }
  return encode(raw, SIZE, SIZE);
}

// ---------- Icons ----------
await rm(extraDir, { recursive: true, force: true });
await mkdir(extraDir, { recursive: true });
const saved = new Map();
/** Saves an icon once: "extra/<name>", or null when the source does not have it */
async function extra(name, load) {
  if (!saved.has(name)) {
    const image = await load();
    if (image) await writeFile(new URL(`${name}.png`, extraDir), framed(image));
    saved.set(name, image ? `extra/${name}` : null);
  }
  return saved.get(name);
}
function eliteRedux(image, palette) {
  const name = image === palette ? image : `${image}-${palette}`;
  return extra(`er-${name.toLowerCase()}`, async () => {
    const [png, pal] = await Promise.all([
      get(`${ER_GRAPHICS}icons/${image}.png`),
      get(`${ER_GRAPHICS}icon_palettes/${palette}.pal`),
    ]);
    if (!png) return null;
    const colours = pal
      ?.toString()
      .split(/\r?\n/)
      .slice(3)
      .filter(Boolean)
      .map((row) => row.trim().split(/\s+/).map(Number));
    return decode(png, colours);
  });
}
const pokeapi = (name) =>
  extra(name, async () => {
    const png = await get(`${POKEAPI}${name}.png`);
    return png && decode(png);
  });

const json = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
const rrIds = new Map((await json('./items.json')).map((i) => [norm(i.name), i.id]));
for (const id of RR_MISSING) {
  const png = await get(`${RR_ICONS}${id}.png`);
  if (png) await writeFile(new URL(`${id}.png`, iconDir), framed(decode(png, null, true)));
  else console.log(`radical-red: no icon for ${id}`);
}
const files = new Set(await readdir(iconDir));

async function save(game, pick) {
  const file = `./${game}/game-data.json`;
  const text = await readFile(new URL(file, import.meta.url), 'utf8');
  const data = JSON.parse(text);
  const without = [];
  for (const item of data.items) {
    const name = ALIASES[game][item.name] ?? item.name;
    const own = rrIds.get(norm(name));
    if (own && files.has(`${own}.png`) && !(game === 'elite-redux' && RR_MISSING.includes(own))) {
      data.itemIcons[item.id] = own;
      continue;
    }
    // Always set: an item without an icon must not show the one of the same ID in Radical Red
    data.itemIcons[item.id] = (await pick(item, name)) ?? 0;
    if (!data.itemIcons[item.id]) without.push(`${item.id} ${item.name}`);
  }
  await writeFile(
    new URL(file, import.meta.url),
    JSON.stringify(data) + (text.endsWith('\n') ? '\n' : ''),
  );
  console.log(
    `${game}: ${without.length} without icon${without.length ? `: ${without.join(', ')}` : ''}`,
  );
}

const config = new Map();
for (const list of 'Battle Berries Items KeyItems Medicine MegaStones PokeBalls TmHm Unused'.split(
  ' ',
)) {
  const text = (await get(`${ER_CONFIG}${list}List.textproto`)).toString().replace(/\r/g, '');
  for (const block of text.split(/^item \{$/m).slice(1)) {
    const field = (name) => new RegExp(`^ {2}${name}: "?([^"\\n]+)"?$`, 'm').exec(block)?.[1];
    config.set(field('id'), { image: field('image'), palette: field('palette') });
  }
}
const constants = new Map(JSON.parse(await get(ER_DEX)).items.map((i) => [i.id, i.NAME]));
await save('elite-redux', (item) => {
  const icon = config.get(constants.get(item.id));
  return icon?.image ? eliteRedux(icon.image, icon.palette ?? icon.image) : null;
});

const imageOf = new Map([...config.values()].filter((i) => i.image).map((i) => [norm(i.image), i]));
for (const game of ['unbound', 'renegade-platinum']) {
  await save(game, async (_, name) => {
    const own = imageOf.get(norm(name));
    return (
      (await pokeapi(slug(name))) ?? (own ? eliteRedux(own.image, own.palette ?? own.image) : null)
    );
  });
}
console.log(`${[...saved.values()].filter(Boolean).length} extra icons`);
