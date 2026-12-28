import { Generations, type Pokemon as CalcPokemon, toID } from '@smogon/calc';
import type { Generation, TypeName } from '@smogon/calc/dist/data/interface';
import type { Move } from '../services/pokemon.models';
import type { GameId } from '../services/save-file-parser';
import { hiddenPowerStrength } from './hidden-power';
import type { ArenaId, FieldState, Fighter, TerrainId, WeatherId } from './damage-calc';
import { SHORTENED_SPECIES } from './shortened-species';

// What each hack changes to the rules of the official games, on top of @smogon/calc. Elite Redux has
// its own engine: see elite-redux-calc.ts. Radical Red: cedricharb/RRCalc (MIT) and the texts of the
// game. Unbound: the calc of SkiDY, and the source of the Complete Fire Red Upgrade it is made with.
// Renegade Platinum: the engine of Platinum, and the type chart read in the ROM. Emerald Kaizo: the
// engine of Emerald, whose code it leaves as it is. Emerald Imperium: the engine of today, with the
// abilities it shares with Radical Red. Emerald Seaglass and SoulGold: the engine of today, read in
// their code.

/** One move of a Pokémon on another, as the rules see it */
export interface Shot {
  /** Its name for the calc */
  name: string;
  move: Move;
  category: Move['category'];
  flags: Readonly<Partial<Record<string, unknown>>>;
  /** With the names of the calc */
  attacker: CalcPokemon;
  defender: CalcPokemon;
  user: Fighter;
  target: Fighter;
  field: FieldState;
  /** Speed in this battle */
  speeds: () => readonly [number, number];
}

/** A move under another name for the calc, with what differs from that one */
export interface MoveAlias {
  as?: string;
  flags?: Record<string, 1>;
}

export interface Rules {
  gen: Generation;
  /** Where the moves and Pokémon missing from it are */
  newer: Generation;
  weathers: readonly WeatherId[];
  terrains: readonly TerrainId[];
  /** Rules of some Gyms */
  arenas: readonly ArenaId[];
  /** Names of the game → names of the calc */
  names: Readonly<Record<string, string>>;
  moves: Readonly<Record<string, MoveAlias>>;
  /** Moves the ROM puts in a category, then those it leaves out, where the calc does otherwise */
  flags?: Readonly<Record<string, readonly [added: string, removed: string]>>;
  /** Moves with an added effect that Sheer Force removes: the same */
  sheer?: readonly [added: string, removed: string];
  /** Moves that always land a critical hit, on top of those of the calc */
  crits?: ReadonlySet<string>;
  /** The order in which the types of the target count: the damage is rounded after each */
  typeOrder?: { list: readonly string[]; even: Generation };
  /** Abilities the battle switches on, by their name in the calc; those that start on */
  triggered: ReadonlySet<string>;
  startsOn: ReadonlySet<string>;
  /** The frozen are frostbitten: they can move, their special moves are weaker */
  frostbite?: boolean;
  /** The old Soul Dew: 50% more Sp. Atk and Sp. Def, that the calc does not have in its generation */
  oldSoulDew?: boolean;
  /** What the rules add to the power of a move, whatever its type */
  power?: (shot: Shot) => number;
  /** The same, for what looks at the type the move has in the battle */
  boost?: (type: string, shot: Shot) => number;
  /** On the damage, given how effective the move is */
  final?: (type: string, shot: Shot, effect: number) => number;
  /**
   * Generation 3: the type of a move makes it physical or special, and its power and hits are those
   * of the ROM whatever its name
   */
  byType?: boolean;
  /** Each Badge of the player raises one or two stats by 10% */
  badgeBoosts?: boolean;
  /** On the Speed, but for what the calc already counts */
  speed?: (mon: Fighter, calc: CalcPokemon, field: FieldState) => number;
  /** The Speed itself, instead of that of the Pokémon */
  rawSpeed?: (mon: Fighter, calc: CalcPokemon, field: FieldState) => number | null;
  /** A move for which some types do not resist as usual */
  chart?: (shot: Shot) => Generation;
}

