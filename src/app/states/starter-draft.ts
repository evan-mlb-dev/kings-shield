/** Champ select that starts a run: two players pick in turn from the same random Pokémon */
export const OFFER_COUNT = 12;
export const PICKS_EACH = 4;

/**
 * 1, 2, 2, 2, 1: whether each pick goes to the player who starts. Taking turns one by one, that
 * player always has the best choice left; here they wait for it, and the teams end up closer.
 */
const FIRST_PICKS = [true, false, false, true, true, false, false, true];

export type DraftSide = 'host' | 'guest';

/** The same for both players, as sent to each other */
export interface StarterDraft {
  id: string;
  /** Species offered */
  offers: readonly number[];
  first: DraftSide;
  /** Positions in the offers, in the order they were picked */
  picks: readonly number[];
}

const other = (side: DraftSide): DraftSide => (side === 'host' ? 'guest' : 'host');

/** Who picks next; null once both teams are full */
export function turnOf(draft: StarterDraft): DraftSide | null {
  return pickerOf(draft, draft.picks.length);
}

/** How many Pokémon the player whose turn it is picks before the other one */
export function picksInARow(draft: StarterDraft): number {
  const side = turnOf(draft);
  let count = 0;
  while (side && pickerOf(draft, draft.picks.length + count) === side) count++;
  return count;
}

function pickerOf(draft: StarterDraft, turn: number): DraftSide | null {
  if (turn >= FIRST_PICKS.length) return null;
  return FIRST_PICKS[turn] ? draft.first : other(draft.first);
}

/** Species picked by a player, in order */
export function picksOf(draft: StarterDraft, side: DraftSide): number[] {
  return draft.picks
    .filter((_, turn) => pickerOf(draft, turn) === side)
    .map((index) => draft.offers[index]);
}

/** Who took an offer, if anyone did */
export function ownerOf(draft: StarterDraft, index: number): DraftSide | null {
  const at = draft.picks.indexOf(index);
  return at < 0 ? null : pickerOf(draft, at);
}

/** The draft after a pick; null when it is not allowed */
export function pickOffer(
  draft: StarterDraft,
  side: DraftSide,
  index: number,
): StarterDraft | null {
  if (turnOf(draft) !== side || !(index in draft.offers) || draft.picks.includes(index)) {
    return null;
  }
  return { ...draft, picks: [...draft.picks, index] };
}

/** One species for each line: the same for a Pokémon, its evolutions and all their forms */
export function linesOf(
  forms: ReadonlyMap<number, readonly number[]>,
  evolutions: Readonly<Record<string, readonly (readonly number[])[]>> = {},
): (species: number) => number {
  const links = new Map<number, number>();
  const lineOf = (species: number): number => {
    const next = links.get(species);
    return next === undefined ? species : lineOf(next);
  };
  const link = (a: number, b: number) => {
    const [from, to] = [lineOf(a), lineOf(b)];
    if (from !== to) links.set(from, to);
  };
  for (const [species, group] of forms) link(species, group[0]);
  for (const [species, list] of Object.entries(evolutions)) {
    for (const [, , target] of list) link(target, Number(species));
  }
  return lineOf;
}

/**
 * A new draft from the species of the pool: never two Pokémon of the same line. Who picks first
 * is random too.
 */
export function newDraft(
  pool: readonly number[],
  lineOf: (species: number) => number,
  random: () => number = Math.random,
): StarterDraft {
  const left = [...pool];
  const lines = new Set<number>();
  const offers: number[] = [];
  while (offers.length < OFFER_COUNT && left.length) {
    const [species] = left.splice(Math.floor(random() * left.length), 1);
    const line = lineOf(species);
    if (lines.has(line)) continue;
    lines.add(line);
    offers.push(species);
  }
  return {
    id: crypto.randomUUID(),
    offers,
    first: random() < 0.5 ? 'host' : 'guest',
    picks: [],
  };
}
