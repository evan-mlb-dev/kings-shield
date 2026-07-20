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
 * that gives back the ability it had. Innates work the same way with their own option, only in a run
 * that already has them random: the other Pokémon could not keep theirs.
 *
 * One personality gives the ability and the three innates. Two of them can nearly always be chosen,
 * a third among some tens, and the last one is then imposed: hence what is kept, and what fits it.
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

/** Those of every Pokémon change: none of them can be expected to keep its own */
export function setRandomInnates(view: DataView, section: number, on: boolean): void {
  const at = section + RANDOM_OPTIONS;
  const others = view.getUint16(at, true) & ~RANDOM_INNATES;
  view.setUint16(at, others | (on ? RANDOM_INNATES : 0), true);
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

/** A personality that meets every goal, as close as possible to the one it has; null: impossible */
export function solve(personality: number, goals: readonly Goal[], last: number): number | null {
  if (goals.every((goal) => drawn(goal, personality, last) === goal[2])) return personality;
  // Some abilities are never replaced, nor given
  const open = goals.filter((goal) => !isBannedAbility(goal[1], last));
  if (goals.some((goal) => isBannedAbility(goal[1], last) && goal[1] !== goal[2])) return null;
  if (open.some((goal) => isBannedAbility(goal[2], last))) return null;

  const withLow = (low: number): number | null => {
    let found: number | null = null;
    each(open[0], low, personality, last, (value) => {
      if (!open.every((goal) => drawn(goal, value, last) === goal[2])) return false;
      found = value;
      return true;
    });
    return found;
  };
  const same = withLow(personality & 65535);
  if (same !== null) return same;
  for (const low of lowHalves(personality & 65535)) {
    const found = withLow(low);
    if (found !== null) return found;
  }
  return null;
}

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

/** The ability, or the slot of an innate (0 to 2) */
export type Target = 'ability' | number;
export type Picks = ReadonlyMap<Target, number>;

/** [species ID, hidden ability, ability 1, ability 2], and [species ID, innates] of its Mega if any */
export interface Forms {
  own: readonly number[];
  innate: readonly number[];
}

/** The slots of the innates that can be chosen: some innates are never replaced */
export const choosableInnates = ([, ...innates]: readonly number[], last: number): number[] =>
  innates.flatMap((id, slot) => (id && !isBannedAbility(id, last) ? [slot] : []));

/** The goals for a pick: one is enough. An ability can come from each slot, the current one first */
const goalsFor = (target: Target, wanted: number, { own, innate }: Forms, slots: number[]) =>
  target === 'ability'
    ? slots.map((slot): Goal => [own[0], own[at(slot)], wanted])
    : [[innate[0], innate[1 + target], wanted] as Goal];

/**
 * Gives an ability or an innate, with as many as possible of those to keep, then the closest colours.
 * Returns those that were kept; null: impossible
 */
export function give(
  bytes: Words,
  forms: Forms,
  target: Target,
  wanted: number,
  keep: Picks,
  last: number,
): Target[] | null {
  const personality = bytes.getU32(PERSONALITY);
  const info = bytes.getU32(ABILITY_WORD);
  const slots = slotsOf(info, forms.own);
  const goals = goalsFor(target, wanted, forms, slots);
  const kept = [...keep]
    .filter(([other]) => other !== target)
    .map(([other, id]) => ({
      other,
      goals: goalsFor(other, id, forms, slots),
      // As many as possible, the ability first when it is one or the other
      points: other === 'ability' ? 3 : 2,
    }));
  const most = kept.reduce((sum, { points }) => sum + points, 0);
  const meets = (goal: Goal, value: number) => drawn(goal, value, last) === goal[2];

  let best = { value: 0, goal: 0, points: -1 };
  /** True: nothing better can be found */
  const consider = (value: number, goal: number): boolean => {
    let points = 0;
    for (const one of kept) if (one.goals.some((g) => meets(g, value))) points += one.points;
    if (points > best.points) best = { value, goal, points };
    return points === most;
  };
  const search = (): void => {
    for (const [i, goal] of goals.entries()) {
      if (meets(goal, personality) && consider(personality, i)) return;
    }
    const open = [...goals.entries()].filter(
      ([, goal]) => !isBannedAbility(goal[1], last) && !isBannedAbility(wanted, last),
    );
    if (!open.length) return;
    const withLow = (low: number): boolean =>
      open.some(([i, goal]) => {
        let done = false;
        each(goal, low, personality, last, (value) => (done = consider(value, i)));
        return done;
      });
    if (!withLow(personality & 65535)) lowHalves(personality & 65535).some(withLow);
  };
  search();
  if (best.points < 0) return null;

  const met = kept.filter((one) => one.goals.some((goal) => meets(goal, best.value)));
  const ability = met.find(({ other }) => other === 'ability');
  const slot =
    target === 'ability'
      ? slots[best.goal]
      : ability
        ? slots[ability.goals.findIndex((goal) => meets(goal, best.value))]
        : info >>> 30;
  bytes.setU32(PERSONALITY, best.value);
  bytes.setU32(ABILITY_WORD, ((info & 0x3fffffff) | (slot << 30)) >>> 0);
  return met.map(({ other }) => other);
}

/** What can be given to the target with all of those to keep, by the same search */
export function compatibleWith(
  bytes: Words,
  forms: Forms,
  target: Target,
  keep: Picks,
  last: number,
): number[] {
  const personality = bytes.getU32(PERSONALITY);
  const slots = slotsOf(bytes.getU32(ABILITY_WORD), forms.own);
  const everyAbility = givableAbilities(
    Array.from({ length: last }, (_, i) => i + 1),
    last,
  );
  const originals = goalsFor(target, 0, forms, slots);
  const free = originals.filter(([, id]) => !isBannedAbility(id, last));
  const found = new Set(originals.map(([, id]) => id).filter((id) => isBannedAbility(id, last)));
  const limit = found.size + (free.length ? everyAbility.length : 0);

  // Those never replaced are kept by any personality
  const kept = [...keep]
    .filter(([other]) => other !== target)
    .map(([other, id]) => goalsFor(other, id, forms, slots))
    .filter((goals) => !goals.some(([, id, wanted]) => id === wanted && isBannedAbility(id, last)))
    .map((goals) => goals.filter(([, id]) => !isBannedAbility(id, last)))
    .sort((a, b) => a.length - b.length);
  if (!kept.length) return free.length ? [...found, ...everyAbility] : [...found];
  const [from, ...rest] = kept;
  if (kept.some((goals) => !goals.length || isBannedAbility(goals[0][2], last))) return [...found];

  const add = (value: number): boolean => {
    if (rest.every((goals) => goals.some((goal) => drawn(goal, value, last) === goal[2]))) {
      for (const goal of free) found.add(drawn(goal, value, last));
    }
    return false;
  };
  for (const low of [personality & 65535, ...lowHalves(personality & 65535)]) {
    if (found.size >= limit) break;
    for (const goal of from) each(goal, low, personality, last, add);
  }
  return [...found];
}

/** Where the abilities wanted together can be, on one Pokémon */
export interface Combo {
  personality: number;
  /** Ability slot of the save */
  slot: number;
  /** Its ability and innates then, wanted or not */
  picks: Picks;
}
/** More would not be read */
const MAX_COMBOS = 12;

/**
 * Every placement of these abilities, as ability or innate in any order: the closest colours first.
 * With three or more, what comes with them is told apart too. abilities: random in this run
 */
export function findCombos(
  bytes: Words,
  forms: Forms,
  wanted: readonly number[],
  abilities: boolean,
  last: number,
): Combo[] {
  const { own } = forms;
  const personality = bytes.getU32(PERSONALITY);
  const slots = slotsOf(bytes.getU32(ABILITY_WORD), own);
  const innates = forms.innate.slice(1).flatMap((id, slot) => (id ? [{ id, slot }] : []));
  const found = new Map<string, Combo>();

  const consider = (value: number): boolean => {
    const ids = innates.map(({ id }) => drawn([forms.innate[0], id, 0], value, last));
    const missing = wanted.filter((id) => !ids.includes(id));
    if (missing.length > 1) return false;
    for (const slot of slots) {
      const original = own[at(slot)];
      const ability = abilities ? drawn([own[0], original, 0], value, last) : original;
      if (missing.length && ability !== missing[0]) continue;
      const picks = new Map<Target, number>([
        ['ability', ability],
        ...innates.map((innate, i) => [innate.slot, ids[i]] as const),
      ]);
      const told = [...picks].filter(([, id]) => wanted.length > 2 || wanted.includes(id));
      // One of the two twice: only a worse version of another placement
      if (wanted.length === 2 && told.length > 2) continue;
      const key = told.join();
      if (!found.has(key)) found.set(key, { personality: value, slot, picks });
      break;
    }
    return found.size >= MAX_COMBOS;
  };

  // All of them have the first one somewhere, or the next when the first needs no draw
  const goals: Goal[] = [];
  for (const id of wanted) {
    for (const innate of innates) goals.push([forms.innate[0], innate.id, id]);
    if (abilities) for (const slot of slots) goals.push([own[0], own[at(slot)], id]);
    const still = [
      ...innates.map((innate) => innate.id).filter((original) => isBannedAbility(original, last)),
      ...slots
        .map((slot) => own[at(slot)])
        .filter((original) => !abilities || isBannedAbility(original, last)),
    ];
    if (!still.includes(id)) break;
  }
  const open = goals.filter(
    ([, original, id]) => !isBannedAbility(original, last) && !isBannedAbility(id, last),
  );
  if (consider(personality)) return [...found.values()];
  for (const low of [personality & 65535, ...lowHalves(personality & 65535)]) {
    for (const goal of open) each(goal, low, personality, last, consider);
    if (found.size >= MAX_COMBOS) break;
  }
  return [...found.values()];
}

/** Gives one of those found */
export function giveCombo(bytes: Words, { personality, slot }: Combo): void {
  const info = bytes.getU32(ABILITY_WORD);
  bytes.setU32(PERSONALITY, personality);
  bytes.setU32(ABILITY_WORD, ((info & 0x3fffffff) | (slot << 30)) >>> 0);
}

/** The abilities the game can give */
export const givableAbilities = (ids: readonly number[], last: number): number[] =>
  ids.filter((id) => !isBannedAbility(id, last));