/** Whether a move is in a category, once the game has had its say */
export const listed = (
  [added, removed]: readonly [string, string],
  name: string,
  before: boolean,
): boolean => (before ? !removed.split(', ').includes(name) : added.split(', ').includes(name));

type Effect = (value: number, against: string, type: string) => number;

/** The same generation with another type chart */
function withChart(gen: Generation, chart: Generation, change?: Effect): Generation {
  const known = new Map<string, ReturnType<Generation['types']['get']>>();
  const get = (id: Parameters<Generation['types']['get']>[0]) => {
    if (!known.has(id)) {
      const type = chart.types.get(id);
      const effectiveness = Object.fromEntries(
        Object.entries(type?.effectiveness ?? {}).map(([against, value]) => [
          against,
          change ? change(value, against, type!.name) : value,
        ]),
      );
      known.set(id, type && ({ ...type, effectiveness } as typeof type));
    }
    return known.get(id);
  };
  const types = { get, [Symbol.iterator]: () => chart.types[Symbol.iterator]() };
  return Object.create(gen, { types: { value: types } }) as Generation;
}

/** How effective a type is on a Pokémon */
export function effectOn(gen: Generation, type: string, target: CalcPokemon): number {
  return target.types.reduce((total, against) => total * effectOnType(gen, type, against), 1);
}

export function effectOnType(gen: Generation, type: string, against: string): number {
  const { effectiveness } = gen.types.get(toID(type)) ?? { effectiveness: {} };
  return (effectiveness as Record<string, number>)[against] ?? 1;
}

const GEN3 = Generations.get(3);
const GEN4 = Generations.get(4);
const GEN8 = Generations.get(8);
const GEN9 = Generations.get(9);

const ATE = ['Aerilate', 'Pixilate', 'Refrigerate', 'Galvanize'] as const;
const BLASTS = new Set(['Explosion', 'Self-Destruct']);
const TERRAIN_TYPES: Readonly<Record<string, string>> = {
  Electric: 'Electric',
  Grassy: 'Grass',
  Psychic: 'Psychic',
};
/** ×1.5, where the calc gives ×1.3 */
const OLD_BOOST = 6144 / 5325;

export function grounded(mon: CalcPokemon, field: FieldState): boolean {
  if (field.gravity || mon.hasItem('Iron Ball')) return true;
  return !mon.hasType('Flying') && !mon.hasAbility('Levitate') && !mon.hasItem('Air Balloon');
}

const oldGems = (type: string, { attacker }: Shot) =>
  attacker.hasItem(`${type} Gem`) ? OLD_BOOST : 1;
const blasts = ({ name }: Shot) => (BLASTS.has(name) ? 2 : 1);
/** A burn for the special moves */
const frostbite = ({ attacker, category, name }: Shot) =>
  attacker.hasStatus('frz') && category === 'special' && name !== 'Facade' ? 0.5 : 1;
/** The abilities of the target do not count */
export const ignoring = (mon: CalcPokemon) =>
  mon.hasAbility('Mold Breaker', 'Teravolt', 'Turboblaze');

const TRIGGERED = [
  ...['Flash Fire', 'Intimidate', 'Plus', 'Minus', 'Slow Start', 'Unburden', 'Stakeout'],
];
const TERRAINS = ['Electric', 'Grassy', 'Misty', 'Psychic'] as const;

const MEMORIES = { 'Elec. Memory': 'Electric Memory', 'Fight Memory': 'Fighting Memory' };

// ---------- Run & Bun: Gen 8, but for old terrains and Gems, paralysis and Explosion ----------
const RUN_AND_BUN: Rules = {
  gen: GEN8,
  newer: GEN9,
  weathers: ['Sun', 'Rain', 'Sand', 'Hail'],
  terrains: TERRAINS,
  arenas: [],
  names: {
    ...MEMORIES,
    ...SHORTENED_SPECIES,
    'Weakness Pol.': 'Weakness Policy',
    'Ter. Extender': 'Terrain Extender',
    ProtectivePad: 'Protective Pads',
    'H. Duty Boots': 'Heavy-Duty Boots',
    'Blunder Pol.': 'Blunder Policy',
    'Util Umbrella': 'Utility Umbrella',
  },
  moves: {},
  triggered: new Set(TRIGGERED),
  startsOn: new Set(),
  oldSoulDew: true,
  power: blasts,
  boost: (type, shot) => {
    const { field, attacker } = shot;
    const terrain = field.terrain && grounded(attacker, field) ? TERRAIN_TYPES[field.terrain] : '';
    return oldGems(type, shot) * (terrain === type ? OLD_BOOST : 1);
  },
  speed: (mon, calc) => (mon.status === 'par' && !calc.hasAbility('Quick Feet') ? 0.5 : 1),
};

