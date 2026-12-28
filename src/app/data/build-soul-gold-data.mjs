/**
 * soul-gold/game-data.json, megas.json, trainers.json and trainers-hard.json, read from your own ROM of
 * Pokémon SoulGold 1.2.1 (pokeemerald-expansion 1.15):
 *   node src/app/data/build-soul-gold-data.mjs <rom.gba>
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

/** Where the tables of SoulGold 1.2.1 are, and the size of what they hold */
const AT = {
  species: 0x7dd964,
  items: 0x75b34c,
  moves: 0x77fa48,
  abilities: 0xf1b3d8,
  /** One table for each difficulty: none, Normal, then Hard with the teams of its own only */
  trainers: 0x49e714,
  classes: 0x4431f4,
  mapNames: 0xf4e2f0,
  mapGroups: 0x15cc3a8,
  /** [flag, cap]: the cap is that of the first flag not set */
  caps: 0x494890,
};
const SIZE = { species: 288, items: 44, moves: 72, abilities: 32, trainers: 52, trainerMon: 40 };
const COUNT = {
  species: 1578,
  items: 930,
  moves: 849,
  abilities: 532,
  trainers: 1164,
  places: 314,
};
const GROUPS = 29;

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
if (text(AT.species + SIZE.species + 51) !== 'Bulbasaur')
  throw new Error('This is not a Pokémon SoulGold 1.2.1 ROM.');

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
const TARGETS = { 6: 'foes', 11: 'all' };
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
  abilities.push({ id, name: text(at, 20), description: text(ptr(at + 24)) });
}

