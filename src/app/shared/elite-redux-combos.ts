import type { PokemonDb } from '../models/pokemon/pokemon-db';
import type { Combo, Target } from './elite-redux-personality';
import { drawAbility, inverseLcg, isBannedAbility, lcg } from './elite-redux-randomizer';

/*
 * Which Elite Redux species can have some abilities together.
 *
 * The game draws each ability from a seed: original ability ^ species ^ personality. For one
 * Pokémon, the seeds of its ability and innates then only differ by their original abilities, which
 * hold in 11 bits. So the species does not matter: what can be drawn together only depends on those
 * differences, and is worked out once for every species, over every personality.
 */

/** Ability IDs hold in as many bits, and so do their differences */
const BITS = 11;
const SPAN = 1 << BITS;
/** Seeds that only differ by an ability are in the same block */
const BLOCKS = 2 ** (32 - BITS);
/** More abilities of the same species than it has places would never fit */
export const COMBO_SIZE = 4;

export interface ComboSpecies {
  abilityIds: readonly number[];
  innateIds?: readonly number[];
}
/** One way to have them, and a personality that gives it */
export interface Placement {
  /** Where each ability is, in the order they were asked */
  targets: readonly Target[];
  /** Ability slot of the save */
  slot: number;
  personality: number;
}

/** Every seed that gives one ability, by block: their low bits */
interface Seeds {
  /** Where each block starts */
  starts: Uint32Array;
  lows: Uint16Array;
}

function seedsOf(wanted: number, last: number): Seeds {
  const found: number[] = [];
  let seeds = new Uint32Array(1 << 22);
  let count = 0;
  const add = (seed: number): void => {
    if (count === seeds.length) {
      const larger = new Uint32Array(count * 2);
      larger.set(seeds);
      seeds = larger;
    }
    seeds[count++] = seed;
  };
  for (let high = wanted - 1; high < 65536; high += last) found.push(high);
  for (const high of found) {
    for (let low = 0; low < 65536; low++) {
      let seed = inverseLcg(((high << 16) | low) >>> 0);
      add(seed);
      // The one before was refused (banned): the same draw from further back
      while (isBannedAbility(((seed >>> 16) % last) + 1, last)) {
        seed = inverseLcg(seed);
        add(seed);
      }
    }
  }
  const starts = new Uint32Array(BLOCKS + 1);
  for (let i = 0; i < count; i++) starts[(seeds[i] >>> BITS) + 1]++;
  for (let block = 0; block < BLOCKS; block++) starts[block + 1] += starts[block];
  const next = starts.slice();
  const lows = new Uint16Array(count);
  for (let i = 0; i < count; i++) lows[next[seeds[i] >>> BITS]++] = seeds[i] & (SPAN - 1);
  return { starts, lows };
}

/** The last ones worked out: an ability is added or removed at a time */
const known = new Map<string, Seeds>();
function cachedSeeds(wanted: readonly number[], last: number): Seeds[] {
  const keys = wanted.map((id) => `${id}/${last}`);
  for (const key of known.keys()) if (!keys.includes(key)) known.delete(key);
  return wanted.map((id, i) => {
    let seeds = known.get(keys[i]);
    if (!seeds) known.set(keys[i], (seeds = seedsOf(id, last)));
    return seeds;
  });
}

/** Differences of the originals with the first one, as one number */
const keyOf = (originals: readonly number[]) =>
  originals.slice(1).reduce((key, id) => key * SPAN + (id ^ originals[0]), 0);

/** Those of these differences that some personality has, with a seed of the first ability */
function possible(seeds: readonly Seeds[], asked: ReadonlySet<number>): Map<number, number> {
  const found = new Map<number, number>();
  // Most differences are not asked: told at once
  const hash = (key: number) => (key % 16777213) >>> 0;
  const maybe = new Uint8Array(1 << 21);
  for (const key of asked) maybe[hash(key) >>> 3] |= 1 << (hash(key) & 7);

  const [first, ...others] = seeds;
  const visit = (depth: number, block: number, origin: number, key: number): void => {
    const { starts, lows } = others[depth];
    for (let i = starts[block]; i < starts[block + 1]; i++) {
      const next = key * SPAN + (lows[i] ^ origin);
      if (depth + 1 < others.length) visit(depth + 1, block, origin, next);
      else {
        const h = hash(next);
        if (maybe[h >>> 3] & (1 << (h & 7)) && asked.has(next) && !found.has(next)) {
          found.set(next, ((block << BITS) | origin) >>> 0);
        }
      }
    }
  };
  for (let block = 0; block < BLOCKS; block++) {
    if (others.some(({ starts }) => starts[block] === starts[block + 1])) continue;
    for (let i = first.starts[block]; i < first.starts[block + 1]; i++) {
      visit(0, block, first.lows[i], 0);
    }
    if (found.size === asked.size) break;
  }
  return found;
}

interface Candidate {
  species: number;
  targets: readonly Target[];
  slot: number;
  /** Original ability of the first one drawn */
  original: number;
  /** Which abilities have to be drawn (bits), and their differences */
  drawn: number;
  key: number;
}

