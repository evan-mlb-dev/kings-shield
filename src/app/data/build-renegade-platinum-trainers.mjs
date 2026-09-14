// Usage: node src/app/data/build-renegade-platinum-trainers.mjs <renegade-platinum.nds>
//
// Writes renegade-platinum/trainers.json: the teams of the trainers of Pokémon Renegade Platinum
// 1.2.0 Classic, read from your own ROM of the hack (not provided). No ROM content is kept, only the teams,
// in the numbers of this app's data. trainer-order.json: the numbers of the trainers in the order
// they are met, from the calc of hzla.
import { readFile, writeFile } from 'node:fs/promises';

const rom = await readFile(process.argv[2]);
const local = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
const u16 = (b, at) => b.readUInt16LE(at);
const u32 = (b, at) => b.readUInt32LE(at);
const game = await local('./renegade-platinum/game-data.json');
const order = await local('./renegade-platinum/trainer-order.json');

// ---------- Files of the ROM, as in build-renegade-platinum-data.mjs ----------
const [FNT, FAT] = [u32(rom, 0x40), u32(rom, 0x48)];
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
function narc(path) {
  const b = fileById(fileIds.get(path));
  const names = 16 + u32(b, 20);
  const data = names + u32(b, names + 4) + 8;
  return Array.from({ length: u16(b, 24) }, (_, i) =>
    b.subarray(data + u32(b, 28 + 8 * i), data + u32(b, 32 + 8 * i)),
  );
}

const SIGNS = {
  0x188: 'é',
  0x1ae: '.',
  0x1b3: "'",
  0x1bb: '♂',
  0x1bc: '♀',
  0x1be: '-',
  0x120: '&',
  0x1c2: '&',
};
SIGNS[0x1de] = ' ';
Object.assign(SIGNS, { 0x1e0: 'Pokémon', 0x1e1: '' });
function char(code) {
  if (code >= 0x121 && code <= 0x12a) return String.fromCharCode(48 + code - 0x121);
  if (code >= 0x12b && code <= 0x144) return String.fromCharCode(65 + code - 0x12b);
  if (code >= 0x145 && code <= 0x15e) return String.fromCharCode(97 + code - 0x145);
  return SIGNS[code] ?? '';
}
const banks = narc('msgdata/pl_msg.narc');
function texts(bank) {
  const b = banks[bank];
  const seed = u16(b, 2);
  return Array.from({ length: u16(b, 0) }, (_, i) => {
    const half = (seed * 0x2fd * (i + 1)) & 0xffff;
    const offset = (u16(b, 4 + 8 * i) ^ half) + (u16(b, 6 + 8 * i) ^ half) * 0x10000;
    const length = u16(b, 8 + 8 * i) ^ half;
    let key = (0x91bd3 * (i + 1)) & 0xffff;
    const codes = [];
    for (let j = 0; j < length; j++) {
      codes.push(u16(b, offset + 2 * j) ^ key);
      key = (key + 0x493d) & 0xffff;
    }
    // Names of trainers: 9 bits a letter, after 0xf100
    if (codes[0] === 0xf100) {
      const packed = [];
      let [bits, held] = [0, 0];
      for (const code of codes.slice(1)) {
        held |= (code & 0x7fff) << bits;
        bits += 15;
        while (bits >= 9) {
          packed.push(held & 0x1ff);
          held >>>= 9;
          bits -= 9;
        }
      }
      codes.splice(0, codes.length, ...packed);
    }
    const end = codes.findIndex((code) => code === 0xffff || code === 0x1ff);
    return (end < 0 ? codes : codes.slice(0, end)).map(char).join('').trim();
  });
}
const names = texts(618);
const classes = texts(619);

// ---------- Teams ----------
const arm9 = rom.subarray(u32(rom, 0x20), u32(rom, 0x20) + u32(rom, 0x2c));
/** By class; 1: a woman, whose Pokémon are born with another number */
const genders = arm9.subarray(0xf0714, 0xf0714 + 105);
const trainerData = narc('poketool/trainer/trdata.narc');
const parties = narc('poketool/trainer/trpoke.narc');
if (names[246] !== 'Roark' || genders[1] !== 1) throw new Error('This is not Renegade Platinum.');

