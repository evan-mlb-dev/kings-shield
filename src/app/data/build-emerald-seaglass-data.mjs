/**
 * emerald-seaglass/game-data.json and trainers.json, read from your own ROM of Pokémon Emerald
 * Seaglass 3.0 (pokeemerald-expansion 1.9.2):
 *   node src/app/data/build-emerald-seaglass-data.mjs <rom.gba>
 * The ROM is only read; nothing of it but these tables ends up in the repository.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const [romPath] = process.argv.slice(2);
const rom = await readFile(romPath);
const local = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
const u16 = (at) => rom.readUInt16LE(at);
const u32 = (at) => rom.readUInt32LE(at);
const ptr = (at) => u32(at) - 0x08000000;
const inRom = (p) => p >= 0x08000000 && p < 0x08000000 + rom.length;

/** Where the tables of Emerald Seaglass 3.0 are, and the size of what they hold */
const AT = {
  species: 0x8f0780,
  items: 0x67e768,
  moves: 0x6d29e0,
  abilities: 0x6e15b0,
  trainers: 0x51c8cc,
  classes: 0x4c3838,
  mapNames: 0x954ee0,
  mapGroups: 0xb45148,
  /** [flag, cap]: the cap is that of the first flag not set (0x154b14 in the code) */
  caps: 0x690d08,
};
const SIZE = { species: 208, items: 84, moves: 56, abilities: 28, trainers: 36, trainerMon: 32 };
const COUNT = { species: 1525, items: 828, moves: 848, abilities: 312, trainers: 855, caps: 9 };

// ---------- Text ----------
const CHARS = {
  ...{ 0x00: ' ', 0x1b: 'é', 0x2d: '&', 0x2e: '+', 0x5b: '%', 0x5c: '(', 0x5d: ')', 0x53: 'Pk' },
  ...{ 0x54: 'Mn', 0x36: ';', 0xab: '!', 0xac: '?', 0xad: '.', 0xae: '-', 0xb0: '…', 0xb3: "'" },
  ...{ 0xb1: '"', 0xb2: '"', 0xb4: "'", 0xb5: '♂', 0xb6: '♀', 0xb8: ',', 0xba: '/', 0xf0: ':' },
  0xfe: ' ',
};
for (let i = 0; i < 26; i++) {
  CHARS[0xbb + i] = String.fromCharCode(65 + i);
  CHARS[0xd5 + i] = String.fromCharCode(97 + i);
}
for (let i = 0; i < 10; i++) CHARS[0xa1 + i] = String(i);
function text(at, max = 400) {
  let s = '';
  for (let i = at; i < at + max && rom[i] !== 0xff; i++) s += CHARS[rom[i]] ?? '';
  return s.replace(/(?<=[a-z])- (?=[a-z])/g, '').trim();
}
if (
  rom.toString('latin1', 0xa0, 0xac) !== 'POKEMON EMER' ||
  text(AT.species + SIZE.species + 44) !== 'Bulbasaur'
)
  throw new Error('This is not a Pokémon Emerald Seaglass 3.0 ROM.');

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
const title = (s) => s.toLowerCase().replace(/(^|[ -])[a-z]/g, (c) => c.toUpperCase());

const TYPES = [
  ...['', 'Normal', 'Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel'],
  ...['Mystery', 'Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark', 'Fairy'],
];

// ---------- Moves ----------
const TARGETS = { 0x08: 'foes', 0x20: 'all' };
const moves = [];
for (let id = 1; id < COUNT.moves; id++) {
  const at = AT.moves + SIZE.moves * id;
  // type: 5 bits, category: 2, power: 9; then accuracy: 7, target: 9
  const [kind, aim] = [u16(at + 10), u16(at + 12)];
  const [power, priority] = [kind >> 7, (rom[at + 20] << 28) >> 28];
  const spread = TARGETS[aim >> 7];
  moves.push({
    id,
    name: text(ptr(at), 24),
    type: TYPES[kind & 31],
    category: ['physical', 'special', 'status'][(kind >> 5) & 3],
    power: power > 1 ? power : null,
    accuracy: aim & 127 || null,
    pp: rom[at + 14],
    description: text(ptr(at + 4)),
    ...(spread ? { spread } : {}),
    ...(priority ? { priority } : {}),
  });
}