// ---------- Radical Red: Gen 9 ----------
const KICKS = new Set(
  (
    'aquastep blazekick doublekick highhorsepower highjumpkick jumpkick lowkick lowsweep megakick ' +
    'pyroball rollingkick stomp triplearrows tripleaxel triplekick tropkick'
  ).split(' '),
);
/** Reckless makes them stronger too */
const RECKLESS = new Set(['Explosion', 'Self-Destruct', 'Misty Explosion', 'Chloroblast']);
const BONES = new Set(['Bone Club', 'Bone Rush', 'Bonemerang', 'Shadow Bone']);
/** Their power doubles on any status, not only on the one of the official games */
const ANY_STATUS = new Set(['Barb Barrage', 'Bitter Malice']);

const CORROSION = withChart(GEN9, GEN9, (value, against, type) =>
  type === 'Poison' && against === 'Steel' ? 1 : value,
);
const BONE_ZONE = withChart(GEN9, GEN9, (value) => value || 1);
const DRACO_BARRAGE = withChart(GEN9, GEN9, (value) => value || 1);

const RADICAL_RED: Rules = {
  frostbite: true,
  gen: GEN9,
  newer: GEN8,
  weathers: ['Sun', 'Rain', 'Sand', 'Snow'],
  terrains: TERRAINS,
  arenas: [],
  names: {
    ...MEMORIES,
    'Leek Stick': 'Leek',
    'Neutralize Gas': 'Neutralizing Gas',
    Electromrphosis: 'Electromorphosis',
    'Valiant Shield': 'Dauntless Shield',
    'Charzardite X': 'Charizardite X',
    'Charzardite Y': 'Charizardite Y',
    Blastoisnite: 'Blastoisinite',
    Kangaskanite: 'Kangaskhanite',
    Aerodactlite: 'Aerodactylite',
    Houndoomnite: 'Houndoominite',
  },
  moves: {
    'Soul Robbery': { as: 'Spectral Thief', flags: {} },
    'Dark Hole': { as: 'Shadow Ball', flags: {} },
    'Leech Fang': { as: 'Leech Life', flags: { contact: 1, bite: 1, heal: 1 } },
    'Drain Kiss': { as: 'Draining Kiss' },
    'Disarm Cry': { as: 'Disarming Voice' },
    'Metal Bash': { as: 'Tackle' },
    'Aqua Fang': { as: 'Tackle', flags: { contact: 1, bite: 1 } },
    'Prism Laser': { as: 'Hyper Beam' },
    'Zippy Zap': { as: 'Extreme Speed' },
    'Sappy Seed': { as: 'Swift', flags: { contact: 1 } },
    'Freezy Frost': { as: 'Swift', flags: {} },
    'Sparkly Swirl': { as: 'Swift', flags: {} },
    'Bouncy Bubble': { as: 'Giga Drain' },
    'Sonic Slash': { as: 'Aerial Ace', flags: { slicing: 1, wind: 1 } },
    'Draco Barrage': { as: 'Take Down', flags: {} },
    'Inferno Parade': { as: 'Infernal Parade' },
    'Soupercell Slam': { as: 'Supercell Slam' },
    // The hits of Triple Axel are the 20, 40 and 60 of this one
    'Triple Kick': { as: 'Triple Axel' },
    // Special here whatever the stats; it ignores the abilities all the same
    'Shell Side Arm': { as: 'Moongeist Beam' },
  },
  // As the tables of the ROM have them
  flags: {
    slicing: ['False Swipe, Shadow Claw', ''],
    pulse: ['Octazooka, Flash Cannon, Snipe Shot, Armor Cannon', ''],
    bullet: ['Spike Cannon, Flash Cannon, Snipe Shot', ''],
    bite: ['', 'Leech Fang'],
    wind: ['', 'Aeroblast'],
    contact: [
      'Soul Robbery, Sonic Slash, Triple Arrows, Barb Barrage, Gigaton Hammer, Bleakwind Storm, ' +
        'Wildbolt Storm, Sandsear Storm, Springtide Storm',
      'Lash Out, Sappy Seed, Double Shock, Comeuppance, Psyblade',
    ],
  },
  sheer: [
    'Blast Burn, Hydro Cannon, Frenzy Plant, Frost Breath, Head Charge, Scale Shot',
    'Dark Hole, Rapid Spin, Aura Wheel, Stone Axe, Inferno Parade, Dire Claw, Mountain Gale, ' +
      'Psyshield Bash, Mystical Power, Torch Song, Aqua Step, Trailblaze, Pounce, Axe Kick, ' +
      'Lumina Crash, Salt Cure, Mortal Spin, Chilling Water, Upper Hand',
  ],
  crits: new Set(['Zippy Zap']),
  triggered: new Set([
    ...TRIGGERED,
    ...['Illusion', 'Bull Rush', 'Quill Rush', 'Electromorphosis'],
    ...['Intrepid Sword', 'Dauntless Shield'],
  ]),
  startsOn: new Set(['Illusion', 'Intrepid Sword', 'Dauntless Shield']),
  power: (shot) => {
    const { attacker, defender, name, move, flags, category, field } = shot;
    const { ability } = attacker;
    const is = (...names: string[]) => names.includes(ability ?? '');
    const on = !!attacker.abilityOn;
    const special = category === 'special';
    let power = blasts(shot);
    if (name === 'Misty Explosion') power *= 2;
    if (move.name === 'Sonic Slash') {
      const [own, other] = shot.speeds();
      const ratio = Math.floor(own / other);
      power *= (ratio >= 3 ? 140 : ratio >= 2 ? 120 : 80) / 80;
    }
    const poisoned = name === 'Barb Barrage' && defender.hasStatus('psn', 'tox');
    const ill = !!defender.status || defender.hasAbility('Comatose');
    if (ANY_STATUS.has(name) && ill && !poisoned) power *= 2;
    if (name === 'Facade' && attacker.hasStatus('frz')) power *= 2;
    if (is('Iron Fist') && flags['punch']) power *= 1.3 / 1.2;
    if (is('Striker') && KICKS.has(toID(move.name))) power *= 1.3;
    if (is('Illusion') && on) power *= 1.3;
    if (is('Liquid Voice') && flags['sound']) power *= 1.2;
    if (is('Reckless') && RECKLESS.has(name)) power *= 1.2;
    if (is('Reckless') && name === 'Axe Kick') power /= 1.2;
    if (is('Feline Prowess') && special) power *= 2;
    if (is('Sage Power') && special) power *= 1.5;
    if (is('Bull Rush', 'Quill Rush') && on && !special) power *= 1.2;
    const left = attacker.originalCurHP / attacker.maxHP();
    if (is('Defeatist') && left <= 1 / 2 && left > 1 / 3) power *= 2;
    // No bonus in Sp. Def from the sun
    const sunny = field.weather === 'Sun' && defender.hasAbility('Flower Gift');
    if (sunny && defender.named('Cherrim') && special) power *= 1.5;
    return power;
  },
  boost: (type, shot) => {
    const { attacker, defender, user } = shot;
    const holds = (species: string, item: string, of: string) =>
      attacker.named(species as 'Electivire') && user.item?.name === item && type === of;
    let boost = oldGems(type, shot);
    if (holds('Electivire', 'Electirizer', 'Fighting')) boost *= 1.5;
    if (holds('Sunflora', 'Burnt Seed', 'Fire')) boost *= 1.5;
    // "By 50%", as the game says it: 30% in Gen 9
    if (type === 'Electric' && attacker.hasAbility('Transistor')) boost *= 6144 / 5325;
    if (!ignoring(attacker)) {
      if (type === 'Water' && defender.hasAbility('Water Compaction')) boost *= 0.5;
      if (type === 'Rock' && defender.hasAbility('Mountaineer')) boost = 0;
    }
    return boost;
  },
  final: (_type, shot, effect) => {
    const { attacker, defender, name, flags } = shot;
    const ability = (mon: CalcPokemon, wanted: string) => mon.ability === wanted;
    let final = frostbite(shot);
    if (ability(defender, 'Primal Armor') && effect > 1) final *= 0.5;
    if (ability(attacker, 'Fatal Precision') && effect > 1) final *= 1.2;
    if (ability(attacker, 'Bone Zone') && BONES.has(name) && effect < 1) final *= 2;
    // The second punch, half as strong: not for the moves that already hit more than once
    const punch = flags['punch'] && !GEN9.moves.get(toID(name))?.multihit;
    if (ability(attacker, 'ORAORAORAORA!') && punch) final *= 1.5;
    return final;
  },
  speed: (mon, calc, field) => {
    let speed = 1;
    if (calc.hasAbility('Quick Feet') && mon.status) speed *= 2 / 1.5;
    if (['Bull Rush', 'Quill Rush'].includes(calc.ability ?? '') && mon.abilityOn) speed *= 1.5;
    if (calc.named('Cherrim') && calc.hasAbility('Flower Gift') && field.weather === 'Sun') {
      speed *= 1.5;
    }
    if (calc.named('Farfetch’d', 'Farfetch’d-Galar') && calc.hasItem('Leek')) speed *= 1.5;
    if (calc.named('Porygon-Z') && calc.hasItem('Up-Grade')) speed *= 1.5;
    return speed;
  },
  chart: ({ attacker, move, name }) => {
    if (attacker.hasAbility('Corrosion')) return CORROSION;
    if (attacker.ability === ('Bone Zone' as string) && BONES.has(name)) return BONE_ZONE;
    return move.name === 'Draco Barrage' ? DRACO_BARRAGE : GEN9;
  },
};

