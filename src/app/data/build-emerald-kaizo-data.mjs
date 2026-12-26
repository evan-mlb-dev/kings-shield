/**
 * emerald-kaizo/game-data.json and emerald-kaizo/trainers.json, read from your own ROM of Pokémon
 * Emerald Kaizo:
 *   node src/app/data/build-emerald-kaizo-data.mjs <rom.gba>
 * Emerald Kaizo is Pokémon Emerald (US) with other tables, all still at their place, and the same
 * code: the rules, the saves and the natures of the opponents are those of Emerald. The trainers
 * keep their numbers too: their order and their places are those of elite-redux/trainers-ace.json.
 * The ROM is only read; nothing of it but these tables ends up in the repository.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const rom = await readFile(process.argv[2]);
const local = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
const u16 = (at) => rom.readUInt16LE(at);
const u32 = (at) => rom.readUInt32LE(at);
const ptr = (at) => u32(at) - 0x08000000;

const AT = {
  speciesNames: 0x3185c8,
  baseStats: 0x3203cc,
  nationalDex: 0x31dc82,
  moveNames: 0x31977c,
  moves: 0x31c898,
  moveDescriptions: 0x61c524,
  abilityNames: 0x31b6db,
  abilityDescriptions: 0x31bad4,
  items: 0x5839a0,
  learnsets: 0x32937c,
  tmLearnsets: 0x31e898,
  /** 50 TMs, then 8 HMs */
  tms: 0x616040,
  tutorMoves: 0x61500c,
  tutorLearnsets: 0x615048,
  evolutions: 0x32531c,
  trainers: 0x310030,
  classNames: 0x30fcd4,
  mapGroups: 0x486578,
  mapNames: 0x5a1480,
};
const SPECIES_COUNT = 412;
const MOVE_COUNT = 355;

// ---------- Text ----------
const CHARS = { 0: ' ', 0x1b: 'é', 0x2d: '&', 0x53: 'P', 0x54: 'K', 0xb4: "'", 0xb3: "'" };
Object.assign(CHARS, { 0xab: '!', 0xac: '?', 0xad: '.', 0xae: '-', 0xb0: '…', 0xb5: '♂' });
Object.assign(CHARS, { 0xb6: '♀', 0xb8: ',', 0xba: '/', 0xf0: ':', 0xfe: ' ', 0x5c: '(' });
CHARS[0x5d] = ')';
CHARS[0x55] = 'Pokéblock'; // Drawn over five characters
for (let i = 0; i < 26; i++) {
  CHARS[0xbb + i] = String.fromCharCode(65 + i);
  CHARS[0xd5 + i] = String.fromCharCode(97 + i);
}
for (let i = 0; i < 10; i++) CHARS[0xa1 + i] = String(i);
function text(at, max = 300) {
  let s = '';
  for (let i = at; i < at + max && rom[i] !== 0xff; i++) s += CHARS[rom[i]] ?? '';
  return s.replace(/ +/g, ' ').trim();
}
/** The game writes its names in capitals */
const title = (s) =>
  s
    .toLowerCase()
    .replace(/(^|[ -])([a-z])/g, (_, before, letter) => before + letter.toUpperCase())
    .replace(/\b(And|Of)\b/g, (word) => word.toLowerCase());
const sentence = (s) =>
  s
    .replace(/\b(POKéMON|TRAINER)\b/g, (w) => (w === 'TRAINER' ? 'Trainer' : 'Pokémon'))
    .replace(/\bSP\. (ATK|DEF)/g, (_, stat) => `Sp. ${title(stat)}`)
    // The rest it shouts: types, stats, items; HP, PP and TM stay
    .replace(/\b[A-Z]{3,}\b/g, title);
const norm = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9♀♂]/g, '');

if (
  rom.toString('latin1', 0xa0, 0xac) !== 'POKEMON EMER' ||
  text(AT.speciesNames + 11 * 277) !== 'TREECKO' ||
  text(AT.moveNames + 13 * 284) !== 'DRACO METEOR'
) {
  throw new Error('This is not a Pokémon Emerald Kaizo ROM.');
}

