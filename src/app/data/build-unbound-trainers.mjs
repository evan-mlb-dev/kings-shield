// Usage: node src/app/data/build-unbound-trainers.mjs <unbound-2.1.1.1.gba>
//
// Writes unbound/trainers-<difficulty>.json: the teams of the trainers of Pokémon Unbound, read
// from your own ROM of the hack (not provided), and unbound/megas.json. No ROM content is kept,
// only the teams, in the numbers of this app's data. trainer-order.json gives the main battles,
// their numbers in each difficulty and the level they are fought at, and the teams the table of the
// trainers does not hold (wild bosses, Mimikyu and Kangaskhan masters): from the calc of hzla.
import { readFile, writeFile } from 'node:fs/promises';
import { byStat, megasOf, reader, teamReader, trainerAt } from './fire-red-rom.mjs';

const rom = await readFile(process.argv[2]);
const local = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
const { u16, u32, inRom } = reader(rom);

const AT = { spreads: 0xa5056e, evolutions: 0x19f3a7a };
/** Natures and EVs the teams point to; more is not in the table */
const SPREADS = 151;
if (trainerAt(rom, 6)?.name !== 'Mirskle' || rom[AT.spreads + 10 * 11 + 1] !== 31) {
  throw new Error('This is not a Pokémon Unbound 2.1.1.1 ROM.');
}

const { species, moves, learnsets } = await local('./unbound/game-data.json');
const order = await local('./unbound/trainer-order.json');
const CAPS = [20, 26, 32, 36, 40, 45, 52, 57, 61, 75, 100];
const BOSSES = ['Mirskle', 'Vega', 'Alice', 'Mel', 'Maxima', 'Galavan', 'Big Mo', 'Tessy'];
BOSSES.push('Benjamin', 'Champion', 'Postgame');
const SLOW = new Set(
  moves.filter((m) => ['Trick Room', 'Gyro Ball'].includes(m.name)).map((m) => m.id),
);

const readTeam = teamReader(rom, species, learnsets.species);
/**
 * The trainers a script starts a battle with (trainerbattle type, trainer, person, text). Where they
 * stand is not known: the author of Unbound hides the maps of the game from tools like this one.
 */
const fought = new Set();
for (let at = 0x160000; at < rom.length - 10; at++) {
  if (rom[at] === 0x5c && rom[at + 1] <= 12 && inRom(u32(at + 6))) fought.add(u16(at + 2));
}

function teamOf(trainer, difficulty, fullEvs) {
  return readTeam(trainer).map(({ spread, ...mon }) => {
    const at = AT.spreads + 10 * spread;
    const set = spread > 0 && spread < SPREADS && rom[at] < 25 && rom[at + 9] < 5;
    // Vanilla: neither the EVs nor the IVs of the table
    const trained = set && difficulty !== 'vanilla';
    const [hidden, first, second] = species[mon.species].abilityIds;
    // 0: hidden ability, 1 and 2: that one, 3 and 4: any of them
    const ability = set ? { 0: hidden, 1: first, 2: second }[rom[at + 9]] || first || hidden : 0;
    const best = trained || difficulty === 'expert' || difficulty === 'insane';
    const ivs = best ? byStat([31, 31, 31, 31, 31, 31]) : { ...mon.ivs };
    if (mon.moves.some((move) => SLOW.has(move))) ivs.spe = 0;
    const evs = fullEvs
      ? byStat([252, 252, 252, 252, 252, 252])
      : trained && byStat([...rom.subarray(at + 2, at + 8)]);
    return {
      ...mon,
      ability: ability || mon.ability,
      nature: set ? rom[at] : mon.nature,
      ivs: Object.values(ivs).every((iv) => iv === 31) ? undefined : ivs,
      ...(evs && Object.values(evs).some(Boolean) ? { evs } : {}),
    };
  });
}

const topOf = (party) => Math.max(...party.map((mon) => mon.level));
/** The leaders are one level above the cap */
const splitOf = (level) =>
  Math.min(
    CAPS.findIndex((cap) => cap + 1 >= level),
    CAPS.length - 1,
  );
const listed = new Set(
  order.flatMap((battle) =>
    ['difficult', 'expert', 'insane'].map((difficulty) => battle[difficulty]?.id),
  ),
);

for (const difficulty of ['vanilla', 'difficult', 'expert', 'insane']) {
  const trainers = [];
  order.forEach((battle, i) => {
    const known = battle[difficulty === 'vanilla' ? 'difficult' : difficulty];
    if (!known) return;
    const trainer = known.id && trainerAt(rom, known.id);
    let party = trainer ? teamOf(trainer, difficulty, known.fullEvs) : known.party;
    // The levels follow those of the player, up to the ones it is met at
    const more = trainer ? Math.max(0, known.level - topOf(party)) : 0;
    party = party.map((mon) => ({ ...mon, level: mon.level + more }));
    if (difficulty === 'vanilla') party = party.map(({ evs, ...mon }) => mon);
    trainers.push({
      ids: [known.id ?? 2000 + i],
      name: battle.name,
      place: battle.place ?? '',
      split: splitOf(topOf(party)),
      ...(battle.boss ? { boss: true } : {}),
      ...(trainer?.female ? { woman: true } : {}),
      ...(trainer?.double ? { double: true } : {}),
      party,
      rank: 1000 + i,
    });
  });
  for (let id = 1; id <= 742; id++) {
    const trainer = trainerAt(rom, id);
    if (listed.has(id) || !trainer?.name || !fought.has(id)) continue;
    const party = teamOf(trainer, difficulty);
    if (!party.length) continue;
    trainers.push({
      ids: [id],
      name: `${trainer.className} ${trainer.name}`,
      place: '',
      split: splitOf(topOf(party)),
      ...(trainer.female ? { woman: true } : {}),
      ...(trainer.double ? { double: true } : {}),
      party,
      rank: topOf(party),
    });
  }
  const sorted = trainers
    .sort((a, b) => a.split - b.split || a.rank - b.rank || a.ids[0] - b.ids[0])
    .map(({ rank, ...trainer }) => trainer);
  const splits = CAPS.map((cap, i) => ({ cap, boss: BOSSES[i] }));
  await writeFile(
    new URL(`./unbound/trainers-${difficulty}.json`, import.meta.url),
    JSON.stringify({ splits, trainers: sorted }) + '\n',
  );
  console.log(difficulty, sorted.length, 'trainers');
}
await writeFile(
  new URL('./unbound/megas.json', import.meta.url),
  JSON.stringify(megasOf(rom, AT.evolutions, 1270)) + '\n',
);
