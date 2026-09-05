// Usage: node src/app/data/build-radical-red-trainers.mjs <radical-red-4.1.gba>
//
// Writes radical-red/trainers-normal.json and trainers-hardcore.json: the teams of the trainers of
// Radical Red 4.1, read from your own ROM of the hack (not provided). No ROM content is kept, only
// the teams, in the numbers of this app's data. trainer-order.json gives the names, the places and
// the order of the main battles, from cedricharb's RRCalc (MIT).
import { readFile, writeFile } from 'node:fs/promises';
import { battlePlaces, byStat, megasOf, reader, teamReader, trainerAt } from './fire-red-rom.mjs';

const rom = await readFile(process.argv[2]);
const local = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
const { u16, u32, ptr, inRom, text } = reader(rom);

const AT = {
  /** The teams both modes share, then those of each mode: 60 bytes a battle */
  shared: 0x11259dc,
  normal: 0x1126340,
  hardcore: 0x112c9b4,
  /** Level caps: 18 of the normal mode, then 18 of the hardcore one */
  caps: 0x135013c,
  evolutions: 0x17cd9b0,
};
if (trainerAt(rom, 414)?.name !== 'Brock' || rom[AT.caps] !== 15 || rom[AT.caps + 18] !== 16) {
  throw new Error('This is not a Pokémon Radical Red 4.1 ROM.');
}

const species = await local('./species.json');
const learnsets = await local('./learnsets.json');
const order = await local('./radical-red/trainer-order.json');

/** Who raises the level cap, in the order of the caps */
const CAP_BOSSES = [
  ['Brock', [414]],
  ['Archer', [46]],
  ['Misty', [415]],
  ['Lt. Surge', [416]],
  ['Erika', [417]],
  ['Giovanni', [348]],
  ['Rocket Admins', [53, 54]],
  ['Giovanni', [349]],
  ['Sabrina', [420]],
  ['Koga', [418]],
  ['Jasmine', [62, 63, 64]],
  ['Blaine', [419]],
  ['Rocket Admins', [67, 68]],
  ['Giovanni', [69]],
  ['Clair', [74]],
  ['Rival', [435, 436, 437]],
  ['Champion', [438, 439, 440]],
  ['Postgame', []],
];

// ---------- The teams made for a mode ----------
function teamMon(at) {
  const packed = u32(at + 4);
  const id = u16(at);
  const [ivs, evs] = [
    [0, 1, 2, 3, 4, 5].map((i) => (packed >>> (5 * i)) & 31),
    [...rom.subarray(at + 8, at + 14)],
  ];
  // 0: hidden ability, 1: first, 2: second, as in this app's data
  const abilities = species[id].abilityIds;
  return {
    species: id,
    level: rom[at + 26],
    item: u16(at + 14),
    moves: [0, 1, 2, 3].map((i) => u16(at + 16 + 2 * i)).filter(Boolean),
    ability: abilities[u16(at + 24) >> 12] || abilities[1] || abilities[0],
    nature: rom[at + 2],
    ...(ivs.every((iv) => iv === 31) ? {} : { ivs: byStat(ivs) }),
    ...(evs.some(Boolean) ? { evs: byStat(evs) } : {}),
  };
}
function teams(start) {
  const found = new Map();
  for (let at = start; inRom(u32(at + 16)) && u32(at + 8) < 0x400; at += 60) {
    const party = Array.from({ length: u32(at + 44) }, (_, i) => teamMon(ptr(at + 16) + 28 * i));
    found.set(u32(at + 8), { double: u32(at) >> 24 !== 0, party });
  }
  return found;
}

// ---------- The other trainers ----------
const readTeam = teamReader(rom, species, learnsets.species);
const ordinaryTeam = (trainer) => readTeam(trainer).map(({ spread, ...mon }) => mon);

// ---------- Names of the places ----------
let mapNames = 0;
const isNames = (at) =>
  inRom(u32(at)) && text(ptr(at)) === 'Pallet Town' && text(ptr(at + 4)) === 'Viridian City';
