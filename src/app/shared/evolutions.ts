import evolutionsJson from '../data/evolutions.json';
import type { PokemonLookup } from '../services/pokemon.models';

// 101 / 102: Elite Redux, one gender only
const LEVEL_METHODS = new Set([4, 8, 9, 10, 11, 12, 13, 22, 23, 28, 101, 102]);
const FRIENDSHIP_METHODS = new Set([1, 2, 3]);
// 103 / 104: Platinum, an item for one gender only
const ITEM_METHODS = new Set([7, 103, 104]);
const MOVE_METHOD = 26;
const LEVEL_NOTES: Readonly<Record<number, string>> = {
  8: ' (Atk > Def)',
  9: ' (Atk = Def)',
  10: ' (Atk < Def)',
  22: ' (night)',
  23: ' (day)',
  28: ' (dusk)',
  101: ' (male)',
  102: ' (female)',
};

export const RADICAL_RED = evolutionsJson as unknown as Record<string, [number, number, number][]>;

export interface Evolution {
  speciesId: number;
  name: string;
  how: string;
  level: number | null;
  kind: 'level' | 'friendship' | 'item' | 'move' | 'other';
  /** Items it needs (both steps of a two-step evolution) */
  items: number[];
  /** Moves it must know (both steps of a two-step evolution) */
  moves: number[];
  via?: string;
  viaId?: number;
}

const parentsOf = new WeakMap<object, Map<number, number>>();

/** What a species evolves from (the first one, when there are several) */
function parentOf(speciesId: number, lookup: PokemonLookup): number | undefined {
  const table = (lookup.evolutions as typeof RADICAL_RED | undefined) ?? RADICAL_RED;
  let parents = parentsOf.get(table);
  if (!parents) {
    parents = new Map();
    for (const [from, list] of Object.entries(table)) {
      for (const [, , target] of list) {
        if (!parents.has(target)) parents.set(target, Number(from));
      }
    }
    parentsOf.set(table, parents);
  }
  return parents.get(speciesId);
}

/** Whether a Pokémon of the first species is, or can evolve into, the second */
export function becomes(from: number, to: number, lookup: PokemonLookup): boolean {
  const seen = new Set<number>();
  for (
    let id: number | undefined = to;
    id !== undefined && !seen.has(id);
    id = parentOf(id, lookup)
  ) {
    if (id === from) return true;
    seen.add(id);
  }
  return false;
}

/** Level its evolutions ask for; 0 when none does */
export function levelReached(speciesId: number, lookup: PokemonLookup): number {
  const table = (lookup.evolutions as typeof RADICAL_RED | undefined) ?? RADICAL_RED;
  const seen = new Set<number>();
  let level = 0;
  for (let id = speciesId, from = parentOf(id, lookup); from !== undefined && !seen.has(from);) {
    const step = table[from].find(([, , target]) => target === id);
    if (step && LEVEL_METHODS.has(step[0])) level = Math.max(level, step[1]);
    seen.add(from);
    id = from;
    from = parentOf(id, lookup);
  }
  return level;
}

export interface FamilyMember {
  speciesId: number;
  name: string;
  /** How it is reached from the one before (null: the first of the family) */
  how: string | null;
}

/** The whole evolution line of a species, stage by stage */
export function evolutionLine(speciesId: number, lookup: PokemonLookup): FamilyMember[][] {
  let first = speciesId;
  const seen = new Set([first]);
  for (let parent = parentOf(first, lookup); parent !== undefined;) {
    if (seen.has(parent) || !lookup.species.has(parent)) break;
    seen.add(parent);
    first = parent;
    parent = parentOf(first, lookup);
  }
  const listed = new Set([first]);
  const stages: FamilyMember[][] = [];
  let stage: FamilyMember[] = [
    { speciesId: first, name: lookup.species.get(first)?.name ?? '', how: null },
  ];
  while (stage.length) {
    stages.push(stage);
    stage = stage.flatMap((member) =>
      directEvolutionsOf(member.speciesId, lookup)
        .filter((e) => !listed.has(e.speciesId) && listed.add(e.speciesId))
        .map((e) => ({ speciesId: e.speciesId, name: e.name, how: e.how })),
    );
  }
  return stages;
}