/** Forms have their own number in the app: see FORMS in build-renegade-platinum-data.mjs */
const FORM_IDS = { 386: 496, 413: 499, 487: 501, 492: 502, 479: 503 };
const speciesOf = (word) => {
  const [id, form] = [word & 0x3ff, word >> 10];
  return form && FORM_IDS[id] ? FORM_IDS[id] + form - 1 : id;
};
function defaultMoves(id, level) {
  const moves = [];
  for (const [move, at] of game.learnsets.species[id].levelup) {
    if (at > level || moves.includes(move)) continue;
    moves.push(move);
    if (moves.length > 4) moves.shift();
  }
  return moves;
}
/** TrainerData_BuildParty: the nature comes from the numbers of the trainer and of its Pokémon */
function teamOf(id) {
  const [type, trainerClass, , size] = trainerData[id];
  const [withMoves, withItem] = [(type & 1) !== 0, (type & 2) !== 0];
  const stride = 8 + (withMoves ? 8 : 0) + (withItem ? 2 : 0);
  return Array.from({ length: size }, (_, i) => {
    const b = parties[id].subarray(i * stride, (i + 1) * stride);
    const [scale, level, word] = [u16(b, 0), u16(b, 2), u16(b, 4)];
    let seed = (scale + level + (word & 0x3ff) + id) >>> 0;
    let random = seed;
    for (let k = 0; k < trainerClass; k++) {
      seed = (Math.imul(seed, 1103515245) + 24691) >>> 0;
      random = seed >>> 16;
    }
    const personality = random * 256 + (genders[trainerClass] === 1 ? 120 : 136);
    const species = speciesOf(word);
    const iv = Math.floor(((scale & 0xff) * 31) / 255);
    const movesAt = withItem ? 8 : 6;
    return {
      species,
      level,
      item: withItem ? u16(b, 6) : 0,
      moves: withMoves
        ? [0, 1, 2, 3].map((k) => u16(b, movesAt + 2 * k)).filter(Boolean)
        : defaultMoves(species, level),
      ability: game.species[species].abilityIds[1],
      nature: personality % 25,
      ...(iv < 31 ? { ivs: { hp: iv, atk: iv, def: iv, spa: iv, spd: iv, spe: iv } } : {}),
    };
  });
}

// ---------- Places ----------
const scripts = narc('fielddata/script/scr_seq.narc');
const events = narc('fielddata/eventdata/zone_event.narc');
/** Map headers, 24 bytes each: script file at 4, event file at 0x10, name of the place at 0x12 */
function mapHeaders() {
  const fits = (at) =>
    u16(arm9, at + 4) < scripts.length &&
    u16(arm9, at + 0x10) < events.length &&
    arm9[at + 0x12] in game.locations;
  let [best, most] = [0, 0];
  for (let at = 0; at < arm9.length - 24 * 400; at += 2) {
    let n = 0;
    while (at + 24 * (n + 1) <= arm9.length && fits(at + 24 * n)) n++;
    if (n > most) [most, best] = [n, at];
  }
  if (most < 400) throw new Error('Map headers not found.');
  return Array.from({ length: most }, (_, i) => arm9.subarray(best + 24 * i, best + 24 * (i + 1)));
}
const places = new Map();
const headers = mapHeaders();
const put = (id, place) => id > 0 && id < names.length && !places.has(id) && places.set(id, place);
/** People who fight when they see you: their script is 3000 (or 5000, two of them) + the trainer */
for (const header of headers) {
  const [b, place] = [events[u16(header, 0x10)], game.locations[header[0x12]]];
  if (b.length < 8) continue;
  const people = 4 + 20 * u32(b, 0);
  for (let k = 0; k < u32(b, people) && people + 4 + 32 * (k + 1) <= b.length; k++) {
    const script = u16(b, people + 4 + 32 * k + 10);
    if (script >= 3000 && script < 7000)
      put((script % 2000 >= 1000 ? script - 3000 : script - 5000) + 1, place);
  }
}
/** Map scripts: StartTrainerBattle (0xe5), given a number or a variable that SetVar (0x28) fills */
for (const header of headers) {
  const [b, place] = [scripts[u16(header, 4)], game.locations[header[0x12]]];
  for (let at = 0; at + 6 <= b.length; at++) {
    if (u16(b, at) === 0xe5 && (u16(b, at + 4) < names.length || u16(b, at + 4) >= 0x4000)) {
      put(u16(b, at + 2), place);
      put(u16(b, at + 4), place);
    }
    if (u16(b, at) === 0x28 && u16(b, at + 2) === 0x8004 && b.includes('e5000480', 'hex')) {
      put(u16(b, at + 4), place);
    }
  }
}