while (mapNames < rom.length - 8 && !isNames(mapNames)) mapNames += 4;
const groups = ptr(0x5524c);
const placeOf = ([group, map]) =>
  text(ptr(mapNames + 4 * (rom[ptr(ptr(groups + 4 * group) + 4 * map) + 0x14] - 0x58)));
const places = new Map([...battlePlaces(rom)].map(([id, map]) => [id, placeOf(map)]));

// ---------- Both modes ----------
const shared = teams(AT.shared);
for (const [mode, k] of [
  ['normal', 0],
  ['hardcore', 1],
]) {
  const caps = [...rom.subarray(AT.caps + 18 * k, AT.caps + 18 * k + 18)];
  const own = teams(AT[mode]);
  const teamOf = (id) => {
    const made = own.get(id) ?? shared.get(id);
    if (made) return made;
    const trainer = trainerAt(rom, id);
    return trainer && { double: trainer.double, party: ordinaryTeam(trainer) };
  };
  /** 101 to 104: so many levels under the cap, one step lower in normal mode before the end */
  const levelled = (party, cap) =>
    party.map((mon) => {
      const under = { 101: 2, 102: 1, 103: 0, 104: 3 }[mon.level];
      const top = mode === 'normal' && cap < 100 ? cap - 2 : cap;
      return under === undefined ? mon : { ...mon, level: top - under };
    });
  const splitOf = (ids) => CAP_BOSSES.findIndex(([, list]) => ids.some((id) => list.includes(id)));

  const listed = new Set(order.flatMap(([, ids]) => ids));
  let split = 0;
  let passed = -1;
  const main = order.flatMap(([name, ids, place], i) => {
    const boss = splitOf(ids);
    // The next cap starts after the last of those who hold it
    if (boss < 0 && passed >= 0) split = Math.max(split, passed + 1);
    if (boss >= 0) split = passed = boss;
    const found = ids.map(teamOf).filter(Boolean);
    if (!found.length) return [];
    const party = levelled(
      found.flatMap((team) => team.party),
      caps[split],
    );
    // Unused in this mode: a team of level 5 from the time of Fire Red
    if (party.every((mon) => mon.level <= 5)) return [];
    return [
      {
        ids,
        name,
        place,
        split,
        ...(boss >= 0 ? { boss: true } : {}),
        ...(trainerAt(rom, ids[0])?.female ? { woman: true } : {}),
        ...(ids.length > 1 || found[0].double ? { double: true } : {}),
        party,
        rank: 1000 + i,
      },
    ];
  });
  const others = [];
  for (let id = 1; id < 743; id++) {
    const trainer = trainerAt(rom, id);
    if (listed.has(id) || !trainer?.name || !places.has(id)) continue;
    const team = teamOf(id);
    // Left empty by the hack: Ekans at level 5
    if (team.party.every((mon) => mon.species === 23 && mon.level === 5)) continue;
    const fixed = team.party.map((mon) => mon.level).filter((level) => level <= 100);
    const top = Math.max(...fixed, 0);
    if (top <= 1) continue;
    const split = Math.max(
      0,
      caps.findIndex((cap) => cap >= top),
    );
    others.push({
      ids: [id],
      name: `${trainer.className} ${trainer.name}`,
      place: places.get(id),
      split,
      ...(trainer.female ? { woman: true } : {}),
      ...(team.double ? { double: true } : {}),
      party: levelled(team.party, caps[split]),
      rank: top,
    });
  }
  const trainers = [...main, ...others]
    .sort((a, b) => a.split - b.split || a.rank - b.rank || a.ids[0] - b.ids[0])
    .map(({ rank, ...trainer }) => trainer);
  await writeFile(
    new URL(`./radical-red/trainers-${mode}.json`, import.meta.url),
    JSON.stringify({ splits: caps.map((cap, i) => ({ cap, boss: CAP_BOSSES[i][0] })), trainers }) +
      '\n',
  );
  console.log(mode, main.length, 'main battles,', others.length, 'others');
}
await writeFile(
  new URL('./radical-red/megas.json', import.meta.url),
  JSON.stringify(megasOf(rom, AT.evolutions, 1400)) + '\n',
);