const rr = {
  species: await local('./species.json'),
  moves: await local('./moves.json'),
  abilities: await local('./abilities.json'),
  items: await local('./items.json'),
  smogon: await local('./smogon.json'),
};
const weights = (await local('./weights.json'))['radical-red'];
const properNames = (list) => new Map(list.map(({ name }) => [norm(name), name]));

const TYPES = [
  ...['Normal', 'Fighting', 'Flying', 'Poison', 'Ground', 'Rock', 'Bug', 'Ghost', 'Steel'],
  ...['Mystery', 'Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark'],
];
/** Before the fourth generation, the type of a move makes it physical or special */
const PHYSICAL_TYPES = 9;

// ---------- Moves ----------
const NAMES = {
  VICEGRIP: 'Vice Grip',
  'FAINT ATTACK': 'Feint Attack',
  'HI JUMP KICK': 'High Jump Kick',
  'X-SCISSORS': 'X-Scissor',
  SMELLINGSALT: 'Smelling Salts',
  SOFTBOILED: 'Soft-Boiled',
  SELFDESTRUCT: 'Self-Destruct',
  'SAND-ATTACK': 'Sand Attack',
  'MUD-SLAP': 'Mud-Slap',
  'LOCK-ON': 'Lock-On',
};
/** What the game still says of the moves it replaced, or gave another effect */
const RECOIL = 'A reckless attack that also hurts the user.';
const POWERED = 'A strong attack. High critical-hit ratio.';
const HEALS = 'Restores half of the max HP, whatever the weather.';
const DESCRIPTIONS = {
  ...{ 4: 'Attacks with a ball of water.', 11: 'Attacks with a ball of fire.' },
  ...{ 32: POWERED, 65: POWERED, 210: POWERED, 337: POWERED },
  ...{ 80: "Attacks with petals. May lower the foe's Sp. Def." },
  ...{ 90: "Makes the ground erupt. May lower the foe's Defense." },
  ...{ 121: RECOIL, 130: RECOIL, 143: RECOIL, 209: RECOIL, 276: RECOIL, 315: RECOIL, 354: RECOIL },
  ...{ 127: 'Charges the foe with speed. May make it flinch.' },
  ...{ 149: "Damage is equal to the user's level.", 168: 'Steals nothing: a plain attack.' },
  ...{ 188: 'Hurls filthy garbage at the foe. May also poison.' },
  ...{ 198: 'Strikes the foe once with a bone.' },
  ...{ 216: 'Always at full power.', 218: 'Always at full power.' },
  ...{ 234: HEALS, 235: HEALS, 236: HEALS, 256: HEALS },
  ...{ 247: "Hurls a black blob that may lower the foe's Defense." },
  ...{ 254: 'Raises Defense and Sp. Def.', 255: 'A plain attack: needs no Stockpile.' },
  ...{ 260: 'Confuses the foe.', 298: 'Confuses the foes.', 281: 'Puts the foe to sleep at once.' },
  ...{ 269: 'Has no effect in this game.', 289: 'Has no effect in this game.' },
  ...{ 292: 'Strikes with the palm. May paralyze the foe.' },
  ...{ 304: "A loud attack that may lower the foe's Defense." },
  ...{ 310: 'Strikes first from the shadows.', 333: 'Hurls ice at the foe. Strikes first.' },
  ...{ 314: 'A blade of air that may make the foe flinch.' },
  ...{ 319: "Gathers light and fires. May lower the foe's Defense." },
  ...{ 323: 'Full power whatever the HP left, but also hurts the user.' },
  ...{ 331: 'Shoots two seeds in a row.', 342: 'Strikes with the tail. May badly poison the foe.' },
};
/** Effects that hit several times */
const HITS = { 29: '2-5', 44: 2, 77: 2 };
const TARGET_BOTH_FOES = 0x08;
const TARGET_ALL_OTHERS = 0x20;
const HIDDEN_POWER = 237;
const WEATHER_BALL = 311;
const moveNames = properNames(rr.moves);
const moves = [];
for (let id = 1; id < MOVE_COUNT; id++) {
  const at = AT.moves + 12 * id;
  const [effect, power, type, accuracy, pp] = rom.subarray(at, at + 5);
  const target = rom[at + 6];
  const priority = rom.readInt8(at + 7);
  const own = text(AT.moveNames + 13 * id, 13);
  const typed =
    (own === 'HIDDEN POWER' && id !== HIDDEN_POWER) ||
    (own === 'WEATHER BALL' && id !== WEATHER_BALL);
  const name = NAMES[own] ?? moveNames.get(norm(own)) ?? title(own);
  moves.push({
    id,
    // Several moves share these two names, each with its own type
    name: typed ? `${name} ${TYPES[type]}` : name,
    type: type === 9 ? '???' : TYPES[type],
    category: !power ? 'status' : type < PHYSICAL_TYPES ? 'physical' : 'special',
    power: power > 1 ? power : null,
    accuracy: accuracy || null,
    pp,
    description:
      DESCRIPTIONS[id] ??
      (typed
        ? `${/^[EI]/.test(TYPES[type]) ? 'An' : 'A'} ${TYPES[type]} attack.`
        : sentence(text(ptr(AT.moveDescriptions + 4 * (id - 1))))),
    ...(target === TARGET_BOTH_FOES && power ? { spread: 'foes' } : {}),
    ...(target === TARGET_ALL_OTHERS && power ? { spread: 'all' } : {}),
    ...(priority ? { priority } : {}),
    ...(HITS[effect] ? { hits: HITS[effect] } : {}),
  });
}

