import { drawAbility, inverseLcg, isBannedAbility, lcg } from './elite-redux-randomizer';

/*
 * Any ability or innate for an Elite Redux Pokémon.
 *
 * The save has no ability: only which of the three of its species a Pokémon uses. But with the
 * "random abilities" option, the game works each one out from the original ability, the species and
 * the personality of the Pokémon (drawAbility). The generator can be run backwards, so the personality
 * that gives a chosen ability can be found. Its low half, which holds the gender and the individual
 * colours, is kept, or moves as little as possible.
 *
 * The option counts for every Pokémon: when it is turned on, each of the others gets the personality
 * that gives back the ability it had. Innates work the same way with their own option, but one
 * personality gives all three, so only one can be chosen, and only in a run that already has them
 * random: the other Pokémon could not keep theirs.
 *
 * `last` is the last ability ID: 1083 in 2.65.5 and 1119 in 2.65 final.
 */

/** The 32-bit words of one Pokémon (MonBytes) */
interface Words {
  getU32(at: number): number;
  setU32(at: number, value: number): void;
}
const PERSONALITY = 0x00;
/** Its two highest bits: ability slot. 0 and 1: abilities 1 and 2. 2: hidden */
const ABILITY_WORD = 0x14;

/** [species ID, original ability or innate, the one wanted] */
export type Goal = readonly [number, number, number];

/** In section 0: u16 of options */
const RANDOM_OPTIONS = 0xc8a;
const RANDOM_INNATES = 1 << 3;
const RANDOM_ABILITIES = 1 << 5;
const RANDOM_LEARNSETS = 1 << 6;
const RANDOM_TYPES = 1 << 7;

export interface RandomRun {
  abilities: boolean;
  innates: boolean;
  /** Innates, types or moves: a new personality changes them too */
  others: boolean;
}

/** section: offset of section 0 */
export function randomRun(view: DataView, section: number): RandomRun {
  const flags = view.getUint16(section + RANDOM_OPTIONS, true);
  return {
    abilities: (flags & RANDOM_ABILITIES) !== 0,
    innates: (flags & RANDOM_INNATES) !== 0,
    others: (flags & (RANDOM_INNATES | RANDOM_LEARNSETS | RANDOM_TYPES)) !== 0,
  };
}

export function turnOnRandomAbilities(view: DataView, section: number): void {
  const at = section + RANDOM_OPTIONS;
  view.setUint16(at, view.getUint16(at, true) | RANDOM_ABILITIES, true);
}

/** What the game gives for this goal */
const drawn = ([species, ability]: Goal, personality: number, last: number) =>
  drawAbility(ability, species, personality, last);

/** Limits of the low byte between female and male ; Sylveon: one higher */
const sameGender = (a: number, b: number) =>
  [0, 1].every((shift) =>
    [31, 63, 127, 191, 223].every(
      (limit) => ((a + shift) & 255) < limit === ((b + shift) & 255) < limit,
    ),
  );
const channels = (low: number) => [low & 31, (low >>> 5) & 31, (low >>> 10) & 31];

/** Wurmple evolves one way or the other from the high half */
const wurmpleBranch = (personality: number) => (personality >>> 16) % 10 <= 4;

/** The other low halves to try: the closest colours with the same gender first */
const known = new Map<number, number[]>();
function lowHalves(low: number): number[] {
  let found = known.get(low);
  if (!found) {
    if (known.size > 8) known.clear();
    known.set(low, (found = sortedHalves(low)));
  }
  return found;
}
function sortedHalves(low: number): number[] {
  const own = channels(low);
  const others: [number, number][] = [];
  for (let value = 0; value < 65536; value++) {
    if (value === low || !sameGender(value & 255, low & 255)) continue;
    others.push([value, channels(value).reduce((sum, c, i) => sum + (c - own[i]) ** 2, 0)]);
  }
  return others.sort((a, b) => a[1] - b[1]).map(([value]) => value);
}

/**
 * Every personality with this low half that meets the goal, until use returns true. Direct draws
 * first, then those that come after one or two refused (banned) ones
 */