// ---------- Abilities ----------
const abilities = [];
for (let id = 1; id < COUNT.abilities; id++) {
  const at = AT.abilities + SIZE.abilities * id;
  abilities.push({ id, name: text(at, 20), description: text(ptr(at + 20)) });
}

// ---------- Items ----------
const rrItems = new Map(rr.items.map((i) => [norm(i.name), i.id]));
const BERRY_POCKET = 4;
function iconOf(name) {
  const key = name === 'Leek' ? 'LEEKSTICK' : norm(name);
  if (rrItems.has(key)) return rrItems.get(key);
  for (const file of [
    name.toLowerCase().replaceAll(' ', '-'),
    `er-${name.toLowerCase().replaceAll(' ', '_')}`,
  ])
    if (existsSync(new URL(`../../../public/images/items/extra/${file}.png`, import.meta.url)))
      return `extra/${file}`;
  return 0;
}
const items = [];
const itemIcons = {};
const holdEffect = (id) => rom[AT.items + SIZE.items * id + 62];
for (let id = 1; id < COUNT.items; id++) {
  const at = AT.items + SIZE.items * id;
  const name = text(at + 20, 20);
  if (!name || name.startsWith('????') || (/^TM\d/.test(name) && !u16(at + 4))) continue;
  const kind = rom[at + 65];
  const pocket = kind === BERRY_POCKET ? 'berry' : kind === 1 && holdEffect(id) ? 'hold' : null;
  items.push({ id, name, description: text(ptr(at + 12)), ...(pocket ? { pocket } : {}) });
  // Always set: an item without an icon must not show the one of the same ID in Radical Red
  itemIcons[id] = iconOf(name);
}

// ---------- Species ----------
const GROWTH = ['medium-fast', 'erratic', 'fluctuating', 'medium-slow', 'fast', 'slow'];
const speciesAt = (id) => AT.species + SIZE.species * id;
const rrByDex = new Map();
for (const [id, s] of Object.entries(rr.species)) {
  if (!rrByDex.has(norm(s.name))) rrByDex.set(norm(s.name), []);
  rrByDex.get(norm(s.name)).push(Number(id));
}
const species = {};
const sprites = {};
const smogon = {};
const forms = [];
for (let id = 1; id < COUNT.species; id++) {
  const at = speciesAt(id);
  const name = text(at + 44, 13);
  if (!name || name.startsWith('?') || !rom[at]) continue;
  const [hp, atk, def, spe, spa, spd] = rom.subarray(at, at + 6);
  const baseStats = { hp, atk, def, spe, spa, spd };
  const types = [...new Set([TYPES[rom[at + 6]], TYPES[rom[at + 7]]])];
  const [first, second, hidden] = [u16(at + 24), u16(at + 26), u16(at + 28)];
  species[id] = {
    // The game counts its own Pokédex: the first numbers of the species are the national ones
    dex: rr.species[rrByDex.get(norm(name))?.[0]]?.dex ?? 0,
    name,
    types,
    baseStats,
    // The order of the site: [hidden, first, second]; the save tells which one by its number
    abilityIds: [hidden === first ? 0 : hidden, first, second === first ? 0 : second],
    growthRate: GROWTH[rom[at + 21]],
    weight: u16(at + 64) / 10,
  };
  // The forms of a species share a table, it comes first
  if (inRom(u32(at + 156)) && u16(ptr(at + 156)) === id) {
    const list = [];
    for (let k = ptr(at + 156); u16(k) !== 0xffff; k += 2) list.push(u16(k));
    if (list.length > 1) forms.push(list);
  }
}
const baseOf = new Map(forms.flatMap(([base, ...others]) => others.map((form) => [form, base])));
for (const [key, own] of Object.entries(species)) {
  const id = Number(key);
  // Radical Red sprite: its first form for the species itself, else the form that is the closest
  const candidates = rrByDex.get(norm(own.name)) ?? [];
  const away = (rid) => {
    const other = rr.species[rid];
    const stats = Object.keys(own.baseStats).map((k) =>
      Math.abs(own.baseStats[k] - other.baseStats[k]),
    );
    return (other.types.join() === own.types.join() ? 0 : 1000) + stats.reduce((a, b) => a + b);
  };
  const match = baseOf.has(id)
    ? [...candidates].sort((a, b) => away(a) - away(b))[0]
    : candidates[0];
  // Always set: nothing must show the sprite of the same ID in Radical Red
  sprites[id] = match ?? 0;
  if (match && rr.smogon[match]) smogon[id] = { path: rr.smogon[match].path };
}