// ---------- Abilities ----------
// Radical Red joins the names of those that do the same: "Huge Power / Pure Power"
const abilityNames = properNames(
  rr.abilities.flatMap(({ name }) => name.split(' / ').map((part) => ({ name: part }))),
);
const ABILITIES = { LIGHTNINGROD: 'Lightning Rod', COMPOUNDEYES: 'Compound Eyes' };
const abilities = [];
for (let id = 1; id < 78; id++) {
  const own = text(AT.abilityNames + 13 * id, 13);
  const description = sentence(text(ptr(AT.abilityDescriptions + 4 * id)));
  abilities.push({
    id,
    name: ABILITIES[own] ?? abilityNames.get(norm(own)) ?? title(own),
    description,
  });
}

// ---------- Items ----------
const rrItems = new Map(rr.items.map((i) => [norm(i.name), i]));
const ITEMS = {
  'PARLYZ HEAL': 'Paralyze Heal',
  THUNDERSTONE: 'Thunder Stone',
  NEVERMELTICE: 'Never-Melt Ice',
  BLACKGLASSES: 'Black Glasses',
  STICK: 'Stick',
};
/** The icon of Radical Red, else the one of the other games, by file name */
function iconOf(name) {
  const extra = `extra/${name.toLowerCase().replaceAll("'", '').replaceAll(' ', '-')}`;
  const file = new URL(`../../../public/images/items/${extra}.png`, import.meta.url);
  return rrItems.get(norm(name))?.id ?? (existsSync(file) ? extra : 0);
}
const BERRIES = 4;
const items = [];
const itemIcons = {};
for (let id = 1; id < 377; id++) {
  const at = AT.items + 44 * id;
  const own = text(at, 14);
  if (!own || /^\?+$/.test(own)) continue;
  const machine = /^[TH]M\d+$/.test(own);
  const name = machine ? own : (ITEMS[own] ?? rrItems.get(norm(own))?.name ?? title(own));
  const pocket = rom[at + 26];
  const holds = rom[at + 18] !== 0;
  items.push({
    id,
    name,
    description: sentence(text(ptr(at + 20))),
    ...(pocket === BERRIES ? { pocket: 'berry' } : pocket === 1 && holds ? { pocket: 'hold' } : {}),
  });
  itemIcons[id] = iconOf(name);
}