function each(
  [species, ability, wanted]: Goal,
  low: number,
  personality: number,
  last: number,
  use: (value: number) => boolean,
): void {
  const key = (ability ^ lcg(species)) >>> 0;
  // The low half of the draw only depends on that of the personality
  let drawLow = low ^ (key & 65535);
  for (let refused = 0; refused < 3; refused++) {
    drawLow = lcg(drawLow) & 65535;
    for (let high = wanted - 1; high < 65536; high += last) {
      let seed = inverseLcg(((high << 16) | drawLow) >>> 0);
      let back = refused;
      while (back && isBannedAbility(((seed >>> 16) % last) + 1, last)) {
        seed = inverseLcg(seed);
        back--;
      }
      const value = (seed ^ key) >>> 0;
      if (!back && wurmpleBranch(value) === wurmpleBranch(personality) && use(value)) return;
    }
  }
}

/**
 * A personality that meets every goal of one of the sets, as close as possible to the one it has, and
 * the index of this set; null: impossible
 */
function solveAny(
  personality: number,
  sets: readonly (readonly Goal[])[],
  last: number,
): [number, number] | null {
  const met = sets.findIndex((goals) =>
    goals.every((goal) => drawn(goal, personality, last) === goal[2]),
  );
  if (met >= 0) return [personality, met];
  const searches = sets.flatMap((goals, index) => {
    // Some abilities are never replaced, nor given
    const open = goals.filter((goal) => !isBannedAbility(goal[1], last));
    if (goals.some((goal) => isBannedAbility(goal[1], last) && goal[1] !== goal[2])) return [];
    if (open.some((goal) => isBannedAbility(goal[2], last))) return [];

    const withLow = (low: number): number | null => {
      let found: number | null = null;
      each(open[0], low, personality, last, (value) => {
        if (!open.every((goal) => drawn(goal, value, last) === goal[2])) return false;
        found = value;
        return true;
      });
      return found;
    };
    return [{ index, withLow }];
  });
  const at = (low: number): [number, number] | null => {
    for (const { index, withLow } of searches) {
      const found = withLow(low);
      if (found !== null) return [found, index];
    }
    return null;
  };
  const same = at(personality & 65535);
  if (same || !searches.length) return same;
  for (const low of lowHalves(personality & 65535)) {
    const found = at(low);
    if (found) return found;
  }
  return null;
}

/** The same for one set */
export const solve = (personality: number, goals: readonly Goal[], last: number): number | null =>
  solveAny(personality, [goals], last)?.[0] ?? null;

/** 0 and 1: abilities 1 and 2. 2: hidden */
const at = (slot: number) => (slot === 2 ? 1 : 2 + slot);
/** The slots of the species, its current one first */
const slotsOf = (info: number, own: readonly number[]) =>
  [info >>> 30, 0, 1, 2].filter((s, i, all) => all.indexOf(s) === i && own[at(s)]);

/**
 * Gives the ability. forms: [species ID, hidden ability, ability 1, ability 2] of the Pokémon, then
 * of its Mega when it holds the stone, which keeps its own ability if possible.
 */
export function giveAbility(
  bytes: Words,
  forms: readonly (readonly number[])[],
  wanted: number,
  last: number,
): boolean {
  const [own, mega] = forms;
  const info = bytes.getU32(ABILITY_WORD);
  const slots = slotsOf(info, own);
  for (const withMega of mega ? [true, false] : [false]) {
    for (const slot of slots) {
      const goals: Goal[] = [[own[0], own[at(slot)], wanted]];
      const ofMega = withMega && mega[at(slot)];
      if (ofMega) goals.push([mega[0], ofMega, ofMega]);
      const found = solve(bytes.getU32(PERSONALITY), goals, last);
      if (found === null) continue;
      bytes.setU32(PERSONALITY, found);
      bytes.setU32(ABILITY_WORD, ((info & 0x3fffffff) | (slot << 30)) >>> 0);
      return true;
    }
  }
  return false;
}