// ---------- Unbound: Gen 8, but for the rules it keeps from Gen 6 ----------
const INVERSE = withChart(GEN8, GEN8, (value) => (value === 0 ? 2 : 1 / value));

/** The abilities that change the type of the moves leave them as they are */
const OWN_TYPE = new Set(
  (
    'Struggle|Hidden Power|Weather Ball|Judgment|Natural Gift|Techno Blast|Multi-Attack|' +
    'Revelation Dance|Aura Wheel|Terrain Pulse'
  ).split('|'),
);

const UNBOUND: Rules = {
  frostbite: true,
  gen: GEN8,
  newer: GEN9,
  weathers: ['Sun', 'Rain', 'Sand', 'Hail', 'Heavy Rain', 'Strong Winds', 'Vicious Sandstorm'],
  terrains: TERRAINS,
  arenas: ['Inverse Battle', 'Weight Speed', 'Shadowy Veil'],
  names: { ...MEMORIES, 'Valiant Shield': 'Dauntless Shield' },
  moves: {
    'Leech Fang': { as: 'Leech Life', flags: { contact: 1, bite: 1, heal: 1 } },
    Steelyhit: { as: 'Tackle' },
    InfernalRage: { as: 'Shadow Ball', flags: {} },
  },
  // As the tables of the ROM have them
  flags: {
    punch: ['', 'Headlong Rush'],
    sound: ['', 'Eeriespell'],
    contact: ['Raging Fury, Triple Arrows', ''],
  },
  sheer: ['', 'Rapid Spin, Aura Wheel, Breaking Swipe, Eeriespell, Esper Wing'],
  triggered: new Set(TRIGGERED),
  startsOn: new Set(),
  power: ({ attacker, defender, move, category, field }) => {
    let power = 1;
    const changed =
      attacker.hasAbility('Normalize') ||
      (attacker.hasAbility(...ATE) && move.type.name === 'Normal');
    if (changed && !OWN_TYPE.has(move.name)) power *= 1.3 / 1.2;
    if (move.name === 'InfernalRage' && defender.hasStatus('brn')) power *= 2;
    if (move.name === 'Bitter Malice' && defender.hasStatus('frz')) power *= 2;
    const vicious = field.weather === 'Vicious Sandstorm' && category === 'special';
    // The calc already does it for the Rock type, in any sandstorm
    if (vicious && defender.hasType('Ground') && !defender.hasType('Rock')) power /= 1.5;
    return power;
  },
  boost: oldGems,
  final: (_type, shot) => {
    const { defender, field, flags } = shot;
    let final = frostbite(shot);
    if (field.arena === 'Shadowy Veil' && defender.hasType('Ghost')) final *= 0.5;
    if (defender.ability === ('Portal Power' as string) && !flags['contact']) final *= 0.75;
    return final;
  },
  speed: RUN_AND_BUN.speed,
  rawSpeed: (_mon, calc, field) => (field.arena === 'Weight Speed' ? calc.weightkg : null),
  chart: ({ field }) => (field.arena === 'Inverse Battle' ? INVERSE : GEN8),
};