export function evolutionsOf(speciesId: number, lookup: PokemonLookup): Evolution[] {
  const direct = directEvolutionsOf(speciesId, lookup);
  const twoSteps = direct.flatMap((first) =>
    directEvolutionsOf(first.speciesId, lookup).map((second): Evolution => ({
      speciesId: second.speciesId,
      name: second.name,
      how: `${first.how}, then ${second.how}`,
      level: Math.max(first.level ?? 0, second.level ?? 0) || null,
      kind:
        first.kind === 'other' || second.kind === 'other'
          ? 'other'
          : first.kind === 'item' || second.kind === 'item'
            ? 'item'
            : first.kind === 'move' || second.kind === 'move'
              ? 'move'
              : first.kind === 'level' || second.kind === 'level'
                ? 'level'
                : 'friendship',
      items: [...first.items, ...second.items],
      moves: [...first.moves, ...second.moves],
      via: first.name,
      viaId: first.speciesId,
    })),
  );
  const seen = new Set(direct.map((e) => e.speciesId));
  return [...direct, ...twoSteps.filter((e) => !seen.has(e.speciesId) && seen.add(e.speciesId))];
}

/** One step only */
export function directEvolutionsOf(speciesId: number, lookup: PokemonLookup): Evolution[] {
  const seen = new Set<number>();
  // Evolutions of the game of the loaded save: Radical Red unless the lookup carries others
  const evolutions =
    (lookup.evolutions as Record<string, [number, number, number][]> | undefined) ?? RADICAL_RED;
  return (evolutions[speciesId] ?? [])
    .filter(([, , target]) => lookup.species.has(target) && !seen.has(target) && seen.add(target))
    .map(([method, param, target]) => ({
      speciesId: target,
      name: lookup.species.get(target)!.name,
      how: describe(method, param, lookup),
      level: LEVEL_METHODS.has(method) ? param : null,
      kind: LEVEL_METHODS.has(method)
        ? ('level' as const)
        : FRIENDSHIP_METHODS.has(method)
          ? ('friendship' as const)
          : ITEM_METHODS.has(method)
            ? ('item' as const)
            : method === MOVE_METHOD
              ? ('move' as const)
              : ('other' as const),
      items: ITEM_METHODS.has(method) ? [param] : [],
      moves: method === MOVE_METHOD ? [param] : [],
    }));
}

function describe(method: number, param: number, lookup: PokemonLookup): string {
  if (LEVEL_METHODS.has(method)) return `Level ${param}${LEVEL_NOTES[method] ?? ''}`;
  switch (method) {
    case 1:
      return 'Friendship';
    case 2:
      return 'Friendship (day)';
    case 3:
      return 'Friendship (night)';
    case 5:
      return 'Trade';
    case MOVE_METHOD:
      return `Knows ${lookup.moves.get(param)?.name ?? 'a move'}`;
    case 103:
    case 104:
      return `Use ${lookup.items.get(param)?.name ?? 'an item'} (${method === 103 ? 'male' : 'female'})`;
    case 105:
    case 106:
      return `Level up holding ${lookup.items.get(param)?.name ?? 'an item'} (${method === 105 ? 'day' : 'night'})`;
    case 107:
      return `Level up with ${lookup.species.get(param)?.name ?? 'a Pokémon'} in the party`;
    case 108:
      return 'Level up in a special place';
    case 6:
    case 7:
      return `${method === 6 ? 'Trade holding' : 'Use'} ${lookup.items.get(param)?.name ?? 'an item'}`;
    case 14:
      return `Level ${param} with a free slot in the party`;
    case 15:
      return `Level up with ${param} Beauty`;
    default:
      return 'Special condition';
  }
}
