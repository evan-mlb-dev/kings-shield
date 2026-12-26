import {
  calculate,
  Field,
  Generations,
  Move as CalcMove,
  Pokemon as CalcPokemon,
  toID,
} from '@smogon/calc';
import type { Generation, Specie, TypeName } from '@smogon/calc/dist/data/interface';
import type { Ability, Item, Move, Nature, SpeciesEntry } from '../services/pokemon.models';
import type { GameId, Stats } from '../services/save-file-parser';
import {
  effectOn,
  effectOnType,
  grounded,
  ignoring,
  listed,
  type Rules,
  rulesOf,
  type Shot,
} from './calc-rules';
import {
  erAttack,
  erHitChoices,
  erHp,
  erIntimidated,
  erScares,
  erSpeed,
  erStats,
} from './elite-redux-calc';
import { hiddenPowerType } from './hidden-power';
import { savedBy } from './survival';

export type Boosts = Omit<Stats, 'hp'>;
/** frz: frostbite in Radical Red, Unbound and Elite Redux; bld: bleeding, Elite Redux only */
export type StatusId = '' | 'brn' | 'par' | 'psn' | 'tox' | 'slp' | 'frz' | 'bld';
export type WeatherId =
  | 'Sun'
  | 'Rain'
  | 'Sand'
  | 'Hail'
  | 'Snow'
  | 'Heavy Rain'
  | 'Strong Winds'
  | 'Vicious Sandstorm'
  | 'Fog';
export type TerrainId = 'Electric' | 'Grassy' | 'Misty' | 'Psychic' | 'Toxic';

/** Unbound: the rules of the Gyms of Mel, Big Mo and Elias */
export type ArenaId = 'Inverse Battle' | 'Weight Speed' | 'Shadowy Veil';

export interface Fighter {
  /** Whose rules it fights by */
  game: GameId;
  species: SpeciesEntry;
  level: number;
  nature: Nature | null;
  ability: Ability | null;
  /** An ability that must be triggered (Flash Fire, Intimidate…) is */
  abilityOn: boolean;
  /** Elite Redux: the abilities it has on top of the chosen one, all of them at once */
  innates?: readonly Ability[];
  /** Elite Redux: those of its abilities that the battle has switched on */
  active?: readonly string[];
  /** Elite Redux: the type its Hidden Power has in the save */
  hiddenPower?: string;
  /** Elite Redux: it can still evolve */
  evolves?: boolean;
  /** Elite Redux, Hell: takes 10% less, as every opponent after the second Badge */
  guarded?: boolean;
  /** Emerald Kaizo: how many Badges the player has, whose stats they raise */
  badges?: number;
  item: Item | null;
  moves: readonly Move[];
  ivs: Readonly<Stats>;
  evs: Readonly<Stats>;
  boosts: Readonly<Boosts>;
  status: StatusId;
  /** HP left, in % */
  hp: number;
  /** Allies that fainted: Supreme Overlord, Last Respects */
  fainted?: number;
}

export interface SideState {
  reflect: boolean;
  lightScreen: boolean;
  auroraVeil: boolean;
  stealthRock: boolean;
  /** Layers */
  spikes: number;
  toxicSpikes: number;
  tailwind: boolean;
  helpingHand: boolean;
  friendGuard: boolean;
  leechSeed: boolean;
}

export interface FieldState {
  weather: WeatherId | null;
  terrain: TerrainId | null;
  gravity: boolean;
  trickRoom: boolean;
  doubles: boolean;
  arena?: ArenaId | null;
  /** Elite Redux: a weather that never ends is weaker */
  lasting?: boolean;
  /** Elite Redux: the rules of the Hell difficulty */
  hell?: boolean;
}

export interface MoveOptions {
  crit?: boolean;
  /** Moves that hit 2 to 5 times */
  hits?: number;
  /** Used as a Z-Move */
  z?: boolean;
}

export interface MoveResult {
  move: Move;
  /** Type and power in this battle */
  type: string;
  power: number;
  /** HP taken, then its share of the full HP of the target in % */
  damage: readonly [number, number];
  percent: readonly [number, number];
  /** Every damage roll, one hit */
  rolls: readonly number[];
  /** "guaranteed 2HKO"…, empty when it does nothing */
  ko: string;
  /** When it can take all the HP left: what may save the target, such as a Focus Sash */
  saved?: string;
}

