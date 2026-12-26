import learnsetsJson from '../data/learnsets.json';
import type { Move, PokemonLookup } from '../services/pokemon.models';
import type { GameId } from '../services/save-file-parser';
import { type MoveRandomizer, randomizeMove, randomizeTutorMove } from './move-randomizer';

interface LearnsetData {
  /** [tmNumber, moveId] */
  tms: [number, number][];
  tutors: [number, number, number, string][];
  /** [stage, boss, levelCap]: progress splits, in order */
  caps: [number, string, number][];
  species: Record<string, { levelup: [number, number][]; tm: number[]; tutor?: number[] }>;
}

const RADICAL_RED = learnsetsJson as unknown as LearnsetData;

interface Tables {
  data: LearnsetData;
  tmMoves: Map<number, number>;
  tutors: Map<number, { move: number; stage: number; place: string }>;
}
const tables = new WeakMap<LearnsetData, Tables>();

/** Learnsets of the game of the loaded save: Radical Red unless the lookup carries others */
function tablesFor(lookup?: PokemonLookup): Tables {
  const data = (lookup?.learnsets as LearnsetData | undefined) ?? RADICAL_RED;
  let t = tables.get(data);
  if (!t) {
    t = {
      data,
      tmMoves: new Map(data.tms),
      tutors: new Map(
        data.tutors.map(([index, move, stage, place]) => [index, { move, stage, place }]),
      ),
    };
    tables.set(data, t);
  }
  return t;
}

/** Level cap of each progress split, in order */
export function progressCaps(lookup?: PokemonLookup): number[] {
  return tablesFor(lookup).data.caps.map(([, , cap]) => cap);
}

export function progressStage(levelCap: number, lookup?: PokemonLookup): number {
  const { caps } = tablesFor(lookup).data;
  // No progress splits known for this game: every tutor counts as reached
  if (!caps.length) return Number.MAX_SAFE_INTEGER;
  const next = caps.find(([, , cap]) => cap >= levelCap);
  return next ? next[0] : caps[caps.length - 1][0];
}

function bossBefore(stage: number, data: LearnsetData): string | null {
  const previous = data.caps.filter(([s]) => s < stage).pop();
  return previous ? previous[1].replace(/-\d+$/, '') : null;
}

export interface LearnableMove {
  move: Move;
  level: number | null;
  /** Taught by this TM number */
  tm: number | null;
  /** Taught by a move tutor, found there */
  tutorPlace?: string;
  /** Can be taught now: level reached, or TM in the bag */
  available: boolean;
  note: string;
}

/** HMs come after TM120, and Emerald Imperium has more TMs than that: they go on from 1121 */
const machineNumber = (kind: string, number: number) =>
  kind === 'HM' ? 120 + number : number > 120 ? 1000 + number : number;

export function ownedTmNumbers(itemIds: readonly number[], lookup: PokemonLookup): Set<number> {
  const owned = new Set<number>();
  for (const id of itemIds) {
    const match = /^(TM|HM)(\d+)$/.exec(lookup.items.get(id)?.name ?? '');
    if (match) owned.add(machineNumber(match[1], Number(match[2])));
  }
  return owned;
}

/** "TM05", "HM02", "TM150" */
export function tmLabel(tm: number): string {
  if (tm > 1000) return `TM${tm - 1000}`;
  return tm > 120 ? `HM${String(tm - 120).padStart(2, '0')}` : `TM${String(tm).padStart(2, '0')}`;
}

export function learnableMoves(
  speciesId: number,
  level: number,
  ownedTms: ReadonlySet<number> | null,
  lookup: PokemonLookup,
  stage: number | null = null,
  randomMoves: MoveRandomizer | null = null,
): LearnableMove[] {
  const t = tablesFor(lookup);
  const data = t.data.species[speciesId];
  if (!data) return [];
  const byMove = new Map<number, LearnableMove>();

  for (const [originalId, learnLevel] of data.levelup) {
    const moveId = randomizeMove(originalId, speciesId, randomMoves);
    const move = lookup.moves.get(moveId);
    if (!move) continue;
    const previous = byMove.get(moveId);
    if (previous?.level !== null && previous?.level !== undefined && previous.level <= learnLevel) {
      continue;
    }
    const available = learnLevel <= level;
    byMove.set(moveId, {
      move,
      level: learnLevel,
      tm: null,
      available,
      note: learnLevel === 0 ? 'Evolution' : `Lv ${learnLevel}`,
    });
  }

  for (const tm of data.tm) {
    const moveId = t.tmMoves.get(tm);
    const move = moveId ? lookup.moves.get(moveId) : undefined;
    if (!move) continue;
    const owned = ownedTms?.has(tm) ?? false;
    const previous = byMove.get(move.id);
    if (previous?.available) continue;
    byMove.set(move.id, {
      move,
      level: previous?.level ?? null,
      tm,
      available: owned,
      note: owned
        ? tmLabel(tm)
        : previous
          ? `${previous.note} · ${tmLabel(tm)} not in the bag`
          : `${tmLabel(tm)} not in the bag`,
    });
  }

  for (const index of data.tutor ?? []) {
    const tutor = t.tutors.get(index);
    const move = tutor
      ? lookup.moves.get(randomizeTutorMove(tutor.move, speciesId, randomMoves))
      : undefined;
    if (!tutor || !move) continue;
    const previous = byMove.get(move.id);
    if (previous?.available) continue;
    const reached = stage !== null && tutor.stage <= stage;
    const after = bossBefore(tutor.stage, t.data);
    const tutorNote = reached ? 'Tutor' : after ? `Tutor after ${after}` : 'Tutor';
    byMove.set(move.id, {
      move,
      level: previous?.level ?? null,
      tm: previous?.tm ?? null,
      available: reached,
      note: previous && !reached ? `${previous.note} · ${tutorNote}` : tutorNote,
      tutorPlace: tutor.place,
    });
  }

  return [...byMove.values()].sort(
    (a, b) =>
      Number(b.available) - Number(a.available) ||
      (b.move.power ?? 0) - (a.move.power ?? 0) ||
      a.move.name.localeCompare(b.move.name),
  );
}