/** The innate that can be chosen: the three come from one personality. form: [species ID, innates] */
const firstInnate = ([, ...innates]: readonly number[], last: number) =>
  innates.find((id) => id && !isBannedAbility(id, last));
export const canChooseInnate = (form: readonly number[], last: number): boolean =>
  !!firstInnate(form, last);

export function giveInnate(
  bytes: Words,
  form: readonly number[],
  wanted: number,
  last: number,
): boolean {
  const innate = firstInnate(form, last);
  const found = innate ? solve(bytes.getU32(PERSONALITY), [[form[0], innate, wanted]], last) : null;
  if (found === null) return false;
  bytes.setU32(PERSONALITY, found);
  return true;
}

/** Both at once. own: as in giveAbility, form: as in giveInnate. The colours may move a little */
export function giveAbilityAndInnate(
  bytes: Words,
  own: readonly number[],
  wanted: number,
  form: readonly number[],
  inner: number,
  last: number,
): boolean {
  const innate = firstInnate(form, last);
  if (!innate) return false;
  const info = bytes.getU32(ABILITY_WORD);
  const slots = slotsOf(info, own);
  const sets = slots.map((slot): Goal[] => [
    [own[0], own[at(slot)], wanted],
    [form[0], innate, inner],
  ]);
  const found = solveAny(bytes.getU32(PERSONALITY), sets, last);
  if (!found) return false;
  bytes.setU32(PERSONALITY, found[0]);
  bytes.setU32(ABILITY_WORD, ((info & 0x3fffffff) | (slots[found[1]] << 30)) >>> 0);
  return true;
}

/**
 * What can go with a picked one, by the same search as giveAbilityAndInnate. from: goals, one must be
 * met. to: [species ID, original] whose draws are listed
 */
function compatibleGoals(
  personality: number,
  from: readonly Goal[],
  to: readonly (readonly [number, number])[],
  last: number,
): number[] {
  const found = new Set<number>();
  const everyAbility = givableAbilities(
    Array.from({ length: last }, (_, i) => i + 1),
    last,
  );
  // A fixed one is met by any personality: everything goes with it
  const free = to.filter(([, id]) => !isBannedAbility(id, last));
  for (const [, id] of to) if (isBannedAbility(id, last)) found.add(id);
  const limit = free.length ? everyAbility.length + found.size : found.size;
  const add = (value: number) => {
    for (const [species, id] of free) found.add(drawAbility(id, species, value, last));
  };
  const lows = [personality & 65535, ...lowHalves(personality & 65535)];
  for (const [species, ability, wanted] of from) {
    if (isBannedAbility(ability, last)) {
      if (ability !== wanted) continue;
      return [...found, ...everyAbility];
    }
    if (isBannedAbility(wanted, last)) continue;
    for (const low of lows) {
      if (found.size >= limit) return [...found];
      each([species, ability, wanted], low, personality, last, (value) => (add(value), false));
    }
  }
  return [...found];
}

/**
 * The innates that go with a picked ability, or with listAbilities, the abilities that go with a
 * picked innate. own and form: as in giveAbilityAndInnate
 */
export function compatibleWith(
  bytes: Words,
  own: readonly number[],
  form: readonly number[],
  picked: number,
  listAbilities: boolean,
  last: number,
): number[] {
  const innate = firstInnate(form, last);
  if (!innate) return [];
  const abilities = slotsOf(bytes.getU32(ABILITY_WORD), own).map((slot) => own[at(slot)]);
  return listAbilities
    ? compatibleGoals(
        bytes.getU32(PERSONALITY),
        [[form[0], innate, picked]],
        abilities.map((id) => [own[0], id] as const),
        last,
      )
    : compatibleGoals(
        bytes.getU32(PERSONALITY),
        abilities.map((id): Goal => [own[0], id, picked]),
        [[form[0], innate]],
        last,
      );
}

/** The abilities the game can give */
export const givableAbilities = (ids: readonly number[], last: number): number[] =>
  ids.filter((id) => !isBannedAbility(id, last));