// ---------- Items ----------
const rrItems = new Map(rr.items.map((i) => [norm(i.name), i.id]));
const BERRY_POCKET = 6;
const MEGA_POCKET = 5;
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
const moveNamed = new Map(moves.map((move) => [norm(move.name), move.id]));
const items = [];
const itemIcons = {};
/** [number of the machine, move]: 121 to 130 are the HMs (shared/learnset.ts) */
const tms = [];
for (let id = 1; id < COUNT.items; id++) {
  const at = AT.items + SIZE.items * id;
  if (!inRom(u32(at + 20))) continue;
  // "TM01 Work Up"
  const full = text(ptr(at + 20), 40);
  const [, machine, taught] = /^([TH]M\d+) (.+)$/.exec(full) ?? [];
  const name = machine ?? full;
  if (!name || name.startsWith('????')) continue;
  if (machine)
    tms.push([
      Number(machine.slice(2)) + (machine[0] === 'H' ? 120 : 0),
      moveNamed.get(norm(taught)),
    ]);
  const kind = rom[at + 30] >> 3;
  // Mega Stones have a pocket of their own
  const held = (kind === 2 || kind === MEGA_POCKET) && rom[at + 28];
  const pocket = kind === BERRY_POCKET ? 'berry' : held ? 'hold' : null;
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
  const name = text(at + 51, 13);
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
    weight: u16(at + 70) / 10,
  };
  // The forms of a species share a table, it comes first
  if (inRom(u32(at + 184)) && u16(ptr(at + 184)) === id) {
    const list = [];
    for (let k = ptr(at + 184); u16(k) !== 0xffff; k += 2) list.push(u16(k));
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
const locations = {};
for (let mapsec = 0; mapsec < COUNT.places; mapsec++) {
  const name = inRom(u32(AT.mapNames + 8 * mapsec)) && text(ptr(AT.mapNames + 8 * mapsec), 30);
  if (name) locations[mapsec] = name;
}
/** By number: one is empty, where it starts is not a pointer */
const groups = Array.from({ length: GROUPS }, (_, g) => AT.mapGroups + 4 * g).map((at) =>
  inRom(u32(at)) ? ptr(at) : 0,
);
const groupEnds = [...groups, AT.mapGroups].sort((a, b) => a - b);
/** Every script a map starts → that map: [number of the map, name of the place] */
const scripts = new Map();
groups.forEach((group, g) => {
  if (!group) return;
  const end = groupEnds.find((other) => other > group);
  for (let m = 0; group + 4 * m < end; m++) {
    if (!inRom(u32(group + 4 * m))) break;
    const header = ptr(group + 4 * m);
    const map = {
      id: `${g}.${m}`,
      order: g * 1000 + m,
      place: locations[u16(header + 0x14)] ?? '',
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
const SCRIPTS_END = 0x4c5000;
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
/** The boss of each cap. Chuck, Jasmine and Pryce are fought in any order, stronger each time */
const TRIO = 'Chuck, Jasmine, Pryce';
const CAP_BOSSES = [
  ['Falkner', [19]],
  ['Bugsy', [596]],
  ['Whitney', [604]],
  ['Morty', [608]],
  [`${TRIO} (1st)`, [510, 513, 546]],
  [`${TRIO} (2nd)`, [442, 651, 578]],
  [`${TRIO} (3rd)`, [538, 180, 707]],
  ['Archer', [468]],
  ['Clair', [541]],
  ['Ho-Oh or Lugia', []],
  ['Lance', [249, 250]],
];
const splits = CAP_BOSSES.map(([boss], i) => ({ cap: u32(AT.caps + 8 * i + 4), boss }));
const POSTGAME = splits.push({ cap: 100, boss: 'Postgame' }) - 1;
const bossSplit = new Map(CAP_BOSSES.flatMap(([, ids], split) => ids.map((id) => [id, split])));

const [NORMAL, HARD] = [1, 2];
const trainerAt = (id, difficulty = NORMAL) =>
  AT.trainers + SIZE.trainers * (COUNT.trainers * difficulty + id);
const real = (id, difficulty) => {
  const at = trainerAt(id, difficulty);
  return id > 0 && id < COUNT.trainers && inRom(u32(at + 8)) && rom[at + 43] > 0;
};
const monsOf = (at) =>
  Array.from({ length: rom[at + 43] }, (_, k) => ptr(at + 8) + SIZE.trainerMon * k);
const topLevel = (at) => Math.max(...monsOf(at).map((mon) => rom[mon + 28]));

// trainerbattle: [0x5c, kind of battle, person, trainer (16 bits), texts before and after, script]
const KINDS = [0x04, 0x14, 0x34, 0x45];
const MAP_EVENTS = 0x320000;
const battles = new Map();
for (let at = starts[0]; at < SCRIPTS_END; at++) {
  if (rom[at] !== 0x5c || !KINDS.includes(rom[at + 1])) continue;
  const id = u16(at + 3);
  const texts = [5, 9, 13].map((k) => u32(at + k));
  if (!real(id) || texts.some((p) => p && !inRom(p)) || !(texts[0] || texts[1])) continue;
  // A person who battles as soon as they are talked to; the others are fought in the events of a map.
  // Before these: the battles asked for by phone
  if (scripts.has(at)) battles.set(id, scripts.get(at));
  else if (at >= MAP_EVENTS && !battles.has(id)) battles.set(id, ownerOf(at));
}

/** The team of the rival, by the starter of the player */
const STARTERS = {
  Grass: [558, 351, 749, 621, 623, 622, 624],
  Fire: [605, 625, 326, 503, 228, 226, 229],
  Water: [251, 252, 253, 552, 556, 555, 557],
};
function nameOf(id) {
  const at = trainerAt(id);
  const [starter] = Object.entries(STARTERS).find(([, ids]) => ids.includes(id)) ?? [];
  if (starter) return `Rival Silver (${starter} starter)`;
  const person = text(at + 31, 11).replace(/ ?& ?/, ' & ');
  if (person === 'Gold' || person === 'Crystal') return `Rival ${person}`;
  const role = text(AT.classes + 16 * rom[at + 28], 13)
    .replace(/^PkMn /, 'Pokémon ')
    .replace('Cooltrainer', 'Ace Trainer');
  return `${role} ${person}`.trim();
}

/** Learnt by level: [move, level] */
function levelMoves(kind) {
  const list = [];
  for (let k = ptr(speciesAt(kind) + 168); u16(k) !== 0xffff; k += 4)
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

function partyOf(at) {
  return monsOf(at).map((mon) => {
    const kind = u16(mon + 20);
    const level = rom[mon + 28];
    const [, first] = species[kind].abilityIds;
    const wanted = u16(mon + 26);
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
      nature: rom[mon + 31] & 31,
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

/** Kanto, the ship to it and what is past the League open once it is won, whatever their levels */
const AFTER_LEAGUE = new RegExp(
  '^(Route ([1-9]|1\\d|2[0-5])|S\\.S\\. Aqua|Viridian .*|Mt\\. (Moon|Silver|Ember)|Rock Tunnel|' +
    'Seafoam Islands|Battle .*|Route 50|Vajra Desert East|Vajra Pyramid|Power Plant|' +
    '(Pallet|Pewter|Cerulean|Vermilion|Lavender|Celadon|Saffron|Fuchsia|Cinnabar) .*)$',
);
function splitOf(id, place, level) {
  if (bossSplit.has(id)) return bossSplit.get(id);
  // Taken over by Team Rocket once the last of the three is beaten; its hideout comes before
  if (place === 'Goldenrod City' && level >= 45 && level < 60) return bossSplit.get(468);
  if (place === 'Rocket Hideout') return bossSplit.get(468) - 1;
  const fits = splits.findIndex(({ cap }) => cap >= level);
  return fits < 0 || AFTER_LEAGUE.test(place) ? POSTGAME : fits;
}
/** The trainers of a difficulty, in the order of the story: that of the levels of each place */
function trainersOf(difficulty) {
  const listed = [];
  for (const [id, { place, order }] of battles) {
    const at = trainerAt(id, real(id, difficulty) ? difficulty : NORMAL);
    const boss = bossSplit.has(id);
    listed.push({
      order,
      // The levels of the Normal mode: a trainer stays where it is in the other one
      level: topLevel(trainerAt(id)),
      trainer: {
        ids: [id],
        name: nameOf(id),
        place,
        split: splitOf(id, place, topLevel(trainerAt(id))),
        ...(boss ? { boss } : {}),
        ...(rom[at + 29] >= 0x80 ? { woman: true } : {}),
        ...(rom[at + 42] & 1 ? { double: true } : {}),
        party: partyOf(at),
      },
    });
  }
  const opens = new Map();
  for (const { trainer, level } of listed) {
    const key = `${trainer.split} ${trainer.place}`;
    opens.set(key, Math.min(opens.get(key) ?? 100, level));
  }
  const opening = ({ trainer }) => opens.get(`${trainer.split} ${trainer.place}`);
  return listed
    .sort(
      (a, b) =>
        a.trainer.split - b.trainer.split ||
        Number(!!a.trainer.boss) - Number(!!b.trainer.boss) ||
        opening(a) - opening(b) ||
        a.trainer.place.localeCompare(b.trainer.place) ||
        a.level - b.level ||
        a.order - b.order,
    )
    .map(({ trainer }) => trainer);
}
const trainers = trainersOf(NORMAL);

// ---------- Learnsets ----------
const tmOf = new Map(tms.map(([number, move]) => [move, number]));
const tutorMoves = [];
const learnsets = { tms, tutors: [], caps: [], species: {} };
for (const id of Object.keys(species).map(Number)) {
  const at = speciesAt(id);
  const levelup = inRom(u32(at + 168)) ? levelMoves(id) : [];
  const tm = [];
  const tutor = [];
  if (inRom(u32(at + 172)))
    for (let k = ptr(at + 172); u16(k) !== 0xffff; k += 2) {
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
// A man of Olivine City teaches how to use them all, from the summary of a Pokémon
const OLIVINE = bossSplit.get(608);
learnsets.tutors = tutorMoves.map((move, i) => [i + 1, move, OLIVINE, 'Olivine City']);

// ---------- Evolutions ----------
// [method, parameter, target, conditions]: the methods and conditions of pokeemerald-expansion 1.15
// → those of shared/evolutions.ts (0: special condition)
const [LEVEL, ITEM] = [1, 3];
const CONDITIONS_END = 39;
function methodOf(method, param, conditions) {
  const has = (kind) => conditions.find(([one]) => one === kind);
  const [night, day] = [has(1), has(2)];
  if (method === ITEM) {
    const gender = has(0);
    // Its hour is not told
    return [gender ? (gender[1] ? 104 : 103) : 7, param];
  }
  if (method !== LEVEL) return [0, 0];
  if (has(3)) return [has(23) ? 0 : night ? 3 : day ? 2 : 1, 0];
  if (has(7)) return [night ? 106 : 105, has(7)[1]];
  if (has(16)) return [107, has(16)[1]];
  if (has(17) || has(18)) return [108, 0];
  if (has(19)) return [26, has(19)[1]];
  if (!param) return [0, 0];
  // Tyrogue: Attack above, equal to, under Defense
  if (has(4)) return [8, param];
  if (has(5)) return [9, param];
  if (has(6)) return [10, param];
  if (has(0)) return [has(0)[1] ? 102 : 101, param];
  return [night ? 22 : day ? 23 : 4, param];
}
const evolutions = {};
for (const id of Object.keys(species).map(Number)) {
  const at = speciesAt(id);
  const list = [];
  if (inRom(u32(at + 180)))
    for (let k = ptr(at + 180); u16(k) !== 0xffff; k += 12) {
      const conditions = [];
      if (inRom(u32(k + 8)))
        for (let c = ptr(k + 8); u16(c) !== CONDITIONS_END; c += 8)
          conditions.push([u16(c), u16(c + 2)]);
      const target = u16(k + 4);
      if (species[target]) list.push([...methodOf(u16(k), u16(k + 2), conditions), target]);
    }
  if (list.length) evolutions[id] = list;
}

// ---------- Mega Evolutions ----------
/** [kind of change, form, item or move], 12 bytes each: by a stone held, by a move known */
const [BY_STONE, BY_MOVE] = [0x0e, 0x0f];
const megas = {};
for (const id of Object.keys(species).map(Number)) {
  const changes = u32(speciesAt(id) + 188);
  if (!inRom(changes)) continue;
  for (let at = ptr(speciesAt(id) + 188); u16(at); at += 12) {
    const [kind, form, by] = [u16(at), u16(at + 2), u16(at + 4)];
    if ((kind === BY_STONE || kind === BY_MOVE) && species[form])
      (megas[id] ??= []).push([kind === BY_MOVE ? -by : by, form]);
  }
}

const data = {
  ...{ species, moves, abilities, items, learnsets, evolutions, smogon, sprites, itemIcons },
  forms: forms.filter((group) => group.every((id) => species[id])),
  locations,
};
const write = (file, content) =>
  writeFile(new URL(`./soul-gold/${file}`, import.meta.url), JSON.stringify(content) + '\n');
await mkdir(new URL('./soul-gold/', import.meta.url), { recursive: true });
await write('game-data.json', data);
await write('trainers.json', { splits, trainers });
await write('megas.json', megas);
await write('trainers-hard.json', { splits, trainers: trainersOf(HARD) });
console.log(
  `${Object.keys(species).length} species (${Object.values(sprites).filter((s) => !s).length} without sprite), ` +
    `${moves.length} moves, ${abilities.length} abilities, ${items.length} items, ${tms.length} TMs and HMs, ` +
    `${tutorMoves.length} tutor moves, ` +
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
