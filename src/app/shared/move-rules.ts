import type { MoveHits } from './move-hits';
import type { MoveCategory } from '../services/pokemon.models';

export type AttackStat = 'atk' | 'def' | 'spa' | 'spd' | 'spe';

/** Categories of moves that abilities look at */
export type MoveFlag = string;

/**
 * What an ability or a held item does to some moves of a Pokémon. The first fields say which moves, the last ones
 * what happens to them.
 */
export interface MoveRule {
  /** One of these categories */
  flags?: readonly MoveFlag[];
  /** One of these types */
  types?: readonly string[];
  /** One of the categories OR one of the types is enough */
  any?: boolean;
  category?: MoveCategory;
  /** Power up to this */
  maxPower?: number;
  /** Moves that go first only */
  priority?: boolean;
  /** Moves whose type an ability changed */
  converted?: boolean;
  /** Moves of one of its own types */
  own?: boolean;
  /** This move only */
  move?: string;
  /** These Pokémon only, with their other forms ("Marowak" is also "Marowak Alolan") */
  species?: readonly string[];
  /** …or without them */
  exactSpecies?: boolean;
  /** Elite Redux: Pokémon with this many heads */
  heads?: number;

  /** Not always: "at full HP" */
  when?: string;
  /** Damage multiplier */
  x?: number;
  /** Gets the same-type bonus */
  stab?: boolean;
  /** New type */
  becomes?: string;
  /** Categories the moves also count as */
  adds?: readonly MoveFlag[];
  /** Hits again: power of all the hits together (1.25: a 2nd hit at 25%) */
  extraHits?: number;
  /** Hits of the moves that hit 2 to 5 times */
  strikes?: MoveHits;
  /** Hits only once, at this power */
  single?: number;
  /** STAB ×2 instead of ×1.5 */
  fullStab?: boolean;
  /** Attacks with this stat instead ("bulk": Defense, or Sp. Def for a special move) */
  uses?: AttackStat | 'bulk';
  /** Attacks with 20% of this stat on top */
  plus?: AttackStat | 'bulk';
  /** Any other effect, in words */
  text?: string;
}

/** A move as the rules see it */
export interface RuledMove {
  /** Species of the user */
  user: string;
  heads: number;
  name: string;
  type: string;
  category: MoveCategory;
  power: number | null;
  priority: number;
  flags: ReadonlySet<MoveFlag>;
  converted: boolean;
  own: boolean;
}

export function ruleApplies(rule: MoveRule, move: RuledMove): boolean {
  const flagged = !rule.flags || rule.flags.some((f) => move.flags.has(f));
  const typed = !rule.types || rule.types.includes(move.type);
  return (
    (rule.any ? (!!rule.flags && flagged) || (!!rule.types && typed) : flagged && typed) &&
    (!rule.category || rule.category === move.category) &&
    // 1: no power of its own (Radical Red)
    (!rule.maxPower || (!!move.power && move.power > 1 && move.power <= rule.maxPower)) &&
    (!rule.priority || move.priority > 0) &&
    (!rule.converted || move.converted) &&
    (!rule.own || move.own) &&
    (!rule.move || rule.move === move.name) &&
    (!rule.heads || rule.heads === move.heads) &&
    (!rule.species ||
      rule.species.some(
        (s) => move.user === s || (!rule.exactSpecies && move.user.startsWith(`${s} `)),
      ))
  );
}

const powersUp = (type: string, x: number, when?: string): MoveRule => ({
  types: [type],
  x,
  ...(when ? { when } : {}),
});
const changesNormal = (type: string): MoveRule[] => [
  { types: ['Normal'], becomes: type },
  { converted: true, x: 1.2 },
];
const PINCH = 'at 1/3 HP or less';
const FULL_HP = 'at full HP';

const EVERYWHERE: Readonly<Record<string, readonly MoveRule[]>> = {
  Overgrow: [powersUp('Grass', 1.5, PINCH)],
  Blaze: [powersUp('Fire', 1.5, PINCH)],
  Torrent: [powersUp('Water', 1.5, PINCH)],
  Swarm: [powersUp('Bug', 1.5, PINCH)],
  'Flash Fire': [powersUp('Fire', 1.5, 'after being hit by a Fire move')],
  Technician: [{ maxPower: 60, x: 1.5 }],
  Reckless: [{ flags: ['reckless'], x: 1.2 }],
  Adaptability: [{ own: true, fullStab: true, text: 'STAB ×2 instead of ×1.5' }],
  'Huge Power': [{ category: 'physical', x: 2 }],
  'Pure Power': [{ category: 'physical', x: 2 }],
  Hustle: [{ category: 'physical', x: 1.5 }],
  'Skill Link': [{ flags: ['multiHit'], strikes: 5, text: 'always hits 5 times' }],
};