const known = new WeakMap<Rules, Map<string, string>>();

/** The name of the calc for an ability, an item or a move: one of those the game joins ("A / B") */
function nameIn(rules: Rules, list: 'abilities' | 'items', name: string): string {
  const names = known.get(rules) ?? new Map<string, string>();
  known.set(rules, names);
  const key = `${list} ${name}`;
  let found = names.get(key);
  if (found === undefined) {
    const parts = name.split(' / ');
    const official = (part: string) =>
      rules.names[part] ??
      rules.gen[list].get(toID(part))?.name ??
      rules.newer[list].get(toID(part))?.name;
    found = parts.map(official).find((part) => !!part) ?? parts[0];
    names.set(key, found);
  }
  return found;
}

/** What the calc calls the ability of a Pokémon */
export const abilityName = ({ ability, game }: Fighter): string =>
  ability ? nameIn(rulesOf(game), 'abilities', ability.name) : '';

/** Names of a species that its number alone does not give */
const SPECIES_NAMES: Readonly<Record<string, string>> = {
  'Nidoran♀': 'Nidoran-F',
  'Nidoran♂': 'Nidoran-M',
  Aegislash: 'Aegislash-Shield',
};

const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;
const forms = new WeakMap<SpeciesEntry, Specie | null>();

/** The form of the calc closest to this one: the game gives every form the name of its species */
function calcSpecies(entry: SpeciesEntry, rules: Rules): Specie | null {
  const found = forms.get(entry);
  if (found !== undefined) return found;
  const name = SPECIES_NAMES[entry.name] ?? rules.names[entry.name] ?? entry.name;
  const gens = [rules.gen, rules.newer];
  const specie = (wanted: string) =>
    gens.map((gen) => gen.species.get(toID(wanted))).find((form) => !!form);
  // Light Ball works for Pikachu, not for its costumes
  const others =
    name === 'Pikachu' ? [] : gens.flatMap((gen) => gen.species.get(toID(name))?.otherFormes ?? []);
  const types = entry.types.map((t) => t.name);
  const distance = (s: Specie) =>
    STATS.reduce((sum, stat) => sum + Math.abs(s.baseStats[stat] - entry.baseStats[stat]), 0) +
    (types.join() === s.types.join() ? 0 : 100);
  const closest =
    [name, ...others]
      .map(specie)
      .filter((s) => !!s)
      .sort((a, b) => distance(a) - distance(b))[0] ?? null;
  forms.set(entry, closest);
  return closest;
}

/** The old Soul Dew gives them 50% more Sp. Atk and Sp. Def, as other items do in the calc */
const LATI = new Set(['Latias', 'Latios']);

/** The base stat that gives this value, whatever the nature, the IVs and the EVs */
function baseFor(stat: keyof Boosts, value: number, { level, nature, ivs, evs }: Fighter): number {
  const [up, down] = [nature?.increasedStat, nature?.decreasedStat];
  const change = up === down ? 1 : up === stat ? 1.1 : down === stat ? 0.9 : 1;
  const wanted = Math.ceil(value / change - 1e-9);
  return ((wanted - 5 + 1e-6) * (100 / level) - ivs[stat] - Math.floor(evs[stat] / 4)) / 2;
}

/** Which Badge raises each stat, by 10% */
const BADGES = { atk: 1, spe: 3, def: 5, spa: 7, spd: 7 } as const;
const STAT_NAMES = [
  ['atk', 'Attack'],
  ['spe', 'Speed'],
  ['def', 'Defense'],
  ['spa', 'Sp. Atk'],
  ['spd', 'Sp. Def'],
] as const;

/** The stats of the player's Pokémon that so many Badges raise */
export const badgeStats = (badges: number): string[] =>
  STAT_NAMES.filter(([stat]) => badges >= BADGES[stat]).map(([, name]) => name);