/** Ids from which Radical Red and Unbound only have the moves of Z-Crystals and Dynamax */
const BATTLE_MOVES_FROM: Partial<Record<GameId, number>> = { 'radical-red': 829, unbound: 767 };

/** Every move of the game, all available: those the species learns, then the others */
export function unrestrictedMoves(
  learnset: readonly LearnableMove[],
  lookup: PokemonLookup,
  game: GameId,
): LearnableMove[] {
  const learned = new Set(learnset.map((l) => l.move.id));
  const end = BATTLE_MOVES_FROM[game] ?? Infinity;
  const others = [...lookup.moves.values()].filter(
    ({ id, name }) => !learned.has(id) && id < end && !/^(Struggle|Placeholder)$|\(N\)$/.test(name),
  );
  return [
    ...learnset.map((l) => ({ ...l, available: true })),
    ...others.map((move) => ({
      move,
      level: null,
      tm: null,
      available: true,
      note: 'Not legal',
    })),
  ];
}

/** One way to learn a move */
export interface LearnsetMove {
  move: Move;
  /** "Lv 12", "TM05", "Evolution", empty for a tutor */
  label: string;
  /** Where the tutor is, when it is known */
  place: string;
}

export interface Learnset {
  levelUp: LearnsetMove[];
  tms: LearnsetMove[];
  tutors: LearnsetMove[];
}

/** Everything a species learns, by source, whatever the progress in the game */
/** Level it learns the move at; 0: not by leveling up */
export function learnLevel(speciesId: number, moveId: number, lookup: PokemonLookup): number {
  const levels = (tablesFor(lookup).data.species[speciesId]?.levelup ?? [])
    .filter(([id]) => id === moveId)
    .map(([, level]) => level);
  return levels.length ? Math.min(...levels) : 0;
}

export function learnsetOf(
  speciesId: number,
  lookup: PokemonLookup,
  randomMoves: MoveRandomizer | null = null,
): Learnset {
  const t = tablesFor(lookup);
  const data = t.data.species[speciesId];
  const entry = (id: number | undefined, label: string, place = ''): LearnsetMove[] => {
    const move = id ? lookup.moves.get(id) : undefined;
    return move ? [{ move, label, place }] : [];
  };
  return {
    levelUp: [...(data?.levelup ?? [])]
      .sort((a, b) => a[1] - b[1])
      .flatMap(([id, level]) =>
        entry(randomizeMove(id, speciesId, randomMoves), level === 0 ? 'Evolution' : `Lv ${level}`),
      ),
    tms: [...(data?.tm ?? [])]
      .sort((a, b) => a - b)
      .flatMap((tm) => entry(t.tmMoves.get(tm), tmLabel(tm))),
    tutors: (data?.tutor ?? [])
      .flatMap((index) => {
        const tutor = t.tutors.get(index);
        return entry(
          tutor && randomizeTutorMove(tutor.move, speciesId, randomMoves),
          '',
          tutor?.place,
        );
      })
      .sort((a, b) => a.move.name.localeCompare(b.move.name)),
  };
}

/** The species that learn one of these moves, one way or another */
export function learnersOf(
  moveIds: ReadonlySet<number>,
  lookup: PokemonLookup,
  randomMoves: MoveRandomizer | null = null,
): Set<number> {
  const t = tablesFor(lookup);
  const has = (id: number | undefined) => id !== undefined && moveIds.has(id);
  return new Set(
    Object.entries(t.data.species)
      .filter(
        ([id, data]) =>
          data.levelup.some(([move]) => has(randomizeMove(move, Number(id), randomMoves))) ||
          data.tm.some((tm) => has(t.tmMoves.get(tm))) ||
          !!data.tutor?.some((index) => {
            const move = t.tutors.get(index)?.move;
            return move !== undefined && has(randomizeTutorMove(move, Number(id), randomMoves));
          }),
      )
      .map(([id]) => Number(id)),
  );
}
