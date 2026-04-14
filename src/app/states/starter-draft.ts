/** Champ select that starts a run: two players pick in turn from the same random Pokémon */
export const OFFER_COUNT = 12;
export const PICKS_EACH = 4;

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
  if (draft.picks.length >= PICKS_EACH * 2) return null;
  return draft.picks.length % 2 === 0 ? draft.first : other(draft.first);
}

/** Species picked by a player, in order */
export function picksOf(draft: StarterDraft, side: DraftSide): number[] {
  const turn = side === draft.first ? 0 : 1;
  return draft.picks.filter((_, i) => i % 2 === turn).map((index) => draft.offers[index]);
}

/** Who took an offer, if anyone did */
export function ownerOf(draft: StarterDraft, index: number): DraftSide | null {
  const at = draft.picks.indexOf(index);
  if (at < 0) return null;
  return at % 2 === 0 ? draft.first : other(draft.first);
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

/**
 * A new draft from the species of the pool: never two forms of the same Pokémon. Who picks first
 * is random too.
 */
export function newDraft(
  pool: readonly number[],
  forms: ReadonlyMap<number, readonly number[]>,
  random: () => number = Math.random,
): StarterDraft {
  const left = [...pool];
  const families = new Set<number>();
  const offers: number[] = [];
  while (offers.length < OFFER_COUNT && left.length) {
    const [species] = left.splice(Math.floor(random() * left.length), 1);
    const family = forms.get(species)?.[0] ?? species;
    if (families.has(family)) continue;
    families.add(family);
    offers.push(species);
  }
  return {
    id: crypto.randomUUID(),
    offers,
    first: random() < 0.5 ? 'host' : 'guest',
    picks: [],
  };
}
