// The wild Pokémon of a randomized run. The games that have a randomizer keep no list of what they
// drew: they work it out each time, from the trainer ID or a number of the save, so the Dex can too.
// Read in the code of each game, and checked by running it on every species.

import radicalRedTables from '../data/radical-red/random-species.json';
import type { Place } from './encounters';
import { lcg } from './elite-redux-randomizer';
import { imperiumDraw, type ImperiumRun, type WildSlot } from './imperium-randomizer';
import { mergeSlots } from './rom-encounters';

export type WildRandomizer =
  | ImperiumRun
  | {
      game: 'radical-red';
      /** Player trainer ID, secret ID in the high 16 bits */
      otId: number;
      /** Table drawn from: "all", or the one of the step of the run in the scaled mode */
      table: RadicalRedTable;
      scaled: boolean;
    }
  | {
      game: 'unbound';
      otId: number;
      /** The Pokémon of Gen 8 are in the game too */
      gen8: boolean;
    }
  | {
      game: 'elite-redux';
      /** VAR_RANDOMIZED_SEED */
      seed: number;
      legendaries: boolean;
      /** 2.65 final: a few more species */
      final: boolean;
    };

export type RadicalRedTable = 'all' | 'badge6' | 'beforeBadge6' | 'badge4' | 'badge2' | 'start';

const DITTO = 132;

/** "1-3 7" -> 1, 2, 3, 7 */
const listOf = (ranges: string): number[] =>
  ranges.split(' ').flatMap((range) => {
    const [first, last = first] = range.split('-').map(Number);
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  });

// ---------- Unbound (TryRandomizeSpecies of the CFRU) ----------
const UNBOUND_COUNT = { gen7: 0x44e, gen8: 0x4ec };
/** Zygarde Cell */
const UNBOUND_KEPT = 0x343;
const UNBOUND_LAST = 0x50c;
/** randomizerBan of gSpecialSpeciesFlags */
const UNBOUND_BANNED = new Set(
  listOf(
    '0 252-276 412-439 703-706 713-735 737 744-757 829 831 833-839 859-867 869-920 1038 ' +
      '1047-1064 1072-1073 1079-1081 1085-1101 1191-1193 1202 1204-1207 1209-1211 1231 1259',
  ),
);

function unboundDraw(otId: number, gen8: boolean, speciesId: number): number {
  if (speciesId > UNBOUND_LAST || speciesId === UNBOUND_KEPT) return speciesId;
  const count = gen8 ? UNBOUND_COUNT.gen8 : UNBOUND_COUNT.gen7;
  const mask = (otId >>> 16) % 0x400;
  let drawn = speciesId + ((otId & 0xffff) % count);
  if (drawn >= count) drawn -= count - 2;
  drawn = (drawn ^ mask) % count;
  for (let tries = 0; UNBOUND_BANNED.has(drawn); tries++) {
    if (tries === 100) return DITTO;
    drawn = ((drawn * mask) & 0xffff) % count;
  }
  return drawn;
}

// ---------- Elite Redux (GetRandomPokemonFromSpecies) ----------
/** REAL_SPECIES_COUNT */
const ELITE_REDUX_COUNT = 2901;
/** IsSpeciesRandomizerAllowed: no Mega, Primal nor battle form */
const ELITE_REDUX = listOf(
  '1-143 147-149 152-242 246-248 252-376 387-479 495-637 650-715 722-771 774-784 793-799 ' +
    '803-806 810-887 899-904 906-1000 1005-1006 1009-1013 1018-1023 1026-1068 1070-1076 1078 ' +
    '1084-1100 1102-1120 1551-1576 1580-1587 1687 1716 1730 1738 1747-1749 1782-1783 1788 ' +
    '1800 1809-1828 1849 1851-1854 1860 1862 1866-1867 2126 2162 2236-2238 2244-2253 ' +
    '2269-2274 2276-2278 2280-2285 2287-2295 2301-2302 2304-2306 2308-2319 2321-2326 ' +
    '2328-2330 2332-2339 2501-2509 2511-2561 2564-2566 2568 2596-2628 2630-2634 2636-2638 ' +
    '2640-2642 2645 2648 2650-2651 2653-2655 2657-2659 2661-2663 2665-2671 2674-2677 ' +
    '2679-2681 2900',
);
const ELITE_REDUX_LEGENDARIES = listOf(
  '144-146 150-151 243-245 249-251 377-386 480-494 638-649 716-721 772-773 785-792 800-802 ' +
    '807-809 888-898 905 1001-1004 1007-1008 1014-1017 1024-1025 1577-1579 1679-1680 ' +
    '1739-1741 1805-1808',
);
/** Only in 2.65 final */
const ELITE_REDUX_FINAL = listOf('1638-1639 2340 2342-2344 2346-2348 2350-2352');