function calcMon(
  mon: Fighter,
  field: FieldState | null,
  soulDew?: 'Choice Specs' | 'Assault Vest',
): CalcPokemon {
  const { species } = mon;
  const rules = rulesOf(mon.game);
  const form = calcSpecies(species, rules);
  const item = mon.item && nameIn(rules, 'items', mon.item.name);
  const make = (stats: Partial<Boosts>) =>
    new CalcPokemon(rules.gen, form?.name ?? 'Mew', {
      level: mon.level,
      nature: mon.nature?.name,
      ability: abilityName(mon) || undefined,
      abilityOn: mon.abilityOn,
      // shortcut: Rivalry only counts for the species of one gender, until the genders are read
      gender: form?.gender ?? 'N',
      alliesFainted: mon.fainted,
      boostedStat: 'auto',
      item:
        (rules.oldSoulDew && item === 'Soul Dew' && LATI.has(species.name) ? soulDew : item) ??
        undefined,
      ivs: mon.ivs,
      evs: mon.evs,
      boosts: mon.boosts,
      status: mon.status === 'bld' ? '' : mon.status,
      toxicCounter: mon.status === 'tox' ? 1 : 0,
      overrides: {
        ...form,
        baseStats: { ...species.baseStats, ...stats },
        types: species.types.map((t) => t.name) as [TypeName],
        weightkg: species.weight ?? form?.weightkg ?? 50,
      },
    });
  let calc = make({});
  if (field) {
    // What the hack changes to the Speed goes through the base stat: the calc does the rest
    // shortcut: Huge Power doubles before the Badge in the game, after it here: 1 point apart at most
    const raised = STAT_NAMES.flatMap(([stat]) =>
      stat !== 'spe' && (mon.badges ?? 0) >= BADGES[stat]
        ? [[stat, baseFor(stat, Math.floor((calc.rawStats[stat] * 110) / 100), mon)] as const]
        : [],
    );
    const { spe } = calc.rawStats;
    const badge = (mon.badges ?? 0) >= BADGES.spe ? 1.1 : 1;
    const wanted = Math.max(
      1,
      Math.floor(
        rules.rawSpeed?.(mon, calc, field) ??
          spe * (rules.speed?.(mon, calc, field) ?? 1) * badge + 1e-9,
      ),
    );
    if (wanted !== spe || raised.length) {
      calc = make({
        ...Object.fromEntries(raised),
        ...(wanted !== spe && { spe: baseFor('spe', wanted, mon) }),
      });
    }
  }
  calc.originalCurHP = Math.max(1, Math.ceil((calc.maxHP() * mon.hp) / 100 - 1e-6));
  return calc;
}

/** Their power is worked out by the calc, whatever is given to it */
const OWN_POWER = new Set([
  ...['Stored Power', 'Power Trip', 'Eruption', 'Water Spout', 'Dragon Energy', 'Last Respects'],
  ...['Triple Kick', 'Triple Axel'],
]);

/** The power they have most of the time; Trump Card: with 4 PP or more after it */
const USUAL_POWER: Readonly<Record<string, number>> = {
  ...{ Magnitude: 70, 'Trump Card': 40, 'Sonic Slash': 80 },
  // At full friendship; at none
  ...{ Return: 102, Frustration: 102 },
};
/** HP they take away, whatever the stats: from what the target and the user have left */
const FIXED: Readonly<Partial<Record<string, (target: number, user: number) => number>>> = {
  'Super Fang': (left) => Math.max(1, Math.floor(left / 2)),
  Ruination: (left) => Math.max(1, Math.floor(left / 2)),
  "Nature's Madness": (left) => Math.max(1, Math.floor(left / 2)),
  Endeavor: (left, own) => Math.max(0, left - own),
};

/** The same whatever the stats, the items and the statuses */
const SET_DAMAGE = new Set([
  ...['Seismic Toss', 'Night Shade', 'Dragon Rage', 'Sonic Boom', 'Guardian of Alola'],
]);
/** Physical when the Attack of the user is above its Sp. Atk */
const BEST_STAT = new Set(['dracobarrage', 'photongeyser', 'lightthatburnsthesky']);
const TARGETS = { foes: 'allAdjacentFoes', all: 'allAdjacent' } as const;