// ---------- Places ----------
/** The game never shows the name of the ship */
const SHIP = 87;
const locations = {};
for (let mapsec = 0; mapsec < 218; mapsec++) {
  if (!inRom(u32(AT.mapNames + 8 * mapsec))) continue;
  const name = title(text(ptr(AT.mapNames + 8 * mapsec), 30));
  if (name || mapsec === SHIP) locations[mapsec] = name || 'S.S. Tidal';
}
const groups = [];
for (let at = AT.mapGroups; inRom(u32(at)) && ptr(at) < AT.mapGroups; at += 4) groups.push(ptr(at));
/** Every script a map starts → that map: [number of the map, name of the place] */
const scripts = new Map();
groups.forEach((group, g) => {
  for (let m = 0; group + 4 * m < (groups[g + 1] ?? AT.mapGroups); m++) {
    if (!inRom(u32(group + 4 * m))) break;
    const header = ptr(group + 4 * m);
    const map = {
      id: `${g}.${m}`,
      order: g * 1000 + m,
      place: locations[rom[header + 0x14]] ?? '',
    };
    const add = (pointer) => {
      if (inRom(pointer) && !scripts.has(pointer - 0x08000000))
        scripts.set(pointer - 0x08000000, map);
    };
    // Scripts of the map: [type, pointer]; types 2 and 4 are lists of [variable, value, pointer]
    if (inRom(u32(header + 8)))
      for (let at = ptr(header + 8); rom[at]; at += 5) {
        add(u32(at + 1));
        if (rom[at] !== 2 && rom[at] !== 4) continue;
        for (let row = ptr(at + 1); u16(row); row += 8) add(u32(row + 4));
      }
    if (!inRom(u32(header + 4))) continue;
    const events = ptr(header + 4);
    for (const [count, list, size, script] of [
      [rom[events], events + 4, 24, 16],
      [rom[events + 2], events + 12, 16, 12],
      [rom[events + 3], events + 16, 12, 8],
    ])
      if (inRom(u32(list))) for (let k = 0; k < count; k++) add(u32(ptr(list) + k * size + script));
  }
});
const starts = [...scripts.keys()].sort((a, b) => a - b);
const SCRIPTS_END = starts.at(-1) + 0x3000;
const ownerOf = (at) => {
  let [low, high] = [0, starts.length];
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (starts[middle] <= at) low = middle;
    else high = middle;
  }
  return scripts.get(starts[low]);
};

// ---------- Trainers ----------
/** The boss of each cap: its Badge, then the League */
const CAP_BOSSES = [
  ['Roxanne', [265]],
  ['Brawly', [266]],
  ['Wattson', [267]],
  ['Flannery', [268]],
  ['Norman', [269]],
  ['Winona', [270]],
  ['Tate & Liza', [271]],
  ['Juan', [272]],
  ['Wallace', [335]],
];
const splits = CAP_BOSSES.map(([boss], i) => ({ cap: u32(AT.caps + 8 * i + 4), boss }));
const POSTGAME = splits.push({ cap: 100, boss: 'Postgame' }) - 1;
const bossSplit = new Map(CAP_BOSSES.flatMap(([, ids], split) => ids.map((id) => [id, split])));

const trainerAt = (id) => AT.trainers + SIZE.trainers * id;
const monsOf = (id) =>
  Array.from(
    { length: rom[trainerAt(id) + 32] },
    (_, k) => ptr(trainerAt(id) + 4) + SIZE.trainerMon * k,
  );
const topLevel = (id) => Math.max(0, ...monsOf(id).map((mon) => rom[mon + 26]));

