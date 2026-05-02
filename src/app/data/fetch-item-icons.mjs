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
import { crc32, deflateSync, inflateSync } from 'node:zlib';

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
/**
 * Pixels (RGBA) of a PNG. `palette` replaces its own colours, the first one being transparent;
 * `firstIsClear` makes the first one transparent too in an indexed image that does not say it.
 */
function decode(png, palette = null, firstIsClear = false) {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const [depth, colour, , , interlaced] = png.subarray(24, 29);
  if (interlaced) throw new Error('interlaced PNG');
  let plte = null;
  let trns = null;
  const data = [];
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + size);
    if (type === 'PLTE') plte = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') data.push(body);
    at += size + 12;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colour];
  const line = Math.ceil((width * channels * depth) / 8);
  const bpp = Math.max(1, (channels * depth) >> 3);
  const raw = inflateSync(Buffer.concat(data));
  const rows = Buffer.alloc(line * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (line + 1)];
    for (let x = 0; x < line; x++) {
      const a = x >= bpp ? rows[y * line + x - bpp] : 0;
      const b = y ? rows[(y - 1) * line + x] : 0;
      const c = y && x >= bpp ? rows[(y - 1) * line + x - bpp] : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      rows[y * line + x] = raw[y * (line + 1) + 1 + x] + [0, a, b, (a + b) >> 1, paeth][filter];
    }
  }
  const pixels = Buffer.alloc(width * height * 4);
  const sample = (x, y, channel) => {
    const i = x * channels + channel;
    if (depth === 8) return rows[y * line + i];
    if (depth === 16) return rows[y * line + i * 2];
    return (
      (rows[y * line + ((i * depth) >> 3)] >> (8 - depth - ((i * depth) & 7))) & ((1 << depth) - 1)
    );
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = sample(x, y, 0);
      let rgba;
      if (palette) {
        // Indexed, or the same indexes drawn in greys (the first one white)
        const index =
          colour === 3 ? v : Math.round(((1 << depth) - 1 - v) / (((1 << depth) - 1) / 15));
        rgba = [...(palette[index] ?? [0, 0, 0]), index ? 255 : 0];
      } else if (colour === 3) {
        rgba = [...plte.subarray(v * 3, v * 3 + 3), trns?.[v] ?? (firstIsClear && !v ? 0 : 255)];
      } else if (colour === 6) {
        rgba = [v, sample(x, y, 1), sample(x, y, 2), sample(x, y, 3)];
      } else if (colour === 2) {
        rgba = [v, sample(x, y, 1), sample(x, y, 2), 255];
      } else {
        const grey = depth < 8 ? (v * 255) / ((1 << depth) - 1) : v;
        const seen = colour === 4 ? sample(x, y, 1) : trns && v === trns.readUInt16BE(0) ? 0 : 255;
        rgba = [grey, grey, grey, seen];
      }
      pixels.set(rgba, (y * width + x) * 4);
    }
  }
  return { width, height, pixels };
}

function chunk(type, data) {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8);
  return out;
}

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
  const head = Buffer.alloc(13);
  head.writeUInt32BE(SIZE, 0);
  head.writeUInt32BE(SIZE, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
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
