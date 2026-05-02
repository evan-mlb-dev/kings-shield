// Usage:  node src/app/data/build-renegade-platinum-data.mjs <rom.nds> [outputFile]
// Then:   node src/app/data/fetch-item-icons.mjs, for the icons Radical Red does not have
//
// Pokémon Renegade Platinum data, in the shapes the app uses for Radical Red, read from a ROM of
// the hack (not provided). Radical Red's data gives the sprites, the item icons and some full
// names. Nothing is downloaded, and only the tables below are kept.

import { mkdir, readFile, writeFile } from 'node:fs/promises';

const [romPath, outPath] = process.argv.slice(2);
if (!romPath) throw new Error('Give the path of a Renegade Platinum ROM (.nds).');
const out = outPath ?? new URL('./renegade-platinum/game-data.json', import.meta.url);

const rom = await readFile(romPath);
const local = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
const u16 = (b, at) => b.readUInt16LE(at);
const u32 = (b, at) => b.readUInt32LE(at);

// ---------- Files of the ROM ----------
const FNT = u32(rom, 0x40);
const FAT = u32(rom, 0x48);
const fileById = (id) => rom.subarray(u32(rom, FAT + 8 * id), u32(rom, FAT + 8 * id + 4));
const fileIds = new Map();
function walk(folder, path) {
  let at = FNT + u32(rom, FNT + 8 * (folder & 0xfff));
  let id = u16(rom, FNT + 8 * (folder & 0xfff) + 4);
  while (rom[at]) {
    const length = rom[at] & 0x7f;
    const isFolder = rom[at] >= 0x80;
    const name = rom.toString('latin1', at + 1, at + 1 + length);
    at += 1 + length;
    if (isFolder) {
      walk(u16(rom, at), `${path}${name}/`);
      at += 2;
    } else fileIds.set(path + name, id++);
  }
}
walk(0xf000, '');

/** Members of a NARC archive */
function narc(path) {
  const b = fileById(fileIds.get(path));
  const count = u16(b, 24);
  const names = 16 + u32(b, 20);
  const data = names + u32(b, names + 4) + 8;
  return Array.from({ length: count }, (_, i) =>
    b.subarray(data + u32(b, 28 + 8 * i), data + u32(b, 32 + 8 * i)),
  );
}

// ---------- Text ----------
const CHARS = {
  0x188: 'é',
  0x1ab: '!',
  0x1ac: '?',
  0x1ad: ',',
  0x1ae: '.',
  0x1af: '…',
  0x1b1: '/',
  0x1b3: "'",
  0x1bb: '♂',
  0x1bc: '♀',
  0x1bd: '+',
  0x1be: '-',
  0x1c3: '~',
  0x1c4: ':',
  0x1d2: '%',
  0x1de: ' ',
  0xe000: ' ',
};
const unknownChars = new Set();
function char(code) {
  if (code >= 0x121 && code <= 0x12a) return String.fromCharCode(48 + code - 0x121);
  if (code >= 0x12b && code <= 0x144) return String.fromCharCode(65 + code - 0x12b);
  if (code >= 0x145 && code <= 0x15e) return String.fromCharCode(97 + code - 0x145);
  if (!(code in CHARS)) unknownChars.add(code.toString(16));
  return CHARS[code] ?? '';
}
const banks = narc('msgdata/pl_msg.narc');
/** A text bank: encrypted strings, one per ID */
function texts(bank) {
  const b = banks[bank];
  const seed = u16(b, 2);
  return Array.from({ length: u16(b, 0) }, (_, i) => {
    const half = (seed * 0x2fd * (i + 1)) & 0xffff;
    const at = u16(b, 4 + 8 * i) ^ half;
    const offset = at + (u16(b, 6 + 8 * i) ^ half) * 0x10000;
    const length = u16(b, 8 + 8 * i) ^ half;
    let key = (0x91bd3 * (i + 1)) & 0xffff;
    let text = '';
    for (let j = 0; j < length; j++) {
      const code = u16(b, offset + 2 * j) ^ key;
      if (code === 0xffff) break;
      text += char(code);
      key = (key + 0x493d) & 0xffff;
    }
    return text.replace(/\s+/g, ' ').trim();
  });
}
const TEXT = {
  itemDescriptions: 391,
  items: 392,
  species: 412,
  locations: 433,
  specialLocations: 434,
  otherLocations: 435,
  abilities: 610,
  abilityDescriptions: 612,
  moveDescriptions: 646,
  moves: 647,
};
const text = Object.fromEntries(Object.entries(TEXT).map(([key, bank]) => [key, texts(bank)]));
if (text.species[1] !== 'Bulbasaur' || text.moves[461] !== 'Moonblast') {
  throw new Error('This is not a Renegade Platinum ROM (US).');
}