interface Loaded {
  shot: Shot;
  type: TypeName;
  power: number;
  /** What the rules of the game add to it, in what `make` gives */
  factor: number;
  make: (boost: number) => CalcMove;
}

/** Before the fourth generation */
const SPECIAL_TYPES = new Set([
  ...['Fire', 'Water', 'Grass', 'Electric', 'Psychic', 'Ice', 'Dragon', 'Dark'],
]);
/** As the calc writes them */
function multihitOf({ traits: { hits } }: Move): number | [number, number] | undefined {
  return hits === '2-5' ? [2, 5] : typeof hits === 'number' ? hits : undefined;
}

const CATEGORIES = { physical: 'Physical', special: 'Special', status: 'Status' } as const;

function calcMove(
  move: Move,
  given: Omit<Shot, 'name' | 'move' | 'category' | 'flags'>,
  options: MoveOptions,
): Loaded {
  const { user, attacker } = given;
  const rules = rulesOf(user.game);
  // The calc makes it special when there is no weather to change its type
  const calm = !!rules.byType && move.name === 'Weather Ball' && !given.field.weather;
  const alias = calm ? { as: 'Swift' } : rules.moves[move.name];
  const hiddenPower = move.name === 'Hidden Power';
  const silvally = move.name === 'Multi-Attack' && user.game === 'radical-red';
  const type = (
    hiddenPower ? hiddenPowerType(user.ivs) : silvally ? user.species.types[0].name : move.type.name
  ) as TypeName;
  const wanted = hiddenPower
    ? `Hidden Power ${type}`
    : (alias?.as ?? rules.names[move.name] ?? move.name);
  const own = rules.gen.moves.get(toID(wanted));
  const base = own ?? rules.newer.moves.get(toID(wanted));
  const name = base?.name ?? wanted;
  const z = options.z ? zMove(move, type, user) : null;
  // The stronger of the two
  const best = BEST_STAT.has(toID(move.name)) && attacker.stats.atk > attacker.stats.spa;
  const category = best
    ? 'physical'
    : hiddenPower && rules.byType
      ? SPECIAL_TYPES.has(type)
        ? 'special'
        : 'physical'
      : move.category;
  const flags: Record<string, 0 | 1 | undefined> = z ? {} : { ...(alias?.flags ?? base?.flags) };
  for (const [flag, lists] of z ? [] : Object.entries(rules.flags ?? {})) {
    flags[flag] = listed(lists, move.name, !!flags[flag]) ? 1 : undefined;
  }
  const effects = !z && base?.secondaries;
  const secondaries = rules.sheer ? listed(rules.sheer, move.name, !!effects) : effects;
  const shot: Shot = { ...given, name: z?.name ?? name, move, category, flags };
  const factor = rules.power?.(shot) ?? 1;
  // Radical Red writes 1 when the power depends on the battle
  const written = move.power === 1 ? null : move.power;
  const usual = (rules.byType ? written : null) ?? USUAL_POWER[move.name];
  const power = z?.power ?? (usual ?? written ?? base?.basePower ?? 0) * factor;
  const make = (boost: number) => {
    // Technician looks at the power before the boosts
    const boosted = power * boost;
    const low = (move.power ?? 0) <= 60 && !z;
    const technician = attacker.hasAbility('Technician') && low !== boosted <= 60 && power > 0;
    return new CalcMove(rules.gen, z?.name ?? name, {
      ability: attacker.ability,
      item: attacker.item,
      isCrit: options.crit,
      hits: options.hits,
      overrides: {
        ...(own || z ? {} : base),
        flags,
        secondaries,
        ...(rules.crits?.has(move.name) ? { willCrit: true } : {}),
        ...(rules.byType ? { multihit: multihitOf(move) } : {}),
        type: z?.type ?? type,
        category: CATEGORIES[category],
        target: move.spread && !z ? TARGETS[move.spread] : 'normal',
        basePower: boosted * (technician ? (low ? 1.5 : 1 / 1.5) : 1),
        ...(z ? { isZ: true, multihit: undefined, drain: undefined, recoil: undefined } : {}),
      },
    });
  };
  return { shot, type: z?.type ?? type, power, factor, make };
}