// ---------- Species ----------
const GROWTH = ['medium-fast', 'erratic', 'fluctuating', 'medium-slow', 'fast', 'slow'];
const rrByDex = new Map();
for (const [id, s] of Object.entries(rr.species)) {
  if (!rrByDex.has(s.dex)) rrByDex.set(s.dex, { id: Number(id), ...s });
}
const species = {};
const sprites = {};
const smogon = {};
for (let id = 1; id < SPECIES_COUNT; id++) {
  const own = text(AT.speciesNames + 11 * id, 11);
  const at = AT.baseStats + 28 * id;
  if (own.startsWith('?') || !rom[at]) continue;
  const dex = u16(AT.nationalDex + 2 * (id - 1));
  const like = rrByDex.get(dex);
  const [hp, atk, def, spe, spa, spd] = rom.subarray(at, at + 6);
  const [first, second] = [rom[at + 22], rom[at + 23]];
  species[id] = {
    dex,
    name: like && norm(like.name) === norm(own) ? like.name : title(own),
    types: [...new Set([TYPES[rom[at + 6]], TYPES[rom[at + 7]]])],
    baseStats: { hp, atk, def, spe, spa, spd },
    // The order of the site: [hidden, first, second]; no hidden ability yet
    abilityIds: [0, first, second === first ? 0 : second],
    growthRate: GROWTH[rom[at + 19]],
    ...(like && weights[like.id] ? { weight: weights[like.id] } : {}),
  };
  if (like && like.id !== id) sprites[id] = like.id;
  // The sets of the third generation
  const page = like && rr.smogon[like.id]?.path.split('/')[2];
  if (page) smogon[id] = { path: `rs/pokemon/${page}/` };
}

// ---------- Places ----------
const locations = {};
for (let mapsec = 0; mapsec < 213; mapsec++) {
  const name = title(text(ptr(AT.mapNames + 8 * mapsec), 30));
  if (name) locations[mapsec] = name;
}

// ---------- Trainers ----------
const elite = (await local('./elite-redux/trainers-ace.json')).trainers;
/** The number a trainer has in Emerald → where it comes in the story */
const story = new Map(elite.flatMap((t, at) => t.ids.map((id) => [id, { at, ...t }])));

const teamOf = (id) => {
  const at = AT.trainers + 40 * id;
  const size = rom[at] & 1 ? 16 : 8;
  return Array.from({ length: rom[at + 32] }, (_, k) => ptr(at + 36) + size * k);
};
const topLevel = (id) => Math.max(0, ...teamOf(id).map((mon) => rom[mon + 2]));

/** The bosses that open the next part of the game; the caps players use: their highest level */
const BOSSES = [
  [265, 'Roxanne'],
  [266, 'Brawly'],
  [267, 'Wattson'],
  [268, 'Flannery'],
  [269, 'Norman'],
  [270, 'Winona'],
  [271, 'Tate & Liza'],
  [272, 'Juan'],
  [335, 'Champion'],
];
const splits = BOSSES.map(([id, boss]) => ({ cap: topLevel(id), boss }));
splits.push({ cap: 100, boss: 'Postgame' });
const CHAMPION = 8;
const POSTGAME = 9;

// Which trainers the maps can still start a battle with: trainerbattle, type, trainer, person, text
const used = new Set();
for (let at = 0x1db67c; at < rom.length - 10; at++) {
  if (rom[at] !== 0x5c || rom[at + 1] > 12 || u16(at + 4) > 64) continue;
  const said = u32(at + 6);
  if (said >= 0x08000000 && said < 0x08000000 + rom.length) used.add(u16(at + 2));
}

/** Those Emerald Kaizo puts elsewhere than Emerald, or on two maps */
const MOVED = {
  // May in Rustboro City, unless the player chose Mudkip: 600 then
  153: ['Rustboro City', 1],
  443: ['Rustboro City', 1],
  161: ['Route 121', 6],
  452: ['Route 121', 6],
  335: ['Ever Grande City', CHAMPION],
  451: ['Terra Cave', POSTGAME],
  459: ['Marine Cave', POSTGAME],
  804: ['Meteor Falls', POSTGAME],
  // The interviewers wait on three routes, another team each time
  51: ['Route 111'],
  52: ['Route 118'],
  53: ['Route 120'],
  54: ['Route 111'],
  55: ['Route 118'],
  56: ['Route 120'],
};
/**
 * shortcut: the weaker May of Route 104, fought there by who turned the battle of Rustboro down, is
 * left out; list her when someone asks for her
 */