// ---------- Everything ----------
const nameOf = (id) => `${classes[trainerData[id][1]]} ${names[id]}`;
/** The battle that ends each part of the game. No level cap here: its highest level stands for it */
const BOSSES = {
  246: 'Roark',
  315: 'Gardenia',
  318: 'Fantina',
  317: 'Maylene',
  316: 'Wake',
  250: 'Byron',
  319: 'Candice',
  320: 'Volkner',
  995: 'Champion',
};
const topOf = (party) => Math.max(...party.map((mon) => mon.level));
const splits = [];
const trainers = [];
const listed = new Set();
function add(id, name, place, split) {
  listed.add(id);
  const double = trainerData[id][16] === 2 ? { double: true } : {};
  const boss = /^(Leader|Elite Four|Champion|Commander|Galactic Boss)/.test(name);
  const woman = genders[trainerData[id][1]] === 1 ? { woman: true } : {};
  const party = teamOf(id);
  trainers.push({
    ids: [id],
    name,
    place,
    split,
    ...(boss ? { boss } : {}),
    ...woman,
    ...double,
    party,
  });
}
for (const id of order) {
  if (!trainerData[id]?.[3] || !names[id]) continue;
  add(id, nameOf(id), places.get(id) ?? '', splits.length);
  if (BOSSES[id]) splits.push({ cap: topOf(trainers.at(-1).party), boss: BOSSES[id] });
}
splits.push({ cap: 100, boss: 'Postgame' });
/** The others: those a map calls, and the later teams of someone already listed */
const placeOf = new Map();
for (const [id, place] of places) if (!placeOf.has(nameOf(id))) placeOf.set(nameOf(id), place);
for (let id = 1; id < trainerData.length; id++) {
  if (listed.has(id) || !trainerData[id][3] || !names[id]) continue;
  const top = topOf(teamOf(id));
  // Lower than that, a team left empty: those of the original game that nobody uses
  if (top <= 5) continue;
  const again = !/^(Pokémon Trainer|Leader|Elite Four|Galactic)/.test(nameOf(id));
  const place = places.get(id) ?? (again ? placeOf.get(nameOf(id)) : undefined);
  if (place === undefined) continue;
  const split = splits.findIndex((s) => top <= s.cap);
  add(id, places.has(id) ? nameOf(id) : `${nameOf(id)} (rematch)`, place, split);
}
// One team for each starter: told apart by a Pokémon the others do not have
const twins = Map.groupBy(trainers, (t) => `${t.name}|${t.place}|${topOf(t.party)}`);
for (const same of twins.values()) {
  if (same.length < 2 || !/^Pokémon Trainer/.test(same[0].name)) continue;
  const own = same.map((trainer) =>
    trainer.party.findLast((mon) =>
      same.every((t) => t === trainer || !t.party.some((m) => m.species === mon.species)),
    ),
  );
  same.forEach((t, i) => own[i] && (t.name += ` (${game.species[own[i].species].name})`));
}
await writeFile(
  process.argv[3] ?? new URL('./renegade-platinum/trainers.json', import.meta.url),
  JSON.stringify({ splits, trainers }) + '\n',
);
console.log(`${trainers.length} trainers`);