// ---------- Renegade Platinum: Gen 4, with the type chart of today ----------
const RENEGADE_PLATINUM: Rules = {
  gen: withChart(GEN4, GEN9),
  newer: GEN9,
  weathers: ['Sun', 'Rain', 'Sand', 'Hail'],
  terrains: [],
  arenas: [],
  names: { 'Vice Grip': 'Vise Grip' },
  // Its power is worked out below: the calc forgets to add 1 to it, as this generation does
  moves: { 'Gyro Ball': { as: 'Iron Head' } },
  typeOrder: {
    list: (
      'Normal Fighting Flying Poison Ground Rock Bug Ghost Steel Fairy Fire Water Grass Electric ' +
      'Psychic Ice Dragon Dark'
    ).split(' '),
    // For the moves that both types even out
    even: withChart(GEN4, GEN9, () => 1),
  },
  power: ({ attacker, defender, move, speeds }) => {
    if (move.name === 'Smelling Salts' && defender.hasStatus('par')) return 2;
    if (move.name === 'Gyro Ball') {
      const [own, other] = speeds();
      return Math.min(150, 1 + Math.floor((25 * other) / own)) / 80;
    }
    // The calc only knows its Origin Forme
    const orb = attacker.hasItem('Griseous Orb') && attacker.name === 'Giratina';
    return orb && ['Ghost', 'Dragon'].includes(move.type.name) ? 1.2 : 1;
  },
  triggered: new Set(TRIGGERED),
  startsOn: new Set(),
};

