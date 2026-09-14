// Usage: node src/app/data/build-renegade-platinum-complete.mjs <renegade-platinum-decomp>
//
// Pokémon Renegade Platinum 1.3.0 Complete, from the sources of
// https://github.com/Scrapper38-alt/renegade-platinum-decomp (its data files only, nothing is run).
// game-data.json and trainers.json are those of 1.2.0 Classic, read from a ROM. This writes, in
// renegade-platinum/:
// - complete.json: the species, learnsets and evolutions that are not the same. Moves, abilities,
//   items and wild Pokémon are;
// - trainers-complete.json: every trainer. Theirs have the first ability of their species, and
//   1.3.0 corrected a few teams.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const source = process.argv[2];
if (!source) throw new Error('Give the folder of renegade-platinum-decomp.');
const json = async (...path) => JSON.parse(await readFile(join(source, ...path), 'utf8'));
const local = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
/** Name of each constant -> its number */
const numbers = async (file) =>
  new Map(
    (await readFile(join(source, 'generated', file), 'utf8'))
      .split('\n')
      .filter(Boolean)
      .map((line, i) => [line.split(' ')[0], i]),
  );
const classic = await local('./renegade-platinum/game-data.json');
const { splits, trainers } = await local('./renegade-platinum/trainers.json');
const SPECIES = await numbers('species.txt');
const MOVES = await numbers('moves.txt');
const ABILITIES = await numbers('abilities.txt');
const ITEMS = await numbers('items.txt');
const TRAINERS = await numbers('trainers.txt');
const CLASSES = await numbers('trainer_classes.txt');
const idIn = (table, name) => {
  if (!table.has(name)) throw new Error(`Unknown: ${name}`);
  return table.get(name);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- Species ----------
/** Forms with a number of their own, as in build-renegade-platinum-data.mjs */
const FORMS = {
  deoxys: { attack: 496, defense: 497, speed: 498 },
  wormadam: { sandy: 499, trash: 500 },
  giratina: { origin: 501 },
  shaymin: { sky: 502 },
  rotom: { heat: 503, wash: 504, frost: 505, fan: 506, mow: 507 },
};
const folders = new Map(
  [...SPECIES]
    .filter(([, id]) => id in classic.species)
    .map(([name, id]) => [id, [name.slice('SPECIES_'.length).toLowerCase()]]),
);
for (const [name, forms] of Object.entries(FORMS))
  for (const [form, id] of Object.entries(forms)) folders.set(id, [name, 'forms', form]);

const GROWTH = {
  EXP_RATE_MEDIUM_FAST: 'medium-fast',
  EXP_RATE_ERRATIC: 'erratic',
  EXP_RATE_FLUCTUATING: 'fluctuating',
  EXP_RATE_MEDIUM_SLOW: 'medium-slow',
  EXP_RATE_FAST: 'fast',
  EXP_RATE_SLOW: 'slow',
};
const typeName = (type) => {
  const name = type.slice('TYPE_'.length);
  // The type of the original game that nothing used is Fairy
  return name === 'MYSTERY' ? 'Fairy' : name[0] + name.slice(1).toLowerCase();
};
const machine = (name) => Number(name.slice(2)) + (name.startsWith('HM') ? 120 : 0);
const tutorOf = new Map(classic.learnsets.tutors.map(([id, move]) => [move, id]));

const changed = { species: {}, learnsets: {}, evolutions: {} };
const complete = { species: {}, learnsets: {} };
for (const key of Object.keys(classic.species)) {
  const id = Number(key);
  const before = classic.species[id];
  const mon = await json('res/pokemon', ...folders.get(id), 'data.json');
  const { base_stats: base, learnset } = mon;
  const [first, second] = mon.abilities.map((name) => idIn(ABILITIES, name));
  const types = [...new Set(mon.types.map(typeName))];
  const species = {
    dex: before.dex,
    name: before.name,
    types,
    baseStats: {
      hp: base.hp,
      atk: base.attack,
      def: base.defense,
      spa: base.special_attack,
      spd: base.special_defense,
      spe: base.speed,
    },
    abilityIds: [0, first, second === first ? 0 : second],
    growthRate: GROWTH[mon.exp_rate],
  };
  const ascending = (list) => [...list].sort((a, b) => a - b);
  const learned = {
    levelup: learnset.by_level.map(([level, name]) => [idIn(MOVES, name), level]),
    tm: ascending(learnset.by_tm.map(machine)),
    tutor: ascending(learnset.by_tutor.map((name) => idIn(tutorOf, idIn(MOVES, name)))),
  };
  complete.species[id] = species;
  complete.learnsets[id] = learned;
  if (!same(species, before)) changed.species[id] = species;
  if (!same(learned, classic.learnsets.species[id])) changed.learnsets[id] = learned;

  const evolutions = classic.evolutions[id] ?? [];
  const now = mon.evolutions ?? [];
  if (
    now.length !== evolutions.length ||
    now.some((e, i) => SPECIES.get(e.at(-1)) !== evolutions[i][2])
  )
    throw new Error(`${before.name} does not evolve into the same species.`);
  const levels = evolutions.map(([method, param, target], i) => [
    method,
    now[i][0] === 'EVO_LEVEL' ? now[i][1] : param,
    target,
  ]);
  if (!same(levels, evolutions)) changed.evolutions[id] = levels;
}

// ---------- Trainers ----------
const fileOf = new Map(
  [...TRAINERS].map(([name, id]) => [id, name.slice('TRAINER_'.length).toLowerCase()]),
);
/** First number of the forms of a species, as in build-renegade-platinum-trainers.mjs */
const FORM_IDS = { 386: 496, 413: 499, 487: 501, 492: 502, 479: 503 };
function defaultMoves(id, level) {
  const moves = [];
  for (const [move, at] of complete.learnsets[id].levelup) {
    if (at > level || moves.includes(move)) continue;
    moves.push(move);
    if (moves.length > 4) moves.shift();
  }
  return moves;
}
const teams = [];
let corrected = 0;
for (const trainer of trainers) {
  const [id] = trainer.ids;
  const data = await json('res/trainers/data', `${fileOf.get(id)}.json`);
  const trainerClass = idIn(CLASSES, data.class);
  const party = data.party.map((mon) => {
    const base = idIn(SPECIES, mon.species);
    const species = mon.form && FORM_IDS[base] ? FORM_IDS[base] + mon.form - 1 : base;
    // The nature comes from the numbers of the trainer and of its Pokémon
    let seed = (mon.iv_scale + mon.level + base + id) >>> 0;
    let random = seed;
    for (let k = 0; k < trainerClass; k++) {
      seed = (Math.imul(seed, 1103515245) + 24691) >>> 0;
      random = seed >>> 16;
    }
    const iv = Math.floor(((mon.iv_scale & 0xff) * 31) / 255);
    const moves = (mon.moves ?? []).map((name) => idIn(MOVES, name)).filter(Boolean);
    return {
      species,
      level: mon.level,
      item: mon.item ? idIn(ITEMS, mon.item) : 0,
      moves: mon.moves ? moves : defaultMoves(species, mon.level),
      ability: complete.species[species].abilityIds[1],
      nature: (random * 256 + (trainer.woman ? 120 : 136)) % 25,
      ...(iv < 31 ? { ivs: { hp: iv, atk: iv, def: iv, spa: iv, spd: iv, spe: iv } } : {}),
    };
  });
  const same1 = (a, b) => same([a?.species, a?.level, a?.item], [b?.species, b?.level, b?.item]);
  const before = trainer.party;
  if (party.length !== before.length || !party.every((mon, i) => same1(mon, before[i])))
    corrected++;
  // Same Pokémon as in the ROM: the nature must be the one worked out there
  else if (party.some((mon, i) => mon.nature !== before[i].nature))
    throw new Error(`${trainer.name}: another nature than in the ROM.`);
  teams.push({ ...trainer, party });
}

const write = (file, data) =>
  writeFile(new URL(`./renegade-platinum/${file}`, import.meta.url), JSON.stringify(data) + '\n');
await write('complete.json', changed);
await write('trainers-complete.json', { splits, trainers: teams });
console.log(
  `${Object.keys(changed.species).length} species, ${Object.keys(changed.learnsets).length} learnsets ` +
    `and ${Object.keys(changed.evolutions).length} evolutions differ. ${teams.length} trainers, ` +
    `${corrected} with other Pokémon.`,
);
