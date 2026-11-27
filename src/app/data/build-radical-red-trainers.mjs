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
  /** The scripts the hack added */
  scripts: [0x1040000, 0x10a0000],
};
/** Set before a battle, cleared after it: every Pokémon is at the level of the player */
const SCALED_FLAG = 0x90e;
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

/**
 * The places in the order they are crossed, under the first part of the game (as in CAP_BOSSES)
 * that leads to them. The trainers off the list of main battles are sorted by it.
 */
const ZONES = [
  [0, 'Pallet Town', 'Route 22', 'Viridian Forest', 'Pewter City'],
  [1, 'Route 3', 'Mt. Moon', 'Route 4'],
  [2, 'Nugget Bridge', 'Route 24', 'Route 25', 'Cerulean City'],
  [3, 'Dig House', 'Route 6', 'S.S. Anne', 'Route 11', 'Vermilion City Gym', 'Vermilion City'],
  [4, 'Route 9', 'Rock Tunnel', 'Route 10', 'Lavender Town', 'Route 12', 'Route 8'],
  [4, 'Celadon City Gym', 'Celadon City'],
  [5, 'Game Corner', 'Rocket Hideout'],
  [6, 'Pokémon Tower', 'Silph Co.'],
  [8, 'Celadon Hotel', 'Saffron City'],
  [9, 'Route 13', 'Route 14', 'Route 15', 'Route 16', 'Route 17', 'Route 18', 'Safari Zone'],
  [9, 'Fuchsia City Gym', 'Fuchsia City'],
  [10, 'Power Plant', 'Route 19', 'Route 20', 'Seafoam Islands', 'Route 21', 'Pokémon Mansion'],
  [10, 'Cinnabar Island Lab'],
  [11, 'Cinnabar Island Gym', 'Cinnabar Island'],
  [12, 'Cerulean Cave'],
  [14, 'Viridian City'],
  [15, 'Pokémon Mansion 4F'],
  [16, 'Route 23', 'Victory Road', 'Indigo Plateau'],
  [17, "Oak's Lab", 'Seafoam Islands Secret Room', 'One Island', 'Treasure Beach', 'Kindle Road'],
  [17, 'Mt. Ember', 'Two Island', 'Joyful Game Corner', 'Cape Brink', 'Three Island'],
  [17, 'Bond Bridge', 'Berry Forest', 'Icefall Cave', 'Rocket Warehouse', 'Five Isle Meadow'],
  [17, 'Memorial Pillar', 'Resort Gorgeous', 'Lost Cave', 'Water Labyrinth', 'Water Path'],
  [17, 'Green Path', 'Pattern Bush', 'Outcast Island', 'Ruin Valley', 'Trainer Tower'],
  [17, 'Canyon Entrance', 'Sevault Canyon', 'Tanoby Ruins'],
].flatMap(([split, ...names]) => names.map((name) => ({ split, name })));
const zoneOf = (place) => {
  const index = ZONES.findIndex(({ name }) => name === place);
  if (index < 0) throw new Error(`No place in the order of the game: ${place}`);
  return index;
};
/** Every story battle is on the list: these teams of Fire Red are never fought, but the first */
const LEFTOVER = /^(Rival|Elite Four|Leader|Boss) /;
const FIRST_RIVAL = [326, 327, 328];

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