// ---------- Emerald Kaizo: Gen 3 ----------
const EMERALD_KAIZO: Rules = {
  gen: GEN3,
  newer: GEN9,
  weathers: ['Sun', 'Rain', 'Sand', 'Hail'],
  terrains: [],
  arenas: [],
  names: { 'Vice Grip': 'Vise Grip' },
  // Moves that no longer do what their name says
  moves: {
    'Weather Ball Water': { as: 'Swift' },
    'Weather Ball Fire': { as: 'Swift' },
    'Water Spout': { as: 'Surf' },
    'Spit Up': { as: 'Swift' },
    Psywave: { as: 'Night Shade' },
  },
  byType: true,
  badgeBoosts: true,
  power: ({ defender, move, user }) => {
    if (move.name === 'Smelling Salts' && defender.hasStatus('par')) return 2;
    return move.name === 'Hidden Power' ? hiddenPowerStrength(user.ivs) / 70 : 1;
  },
  triggered: new Set(['Flash Fire', 'Intimidate', 'Plus', 'Minus']),
  startsOn: new Set(),
};

// ---------- Emerald Imperium: Gen 9 ----------
const EMERALD_IMPERIUM: Rules = {
  frostbite: true,
  gen: GEN9,
  newer: GEN8,
  weathers: ['Sun', 'Rain', 'Sand', 'Snow'],
  terrains: TERRAINS,
  arenas: [],
  names: { 'Steel Feather': 'Metal Coat' },
  moves: {
    'Zippy Zap': { as: 'Extreme Speed' },
    'Splishy Splash': { as: 'Surf' },
    'Floaty Fall': { as: 'Tackle' },
    'Bouncy Bubble': { as: 'Giga Drain' },
    'Buzzy Buzz': { as: 'Swift' },
    'Sizzly Slide': { as: 'Tackle' },
    'Glitzy Glow': { as: 'Swift' },
    'Baddy Bad': { as: 'Swift' },
    'Sappy Seed': { as: 'Tackle' },
    'Freezy Frost': { as: 'Swift' },
    'Sparkly Swirl': { as: 'Swift' },
    'Aqua Fang': { as: 'Tackle', flags: { contact: 1, bite: 1 } },
    'Dark Hole': { as: 'Shadow Ball', flags: {} },
    'Draco Barrage': { as: 'Take Down', flags: {} },
    // Its hits are the 20, 40 and 60 of this one
    'Triple Kick': { as: 'Triple Axel' },
  },
  // As the table of the ROM has them
  flags: {
    slicing: ['False Swipe, Shadow Claw', ''],
    pulse: ['Armor Cannon', ''],
    bullet: ['Spike Cannon, Flash Cannon, Snipe Shot', ''],
    wind: ['Razor Wind, Silver Wind, Ominous Wind', ''],
  },
  crits: new Set(['Zippy Zap']),
  triggered: RADICAL_RED.triggered,
  startsOn: RADICAL_RED.startsOn,
  power: ({ attacker, name, move, flags, category }) => {
    const { ability } = attacker;
    const is = (...names: string[]) => names.includes(ability ?? '');
    const on = !!attacker.abilityOn;
    const kick = KICKS.has(toID(move.name));
    let power = 1;
    if (name === 'Facade' && attacker.hasStatus('frz')) power *= 2;
    if (is('Iron Fist') && flags['punch']) power *= 1.3 / 1.2;
    if (is('Striker') && kick) power *= 1.3;
    if (attacker.hasItem('Kicking Shoes') && kick) power *= 1.1;
    if (is('Illusion') && on) power *= 1.3;
    if (is('Liquid Voice') && flags['sound']) power *= 1.2;
    if (is('Feline Prowess') && category === 'special') power *= 2;
    if (is('Sage Power') && category === 'special') power *= 1.5;
    if (is('Bull Rush', 'Quill Rush') && on) power *= 1.2;
    // From a third of the HP, not from half of them
    const left = attacker.originalCurHP / attacker.maxHP();
    if (is('Defeatist') && left <= 1 / 2 && left > 1 / 3) power *= 2;
    return power;
  },
  // shortcut: Emperor's Presence also helps an ally, whose ability the calc does not know
  boost: (type, { attacker, defender }) => {
    const { ability } = attacker;
    let boost = 1;
    if (type === 'Electric' && ability === 'Transistor') boost *= OLD_BOOST;
    const emperor = ability === ("Emperor's Presence" as string);
    if (emperor && ['Water', 'Steel'].includes(type)) boost *= 1.3;
    if (!ignoring(attacker)) {
      const target = defender.ability as string | undefined;
      if (type === 'Water' && target === 'Water Compaction') boost *= 0.5;
      if (type === 'Rock' && target === 'Mountaineer') boost = 0;
      if (type === 'Ice' && target === 'Ice Eater') boost = 0;
    }
    return boost;
  },
  final: RADICAL_RED.final,
  speed: (mon, calc) =>
    ['Bull Rush', 'Quill Rush'].includes(calc.ability ?? '') && mon.abilityOn ? 1.5 : 1,
  chart: RADICAL_RED.chart,
};