const LEFT_OUT = new Set([768, 769]);
/** Puzzles that open one after the other: nothing in the ROM tells when, their levels are the highest */
const LAST = /Trick House/;
const STORY_PEOPLE = /^(Wally|May|Brendan)$/;
const CLASS_NAMES = {
  'PK TRAINER': 'Pokémon Trainer',
  'PK BREEDER': 'Pokémon Breeder',
  'PK RANGER': 'Pokémon Ranger',
  COOLTRAINER: 'Ace Trainer',
  'SR. AND JR.': 'Sr. & Jr.',
  'SIS AND BRO': 'Sis & Bro',
  POKéMANIAC: 'Pokémaniac',
  POKéFAN: 'Pokéfan',
};
const ADMINS = { Archie: 'Aqua Leader', Maxie: 'Magma Leader' };
Object.assign(ADMINS, { Matt: 'Aqua Admin', Shelly: 'Aqua Admin' });
Object.assign(ADMINS, { Tabitha: 'Magma Admin', Courtney: 'Magma Admin' });
const RIVAL_STARTERS = {
  Treecko: [523, 524, 525, 592, 662, 532, 533, 534, 153, 665],
  Torchic: [526, 527, 528, 599, 663, 535, 536, 537, 443, 666],
  Mudkip: [520, 521, 522, 593, 661, 529, 530, 531, 600, 664],
};
function nameOf(id) {
  const at = AT.trainers + 40 * id;
  const own = text(AT.classNames + 13 * rom[at + 1], 13);
  const person = title(text(at + 4, 12))
    .replace(/ ?& ?/, ' & ')
    .replace(/ ?\.{3}$/, '')
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
  const starter = Object.keys(RIVAL_STARTERS).find((key) => RIVAL_STARTERS[key].includes(id));
  if (starter) return `Rival ${person} (${starter})`;
  if (id === 335) return `Champion ${person}`;
  if (ADMINS[person]) return `${ADMINS[person]} ${person}`;
  const team = /^TEAM (AQUA|MAGMA)$/.exec(own);
  if (team && person === 'Grunt') return `Team ${title(team[1])} Grunt`;
  const role = CLASS_NAMES[own] ?? title(own).replace('Pokemon', 'Pokémon');
  return `${role} ${person}`.trim();
}

const defaultMoves = (id, level) => {
  let known = [];
  for (let at = ptr(AT.learnsets + 4 * id); u16(at) !== 0xffff && u16(at) >> 9 <= level; at += 2) {
    const move = u16(at) & 0x1ff;
    if (!known.includes(move)) known = [...known, move].slice(-4);
  }
  return known;
};
const sum = (at) => {
  let total = 0;
  for (; rom[at] !== 0xff; at++) total += rom[at];
  return total;
};
const FEMALE = 0x80;
/** The game works the personality out of the names, each Pokémon adding to the one before */
function partyOf(id) {
  const at = AT.trainers + 40 * id;
  const [ownMoves, holding] = [rom[at] & 1, rom[at] & 2];
  const base = u32(at + 24) ? 0x80 : rom[at + 2] & FEMALE ? 0x78 : 0x88;
  let hash = 0;
  return teamOf(id).map((mon) => {
    const kind = u16(mon + 4);
    const level = rom[mon + 2];
    hash += sum(at + 4) + sum(AT.speciesNames + 11 * kind);
    const personality = (base + hash * 256) % 2 ** 32;
    const { abilityIds } = species[kind];
    const iv = Math.floor((u16(mon) * 31) / 255);
    const list = mon + (holding ? 8 : 6);
    return {
      species: kind,
      level,
      item: holding ? u16(mon + 6) : 0,
      moves: ownMoves
        ? [0, 1, 2, 3].map((i) => u16(list + 2 * i)).filter(Boolean)
        : defaultMoves(kind, level),
      ability: (personality % 2 && abilityIds[2]) || abilityIds[1],
      nature: personality % 25,
      ...(iv === 31 ? {} : { ivs: { hp: iv, atk: iv, def: iv, spa: iv, spd: iv, spe: iv } }),
    };
  });
}

