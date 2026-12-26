import speciesJson from '../data/emerald-imperium/random-species.json';

// The randomizer of Emerald Imperium (that of pokeemerald-expansion): each slot of each map draws
// its own Pokémon, from the trainer ID. Read in the code of 1.3.1, and checked on a randomized save.

export interface ImperiumRun {
  game: 'emerald-imperium';
  /** Player trainer ID, secret ID in the high 16 bits */
  otId: number;
  /** 0: any Pokémon, 1: a legendary for a legendary, 2: one with about the same total of stats */
  mode: ImperiumMode;
}
export const IMPERIUM_MODES = [0, 1, 2] as const;
export type ImperiumMode = (typeof IMPERIUM_MODES)[number];

/** Which slot a wild Pokémon is in: the map is "group.number" */
export interface WildSlot {
  map: string;
  /** 0: walking, 1: surfing, 2: Rock Smash, 3: fishing */
  area: number;
  slot: number;
}

/**
 * What each species becomes once drawn, one digit for each: 0 itself, 1 one of its forms, 2 a rare
 * form, 3 never drawn nor changed (Megas, battle forms and the like). Then the total of its stats,
 * the legendaries and the forms.
 */
const { kinds, totals, legendaries, forms } = speciesJson as unknown as {
  kinds: string;
  totals: number[];
  legendaries: number[];
  forms: Record<string, number[]>;
};
/** The draws leave the last one out */
const COUNT = kinds.length - 1;
const NEVER = 0xffff;

/** SFC32, its counter 17 at a time */
class Random {
  private counter = 17;

  constructor(
    private a: number,
    private b: number,
    private c: number,
  ) {
    for (let i = 0; i < 10; i++) this.next();
  }

  private next(): number {
    const result = (this.a + this.b + this.counter) >>> 0;
    this.a = (this.b ^ (this.b >>> 9)) >>> 0;
    this.b = (this.c * 9) >>> 0;
    this.c = (((this.c >>> 11) | (this.c << 21)) + result) >>> 0;
    this.counter += 17;
    return result;
  }

  /** From 0 to count - 1 */
  below(count: number): number {
    if (count <= 1) return 0;
    const mask = 2 ** (32 - Math.clz32(count - 1)) - 1;
    for (;;) {
      const drawn = (this.next() & mask) >>> 0;
      if (drawn < count) return drawn;
    }
  }
}

/** The species, sorted by the group they are drawn from: the order within one is that of the game */
interface Pool {
  groupOf: number[];
  groups: number[];
  species: number[];
}
const pools = new Map<ImperiumMode, Pool>();

function poolOf(mode: ImperiumMode): Pool {
  const known = pools.get(mode);
  if (known) return known;
  const legendary = new Set(legendaries);
  const groupOf = [...kinds].map((kind, id) => {
    if (kind === '3') return NEVER;
    return mode === 0 ? 0 : mode === 1 ? Number(legendary.has(id)) : totals[id];
  });
  const groups = [...groupOf];
  const species = groupOf.map((_, id) => id);
  // A heap sort, step by step as the game does it: it does not keep equal ones in order
  const swap = (i: number, j: number) => {
    [groups[i], groups[j]] = [groups[j], groups[i]];
    [species[i], species[j]] = [species[j], species[i]];
  };
  const sift = (from: number, end: number) => {
    for (let at = from, child; (child = 2 * at + 1) < end; at = child) {
      if (child + 1 < end && groups[child + 1] > groups[child]) child++;
      if (groups[at] >= groups[child]) return;
      swap(at, child);
    }
  };
  for (let i = COUNT >> 1; i >= 0; i--) sift(i, COUNT);
  for (let end = COUNT - 1; end > 0; end--) {
    swap(0, end);
    sift(0, end);
  }
  const pool = { groupOf, groups, species };
  pools.set(mode, pool);
  return pool;
}

/** Forms one in several gets */
const RARE_FORMS: Readonly<Record<number, readonly number[]>> = {
  670: [1139, 1138, 670, 1140, 1137], // Floette
  774: [1195, 1197, 1196, 1193, 1198, 774, 1194], // Minior
  1402: [1404, 1403, 1402], // Tauros of Paldea
};
/** One in 100 gets the first, the others the second */
const ONE_IN_100: Readonly<Record<number, readonly [number, number]>> = {
  854: [1214, 854], // Sinistea
  855: [1215, 855], // Polteageist
  1309: [1309, 1310], // Maushold
  1373: [1374, 1373], // Poltchageist
  1411: [1412, 1411], // Sinistcha
};

/** What the run puts in place of a species in a slot */
export function imperiumDraw(
  { otId, mode }: ImperiumRun,
  speciesId: number,
  { map, area, slot }: WildSlot,
): number {
  if (!kinds[speciesId] || kinds[speciesId] === '3') return speciesId;
  const { groupOf, groups, species } = poolOf(mode);
  const [group, number] = map.split('.').map(Number);
  const place = ((group << 24) | (number << 16) | (area << 8) | slot) >>> 0;
  const random = new Random(otId >>> 0, (speciesId ^ otId) >>> 0, place);

  const own = groupOf[speciesId];
  const [low, high] = mode === 2 ? [(924 * own) >> 10, (1124 * own) >> 10] : [own, own];
  const first = groups.findIndex((value) => value >= low);
  const after = groups.findIndex((value, i) => value > high || i === COUNT);
  const drawn = species[first + random.below(after - first)];

  if (kinds[drawn] === '1') return forms[drawn]?.[random.below(forms[drawn].length)] ?? drawn;
  if (RARE_FORMS[drawn]) return RARE_FORMS[drawn][random.below(RARE_FORMS[drawn].length)];
  return ONE_IN_100[drawn]?.[random.below(100) ? 1 : 0] ?? drawn;
}