// ---------- Emerald Seaglass: Gen 9 ----------
/** As the table of the ROM has them */
const SEAGLASS_KICKS = new Set(
  (
    'Double Kick|Mega Kick|Jump Kick|Rolling Kick|Low Kick|High Jump Kick|Triple Kick|Blaze Kick|' +
    'Trop Kick|Triple Axel|Thunderous Kick|Axe Kick'
  ).split('|'),
);
const EMERALD_SEAGLASS: Rules = {
  gen: GEN9,
  newer: GEN8,
  weathers: ['Sun', 'Rain', 'Sand', 'Snow'],
  terrains: TERRAINS,
  arenas: [],
  names: {
    'Water Power': 'Water Bubble',
    'Last Survivor': 'Supreme Overlord',
    'Nasty Surprise': 'Poison Puppeteer',
  },
  moves: {},
  flags: { pulse: ['Bullet Seed', ''], wind: ['Razor Wind, Silver Wind, Ominous Wind', ''] },
  power: ({ attacker, move }) =>
    attacker.ability === ('Athletic' as string) && SEAGLASS_KICKS.has(move.name) ? 1.2 : 1,
  triggered: new Set(TRIGGERED),
  startsOn: new Set(),
};

// ---------- SoulGold: Gen 9 ----------
/** Valkyrie: what Steel resists, but not what it is weak to */
const valkyrie = (first: string) =>
  withChart(GEN9, GEN9, (value, type, attack) => {
    return type === first ? value * Math.min(1, effectOnType(GEN9, attack, 'Steel')) : value;
  });