/** Side by side against the player and Steven */
const PAIRS = { 734: 514 };
const paired = new Set(Object.values(PAIRS));
const entry = (id, place, split, at, extra = '') => {
  const ids = PAIRS[id] ? [id, PAIRS[id]] : [id];
  const boss = BOSSES.some(([number]) => number === id);
  const woman = (rom[AT.trainers + 40 * id + 2] & FEMALE) !== 0;
  const double = ids.length > 1 || u32(AT.trainers + 40 * id + 24) !== 0;
  return {
    at,
    trainer: {
      ids,
      name: ids.map(nameOf).join(' & ') + extra,
      place,
      split,
      ...(boss ? { boss } : {}),
      ...(woman ? { woman } : {}),
      ...(double ? { double } : {}),
      party: ids.flatMap(partyOf),
    },
  };
};
const listed = [];
for (const id of used) {
  const known = story.get(id);
  if (!known || paired.has(id) || LEFT_OUT.has(id) || !rom[AT.trainers + 40 * id + 32]) continue;
  const [place, late] = MOVED[id] ?? [known.place];
  const near = MOVED[id] && elite.find((t) => t.place === place);
  const level = topLevel(id);
  const person = title(text(AT.trainers + 40 * id + 4, 12));
  // Reached early in Emerald, but far above anyone around: met later
  const fits = splits.findIndex(({ cap }) => cap >= level);
  const early = near ? near.split : known.split;
  const optional = level > splits[7].cap && (early < CHAMPION || LAST.test(place));
  const split =
    late ??
    (STORY_PEOPLE.test(person)
      ? early
      : optional
        ? POSTGAME
        : Math.max(early, early < CHAMPION ? fits : 0));
  const at = near ? story.get(near.ids[0]).at : known.at;
  listed.push(entry(id, place, split, id === 335 ? Infinity : at));
}
// Gym Leaders again, once the League is beaten: four teams each, one after the other
const LEADERS = [
  [770, 'Rustboro City'],
  [774, 'Dewford Town'],
  [778, 'Mauville City'],
  [782, 'Lavaridge Town'],
  [786, 'Petalburg City'],
  [790, 'Fortree City'],
  [794, 'Mossdeep City'],
  [798, 'Sootopolis City'],
];
for (const [first, place] of LEADERS) {
  for (let k = 0; k < 4; k++) {
    if (!teamOf(first + k).length) continue;
    listed.push(entry(first + k, place, POSTGAME, 1e6 + first + k, ` (Rematch ${k + 1})`));
  }
}
const bossSplit = new Map(BOSSES.map(([id], split) => [id, split]));
const last = ({ trainer }) => (bossSplit.has(trainer.ids[0]) ? 1 : 0);
listed.sort((a, b) => a.trainer.split - b.trainer.split || last(a) - last(b) || a.at - b.at);
const trainers = listed.map(({ trainer }) => trainer);

// ---------- Learnsets ----------
/** HMs come after the 120 TMs (shared/learnset.ts) */
const machineNumber = (i) => (i < 50 ? i + 1 : 121 + i - 50);
const tms = Array.from({ length: 58 }, (_, i) => [machineNumber(i), u16(AT.tms + 2 * i)]);
const tutorMoves = Array.from({ length: 30 }, (_, i) => u16(AT.tutorMoves + 2 * i));

