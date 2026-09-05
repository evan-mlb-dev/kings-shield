// What the Fire Red hacks (Radical Red, Unbound) have in common, for the scripts that read their ROM

/** Fire Red's tables, kept where they are by both games */
export const TRAINERS = 0x23eac8;
const CLASS_NAMES = 0x23e558;
/** Where Overworld_GetMapHeaderByGroupAndId reads gMapGroups */
const MAP_GROUPS = 0x5524c;

const CHARS = { 0: ' ', 0x1b: 'é', 0x2d: '&', 0xab: '!', 0xac: '?', 0xad: '.', 0xae: '-' };
Object.assign(CHARS, {
  0x53: 'Pokémon',
  0x54: '',
  0xb3: "'",
  0xb4: "'",
  0xb5: '♂',
  0xb6: '♀',
  0xb8: ',',
  0xba: '/',
});
for (let i = 0; i < 26; i++) {
  CHARS[0xbb + i] = String.fromCharCode(65 + i);
  CHARS[0xd5 + i] = String.fromCharCode(97 + i);
}
for (let i = 0; i < 10; i++) CHARS[0xa1 + i] = String(i);

export function reader(rom) {
  const u16 = (at) => rom.readUInt16LE(at);
  const u32 = (at) => rom.readUInt32LE(at);
  const ptr = (at) => u32(at) - 0x08000000;
  const inRom = (p) => p >= 0x08000000 && p < 0x08000000 + rom.length;
  const bytesAt = (at, max) => {
    const end = rom.subarray(at, at + max).indexOf(0xff);
    return [...rom.subarray(at, at + (end < 0 ? max : end))];
  };
  const text = (at, max = 30) =>
    bytesAt(at, max)
      .map((c) => CHARS[c] ?? '')
      .join('')
      .trim();
  return { u16, u32, ptr, inRom, bytesAt, text };
}

/** One entry of gTrainers. party: how many Pokémon, where, and what each of them says */
export function trainerAt(rom, id) {
  const { u32, ptr, inRom, text } = reader(rom);
  const at = TRAINERS + 40 * id;
  // A longer name than the table can hold is elsewhere
  const className = (k) => {
    const name = CLASS_NAMES + 13 * k;
    return rom[name + 3] === 8 || rom[name + 3] === 9 ? text(ptr(name)) : text(name, 13);
  };
  const size = rom[at + 32];
  if (rom[at] > 3 || !size || size > 6 || !inRom(u32(at + 36))) return null;
  return {
    id,
    flags: rom[at],
    class: rom[at + 1],
    className: className(rom[at + 1]),
    female: rom[at + 2] >= 0x80,
    nameAt: at + 4,
    name: text(at + 4, 12),
    double: u32(at + 24) !== 0,
    ai: u32(at + 28),
    size,
    party: ptr(at + 36),
  };
}

/** Where each trainer waits: trainer -> [map group, map number], from the scripts of the maps */
export function battlePlaces(rom) {
  const { u16, u32, ptr, inRom } = reader(rom);
  const groups = ptr(MAP_GROUPS);
  const mapOf = new Map();
  for (let g = 0; g < 128 && inRom(u32(groups + 4 * g)); g++) {
    const maps = ptr(groups + 4 * g);
    for (let m = 0; m < 256 && inRom(u32(maps + 4 * m)); m++) {
      if (m && inRom(u32(groups + 4 * g + 4)) && maps + 4 * m === ptr(groups + 4 * g + 4)) break;
      const header = ptr(maps + 4 * m);
      if (header + 28 > rom.length || !inRom(u32(header)) || !inRom(u32(header + 4))) break;
      const events = ptr(header + 4);
      // Object events, then those the player walks on
      for (const [count, list, size, script] of [
        [rom[events], events + 4, 24, 16],
        [rom[events + 2], events + 12, 16, 12],
      ]) {
        if (!inRom(u32(list))) continue;
        for (let k = 0; k < count; k++) {
          const at = ptr(list) + k * size + script;
          if (at + 4 < rom.length && inRom(u32(at)) && !mapOf.has(ptr(at))) {
            mapOf.set(ptr(at), [g, m]);
          }
        }
      }
    }
  }
  const starts = [...mapOf.keys()].sort((a, b) => a - b);
  const found = new Map();
  let next = 0;
  for (let at = starts[0]; at < rom.length - 12; at++) {
    while (next < starts.length && starts[next] <= at) next++;
    // trainerbattle type, trainer, person, text
    if (rom[at] !== 0x5c || rom[at + 1] > 12 || !inRom(u32(at + 6))) continue;
    const far = at - starts[next - 1];
    const trainer = u16(at + 2);
    if (far > 0x400 || far >= (found.get(trainer)?.far ?? Infinity)) continue;
    found.set(trainer, { far, map: mapOf.get(starts[next - 1]) });
  }
  return new Map([...found].map(([id, { map }]) => [id, map]));
}