// ---------- Z-Moves ----------
const GEN7 = Generations.get(7);
const CRYSTALS: Readonly<Record<string, string>> = {
  ...{ normalium: 'Normal', firium: 'Fire', waterium: 'Water', electrium: 'Electric' },
  ...{ grassium: 'Grass', icium: 'Ice', fightinium: 'Fighting', poisonium: 'Poison' },
  ...{ groundium: 'Ground', flyinium: 'Flying', psychium: 'Psychic', buginium: 'Bug' },
  ...{ rockium: 'Rock', ghostium: 'Ghost', dragonium: 'Dragon', darkinium: 'Dark' },
  ...{ steelium: 'Steel', fairium: 'Fairy' },
};
/** Those of one Pokémon: the move they need, then what it becomes */
const OWN_CRYSTALS: Readonly<Record<string, readonly [string, string]>> = {
  aloraichium: ['Thunderbolt', 'Stoked Sparksurfer'],
  decidium: ['Spirit Shackle', 'Sinister Arrow Raid'],
  incinium: ['Darkest Lariat', 'Malicious Moonsault'],
  primarium: ['Sparkling Aria', 'Oceanic Operetta'],
  tapunium: ["Nature's Madness", 'Guardian of Alola'],
  marshadium: ['Spectral Thief', 'Soul-Stealing 7-Star Strike'],
  snorlium: ['Giga Impact', 'Pulverizing Pancake'],
  pikanium: ['Volt Tackle', 'Catastropika'],
  mewnium: ['Psychic', 'Genesis Supernova'],
  mimikium: ['Play Rough', "Let's Snuggle Forever"],
  lycanium: ['Stone Edge', 'Splintered Stormshards'],
  kommonium: ['Clanging Scales', 'Clangorous Soulblaze'],
  solganium: ['Sunsteel Strike', 'Searing Sunraze Smash'],
  lunalium: ['Moongeist Beam', 'Menacing Moonraze Maelstrom'],
  ultranecrozium: ['Photon Geyser', 'Light That Burns the Sky'],
};
const Z_POWER = [
  ...[
    [55, 100],
    [65, 120],
    [75, 140],
    [85, 160],
    [95, 175],
    [100, 180],
    [110, 185],
  ],
  ...[
    [125, 190],
    [130, 195],
    [Infinity, 200],
  ],
];

/** What a move becomes with the crystal its user holds; null when it does nothing to it */
export function zMove(
  move: Move,
  type: string,
  { item, game }: Fighter,
): { name: string; type: TypeName; power: number } | null {
  const crystal = item?.name.match(/^(\w+) Z$/)?.[1].toLowerCase();
  if (!crystal || game === 'elite-redux' || move.category === 'status' || !move.power) return null;
  const own = OWN_CRYSTALS[crystal];
  if (own?.[0] === move.name) {
    const special = GEN7.moves.get(toID(own[1]));
    return special ? { name: special.name, type: special.type, power: special.basePower } : null;
  }
  if (CRYSTALS[crystal] !== type) return null;
  const official = GEN7.moves.get(toID(move.name));
  const power =
    (official?.basePower === move.power && official.zMove?.basePower) ||
    Z_POWER.find(([most]) => move.power! <= most)![1];
  return { name: `${type} Z-Move`, type: type as TypeName, power };
}

function calcField(field: FieldState, from: SideState, to: SideState): Field {
  const { weather } = field;
  const side = (s: SideState) => ({
    isReflect: s.reflect,
    isLightScreen: s.lightScreen,
    isAuroraVeil: s.auroraVeil,
    isSR: s.stealthRock,
    spikes: s.spikes,
    isTailwind: s.tailwind,
    isHelpingHand: s.helpingHand,
    isFriendGuard: s.friendGuard,
    isSeeded: s.leechSeed,
  });
  return new Field({
    gameType: field.doubles ? 'Doubles' : 'Singles',
    weather:
      weather === 'Vicious Sandstorm'
        ? 'Sand'
        : weather === 'Fog'
          ? undefined
          : (weather ?? undefined),
    terrain: (field.terrain === 'Toxic' ? null : field.terrain) ?? undefined,
    isGravity: field.gravity,
    attackerSide: side(from),
    defenderSide: side(to),
  });
}

