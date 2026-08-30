/**
 * run-and-bun/game-data.json, read from your own ROM of Pokémon Run & Bun 1.07 (pokeemerald-expansion):
 *   node src/app/data/build-run-and-bun-data.mjs <rom.gba>
 * The ROM is only read; nothing of it but these tables ends up in the repository.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const [romPath] = process.argv.slice(2);
const out = new URL('./run-and-bun/game-data.json', import.meta.url);
const rom = await readFile(romPath);
const local = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
const u16 = (at) => rom.readUInt16LE(at);
const u32 = (at) => rom.readUInt32LE(at);
const ptr = (at) => u32(at) - 0x08000000;

/** Where the tables of Run & Bun 1.07 are */
const AT = {
  speciesNames: 0x3a0f80,
  baseStats: 0x3b7ce0,
  moveNames: 0x3a4486,
  longMoveNames: 0x3a6f30,
  moves: 0x3b0c5c,
  moveDescriptions: 0x7372e8,
  abilityNames: 0x3ac0c9,
  abilityDescriptions: 0x3ad298,
  items: 0x678d60,
  learnsets: 0x3ec73c,
  evolutions: 0x3d459c,
  forms: 0x3ef2e4,
  /** 100 TMs (51-100 unused), then 8 HMs */
  tms: 0x72bd00,
  mapGroups: 0xa2ab4,
  mapNames: 0x6a1964,
};
const SPECIES_COUNT = 1234;
const ABILITY_COUNT = 268;
const ITEM_COUNT = 762;
const TMHM_COUNT = 108;

// ---------- Text ----------
const CHARS = {
  0: ' ',
  0xad: '.',
  0xae: '-',
  0xb3: "'",
  0xb4: "'",
  0x1b: 'é',
  0xb5: '♂',
  0xb6: '♀',
};
Object.assign(CHARS, { 0xab: '!', 0xac: '?', 0xb8: ',', 0xba: '/', 0xf0: ':', 0xfe: ' ' });
for (let i = 0; i < 26; i++) {
  CHARS[0xbb + i] = String.fromCharCode(65 + i);
  CHARS[0xd5 + i] = String.fromCharCode(97 + i);
}
for (let i = 0; i < 10; i++) CHARS[0xa1 + i] = String(i);
function text(at, max = 400) {
  let s = '';
  for (let i = at; i < at + max && rom[i] !== 0xff; i++) {
    const c = CHARS[rom[i]];
    if (c === undefined) return null;
    s += c;
  }
  return s.trim();
}
const named = (s) => !!s && /^[A-Za-z0-9 .'é♂♀:-]+$/.test(s);

if (
  rom.toString('latin1', 0xa0, 0xac) !== 'POKEMON EMER' ||
  text(AT.speciesNames + 11 * 390) !== 'Chimchar'
) {
  throw new Error('This is not a Pokémon Run & Bun 1.07 ROM.');
}

const rr = {
  species: await local('./species.json'),
  items: await local('./items.json'),
  smogon: await local('./smogon.json'),
};
const norm = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9♀♂]/g, '');

const TYPES = [
  ...['Normal', 'Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel'],
  ...['Mystery', 'Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark', 'Fairy'],
];

// ---------- Moves ----------
/** The short names of the moves of Legends Arceus, cut to 12 letters */
const SHORT = {
  MysticalPowr: 'Mystical Power',
  VictoryDance: 'Victory Dance',
  HeadlongRush: 'Headlong Rush',
  BitterMalice: 'Bitter Malice',
  TripleArrows: 'Triple Arrows',
  'Inf. Parade': 'Infernal Parade',
  CeaslessEdge: 'Ceaseless Edge',
  BlekwndStorm: 'Bleakwind Storm',
  WildbltStorm: 'Wildbolt Storm',
  SndsearStorm: 'Sandsear Storm',
  LunarBlessng: 'Lunar Blessing',
  'Psy Bash': 'Psyshield Bash',
  TakeHeart: 'Take Heart',
  MountainGale: 'Mountain Gale',
};
const TARGET_BOTH_FOES = 0x08;
const TARGET_ALL_OTHERS = 0x20;
const moves = [];
for (let id = 1; ; id++) {
  const at = AT.moves + 20 * id;
  const long = text(AT.longMoveNames + 17 * id, 17);
  const short = text(AT.moveNames + 13 * id, 13);
  const name = named(long) ? long : named(short) ? (SHORT[short] ?? short) : null;
  const pp = rom[at + 6];
  // The Z-Moves come after the last move a Pokémon can learn
  if (!name || short?.startsWith('Breakneck')) break;
  const target = u16(at + 8);
  const priority = rom.readInt8(at + 10);
  const description = text(ptr(AT.moveDescriptions + 4 * (id - 1)));
  moves.push({
    id,
    name,
    type: TYPES[rom[at + 4]],
    category: ['physical', 'special', 'status'][rom[at + 16]],
    power: rom[at + 2] > 1 ? rom[at + 2] : null,
    accuracy: rom[at + 5] || null,
    pp,
    description: description ?? '',
    ...(target === TARGET_BOTH_FOES ? { spread: 'foes' } : {}),
    ...(target === TARGET_ALL_OTHERS ? { spread: 'all' } : {}),
    ...(priority ? { priority } : {}),
  });
}