// trainerbattle: [0x5c, type, trainer, person, text]; with 13: two trainers, a text after each one
const battles = new Map();
const pairs = new Map();
const real = (id) => id > 0 && id < COUNT.trainers && inRom(u32(trainerAt(id) + 4));
for (let at = starts[0]; at < SCRIPTS_END; at++) {
  if (rom[at] !== 0x5c) continue;
  const first = u16(at + 2);
  const two = rom[at + 1] === 13;
  if (!real(first) || rom[at + 1] > 14 || !inRom(u32(at + (two ? 4 : 6)))) continue;
  if (two) {
    if (!real(u16(at + 8))) continue;
    pairs.set(first, u16(at + 8));
  }
  if (!battles.has(first)) battles.set(first, ownerOf(at));
}
for (const id of pairs.values()) battles.delete(id);

/** The team of the rival, by the starter of the player */
const STARTERS = {
  Treecko: [523, 592, 524, 525, 662, 532, 768, 533, 534, 665],
  Torchic: [526, 599, 527, 528, 663, 535, 769, 536, 537, 666],
  Mudkip: [520, 593, 521, 522, 661, 529, 600, 530, 531, 664],
};
const PEOPLE = {
  ...{ Archie: 'Aqua Leader', Maxie: 'Magma Leader', Matt: 'Aqua Admin', Shelly: 'Aqua Admin' },
  ...{ Tabitha: 'Magma Admin', Courtney: 'Magma Admin', Wallace: 'Champion' },
};
function nameOf(id) {
  const at = trainerAt(id);
  const person = title(text(at + 19, 11).replace('&', ' & ')).replace(/ ?& ?/, ' & ');
  if (person === 'Brendan' || person === 'May') {
    const [starter] = Object.entries(STARTERS).find(([, ids]) => ids.includes(id)) ?? [];
    return starter ? `Rival ${person} (${starter})` : `Rival ${person}`;
  }
  if (PEOPLE[person]) return `${PEOPLE[person]} ${person}`;
  const own = title(text(AT.classes + 16 * rom[at + 16], 13));
  const role = own
    .replace(/^Pkmn /, 'Pokémon ')
    .replace('Cooltrainer', 'Ace Trainer')
    .replace(' And ', ' & ');
  return `${role} ${person}`.trim();
}

/** Learnt by level: [move, level] */
function levelMoves(kind) {
  const list = [];
  for (let k = ptr(speciesAt(kind) + 140); u16(k) !== 0xffff; k += 4)
    list.push([u16(k), u16(k + 2)]);
  return list;
}
/** The moves of a Pokémon the trainer has none for: the last four of its level */
function movesAt(kind, level) {
  const known = [];
  for (const [move, at] of levelMoves(kind))
    if (at && at <= level && !known.includes(move)) known.push(move);
  return known.slice(-4);
}

function partyOf(id) {
  return monsOf(id).map((mon) => {
    const kind = u16(mon + 20);
    const level = rom[mon + 26];
    const [, first] = species[kind].abilityIds;
    const wanted = u16(mon + 24);
    const word = u32(mon + 8);
    const [hp, atk, def, spe, spa, spd] = [0, 5, 10, 15, 20, 25].map(
      (shift) => (word >> shift) & 31,
    );
    const ivs = { hp, atk, def, spa, spd, spe };
    const effort = inRom(u32(mon + 4)) ? [...rom.subarray(ptr(mon + 4), ptr(mon + 4) + 6)] : null;
    const moves = [0, 1, 2, 3].map((i) => u16(mon + 12 + 2 * i)).filter(Boolean);
    return {
      species: kind,
      level,
      item: u16(mon + 22),
      moves: moves.length ? moves : movesAt(kind, level),
      // The game falls back on the first one when the species has not the one asked for
      ability: species[kind].abilityIds.includes(wanted) && wanted ? wanted : first,
      nature: rom[mon + 29] & 31,
      ...(Object.values(ivs).every((iv) => iv === 31) ? {} : { ivs }),
      ...(effort && {
        evs: {
          hp: effort[0],
          atk: effort[1],
          def: effort[2],
          spa: effort[3],
          spd: effort[4],
          spe: effort[5],
        },
      }),
    };
  });
}