type Rolls = number | number[] | number[][];

/** The rolls of the calc: one number, 16 of them, or 16 for each hit */
function rollsOf(damage: Rolls): number[] {
  if (typeof damage === 'number') return [damage];
  if (typeof damage[0] === 'number') return [...(damage as number[])];
  const hits = damage as number[][];
  return hits[0].map((_, i) => hits.reduce((sum, hit) => sum + hit[i], 0));
}

const scaled = (damage: Rolls, by: number): Rolls =>
  typeof damage === 'number'
    ? // At least 1, when it does something
      Math.max(damage && by ? 1 : 0, Math.floor(damage * by))
    : (damage.map((part: number | number[]) => scaled(part, by)) as number[]);

/**
 * Weak by one type and resistant by the other: the calc has its own order for them, and rounds after
 * each. Which one the game takes first, null when that changes nothing
 */
function evenedOut(rules: Rules, type: string, target: CalcPokemon) {
  const { list } = rules.typeOrder!;
  const [first, second] = [...target.types]
    .sort((a, b) => list.indexOf(a) - list.indexOf(b))
    .map((against) => effectOnType(rules.gen, type, against));
  if (first * second !== 1 || first === 1) return null;
  return first < 1 ? 'halved first' : 'doubled first';
}

/** Halved, rounded down, then doubled */
const evened = (damage: Rolls): Rolls =>
  typeof damage === 'number'
    ? Math.max(damage && 1, damage - (damage % 2))
    : (damage.map((part: number | number[]) => evened(part)) as number[]);

export interface Attack {
  results: MoveResult[];
  /** Speed in this battle */
  speed: number;
}

const FEARLESS = new Set([
  ...['Clear Body', 'White Smoke', 'Hyper Cutter', 'Full Metal Body', 'Mirror Armor'],
]);
/** Since Gen 8 */
const NEW_FEARLESS = new Set(['Inner Focus', 'Own Tempo', 'Oblivious', 'Scrappy']);

/** The abilities of a Pokémon that lower the stats of the one opposite as it enters the battle */
export function scares(mon: Fighter): readonly string[] {
  if (mon.game === 'elite-redux') return erScares(mon);
  return abilityName(mon) === 'Intimidate' ? ['Intimidate'] : [];
}

/** The stages of a Pokémon once the one opposite used them, by the rules of the calc */
export function intimidated(mon: Fighter, by: Fighter, field: FieldState): Readonly<Boosts> {
  if (mon.game === 'elite-redux') return erIntimidated(mon, by, field);
  const { boosts } = mon;
  const name = abilityName(mon);
  const modern = rulesOf(mon.game).gen.num >= 8;
  if (FEARLESS.has(name) || (modern && NEW_FEARLESS.has(name))) return boosts;
  if (mon.item?.name === 'Clear Amulet') return boosts;
  // Gen 4: Simple doubles the stages when they are used, the calc does it
  const simple = modern && name === 'Simple';
  const up = ['Contrary', 'Defiant', 'Guard Dog'].includes(name);
  const atk = up ? 1 : simple ? -2 : -1;
  const spa = name === 'Competitive' ? 2 : 0;
  const stage = (value: number) => Math.max(-6, Math.min(6, value));
  return { ...boosts, atk: stage(boosts.atk + atk), spa: stage(boosts.spa + spa) };
}

/** Not poisoned, or cured at once */
const NO_POISON = {
  types: ['Poison', 'Steel'],
  abilities: ['Immunity', 'Pastel Veil', 'Comatose'],
  items: ['Heavy-Duty Boots', 'Lum Berry', 'Pecha Berry'],
} as const;

/** The Pokémon once it stepped on the Toxic Spikes of its side, which the calc does not know */
function onToxicSpikes(mon: Fighter, field: FieldState, side: SideState): Fighter {
  if (!side.toxicSpikes || mon.status || field.terrain === 'Misty') return mon;
  const calc = calcMon(mon, null);
  const safe =
    !grounded(calc, field) ||
    calc.hasType(...NO_POISON.types) ||
    calc.hasAbility(...NO_POISON.abilities) ||
    calc.hasItem(...NO_POISON.items) ||
    (calc.hasAbility('Leaf Guard') && field.weather === 'Sun');
  return safe ? mon : { ...mon, status: side.toxicSpikes > 1 ? 'tox' : 'psn' };
}