const PLATINUM: typeof EVERYWHERE = {
  ...EVERYWHERE,
  'Iron Fist': [{ flags: ['punch'], x: 1.2 }],
  Normalize: [{ becomes: 'Normal' }],
};

/** Radical Red and Unbound: same engine, names of both */
const FIRE_RED: typeof EVERYWHERE = {
  ...EVERYWHERE,
  'Iron Fist': [{ flags: ['punch'], x: 1.3 }],
  'Gorilla Tactics': [{ category: 'physical', x: 1.5 }],
  Striker: [{ flags: ['kick'], x: 1.3 }],
  'Tough Claws': [{ flags: ['contact'], x: 1.3 }],
  'Strong Jaw': [{ flags: ['bite'], x: 1.5 }],
  'Mega Launcher': [{ flags: ['pulse'], x: 1.5 }],
  Sharpness: [{ flags: ['slicing'], x: 1.5 }],
  'Punk Rock': [{ flags: ['sound'], x: 1.3 }],
  'Sheer Force': [{ flags: ['sheerForce'], x: 1.3 }],
  Transistor: [powersUp('Electric', 1.5)],
  "Dragon's Maw": [powersUp('Dragon', 1.5)],
  Steelworker: [powersUp('Steel', 1.5)],
  'Steely Spirit': [powersUp('Steel', 1.5)],
  'Rocky Payload': [powersUp('Rock', 1.5)],
  'Water Bubble': [powersUp('Water', 2)],
  'Cash Splash': [powersUp('Water', 2)],
  'Dark Aura': [powersUp('Dark', 1.33)],
  'Fairy Aura': [powersUp('Fairy', 1.33)],
  'Sand Force': [{ types: ['Rock', 'Ground', 'Steel'], x: 1.3, when: 'in a sandstorm' }],
  Refrigerate: changesNormal('Ice'),
  Pixilate: changesNormal('Fairy'),
  Aerilate: changesNormal('Flying'),
  Galvanize: changesNormal('Electric'),
  Normalize: [{ becomes: 'Normal' }, { converted: true, x: 1.2 }],
  'Liquid Voice': [
    { flags: ['sound'], becomes: 'Water' },
    { flags: ['sound'], x: 1.2 },
  ],
  'Parental Bond': [{ extraHits: 1.25, text: 'hits twice, the 2nd time at 25%' }],
  'ORAORAORAORA!': [{ flags: ['punch'], extraHits: 1.5, text: 'hits twice, the 2nd time at 50%' }],
  Prankster: [{ category: 'status', text: '+1 priority' }],
  Triage: [{ flags: ['heal'], text: '+3 priority' }],
  'Gale Wings': [{ types: ['Flying'], text: '+1 priority', when: FULL_HP }],
  'Blazing Soul': [{ types: ['Fire'], text: '+1 priority', when: FULL_HP }],
};

/**
 * Rules of an ability in the games that stay close to the official ones. Radical Red names some
 * after several abilities: "Water Bubble / Cash Splash".
 */
export function officialRules(ability: string, platinum: boolean): readonly MoveRule[] {
  const rules = platinum ? PLATINUM : FIRE_RED;
  for (const name of ability.split(' / ')) if (rules[name]) return rules[name];
  return [];
}

/** Moves whose type abilities leave alone, where they follow the official rules */
export const FIXED_TYPE: ReadonlySet<string> = new Set([
  ...['Judgment', 'Multi-Attack', 'Natural Gift', 'Revelation Dance', 'Struggle'],
  ...['Techno Blast', 'Terrain Pulse', 'Weather Ball'],
]);

/** Moves that always land a critical hit, where they follow the official rules */
export const ALWAYS_CRITS: ReadonlySet<string> = new Set([
  ...['Storm Throw', 'Frost Breath', 'Zippy Zap', 'Wicked Blow', 'Surging Strikes', 'Flower Trick'],
]);

/**
 * Moves that take a set amount of HP: nothing makes them stronger. Elite Redux gives some of them
 * a power: they are like any other move there.
 */
export const FIXED_DAMAGE: ReadonlySet<string> = new Set([
  ...['Seismic Toss', 'Night Shade', 'Sonic Boom', 'Sonicboom', 'Dragon Rage', 'Psywave'],
  ...['Super Fang', "Nature's Madness", 'Ruination', 'Final Gambit', 'Endeavor', 'Counter'],
  ...['Mirror Coat', 'Metal Burst', 'Comeuppance', 'Bide', 'Guillotine', 'Horn Drill'],
  ...['Fissure', 'Sheer Cold'],
]);