/** The IVs a class of trainers gives, by class: from Youngster (57) on, 5, 1, 5, 10, 5, 5, 10, 15 */
export function classIvs(rom) {
  const at = rom.indexOf(Buffer.from([5, 1, 5, 10, 5, 5, 10, 15]));
  if (at < 0) throw new Error('Table of the IVs not found.');
  return (id) => rom[at + (id - 57)] ?? 0;
}

/** Where the names of the species are: the table the code points to most, 11 bytes a name */
function speciesNames(rom) {
  const bulbasaur = Buffer.from([0xbc, 0xe9, 0xe0, 0xd6, 0xd5, 0xe7, 0xd5, 0xe9, 0xe6, 0xff]);
  let best = [0, 0];
  for (let at = rom.indexOf(bulbasaur); at !== -1; at = rom.indexOf(bulbasaur, at + 1)) {
    const word = Buffer.alloc(4);
    word.writeUInt32LE(0x08000000 + at - 11);
    let refs = 0;
    for (let k = rom.indexOf(word); k !== -1; k = rom.indexOf(word, k + 1)) refs++;
    if (refs > best[0]) best = [refs, at - 11];
  }
  return best[1];
}

const STATS = ['hp', 'atk', 'def', 'spe', 'spa', 'spd'];
/** From the order of the game to that of the app */
export function byStat(values) {
  const all = Object.fromEntries(STATS.map((stat, i) => [stat, values[i]]));
  return { hp: all.hp, atk: all.atk, def: all.def, spa: all.spa, spd: all.spd, spe: all.spe };
}

/** Team Rocket, Leaders, Elite Four, Rival, Boss, Champion: their Pokémon have their gender */
const SAME_GENDER = new Set([81, 83, 84, 85, 87, 89, 90]);

/**
 * CreateNPCTrainerParty of the Complete Fire Red Upgrade, the engine of both games: the teams of
 * gTrainers, whose natures and abilities come from the names of the trainer and of its Pokémon.
 * learnsets: the app's, by species ID.
 */
export function teamReader(rom, species, learnsets) {
  const { u16, bytesAt } = reader(rom);
  const names = speciesNames(rom);
  const ivsOf = classIvs(rom);
  /** The last 4 moves learnt by this level: those of a trainer without moves of its own */
  const defaultMoves = (id, level) => {
    const moves = [];
    for (const [move, at] of learnsets[id]?.levelup ?? []) {
      if (at > level || moves.includes(move)) continue;
      moves.push(move);
      if (moves.length > 4) moves.shift();
    }
    return moves;
  };
  return (trainer) => {
    const stride = trainer.flags & 1 ? 16 : 8;
    const name = bytesAt(trainer.nameAt, 12);
    const sum = (bytes) => bytes.reduce((total, c) => total + c, 0);
    const iv = ivsOf(trainer.class) || 10;
    let hash = 0;
    return Array.from({ length: trainer.size }, (_, i) => {
      const at = trainer.party + i * stride;
      const [level, id] = [u16(at + 2), u16(at + 4)];
      if (!species[id]) return null;
      const other = (i + 1) % 3 === 0 ? 0x78 : 0x88;
      const gender = SAME_GENDER.has(trainer.class)
        ? trainer.female
          ? 0x78
          : 0x88
        : (name.length % 2 ? 0x100 - other : other) ^ name.length;
      hash += sum(name) + sum(bytesAt(names + 11 * id, 11));
      const personality = (gender + (hash << 8)) >>> 0;
      const [hidden, first, second] = species[id].abilityIds;
      return {
        /** Its line in Unbound's table of natures and EVs */
        spread: u16(at),
        species: id,
        level,
        item: trainer.flags & 2 ? u16(at + 6) : 0,
        moves:
          trainer.flags & 1
            ? [0, 1, 2, 3].map((k) => u16(at + 8 + 2 * k)).filter(Boolean)
            : defaultMoves(id, level),
        ability: (personality & 1 ? second : first) || first || hidden,
        nature: personality % 25,
        ivs: byStat(STATS.map(() => iv)),
      };
    }).filter((mon) => mon !== null);
  };
}

/** What each species becomes in battle: [item, Mega] by species, or [-move, Mega] for Rayquaza */
export function megasOf(rom, table, count) {
  const { u16 } = reader(rom);
  const megas = {};
  for (let id = 1; id < count; id++) {
    for (let k = 0; k < 16; k++) {
      const at = table + 8 * (16 * id + k);
      // 254 with an item, or a move (2); with 0: the way back from the Mega
      if (u16(at) !== 254 || !u16(at + 2)) continue;
      (megas[id] ??= []).push([u16(at + 2) * (u16(at + 6) === 2 ? -1 : 1), u16(at + 4)]);
    }
  }
  return megas;
}