const PIERCING = new Set(['Sunsteel Strike', 'Moongeist Beam', 'Photon Geyser']);

/** What may save the target of a move that takes all its HP */
function saviour(
  { move, target, attacker, defender, field }: Shooting,
  hits: number,
  side: SideState,
): string {
  const ability = abilityName(target);
  const safe = ability === 'Magic Guard' || target.item?.name === 'Heavy-Duty Boots';
  const hurt = !safe && (side.stealthRock || (side.spikes > 0 && grounded(defender, field)));
  const useless =
    ignoring(attacker) ||
    PIERCING.has(move.name) ||
    // Before Gen 5, Sturdy only stops moves such as Fissure
    (ability === 'Sturdy' && rulesOf(target.game).gen.num < 5) ||
    (ability === 'Ice Face' && move.category !== 'physical');
  return savedBy({
    item: ability === 'Klutz' ? '' : (target.item?.name ?? ''),
    abilities: useless ? [] : [ability],
    hits: attacker.hasAbility('Parental Bond') ? 2 : hits,
    full: !hurt && defender.originalCurHP >= defender.maxHP(),
  });
}
interface Shooting {
  move: Move;
  target: Fighter;
  attacker: CalcPokemon;
  defender: CalcPokemon;
  field: FieldState;
}

/** What each move of the attacker does to the defender. Without `details`, no odds of KO: faster */
export function attack(
  user: Fighter,
  target: Fighter,
  field: FieldState,
  from: SideState,
  to: SideState,
  options: readonly MoveOptions[] = [],
  details = true,
): Attack {
  if (user.game === 'elite-redux') {
    return erAttack(user, target, field, from, to, options, details);
  }
  user = onToxicSpikes(user, field, from);
  target = onToxicSpikes(target, field, to);
  const rules = rulesOf(user.game);
  const attacker = calcMon(user, field, 'Choice Specs');
  const defender = calcMon(target, field, 'Assault Vest');
  const setting = calcField(field, from, to);
  // The weather of the Primal forms also stops the moves of the other type
  const primal = (name: string) => attacker.hasAbility(name) || defender.hasAbility(name);
  if (field.weather === 'Rain' && primal('Primordial Sea')) setting.weather = 'Heavy Rain';
  if (field.weather === 'Sun' && primal('Desolate Land')) setting.weather = 'Harsh Sunshine';
  if (!field.weather && primal('Delta Stream')) setting.weather = 'Strong Winds';
  let speeds: readonly [number, number] | undefined;
  const given = {
    ...{ attacker, defender, user, target, field },
    speeds: () => (speeds ??= [speedOf(user, field, from), speedOf(target, field, to)]),
  };
  const results = user.moves.map((move, i): MoveResult => {
    const { shot, type, make, power, factor } = calcMove(move, given, options[i] ?? {});
    const nothing: MoveResult = {
      move,
      type,
      power: move.power ?? 0,
      damage: [0, 0],
      percent: [0, 0],
      rolls: [],
      ko: '',
    };
    if (move.category === 'status') return nothing;
    const order = rules.typeOrder ? evenedOut(rules, type, defender) : null;
    const gen: Generation = order ? rules.typeOrder!.even : (rules.chart?.(shot) ?? rules.gen);
    const here = setting.clone();
    // The only Water move the sun makes stronger
    if (move.name === 'Hydro Steam' && here.weather === 'Harsh Sunshine') here.weather = 'Sun';
    const hit = defender.clone();
    // Bone Zone: the only moves that reach a Pokémon that floats
    const bone = gen !== rules.gen && attacker.ability === ('Bone Zone' as string);
    if (bone && hit.hasAbility('Levitate')) hit.ability = undefined;
    const run = (calc: CalcMove) => calculate(gen, attacker, hit, calc, here);
    const plain = make(1);
    const fixed = !power || OWN_POWER.has(shot.name);
    const boost = fixed ? 1 : (rules.boost?.(type, shot) ?? 1);
    if (!boost) return nothing;
    let result = run(boost !== 1 ? make(boost) : plain);
    // The type can change in battle, and the calc can work out the power: boosted afterwards
    const changed = fixed || result.move.type !== type;
    if (changed && boost !== 1) result = run(plain);
    const finalType = result.move.type;
    const set = SET_DAMAGE.has(shot.name);
    const after = set
      ? 1
      : (changed ? (rules.boost?.(finalType, shot) ?? 1) : 1) *
        (fixed && !options[i]?.z ? factor : 1) *
        (rules.final?.(finalType, shot, effectOn(gen, finalType, defender)) ?? 1);
    const fix = options[i]?.z ? undefined : FIXED[move.name];
    if (fix) {
      const reached = effectOn(gen, finalType, defender) > 0;
      result.damage = reached ? fix(defender.originalCurHP, attacker.originalCurHP) : 0;
    } else if (order === 'halved first') {
      result.damage = evened(result.damage as Rolls) as number[];
    } else if (after !== 1) result.damage = scaled(result.damage as Rolls, after) as number[];
    const rolls = rollsOf(result.damage as Rolls);
    const [min, max] = [rolls[0], rolls[rolls.length - 1]];
    if (!max) return nothing;
    // The next one takes away less: only the last HP can be said to fall
    const fatal = min >= defender.originalCurHP ? 'guaranteed OHKO' : '';
    const full = result.defender.maxHP();
    const share = (hp: number) => Math.floor((hp * 1000) / full) / 10;
    return {
      ...nothing,
      type: finalType,
      damage: [min, max],
      percent: [share(min), share(max)],
      rolls,
      ko: !details ? '' : fix ? fatal : result.kochance(false).text,
      saved:
        max >= defender.originalCurHP
          ? saviour({ move, target, attacker, defender, field }, result.move.hits, to)
          : '',
    };
  });
  return { results, speed: speedOf(user, field, from) };
}