const fits = (level) => splits.findIndex(({ cap }) => cap >= level);
const elite = (await local('./elite-redux/trainers-ace.json')).trainers;
/** Where Emerald has each place in its story, and each of its trainers */
const placeRank = new Map();
elite.forEach((t, at) => placeRank.has(t.place) || placeRank.set(t.place, at));
const story = new Map(elite.flatMap((t, at) => t.ids.map((id) => [id, { at, ...t }])));
/** Emerald Kaizo keeps the story of Emerald too: the part of the game of each trainer and place */
const kaizo = await local('./emerald-kaizo/trainers.json');
const kaizoTrainers = new Map(kaizo.trainers.flatMap((t) => t.ids.map((id) => [id, t])));
const plain = (place) => place.replaceAll('.', '');
const placeSplit = (place) => {
  const there = kaizo.trainers.filter((t) => plain(t.place).startsWith(plain(place)));
  return Math.min(...there.map((t) => t.split).filter((split) => split < POSTGAME));
};
const LAST = /^(S\.S\. Tidal|Battle Frontier)$/;
function splitOf(id, place, level) {
  if (bossSplit.has(id)) return bossSplit.get(id);
  // May as she is met with the other starters
  if (id === 768 || id === 769) return kaizoTrainers.get(600).split;
  // Past the levels of the League, or in a place that opens after it
  if (fits(level) < 0 || LAST.test(place)) return POSTGAME;
  const known = kaizoTrainers.get(id);
  const same = known && known.split < POSTGAME && plain(known.place).startsWith(plain(place));
  const story = same ? known.split : placeSplit(place);
  return Number.isFinite(story) ? Math.max(story, fits(level)) : fits(level);
}
const listed = [];
for (const [id, map] of battles) {
  const ids = pairs.has(id) ? [id, pairs.get(id)] : [id];
  const { place } = map;
  const boss = bossSplit.has(id);
  const level = Math.max(...ids.map(topLevel));
  const split = splitOf(id, place, level);
  const first = trainerAt(id);
  const known = story.get(id);
  listed.push({
    at: known?.place === place ? known.at : (placeRank.get(place) ?? 1e6 + map.order),
    trainer: {
      ids,
      name: ids.map(nameOf).join(' & '),
      place,
      split,
      ...(boss ? { boss } : {}),
      ...(rom[first + 17] >= 0x80 ? { woman: true } : {}),
      ...(ids.length > 1 || rom[first + 30] & 1 ? { double: true } : {}),
      party: ids.flatMap((one) => partyOf(one)),
    },
  });
}
listed.sort(
  (a, b) =>
    a.trainer.split - b.trainer.split ||
    Number(!!a.trainer.boss) - Number(!!b.trainer.boss) ||
    a.at - b.at,
);
const trainers = listed.map(({ trainer }) => trainer);

// ---------- Learnsets ----------
/** 121 to 128 are the HMs (shared/learnset.ts) */
const machineNumber = (name) => Number(name.slice(2)) + (name.startsWith('HM') ? 120 : 0);
const tms = items
  .filter(({ name }) => /^(TM|HM)\d+$/.test(name))
  .map(({ id, name }) => [machineNumber(name), u16(AT.items + SIZE.items * id + 4)]);