// ---------- Abilities ----------
const abilities = [];
for (let id = 1; id < ABILITY_COUNT; id++) {
  const name = text(AT.abilityNames + 17 * id, 17);
  abilities.push({ id, name, description: text(ptr(AT.abilityDescriptions + 4 * id)) ?? '' });
}

// ---------- Items ----------
/** Pocket 3: held items, 5: berries, 8: Mega Stones */
const POCKETS = { 3: 'hold', 5: 'berry', 8: 'hold' };
const rrItems = new Map(rr.items.map((i) => [norm(i.name), i.id]));
const items = [];
const itemIcons = {};
for (let id = 1; id < ITEM_COUNT; id++) {
  const at = AT.items + 44 * id;
  const name = text(at, 14);
  if (!named(name) || name === '????????') continue;
  const pocket = POCKETS[rom[at + 26]];
  items.push({ id, name, description: text(ptr(at + 20)) ?? '', ...(pocket ? { pocket } : {}) });
  // Always set: an item without an icon must not show the one of the same ID in Radical Red
  itemIcons[id] = rrItems.get(norm(name)) ?? 0;
}

// ---------- Species ----------
const GROWTH = ['medium-fast', 'erratic', 'fluctuating', 'medium-slow', 'fast', 'slow'];
const speciesName = (id) => text(AT.speciesNames + 11 * id, 11);
/** Every form -> the species it is a form of */
const baseOf = new Map();
const forms = [];
for (let id = 1; id < SPECIES_COUNT; id++) {
  if (!u32(AT.forms + 4 * id)) continue;
  const list = [];
  for (let at = ptr(AT.forms + 4 * id); u16(at) !== 0xffff; at += 2) list.push(u16(at));
  if (list[0] !== id) continue;
  forms.push(list);
  for (const form of list.slice(1)) baseOf.set(form, id);
}

const statsOf = (at) => ({
  hp: rom[at],
  atk: rom[at + 1],
  def: rom[at + 2],
  spe: rom[at + 3],
  spa: rom[at + 4],
  spd: rom[at + 5],
});
const sameStats = (a, b) => Object.keys(a).every((k) => a[k] === b[k]);
const rrByDex = new Map();
for (const [id, s] of Object.entries(rr.species)) {
  if (!rrByDex.has(s.dex)) rrByDex.set(s.dex, []);
  rrByDex.get(s.dex).push(Number(id));
}

const species = {};
const sprites = {};
const smogon = {};
for (let id = 1; id < SPECIES_COUNT; id++) {
  const at = AT.baseStats + 36 * id;
  const base = baseOf.get(id) ?? id;
  const name = speciesName(base);
  if (!named(name) || !rom[at]) continue;
  const baseStats = statsOf(at);
  const types = [...new Set([TYPES[rom[at + 6]], TYPES[rom[at + 7]]])];
  const [first, second, hidden] = [u16(at + 24), u16(at + 26), u16(at + 28)];
  species[id] = {
    dex: base,
    name,
    types,
    baseStats,
    // The order of the site: [third, first, second]; the save tells which one by its number
    abilityIds: [hidden === first ? 0 : hidden, first, second === first ? 0 : second],
    growthRate: GROWTH[rom[at + 21]],
  };
  // Radical Red sprite: the same species, or its form with the same stats and types
  const candidates = rrByDex.get(base) ?? [];
  const match =
    candidates.find((rid) => {
      const r = rr.species[rid];
      return sameStats(r.baseStats, baseStats) && r.types.join() === types.join();
    }) ?? candidates[0];
  if (match && match !== id) sprites[id] = match;
  if (match && rr.smogon[match]) smogon[id] = { path: rr.smogon[match].path };
}