// ---------- Whose whole team is at the level of the player ----------
/** Bytes of each script command, itself included */
const COMMAND_SIZES = [
  [1, 1, 1, 1, 5, 5, 6, 6, 2, 2, 3, 3, 1, 1, 2, 6],
  [3, 6, 6, 6, 3, 9, 5, 5, 5, 5, 5, 3, 3, 6, 6, 6],
  [9, 5, 5, 5, 5, 3, 5, 1, 3, 3, 3, 3, 5, 1, 1, 3],
  [1, 3, 1, 4, 3, 1, 3, 2, 2, 8, 8, 8, 8, 8, 8, 8],
  [8, 8, 5, 1, 5, 5, 5, 5, 3, 5, 5, 3, 3, 3, 3, 7],
  [9, 3, 5, 3, 5, 3, 5, 7, 5, 5, 1, 4, 0, 1, 1, 1],
  [3, 3, 3, 7, 3, 4, 1, 5, 1, 1, 1, 1, 1, 1, 3, 5],
  [6, 6, 1, 5, 5, 5, 1, 1, 5, 15, 3, 5, 3, 4, 2, 4],
  [4, 4, 4, 4, 4, 6, 5, 5, 5, 3, 4, 1, 1, 1, 1, 3],
  [6, 6, 6, 4, 3, 4, 3, 2, 3, 3, 2, 5, 3, 4, 3, 3],
].flat();
/** The trainers met first from each place where the flag is set, on every way the script can take */
function scaledTrainers() {
  const [from, to] = AT.scripts;
  const found = new Set();
  const seen = new Set();
  const follow = (at) => {
    while (at > 0 && at < rom.length && !seen.has(at)) {
      seen.add(at);
      const command = rom[at];
      if (command === 0x5c) return found.add(u16(at + 2));
      if (command === 2) return;
      if (command === 3) return callers(at).forEach(follow);
      if (command === 4) follow(ptr(at + 1));
      if (command === 6 || command === 7) follow(ptr(at + 2));
      const size = COMMAND_SIZES[command];
      if (!size) throw new Error(`Unknown script command ${command} at ${at.toString(16)}`);
      at = command === 5 ? ptr(at + 1) : at + size;
    }
  };
  /** After each call of the routine that ends here */
  const callers = (end) => {
    const after = [];
    for (let at = from; at < to; at++) {
      const start = rom[at] === 4 ? at + 1 : rom[at] === 7 && rom[at + 1] < 6 ? at + 2 : 0;
      if (start && inRom(u32(start)) && ptr(start) < end && ptr(start) > end - 0x20) {
        after.push(start + 4);
      }
    }
    return after;
  };
  for (let at = from; at < to; at++) {
    if (rom[at] === 0x29 && u16(at + 1) === SCALED_FLAG) follow(at + 3);
  }
  return found;
}
const scaled = scaledTrainers();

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
  /**
   * 101 to 104: so many levels under the highest one of the player's team, `under`, and two more in
   * normal mode before the end of the game. `level`: with a team at the level cap
   */
  const levelled = (ids, party, cap) =>
    party.map((mon) => {
      const follows = ids.some((id) => scaled.has(id));
      const under = follows ? 0 : { 101: 2, 102: 1, 103: 0, 104: 3 }[mon.level];
      const top = mode === 'normal' && cap < 100 ? cap - 2 : cap;
      return under === undefined ? mon : { ...mon, level: top - under, under };
    });
  const splitOf = (ids) => CAP_BOSSES.findIndex(([, list]) => ids.some((id) => list.includes(id)));

  const listed = new Set(order.flatMap(([, ids]) => ids));
  let split = 0;
  let passed = -1;
  const main = order.flatMap(([name, ids, place]) => {
    const boss = splitOf(ids);
    // The next cap starts after the last of those who hold it
    if (boss < 0 && passed >= 0) split = Math.max(split, passed + 1);
    if (boss >= 0) split = passed = boss;
    const found = ids.map(teamOf).filter(Boolean);
    if (!found.length) return [];
    const party = levelled(
      ids,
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
        main: true,
        ...(boss >= 0 ? { boss: true } : {}),
        ...(trainerAt(rom, ids[0])?.female ? { woman: true } : {}),
        ...(ids.length > 1 || found[0].double ? { double: true } : {}),
        party,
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
    if (top <= 1) {
      if (team.party.length) console.log('no level:', id, trainer.className, trainer.name);
      continue;
    }
    const name = `${trainer.className} ${trainer.name}`;
    // Those under 89 are empty in Fire Red: the hack made them
    if (LEFTOVER.test(name) && id >= 89 && !FIRST_RIVAL.includes(id)) continue;
    const place = places.get(id);
    // Some stand where the player only comes back later, stronger
    const split = Math.max(
      ZONES[zoneOf(place)].split,
      caps.findIndex((cap) => cap >= top),
    );
    others.push({
      ids: [id],
      name,
      place,
      split,
      ...(trainer.female ? { woman: true } : {}),
      ...(team.double ? { double: true } : {}),
      party: levelled([id], team.party, caps[split]),
      rank: top,
    });
  }
  // The main battles keep their order; the others come before the last battle of their place, or
  // after the places before it, and never after the one that raises the level cap
  others.sort(
    (a, b) =>
      a.split - b.split ||
      zoneOf(a.place) - zoneOf(b.place) ||
      a.rank - b.rank ||
      a.ids[0] - b.ids[0],
  );
  const after = (part, zone) => {
    const last = part.findLastIndex((trainer) => !trainer.boss && zoneOf(trainer.place) < zone);
    return part[last + 1];
  };
  const before = new Map([...main, null].map((trainer) => [trainer, []]));
  for (const { rank, ...other } of others) {
    const part = main.filter((trainer) => trainer.split === other.split);
    const here = part.filter((trainer) => trainer.place === other.place);
    const next =
      here.find((trainer) => trainer.boss) ??
      here.at(-1) ??
      after(part, zoneOf(other.place)) ??
      main.find((trainer) => trainer.split > other.split) ??
      null;
    before.get(next).push(other);
  }
  const trainers = [...before].flatMap(([trainer, list]) => [
    ...list,
    ...(trainer ? [trainer] : []),
  ]);
  await writeFile(
    new URL(`./radical-red/trainers-${mode}.json`, import.meta.url),
    JSON.stringify({ splits: caps.map((cap, i) => ({ cap, boss: CAP_BOSSES[i][0] })), trainers }) +
      '\n',
  );
  console.log(mode, main.length, 'main battles,', others.length, 'others');
}
console.log('whole team at the level of the player:', [...scaled].sort((a, b) => a - b).join());
await writeFile(
  new URL('./radical-red/megas.json', import.meta.url),
  JSON.stringify(megasOf(rom, AT.evolutions, 1400)) + '\n',
);