const valkyries = new Map<string, Generation>();

const SOUL_GOLD: Rules = {
  frostbite: true,
  gen: GEN9,
  newer: GEN8,
  weathers: ['Sun', 'Rain', 'Sand', 'Snow'],
  terrains: TERRAINS,
  arenas: [],
  // shortcut: only the new abilities that Pokémon have, the 200 others are given to none
  names: {
    'Mind Float': 'Levitate',
    'Allseeing Idol': 'Levitate',
    Voidtouch: 'Infiltrator',
  },
  moves: { 'Shadow Blast': { as: 'Shadow Ball', flags: {} } },
  // As the table of the ROM has them
  flags: {
    punch: ['Double Shock', ''],
    sound: ['Drum Beating', ''],
    pulse: ['', 'Order Up'],
    slicing: [
      'Scratch, Fury Swipes, Metal Claw, Crush Claw, Dragon Claw, Shadow Claw, Water Shuriken, ' +
        'Precipice Blades, Dire Claw',
      '',
    ],
    wind: ['Razor Wind, Silver Wind, Ominous Wind', ''],
  },
  power: ({ attacker, move, name }) => {
    if (name === 'Facade' && attacker.hasStatus('frz')) return 2;
    if (attacker.ability === ('Last Stand' as string)) return 1.3;
    return attacker.ability === ('Burrower' as string) && move.name === 'Dig' ? 1.5 : 1;
  },
  triggered: new Set(TRIGGERED),
  startsOn: new Set(),
  chart: ({ attacker, defender }) => {
    if (defender.ability !== ('Valkyrie' as string) || ignoring(attacker)) return GEN9;
    const first = defender.types[0];
    if (!valkyries.has(first)) valkyries.set(first, valkyrie(first));
    return valkyries.get(first)!;
  },
};

const RULES: Readonly<Record<Exclude<GameId, 'elite-redux'>, Rules>> = {
  'run-and-bun': RUN_AND_BUN,
  'radical-red': RADICAL_RED,
  unbound: UNBOUND,
  'renegade-platinum': RENEGADE_PLATINUM,
  'emerald-kaizo': EMERALD_KAIZO,
  'emerald-imperium': EMERALD_IMPERIUM,
  'emerald-seaglass': EMERALD_SEAGLASS,
  'soul-gold': SOUL_GOLD,
};

/** Elite Redux borrows the names and the moves of Radical Red's generation, not its rules */
export const rulesOf = (game: GameId): Rules =>
  game === 'elite-redux' ? ELITE_REDUX : RULES[game];

const ELITE_REDUX: Rules = {
  ...RADICAL_RED,
  // It has its own engine, and its own tables
  flags: undefined,
  sheer: undefined,
  crits: undefined,
  weathers: ['Sun', 'Rain', 'Sand', 'Hail', 'Fog'],
  terrains: ['Electric', 'Grassy', 'Misty', 'Psychic', 'Toxic'],
};