// ---------- Learnsets ----------
/** HMs come after the 120 TMs (shared/learnset.ts) */
const machineNumber = (i) => (i < 100 ? i + 1 : 121 + i - 100);
const tms = Array.from({ length: TMHM_COUNT }, (_, i) => [
  machineNumber(i),
  u16(AT.tms + 2 * i),
]).filter(([, move]) => move);
const tmOf = new Map(tms.map(([number, move]) => [move, number]));
const tutorMoves = [];
const learnsets = { tms, tutors: [], caps: [], species: {} };
for (const id of Object.keys(species).map(Number)) {
  const levelup = [];
  for (let at = ptr(AT.learnsets + 4 * id); u16(at) !== 0xffff; at += 4) {
    levelup.push([u16(at), u16(at + 2)]);
  }
  const tm = [];
  const tutor = [];
  for (let at = ptr(AT.learnsets + 4 * (SPECIES_COUNT + id)); u16(at) !== 0xffff; at += 2) {
    const move = u16(at);
    if (tmOf.has(move)) tm.push(tmOf.get(move));
    else {
      if (!tutorMoves.includes(move)) tutorMoves.push(move);
      tutor.push(tutorMoves.indexOf(move) + 1);
    }
  }
  learnsets.species[id] = {
    levelup,
    tm: tm.sort((a, b) => a - b),
    tutor: tutor.sort((a, b) => a - b),
  };
}

// Level caps (documentation of the game, "Changements de mécaniques"): the boss that raises each one
const CAPS = [
  [12, 'Aqua Grunt'],
  [17, 'Aqua Grunts'],
  [21, 'Brawly'],
  [25, 'Roxanne'],
  [32, 'Chelle'],
  [35, 'Wattson'],
  [38, 'Rival'],
  [42, 'Norman'],
  [48, 'Vito'],
  [54, 'Maxie'],
  [57, 'Flannery'],
  [65, 'Shelly'],
  [66, 'Rival'],
  [69, 'Winona'],
  [73, 'Rival'],
  [76, 'Archie'],
  [79, 'Maxie'],
  [81, 'Matt'],
  [85, 'Tate & Liza'],
  [89, 'Archie'],
  [91, 'Juan'],
  [95, 'Vito'],
  [99, 'Wallace'],
  [100, 'Wallace'],
];
learnsets.caps = CAPS.map(([cap, boss], stage) => [stage, boss, cap]);

// Tutors: the people of the maps whose script puts a tutor move in VAR_0x8004 or VAR_0x8005, all
// among the scripts Run & Bun adds (the variables serve many other scripts)
const tutorPlaces = new Map();
const TUTOR_SCRIPTS = [0x2fed00, 0x2ff400];
const inRom = (p) => p >= 0x08000000 && p < 0x08000000 + rom.length;
const groups = ptr(AT.mapGroups);
const scripts = [];
for (let g = 0; inRom(u32(groups + 4 * g)) && g < 64; g++) {
  const maps = ptr(groups + 4 * g);
  for (let m = 0; inRom(u32(maps + 4 * m)) && m < 256; m++) {
    const header = ptr(maps + 4 * m);
    if (!inRom(u32(header + 4))) break;
    const events = ptr(header + 4);
    const mapsec = rom[header + 0x14];
    // Object events (24 bytes, script at 16), then background events (12 bytes, script at 8)
    for (const [count, list, size, script] of [
      [rom[events], events + 4, 24, 16],
      [rom[events + 3], events + 16, 12, 8],
    ]) {
      if (!inRom(u32(list))) continue;
      for (let k = 0; k < count; k++) {
        const at = ptr(list) + k * size + script;
        if (inRom(u32(at))) scripts.push([ptr(at), mapsec]);
      }
    }
  }
}
// A script can serve several maps
const placesOf = new Map();
for (const [start, mapsec] of scripts) {
  if (!placesOf.has(start)) placesOf.set(start, new Set());
  placesOf.get(start).add(mapsec);
}
const starts = [...placesOf.keys()].sort((a, b) => a - b);
const tutorSet = new Set(tutorMoves);
for (let at = TUTOR_SCRIPTS[0]; at < TUTOR_SCRIPTS[1]; at++) {
  // setvar VAR_0x8004 / VAR_0x8005, move
  if (rom[at] !== 0x16 || rom[at + 2] !== 0x80 || (rom[at + 1] !== 4 && rom[at + 1] !== 5))
    continue;
  const move = u16(at + 3);
  if (!tutorSet.has(move)) continue;
  const start = starts.findLast((s) => s <= at);
  if (start === undefined || at - start > 0x200) continue;
  if (!tutorPlaces.has(move)) tutorPlaces.set(move, new Set());
  for (const mapsec of placesOf.get(start)) {
    tutorPlaces.get(move).add(text(ptr(AT.mapNames + 8 * mapsec), 30));
  }
}

