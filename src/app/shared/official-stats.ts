import { SPECIES } from '@smogon/calc/dist/data/species';
import type { SpeciesEntry } from '../services/pokemon.models';
import type { GameId, Stats } from '../services/save-file-parser';
import { SHORTENED_SPECIES } from './shortened-species';

// Loaded on its own (states/stat-changes.ts): the official stats of every generation are heavy

/** Generations the stats of a hack come from: the first one is compared, the others are not a change */
const GENERATIONS: Partial<Record<GameId, readonly number[]>> = {
  'emerald-kaizo': [3],
  'renegade-platinum': [4],
};
const MODERN = [9, 8, 7, 6];

const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;
/** The furthest a form may be from an official one, all stats together, to be taken for it */
const CLOSE = 60;

interface Official {
  name: string;
  types: string;
  /** Of each generation, the one to compare first */
  stats: Stats[];
}

const REGIONS: Readonly<Record<string, string>> = {
  alolan: 'alola',
  galarian: 'galar',
  hisuian: 'hisui',
  paldean: 'paldea',
};
const keyOf = (name: string) =>
  name
    .normalize('NFD')
    .replace('♀', 'f')
    .replace('♂', 'm')
    .toLowerCase()
    .replace(/alolan|galarian|hisuian|paldean/, (region) => REGIONS[region])
    .replace(/[^a-z0-9]/g, '');
const typesOf = (types: readonly string[]) => [...types].sort().join();
const distance = (a: Readonly<Stats>, b: Readonly<Stats>) =>
  STATS.reduce((sum, stat) => sum + Math.abs(a[stat] - b[stat]), 0);

function officialSpecies(generations: readonly number[]): Map<string, Official> {
  const all = new Map<string, Official>();
  for (const generation of generations) {
    for (const [name, { bs, types }] of Object.entries(SPECIES[generation])) {
      const { hp, at: atk, df: def, sa: spa = 0, sd: spd = 0, sp: spe } = bs;
      const known = all.get(keyOf(name)) ?? { name, types: typesOf(types), stats: [] };
      known.stats.push({ hp, atk, def, spa, spd, spe });
      all.set(keyOf(name), known);
    }
  }
  return all;
}

/**
 * What a hack changed in the base stats of each species: hack - official. The unchanged ones and
 * those with nothing official to compare with (made by the hack) are left out.
 */
export function statChanges(
  species: ReadonlyMap<number, SpeciesEntry>,
  game: GameId,
): Map<number, Stats> {
  const official = officialSpecies(GENERATIONS[game] ?? MODERN);
  /** "Rotom" -> Rotom-Heat, Rotom-Wash… */
  const formsOf = new Map<string, Official[]>();
  for (const form of official.values()) {
    const parts = form.name.split('-');
    for (let n = 1; n < parts.length; n++) {
      const base = keyOf(parts.slice(0, n).join('-'));
      formsOf.set(base, [...(formsOf.get(base) ?? []), form]);
    }
  }

  const changes = new Map<number, Stats>();
  /** Most games give every form the name of its species: the usual one comes first */
  const usual = new Map<string, SpeciesEntry>();
  for (const [id, entry] of [...species].sort(([a], [b]) => a - b)) {
    if (!entry.dex) continue;
    const { baseStats: own } = entry;
    const key = keyOf(SHORTENED_SPECIES[entry.name] ?? entry.name);
    const types = typesOf(entry.types.map((type) => type.name));
    const forms = formsOf.get(key) ?? [];
    const base = official.get(key) ?? official.get(`${key}shield`); // Aegislash
    if ([base, ...forms].some((form) => form?.stats.some((stats) => !distance(stats, own)))) {
      usual.set(key, usual.get(key) ?? entry);
      continue;
    }

    const first = usual.get(key);
    let match: Official | undefined;
    if (!first || !distance(first.baseStats, own)) {
      match = base;
      if (!first) usual.set(key, entry);
      // The Megas of Elite Redux are its own, even when a later game has one of the same name
      if (match?.name.includes('-Mega') && match.types !== types) match = undefined;
    } else {
      const away = (form: Official) => distance(form.stats[0], own);
      match = forms
        .filter((form) => form.types === types && away(form) <= CLOSE)
        .sort((a, b) => away(a) - away(b))[0];
    }
    if (!match) continue;
    const [stats] = match.stats;
    changes.set(
      id,
      Object.fromEntries(STATS.map((stat) => [stat, own[stat] - stats[stat]])) as unknown as Stats,
    );
  }
  return changes;
}