const norm = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9♀♂]/g, '');

const rr = {
  species: await local('./species.json'),
  items: await local('./items.json'),
  smogon: await local('./smogon.json'),
};

// Type 9 ("???" in the original game) is Fairy
const TYPES = [
  ...['Normal', 'Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel'],
  ...['Fairy', 'Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark'],
];

// ---------- Moves ----------
const TARGET_BOTH_FOES = 4;
const TARGET_ALL_OTHERS = 8;
const moves = [];
narc('poketool/waza/pl_waza_tbl.narc').forEach((b, id) => {
  if (id === 0 || id >= text.moves.length) return;
  const target = u16(b, 8);
  const priority = b.readInt8(10);
  moves.push({
    id,
    name: text.moves[id],
    type: TYPES[b[4]],
    category: ['physical', 'special', 'status'][b[2]],
    power: b[3] > 1 ? b[3] : null,
    accuracy: b[5] || null,
    pp: b[6],
    description: text.moveDescriptions[id],
    ...(target === TARGET_BOTH_FOES ? { spread: 'foes' } : {}),
    ...(target === TARGET_ALL_OTHERS ? { spread: 'all' } : {}),
    ...(priority ? { priority } : {}),
  });
});

// ---------- Abilities ----------
const abilities = text.abilities
  .map((name, id) => ({ id, name, description: text.abilityDescriptions[id] }))
  .filter((a) => a.id > 0);

// ---------- Items ----------
const rrItems = new Map(rr.items.map((i) => [norm(i.name), i.id]));
/** Same item under another name */
const ICON_NAMES = { 'Parlyz Heal': 'Paralyze Heal', Stick: 'Leek', 'X Special': 'X Sp. Atk' };
const items = [];
const itemIcons = {};
text.items.forEach((name, id) => {
  if (id === 0 || name === '???' || !name) return;
  // "TM01 Focus Punch" is only called "TM01", the name the app looks for in the bag
  items.push({ id, name, description: text.itemDescriptions[id] });
  // Always set: an item without an icon must not show the one of the same ID in Radical Red
  itemIcons[id] = rrItems.get(norm(ICON_NAMES[name] ?? name)) ?? 0;
});

// ---------- Species ----------
const EGG = 494;
/** Species and form stored in the save -> ID used by the game's own tables */
const FORMS = [
  [496, 386, 'attack'],
  [497, 386, 'defense'],
  [498, 386, 'speed'],
  [499, 413, 'sandy'],
  [500, 413, 'trash'],
  [501, 487, 'origin'],
  [502, 492, 'sky'],
  [503, 479, 'heat'],
  [504, 479, 'wash'],
  [505, 479, 'frost'],
  [506, 479, 'fan'],
  [507, 479, 'mow'],
];
const formOf = new Map(FORMS.map(([id, base, form]) => [id, { base, form }]));
const GROWTH = ['medium-fast', 'erratic', 'fluctuating', 'medium-slow', 'fast', 'slow'];
const rrByDex = new Map();
for (const [id, s] of Object.entries(rr.species)) {
  if (!rrByDex.has(s.dex)) rrByDex.set(s.dex, []);
  rrByDex.get(s.dex).push(Number(id));
}
// Radical Red lists Rotom, Wormadam and Deoxys forms in the same order as Platinum
const RR_FORMS = { 386: [1040, 1041, 1042], 413: [709, 710], 487: [718], 492: [719] };
RR_FORMS[479] = [713, 714, 715, 716, 717];

const species = {};
const sprites = {};
const smogon = {};
const tmBits = {};
narc('poketool/personal/pl_personal.narc').forEach((b, id) => {
  if (id === 0 || id === EGG || id === EGG + 1) return;
  const form = formOf.get(id);
  const dex = form?.base ?? id;
  const match = form
    ? RR_FORMS[dex][FORMS.filter(([, base]) => base === dex).findIndex(([i]) => i === id)]
    : rrByDex.get(dex)[0];
  species[id] = {
    dex,
    name: text.species[dex],
    types: [...new Set([TYPES[b[6]], TYPES[b[7]]])],
    baseStats: { hp: b[0], atk: b[1], def: b[2], spa: b[4], spd: b[5], spe: b[3] },
    // No hidden abilities in this generation
    abilityIds: [0, b[22], b[23] === b[22] ? 0 : b[23]],
    growthRate: GROWTH[b[19]],
  };
  if (match !== id) sprites[id] = match;
  if (rr.smogon[match]) smogon[id] = { path: rr.smogon[match].path };
  tmBits[id] = b.subarray(28, 44);
});