const tmOf = new Map(tms.map(([number, move]) => [move, number]));
const tutorMoves = [];
const learnsets = { tms, tutors: [], caps: [], species: {} };
for (const id of Object.keys(species).map(Number)) {
  const at = speciesAt(id);
  const levelup = inRom(u32(at + 140)) ? levelMoves(id) : [];
  const tm = [];
  const tutor = [];
  if (inRom(u32(at + 144)))
    for (let k = ptr(at + 144); u16(k) !== 0xffff; k += 2) {
      const move = u16(k);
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
learnsets.caps = splits.slice(0, POSTGAME).map(({ cap, boss }, stage) => [stage, boss, cap]);
// Tutors: the people whose script puts the move in VAR_0x8005 (or 0x8004)
const tutorPlaces = new Map();
for (let at = starts[0]; at < SCRIPTS_END; at++) {
  if (rom[at] !== 0x16 || rom[at + 2] !== 0x80 || (rom[at + 1] !== 4 && rom[at + 1] !== 5))
    continue;
  const move = u16(at + 3);
  if (tutorMoves.includes(move) && move > 32)
    (tutorPlaces.get(move) ?? tutorPlaces.set(move, new Set()).get(move)).add(ownerOf(at).place);
}
/** Towns no trainer tells the part of the game of */
const TOWNS = { 'Lavaridge Town': 3, 'Verdanturf Town': 2, 'Fallarbor Town': 3 };
Object.assign(TOWNS, { 'Mauville City': 2, 'Slateport City': 2, 'Fortree City': 5 });
Object.assign(TOWNS, { 'Lilycove City': 6, 'Mossdeep City': 6, 'Sootopolis City': 7 });
Object.assign(TOWNS, { 'Pacifidlog Town': 7, 'Dewford Town': 1, 'Rustboro City': 0 });
Object.assign(TOWNS, { 'Petalburg City': 0 });
const stageOf = (place) =>
  LAST.test(place)
    ? POSTGAME
    : (TOWNS[place] ?? trainers.find((t) => t.place === place)?.split ?? 0);
learnsets.tutors = tutorMoves.map((move, i) => {
  const [place] = [...(tutorPlaces.get(move) ?? [])].sort((a, b) => stageOf(a) - stageOf(b));
  return [i + 1, move, place ? stageOf(place) : 0, place ?? ''];
});

// ---------- Evolutions ----------
// The methods of pokeemerald-expansion 1.9 → those of shared/evolutions.ts (0: special condition)
const METHODS = { 16: 102, 17: 101, 18: 22, 19: 23, 20: 28, 21: 105, 22: 106, 23: 26, 25: 108 };
Object.assign(METHODS, { 26: 103, 27: 104, 28: 4, 29: 107, 30: 4, 43: 26, 44: 26, 47: 26 });
const evolutions = {};
for (const id of Object.keys(species).map(Number)) {
  const at = speciesAt(id);
  const list = [];
  if (inRom(u32(at + 152)))
    for (let k = ptr(at + 152); u16(k) !== 0xffff; k += 8) {
      const [method, param, target] = [u16(k), u16(k + 2), u16(k + 4)];
      // 0xfffe: how it is bred, not an evolution
      if (method < 100 && species[target])
        list.push([METHODS[method] ?? (method <= 15 ? method : 0), param, target]);
    }
  if (list.length) evolutions[id] = list;
}

const data = {
  ...{ species, moves, abilities, items, learnsets, evolutions, smogon, sprites, itemIcons },
  forms: forms.filter((group) => group.every((id) => species[id])),
  locations,
};
const write = (file, content) =>
  writeFile(new URL(`./emerald-seaglass/${file}`, import.meta.url), JSON.stringify(content) + '\n');
await mkdir(new URL('./emerald-seaglass/', import.meta.url), { recursive: true });
await write('game-data.json', data);
await write('trainers.json', { splits, trainers });
console.log(
  `${Object.keys(species).length} species (${Object.values(sprites).filter((s) => !s).length} without sprite), ` +
    `${moves.length} moves, ${abilities.length} abilities, ${items.length} items, ${tms.length} TMs and HMs, ` +
    `${tutorMoves.length} tutor moves (${tutorPlaces.size} with a place), ` +
    `${trainers.length} trainers, caps ${splits.map(({ cap }) => cap)}.`,
);
if (process.argv.includes('--check')) {
  const held = new Set(trainers.flatMap((t) => t.party.map((mon) => mon.item)));
  console.log(
    'no icon:',
    items
      .filter(({ id, pocket }) => (pocket || held.has(id)) && !itemIcons[id])
      .map((i) => `${i.name}${held.has(i.id) ? '*' : ''}`)
      .join(', '),
  );
  console.log(
    'no sprite:',
    Object.entries(sprites)
      .filter(([, s]) => !s)
      .map(([id]) => `${id} ${species[id].name}`)
      .join(', '),
  );
  console.log(
    'tutor moves:',
    learnsets.tutors
      .map(([, move, stage, place]) => `${moves[move - 1].name} (${place || '-'} ${stage})`)
      .join(', '),
  );
  for (const t of trainers)
    console.log(
      t.split,
      t.boss ? 'BOSS' : t.main ? 'main' : '',
      t.ids.join(),
      t.name,
      '|',
      t.place,
      '|',
      t.party.map((m) => `${species[m.species].name} ${m.level}`).join(', '),
    );
}