/** Speed in battle: nature, stage, item, ability, weather, paralysis and Tailwind counted */
export function speedOf(mon: Fighter, field: FieldState, side: SideState): number {
  if (mon.game === 'elite-redux') return erSpeed(mon, field, side);
  const { gen } = rulesOf(mon.game);
  const user = calcMon(mon, field);
  return calculate(gen, user, user, new CalcMove(gen, 'Tackle'), calcField(field, side, side))
    .attacker.stats.spe;
}

/** The stats of the summary screen */
export function statsOf(mon: Fighter): Stats {
  return mon.game === 'elite-redux' ? erStats(mon) : calcMon(mon, null).rawStats;
}

/** Its HP: all of them, and those left in the battle */
export function hpOf(mon: Fighter): { max: number; left: number } {
  if (mon.game === 'elite-redux') return erHp(mon);
  const calc = calcMon(mon, null);
  return { max: calc.maxHP(), left: calc.originalCurHP };
}

/**
 * The hits to reckon with: the fewest for the player, the most for the opponent; undefined when
 * they are not up to the dice
 */
export function surestHits(move: Move, mon: Fighter, most = false): number | undefined {
  const hits = hitChoices(move, mon);
  if (!hits.length || abilityName(mon) === 'Skill Link') return undefined;
  if (most) return hits.at(-1);
  // Elite Redux already counts the dice
  const dice = mon.game !== 'elite-redux' && mon.item?.name === 'Loaded Dice' && hits.includes(5);
  return dice ? 4 : hits[0];
}

/** How many times a move can hit, when it is up to the dice */
export function hitChoices(move: Move, mon: Fighter): readonly number[] {
  if (mon.game === 'elite-redux') return erHitChoices(move, mon);
  const { game } = mon;
  const rules = rulesOf(game);
  const id = toID(rules.moves[move.name]?.as ?? move.name);
  const multihit = rules.byType
    ? multihitOf(move)
    : (rules.gen.moves.get(id) ?? rules.newer.moves.get(id))?.multihit;
  if (!Array.isArray(multihit)) return [];
  return Array.from({ length: multihit[1] - multihit[0] + 1 }, (_, i) => multihit[0] + i);
}