// Tutors: the people of the maps whose script puts the number of the move in VAR_0x8005
const inRom = (p) => p >= 0x08000000 && p < 0x08000000 + rom.length;
const groups = Array.from({ length: 34 }, (_, g) => ptr(AT.mapGroups + 4 * g));
const placesOf = new Map();
for (const maps of groups) {
  for (let m = 0; maps + 4 * m < AT.mapGroups && inRom(u32(maps + 4 * m)); m++) {
    if (m && groups.includes(maps + 4 * m)) break;
    const header = ptr(maps + 4 * m);
    if (!inRom(u32(header + 4))) continue;
    const events = ptr(header + 4);
    for (let k = 0; k < rom[events]; k++) {
      const script = u32(ptr(events + 4) + 24 * k + 16);
      if (inRom(script)) placesOf.set(script - 0x08000000, rom[header + 0x14]);
    }
  }
}
/** The tutors of the towns; the others teach at the Battle Frontier */
const TUTOR_SCRIPTS = [0x2c7000, 0x2c9000];
const starts = [...placesOf.keys()].sort((a, b) => a - b);
const tutorPlaces = new Map();
for (let at = TUTOR_SCRIPTS[0]; at < TUTOR_SCRIPTS[1]; at++) {
  // setvar VAR_0x8005, number; then the text and the choice of the Pokémon
  if (rom[at] !== 0x16 || u16(at + 1) !== 0x8005 || u16(at + 3) >= 30) continue;
  const start = starts.findLast((s) => s <= at);
  if (start === undefined || at - start > 0x100 || rom[at + 5] !== 0x04) continue;
  const place = locations[placesOf.get(start)];
  if (place) tutorPlaces.set(u16(at + 3), place);
}
/** The part of the game a place is reached in: the first trainer there, else as in Emerald */
const TOWNS = { 'Lavaridge Town': 3, 'Verdanturf Town': 2, 'Fallarbor Town': 3 };
Object.assign(TOWNS, { 'Mauville City': 2, 'Slateport City': 2, 'Fortree City': 5 });
Object.assign(TOWNS, { 'Lilycove City': 6, 'Mossdeep City': 6, 'Sootopolis City': 7 });
Object.assign(TOWNS, { 'Pacifidlog Town': 7, 'Battle Frontier': POSTGAME });
Object.assign(TOWNS, { 'Dewford Town': 1, 'Rustboro City': 0, 'Petalburg City': 0 });
const stageOf = (place) =>
  TOWNS[place] ?? trainers.find((t) => t.place.startsWith(place))?.split ?? 0;

const learnsets = {
  tms,
  tutors: tutorMoves.map((move, i) => {
    const place = tutorPlaces.get(i) ?? 'Battle Frontier';
    return [i + 1, move, stageOf(place), place];
  }),
  caps: splits.slice(0, POSTGAME).map(({ cap, boss }, stage) => [stage, boss, cap]),
  species: {},
};
const flagged = (at, count) =>
  Array.from({ length: count }, (_, i) => i).filter((i) => (rom[at + (i >> 3)] >> (i & 7)) & 1);
for (const id of Object.keys(species).map(Number)) {
  const levelup = [];
  for (let at = ptr(AT.learnsets + 4 * id); u16(at) !== 0xffff; at += 2) {
    levelup.push([u16(at) & 0x1ff, u16(at) >> 9]);
  }
  learnsets.species[id] = {
    levelup,
    tm: flagged(AT.tmLearnsets + 8 * id, 58).map(machineNumber),
    tutor: flagged(AT.tutorLearnsets + 4 * id, 30).map((i) => i + 1),
  };
}

// ---------- Evolutions ----------
const evolutions = {};
for (const id of Object.keys(species).map(Number)) {
  const list = [];
  for (let k = 0; k < 5; k++) {
    const at = AT.evolutions + 40 * id + 8 * k;
    const [method, param, target] = [u16(at), u16(at + 2), u16(at + 4)];
    if (method && species[target]) list.push([method, param, target]);
  }
  if (list.length) evolutions[id] = list;
}

const data = {
  ...{ species, moves, abilities, items, learnsets, evolutions },
  ...{ smogon, sprites, itemIcons, locations },
};
const write = (file, content) =>
  writeFile(new URL(`./emerald-kaizo/${file}`, import.meta.url), JSON.stringify(content) + '\n');
await mkdir(new URL('./emerald-kaizo/', import.meta.url), { recursive: true });
await write('game-data.json', data);
await write('trainers.json', { splits, trainers });
console.log(
  `${Object.keys(species).length} species, ${moves.length} moves, ${items.length} items ` +
    `(${items.filter((i) => !itemIcons[i.id]).length} without icon), ${trainers.length} trainers, ` +
    `caps ${splits.map(({ cap }) => cap)}.`,
);