// ---------- Learnsets ----------
const TM_COUNT = 92;
const HM_FIRST = 121; // numbering of shared/learnset.ts
const MACHINES = TM_COUNT + 8;
const machineNumber = (i) => (i < TM_COUNT ? i + 1 : HM_FIRST + i - TM_COUNT);
const TM_TABLE = u32(rom, 0x20) + 0xf0bfc;
const tms = Array.from({ length: MACHINES }, (_, i) => [
  machineNumber(i),
  u16(rom, TM_TABLE + 2 * i),
]);
if (tms[0][1] !== 264 || tms[94][1] !== 57) {
  throw new Error('Unexpected TM list: was this ROM randomized? Use the original hack.');
}

const TUTOR_OVERLAY = 5;
const TUTOR_TABLE = 0x2ff64;
const TUTOR_COUNT = 38;
const overlay = fileById(u32(rom, u32(rom, 0x50) + 32 * TUTOR_OVERLAY + 24));
const tutors = Array.from({ length: TUTOR_COUNT }, (_, i) => [
  i,
  u16(overlay, TUTOR_TABLE + 12 * i),
  0,
  ['Route 212', 'Survival Area', 'Snowpoint City'][overlay[TUTOR_TABLE + 12 * i + 8]] ?? '',
]);
if (text.moves[tutors[5][1]] !== 'Thunder Punch') throw new Error('Move tutors not found.');
const TUTOR_LEARNSETS = TUTOR_TABLE + 12 * TUTOR_COUNT;
const bit = (bytes, i) => ((bytes[i >> 3] >> (i & 7)) & 1) === 1;

const learnsets = { tms, tutors, caps: [], species: {} };
const levelup = narc('poketool/personal/wotbl.narc');
for (const key of Object.keys(species)) {
  const id = Number(key);
  const list = [];
  for (let at = 0; at + 1 < levelup[id].length && u16(levelup[id], at) !== 0xffff; at += 2) {
    const word = u16(levelup[id], at);
    list.push([word & 0x1ff, word >>> 9]);
  }
  // The tutor table has no line for the Egg and the Bad Egg
  const line = TUTOR_LEARNSETS + 5 * ((id > EGG ? id - 2 : id) - 1);
  const taught = overlay.subarray(line, line + 5);
  learnsets.species[id] = {
    levelup: list,
    tm: tms.map(([n]) => n).filter((_, i) => bit(tmBits[id], i)),
    tutor: tutors.map(([i]) => i).filter((i) => bit(taught, i)),
  };
}

// ---------- Evolutions ----------
// Platinum's methods -> those of shared/evolutions.ts
const METHODS = { 16: 103, 17: 104, 18: 105, 19: 106, 20: 26, 21: 107, 22: 101, 23: 102 };
const evolutions = {};
narc('poketool/personal/evo.narc').forEach((b, id) => {
  if (!species[id]) return;
  const list = [];
  for (let at = 0; at + 6 <= 42 && at + 6 <= b.length; at += 6) {
    const method = u16(b, at);
    const target = u16(b, at + 4);
    if (!method || !target) continue;
    list.push([METHODS[method] ?? (method >= 24 ? 108 : method), u16(b, at + 2), target]);
  }
  if (list.length) evolutions[id] = list;
});

// ---------- Places ----------
const locations = {};
text.locations.forEach((name, id) => (locations[id] = name));
text.otherLocations.forEach((name, id) => (locations[2000 + id] = name));
text.specialLocations.forEach((name, id) => (locations[3000 + id] = name));

const data = {
  species,
  moves,
  abilities,
  items,
  learnsets,
  evolutions,
  smogon,
  sprites,
  itemIcons,
  locations,
};
await mkdir(new URL('./renegade-platinum/', import.meta.url), { recursive: true });
await writeFile(out, JSON.stringify(data) + '\n');
console.log(
  `${Object.keys(species).length} species, ${moves.length} moves, ${abilities.length} abilities, ` +
    `${items.length} items (${Object.values(itemIcons).filter((i) => !i).length} without icon), ` +
    `${Object.keys(evolutions).length} evolution lines. Unknown characters: ${[...unknownChars]}.`,
);
