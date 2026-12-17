import type { PokemonDb } from '../models/pokemon/pokemon-db';
import type { Item, Pokemon } from '../services/pokemon.models';
import { buildChoices } from './builds';
import { directEvolutionsOf } from './evolutions';
import { learnsetOf } from './learnset';

export interface BestItem {
  item: Item;
  /** Why it suits this Pokémon */
  why: string;
}

export const MAX_BEST_ITEMS = 3;
/** At least this many that can be given now, when the bag has some that suit it */
const MIN_OWNED = 2;
/** Leaves room for an item that does not change the Pokémon (Charizard has two or three stones) */
const MAX_STONES = 2;

/** The games do not write the names the same way: "DeepSeaTooth", "Deep Sea Tooth" */
const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Items made for a species, by Pokédex number */
const SIGNATURES: Readonly<Record<number, readonly string[]>> = {
  25: ['Light Ball'],
  83: ['Leek', 'Leek Stick', 'Stick'],
  104: ['Thick Club'],
  105: ['Thick Club'],
  132: ['Choice Scarf', 'Quick Powder'],
  292: ['Focus Sash'],
  366: ['Deep Sea Tooth'],
  380: ['Soul Dew'],
  381: ['Soul Dew'],
  382: ['Blue Orb'],
  383: ['Red Orb'],
  483: ['Adamant Orb'],
  484: ['Lustrous Orb'],
  487: ['Griseous Orb'],
  865: ['Leek', 'Leek Stick'],
  888: ['Rusted Sword', 'Rusty Sword'],
  889: ['Rusted Shield', 'Rusty Shield'],
};

/** Items an ability makes better than usual, with the bonus they get */
const BY_ABILITY: Readonly<Record<string, readonly [item: string, bonus: number][]>> = {
  Guts: [['Flame Orb', 100]],
  'Flare Boost': [['Flame Orb', 100]],
  'Toxic Boost': [['Toxic Orb', 100]],
  'Poison Heal': [['Toxic Orb', 110]],
  'Quick Feet': [['Flame Orb', 75]],
  'Marvel Scale': [['Flame Orb', 70]],
  'Magic Guard': [['Life Orb', 100]],
  'Sheer Force': [['Life Orb', 90]],
  'Huge Power': [['Choice Band', 85]],
  'Pure Power': [['Choice Band', 85]],
  'Gorilla Tactics': [['Choice Scarf', 80]],
  Regenerator: [['Assault Vest', 62]],
  Drizzle: [['Damp Rock', 85]],
  Drought: [['Heat Rock', 85]],
  'Sand Stream': [['Smooth Rock', 70]],
  'Snow Warning': [['Icy Rock', 75]],
  'Electric Surge': [['Terrain Extender', 70]],
  'Grassy Surge': [['Terrain Extender', 70]],
  'Misty Surge': [['Terrain Extender', 70]],
  'Psychic Surge': [['Terrain Extender', 70]],
  Protosynthesis: [['Booster Energy', 95]],
  'Quark Drive': [['Booster Energy', 95]],
  'Skill Link': [["King's Rock", 60]],
  Sniper: [['Scope Lens', 75]],
  'Super Luck': [['Scope Lens', 75]],
  'Cheek Pouch': [['Sitrus Berry', 90]],
  Harvest: [['Sitrus Berry', 90]],
  Gluttony: [['Sitrus Berry', 60]],
  Unburden: [
    ['Sitrus Berry', 80],
    ['White Herb', 55],
  ],
  'Wonder Guard': [['Focus Sash', 110]],
};

const SETUP = [
  ...['Swords Dance', 'Nasty Plot', 'Dragon Dance', 'Calm Mind', 'Bulk Up', 'Quiver Dance'],
  ...['Shell Smash', 'Shift Gear', 'Agility', 'Rock Polish', 'Tail Glow', 'Autotomize'],
];
const RECOVERY = [
  ...['Recover', 'Roost', 'Slack Off', 'Soft-Boiled', 'Synthesis', 'Moonlight', 'Morning Sun'],
  ...['Wish', 'Milk Drink', 'Heal Order', 'Shore Up', 'Strength Sap'],
];
const HAZARDS = ['Stealth Rock', 'Spikes', 'Sticky Web', 'Toxic Spikes'];