// The stage of a place: the cap its wild Pokémon reach (land, else the lowest other table)
// "Mt. Pyre (2)" and its other floors are "Mt. Pyre": the first one reached counts
const wild = new Map();
for (const { map, tables } of await local('./run-and-bun/encounters.json')) {
  const top = (slots) => Math.max(...slots.map(([, max]) => max));
  const level = tables.land ? top(tables.land) : Math.min(...Object.values(tables).map(top));
  const place = map.replace(/ \(\d+\)$/, '');
  wild.set(place, Math.min(level, wild.get(place) ?? Infinity));
}
// Towns have no wild Pokémon: the cap of the moment they are reached
const TOWN_STAGES = {
  'Slateport City': 1,
  'Fortree City': 13,
  'Lilycove City': 14,
  'Sootopolis City': 20,
};
const stageOf = (place) => {
  if (place in TOWN_STAGES) return TOWN_STAGES[place];
  const level = wild.get(place);
  if (level === undefined) return null;
  const stage = CAPS.findIndex(([cap]) => cap >= level);
  return stage < 0 ? CAPS.length - 1 : stage;
};
learnsets.tutors = tutorMoves.map((move, i) => {
  const found = [...(tutorPlaces.get(move) ?? [])]
    .map((place) => [place, stageOf(place)])
    .filter(([, stage]) => stage !== null)
    .sort((a, b) => a[1] - b[1]);
  // Not found in the scripts: counts as reached from the start
  const [place, stage] = found[0] ?? ['', 0];
  return [i + 1, move, stage, place];
});

// ---------- Evolutions and Megas ----------
// pokeemerald-expansion's methods -> those of shared/evolutions.ts (0: special condition)
const METHODS = { 16: 102, 17: 101, 18: 22, 19: 23, 20: 28, 21: 105, 22: 106, 23: 26 };
Object.assign(METHODS, { 25: 108, 26: 103, 27: 104, 28: 4, 29: 107, 32: 108 });
const MEGA_EVOLUTION = 0xffff;
const evolutions = {};
const megas = {};
for (const id of Object.keys(species).map(Number)) {
  const list = [];
  for (let k = 0; k < 10; k++) {
    const at = AT.evolutions + 80 * id + 8 * k;
    const [method, param, target] = [u16(at), u16(at + 2), u16(at + 4)];
    if (!method || !species[target]) continue;
    if (method === MEGA_EVOLUTION) (megas[id] ??= []).push([param, target]);
    else if (method < 0xfff0)
      list.push([METHODS[method] ?? (method <= 14 ? method : 0), param, target]);
  }
  if (list.length) evolutions[id] = list;
}

// ---------- Places ----------
const locations = {};
for (let mapsec = 0; mapsec < 213; mapsec++) {
  const name = text(ptr(AT.mapNames + 8 * mapsec), 30);
  if (named(name)) locations[mapsec] = name;
}

const data = {
  species,
  moves,
  abilities,
  items,
  learnsets,
  evolutions,
  forms: forms.filter((group) => group.every((id) => species[id])),
  megas,
  smogon,
  sprites,
  itemIcons,
  locations,
};
await mkdir(new URL('./run-and-bun/', import.meta.url), { recursive: true });
await writeFile(out, JSON.stringify(data) + '\n');
console.log(
  `${Object.keys(species).length} species, ${moves.length} moves, ${abilities.length} abilities, ` +
    `${items.length} items (${Object.values(itemIcons).filter((i) => !i).length} without icon), ` +
    `${Object.keys(evolutions).length} evolution lines, ${Object.keys(megas).length} Megas, ` +
    `${tutorMoves.length} tutor moves, ${Object.keys(locations).length} places.`,
);