/** Every way to place them in a species, whether or not a personality gives it */
function candidatesOf(
  species: number,
  { abilityIds, innateIds = [] }: ComboSpecies,
  wanted: readonly number[],
  last: number,
): Candidate[] {
  const innates = innateIds.flatMap((id, slot) => (id ? [{ target: slot as Target, id }] : []));
  const candidates: Candidate[] = [];
  for (const [i, ability] of abilityIds.entries()) {
    if (!ability) continue;
    // The hidden one is first in the data, and last in the save
    const slot = i === 0 ? 2 : i - 1;
    const places = [{ target: 'ability' as Target, id: ability }, ...innates];
    const place = (taken: readonly { target: Target; id: number }[]): void => {
      if (taken.length < wanted.length) {
        for (const next of places) {
          if (taken.includes(next)) continue;
          // Never replaced nor given: only there when it is its own
          const fixed = isBannedAbility(next.id, last);
          const id = wanted[taken.length];
          if (fixed ? next.id === id : !isBannedAbility(id, last)) place([...taken, next]);
        }
        return;
      }
      const draws = taken
        .map(({ id }, i) => ({ id, i }))
        .filter((d) => !isBannedAbility(d.id, last));
      candidates.push({
        species,
        targets: taken.map(({ target }) => target),
        slot,
        original: draws[0]?.id ?? 0,
        drawn: draws.reduce((bits, { i }) => bits | (1 << i), 0),
        key: keyOf(draws.map(({ id }) => id)),
      });
    };
    place([]);
  }
  return candidates;
}

/**
 * Run with random abilities and innates: the species that can have all of these, and where. Some of
 * their Pokémon only: the gender is part of the personality
 */
export function speciesWithCombo(
  species: Iterable<readonly [number, ComboSpecies]>,
  wanted: readonly number[],
  last: number,
): Map<number, Placement[]> {
  const found = new Map<number, Placement[]>();
  if (!wanted.length || wanted.length > COMBO_SIZE) return found;
  const candidates = [...species].flatMap(([id, s]) => candidatesOf(id, s, wanted, last));
  const groups = new Map<number, Set<number>>();
  for (const { drawn, key } of candidates) {
    groups.set(drawn, (groups.get(drawn) ?? new Set()).add(key));
  }
  const several = (drawn: number) => (drawn & (drawn - 1)) !== 0;
  const seeds = [...groups.keys()].some(several) ? cachedSeeds(wanted, last) : [];
  const given = new Map<number, ReadonlyMap<number, number>>();
  for (const [drawn, keys] of groups) {
    if (several(drawn)) {
      const drawnSeeds = seeds.filter((_, i) => drawn & (1 << i));
      given.set(drawn, possible(drawnSeeds, keys));
    } else {
      // One alone can always be drawn, and none needs nothing
      const alone = wanted.find((_, i) => drawn & (1 << i));
      const seed = alone ? inverseLcg(((alone - 1) << 16) >>> 0) : 1;
      given.set(drawn, new Map([...keys].map((key) => [key, seed])));
    }
  }
  for (const { species: id, targets, slot, original, drawn, key } of candidates) {
    const seed = given.get(drawn)!.get(key);
    if (seed === undefined) continue;
    const all = found.get(id) ?? [];
    // Two abilities of the species can give the same one
    if (!all.some((other) => other.targets.join() === targets.join())) {
      all.push({ targets, slot, personality: (seed ^ original ^ lcg(id)) >>> 0 });
    }
    found.set(id, all);
  }
  return found;
}

export function lastAbilityOf(db: PokemonDb): number {
  return Math.max(...db.abilities.keys());
}

/** speciesWithCombo, for every species of the game that can be in a save */
export function comboPlacesOf(db: PokemonDb, wanted: readonly number[]): Map<number, Placement[]> {
  // A Mega only lasts for the battle: it is the Pokémon itself that is edited
  const megas = new Set([...db.megas.values()].flatMap((forms) => [...forms.values()]));
  const species = [...db.species].filter(([id, s]) => s.dex && !megas.has(id));
  return speciesWithCombo(species, wanted, lastAbilityOf(db));
}

/** The ability and the innates this placement gives to the species, wanted or not */
export function comboOf(
  speciesId: number,
  { abilityIds, innateIds = [] }: ComboSpecies,
  { slot, personality }: Placement,
  last: number,
): Combo {
  const draw = (id: number) => drawAbility(id, speciesId, personality, last);
  const picks = new Map<Target, number>([
    ['ability', draw(abilityIds[slot === 2 ? 0 : slot + 1])],
    ...innateIds.flatMap((id, i) => (id ? [[i, draw(id)] as const] : [])),
  ]);
  return { slot, personality, picks };
}

/** Any other run: one of its abilities, along with all of its innates */
export function hasCombo(
  { abilityIds, innateIds = [] }: ComboSpecies,
  wanted: readonly number[],
): boolean {
  const others = wanted.filter((id) => !innateIds.includes(id));
  return others.length === 0 || (others.length === 1 && abilityIds.includes(others[0]));
}