/** One point per unit over a threshold, times a weight */
const over = (value: number, from: number, weight: number) => Math.max(0, value - from) * weight;

/**
 * The two or three items that suit a Pokémon the most, the best first: those of its recommended
 * builds, then what its base stats, types, ability, evolutions and moves call for. When few of them
 * are in the bag, the next best ones that are follow.
 */
export function bestItems(
  mon: Pokemon,
  db: PokemonDb,
  random = false,
  bag: ReadonlySet<number> = new Set(),
): BestItem[] {
  const species = db.species.get(mon.speciesId);
  const stats = species?.baseStats;
  if (!species || !stats) return [];
  const byName = new Map([...db.items.values()].map((i) => [plain(i.name), i]));
  const scores = new Map<Item, { score: number; why: string }>();
  const add = (name: string, score: number, why: string) => {
    const item = byName.get(plain(name));
    if (item && score > (scores.get(item)?.score ?? 0)) scores.set(item, { score, why });
  };

  // What was thought out by hand comes first. A randomized Pokémon is not the one of the builds
  if (!random) {
    const choices = buildChoices(mon.speciesId, db);
    choices
      .filter((c) => !c.mega)
      .forEach((c, i) => add(c.build.item.name, 300 - i, `Recommended build: ${c.name}`));
    choices
      .filter((c) => c.mega)
      .forEach((c, i) => add(c.build.item.name, 200 - i, 'Its Mega Evolution'));
  }
  const name = species.name;
  // Forms can share the name of the usual one, which is the first: only that one evolves
  const usual = [...db.species].find(([, s]) => s.name === name)?.[0] === mon.speciesId;
  if (usual) {
    for (const item of db.items.values()) {
      if (isStoneOf(item, name)) add(item.name, 150, 'Its Mega Evolution');
    }
  }
  for (const signature of SIGNATURES[species.dex ?? 0] ?? []) {
    add(signature, 160, `Made for ${name}`);
  }

  const types = new Set(mon.battleTypes.map((t) => t.name));
  // Radical Red has one ability for several names: "Huge Power / Pure Power"
  const abilities = new Set(mon.activeAbilities.flatMap((a) => a.name.split(' / ')));
  for (const ability of abilities) {
    for (const [item, score] of BY_ABILITY[ability] ?? []) {
      // A status that cannot be given
      if (item === 'Flame Orb' && types.has('Fire')) continue;
      if (item === 'Toxic Orb' && (types.has('Poison') || types.has('Steel'))) continue;
      add(item, score, `Goes with ${ability}`);
    }
  }

  const { levelUp, tms, tutors } = learnsetOf(mon.speciesId, db);
  const moves = new Set([...levelUp, ...tms, ...tutors].map((l) => l.move.name));
  const learns = (names: readonly string[]) => names.some((m) => moves.has(m));
  const doubled = abilities.has('Huge Power') || abilities.has('Pure Power');
  const atk = stats.atk * (doubled ? 2 : 1);
  const physical = atk >= stats.spa;
  const attack = Math.max(atk, stats.spa);
  const bulk = (stats.hp + stats.def + stats.spd) / 3;
  const evolves = directEvolutionsOf(mon.speciesId, db).length > 0;
  const setup = learns(SETUP);
  const rock = db.types.get('Rock');
  const rocks = rock && !abilities.has('Magic Guard') ? mon.damageTakenFrom(rock) : 1;

  // A wall is not there to attack
  const passive = bulk > 80 ? over(95 - attack, 0, 0.5) : 0;

  if (evolves)
    add('Eviolite', 70 + over(bulk, 50, 0.6), 'It can still evolve: both defenses go up');

  add(
    'Life Orb',
    34 + over(attack, 80, 0.55) + (setup ? 6 : 0) - over(bulk, 95, 0.4) - passive,
    'Stronger attacks, free to change moves',
  );
  add(
    physical ? 'Choice Band' : 'Choice Specs',
    30 + over(attack, 90, 0.6) - (setup ? 4 : 0) - passive,
    `Its ${physical ? 'Attack' : 'Sp. Atk'} is its strength`,
  );
  // Fast enough to pass the others with it, not enough without
  if (stats.spe >= 60 && stats.spe <= 108) {
    add(
      'Choice Scarf',
      30 + over(attack, 85, 0.5) + 10 - Math.abs(stats.spe - 88) * 0.3 - passive,
      'Outspeeds what is faster than it',
    );
  }
  add('Expert Belt', 26 + over(attack, 85, 0.4) - passive, 'Stronger super effective moves');

  const lasting = 32 + over(bulk, 65, 0.75) - over(attack, 110, 0.3);
  if (types.has('Poison') && byName.has('blacksludge'))
    add('Black Sludge', lasting + 1, 'Heals it every turn, hurts whoever steals it');
  else add('Leftovers', lasting, 'It lasts: heals it every turn');
  add('Lum Berry', 25, 'Cures the first status it gets');
  add('Sitrus Berry', 31 + over(bulk, 65, 0.3), 'One big heal');

  if (attack >= 85 && stats.hp >= 60 && stats.spe <= 90) {
    const reliable = learns(RECOVERY) ? 10 : 0;
    add(
      'Assault Vest',
      34 + over(stats.hp + stats.spd, 140, 0.2) + over(attack, 85, 0.25) - reliable,
      'Attacks and takes special hits',
    );
  }
  if (stats.def >= 90 && attack < 115) {
    add(
      'Rocky Helmet',
      32 + over(stats.def, 90, 0.25) + over(stats.hp, 60, 0.15),
      'Its Defense makes contact costly',
    );
  }
  if (rocks >= 4) add('Heavy-Duty Boots', 78, 'Stealth Rock takes half of its HP');
  else if (rocks >= 2) add('Heavy-Duty Boots', 56, 'Stealth Rock takes a quarter of its HP');

  // One hit would be enough
  const frail = over(75 - bulk, 0, 1.1);
  if (frail && !evolves) {
    const lead = learns(HAZARDS) || setup;
    add('Focus Sash', 36 + frail + (lead ? 6 : 0), 'Survives one hit at full HP');
  }
  if (moves.has('Reflect') && moves.has('Light Screen') && attack < 95) {
    add(
      'Light Clay',
      38 + (abilities.has('Prankster') ? 30 : 0) + over(stats.spe, 80, 0.3),
      'Its screens last longer',
    );
  }

  // Shedinja: its own Life Orb would make it faint, and there is nothing to heal
  if (stats.hp === 1) {
    const useless = ['Life Orb', 'Leftovers', 'Sitrus Berry', 'Eviolite'];
    for (const item of scores.keys()) if (useless.includes(item.name)) scores.delete(item);
  }
  // Klutz: no item works, but one given to the foe
  if (abilities.has('Klutz')) return [];
  let stones = 0;
  const ranked = [...scores]
    .sort(([, a], [, b]) => b.score - a.score)
    .filter(([, { why }]) => why !== 'Its Mega Evolution' || ++stones <= MAX_STONES)
    .map(([item, { why }]) => ({ item, why }));
  const best = ranked.slice(0, MAX_BEST_ITEMS);
  const owned = best.filter(({ item }) => bag.has(item.id)).length;
  const next = ranked.slice(MAX_BEST_ITEMS).filter(({ item }) => bag.has(item.id));
  return [...best, ...next.slice(0, Math.max(0, MIN_OWNED - owned))];
}

/** Radical Red and Unbound name the Pokémon in the description, when there is one */
function isStoneOf(item: Item, species: string): boolean {
  if (!/ite( [XY])?$/.test(item.name) || item.name === 'Eviolite') return false;
  const holders = /^Have (.+?) hold/.exec(item.description)?.[1].split(' or ');
  if (holders) return holders.includes(species);
  return !item.description && plain(item.name).startsWith(plain(species).slice(0, 6));
}