function eliteReduxDraw(seed: number, allowed: ReadonlySet<number>, speciesId: number): number {
  let state = lcg((seed ^ speciesId) >>> 0) >>> 16;
  let drawn: number;
  do {
    state = lcg(state);
    drawn = (state >>> 16) % ELITE_REDUX_COUNT;
  } while (!allowed.has(drawn));
  return drawn;
}

// ---------- Radical Red ----------
const RADICAL_RED_LAST = 0x55f;

function radicalRedDraw(otId: number, table: readonly number[], speciesId: number): number {
  if (speciesId > RADICAL_RED_LAST) return speciesId;
  const drawn = table[(Math.imul(Math.max(1, otId), speciesId) >>> 0) % table.length];
  return drawn > RADICAL_RED_LAST ? DITTO : drawn;
}

/** What the run gives in place of a wild species */
export function wildDraw(run: Exclude<WildRandomizer, ImperiumRun>): (speciesId: number) => number;
export function wildDraw(run: WildRandomizer): (speciesId: number, slot: WildSlot) => number;
export function wildDraw(run: WildRandomizer): (speciesId: number, slot: WildSlot) => number {
  if (run.game === 'emerald-imperium') return (id, slot) => imperiumDraw(run, id, slot);
  if (run.game === 'unbound') return (id) => unboundDraw(run.otId, run.gen8, id);
  if (run.game === 'radical-red') {
    return (id) => radicalRedDraw(run.otId, radicalRedTables[run.table], id);
  }
  const allowed = new Set([
    ...ELITE_REDUX,
    ...(run.legendaries ? ELITE_REDUX_LEGENDARIES : []),
    ...(run.final ? ELITE_REDUX_FINAL : []),
  ]);
  return (id) => eliteReduxDraw(run.seed, allowed, id);
}

/**
 * Emerald Imperium: the kind of place of each way, and its first slot.
 * shortcut: whether the hidden Pokémon are drawn too is not known, so a randomized run shows none
 */
const SLOTS: Readonly<Record<string, readonly [area: number, from: number]>> = {
  land: [0, 0],
  water: [1, 0],
  rock: [2, 0],
  oldRod: [3, 0],
  goodRod: [3, 2],
  superRod: [3, 5],
};

/** The places as they are shown: the slots of a species together */
export const mergedPlaces = (places: readonly Place[]): Place[] =>
  places.map((place) => ({
    ...place,
    slots: place.tables,
    tables: Object.fromEntries(
      Object.entries(place.tables).map(([method, slots]) => [method, mergeSlots(slots)]),
    ),
  }));

/** The places with what the run put in them. Gifts and static Pokémon stay the usual ones */
export function randomPlaces(
  places: readonly Place[],
  draw: (speciesId: number, slot: WildSlot) => number,
): Place[] {
  return places.map((place) => ({
    ...place,
    tables: Object.fromEntries(
      Object.entries(place.slots ?? place.tables)
        .filter(([method]) => !place.slots || method in SLOTS)
        .map(([method, slots]) => {
          const [area, from] = SLOTS[method] ?? [0, 0];
          const at = (i: number) => ({ map: place.id ?? '', area, slot: from + i });
          return [
            method,
            mergeSlots(
              slots.map(([min, max, id, chance], i) => [min, max, draw(id, at(i)), chance]),
            ),
          ];
        }),
    ) as Place['tables'],
  }));
}
