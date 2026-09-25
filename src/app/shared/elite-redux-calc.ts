import { Generations, toID } from '@smogon/calc';
import data from '../data/elite-redux/calc-data.json';
import type { Move, MoveSpread } from '../services/pokemon.models';
import type { Stats } from '../services/save-file-parser';
import { computeStats } from './battle-stats';
import type {
  Attack,
  FieldState,
  Fighter,
  MoveOptions,
  MoveResult,
  SideState,
  StatusId,
  TerrainId,
  WeatherId,
} from './damage-calc';
import { hiddenPowerType } from './hidden-power';
import type { MoveFlag } from './move-rules';
import { savedBy } from './survival';

// The damage of Elite Redux: a Pokémon has four abilities at once, most of them its own, and the
// numbers are rounded to 1/1024. Written after the public source of the game,
// https://github.com/uepoch/eliteredux-source, and its configuration (calc-data.json). Where a text
// of 2.65.5 says something else than that source, the source is followed; the abilities it does not
// have yet follow their text.

type StatId = 'atk' | 'def' | 'spa' | 'spd' | 'spe';
interface MoveFacts {
  effect?: string;
  status?: string;
  by?: number;
  vs?: string;
  type2?: string;
  split?: string;
  ignoresBoosts?: boolean;
  ignoresAbility?: boolean;
  vsMega?: boolean;
  ballistic?: boolean;
  weather?: boolean;
  bone?: boolean;
  highCrit?: boolean;
}
interface ItemFacts {
  effect?: string;
  strength?: number;
  type?: string;
  gift?: (string | number)[];
}
const MOVES = data.moves as Readonly<Record<string, MoveFacts>>;
const ITEMS = data.items as Readonly<Record<string, ItemFacts>>;
const CHART = Generations.get(9).types;

// ---------- Numbers of the engine ----------
const fp = (value: number) => Math.floor(value * 1024 + 1e-9);
const mul = (modifier: number, value: number) => Math.floor((modifier * value + 512) / 1024);
const times = (modifier: number, value: number) => mul(modifier, fp(value));

// ---------- A Pokémon in the battle ----------
interface Battler {
  mon: Fighter;
  side: SideState;
  /** The names of its abilities, in the order the game goes through them: the chosen one last */
  abilities: readonly string[];
  types: readonly string[];
  raw: Stats;
  maxHp: number;
  hp: number;
  status: StatusId;
  item: string;
  held: ItemFacts;
}

interface Hit {
  user: Battler;
  target: Battler;
  field: FieldState;
  move: Move;
  facts: MoveFacts;
  type: string;
  /** An ability gave it this type and makes it stronger */
  converted: boolean;
  /** Before the modifiers */
  power: number;
  physical: boolean;
  /** 1024: neutral */
  effect: number;
  crit: boolean;
  /** Its user moves first */
  first: boolean;
  priority: number;
  /** The abilities of the target that Mold Breaker cancels are */
  breaks: boolean;
}

const has = (b: Battler, ...names: string[]) => names.some((name) => b.abilities.includes(name));
/** An ability that the battle switches on is */
const isOn = (b: Battler, name: string) => !!b.mon.active?.includes(name);
const statused = (b: Battler) => !!b.status || has(b, 'Comatose', 'Dreamscape');
const poisoned = (b: Battler) => b.status === 'psn' || b.status === 'tox';
const fullHp = (b: Battler) => b.hp >= b.maxHp;

/** Abilities that a Pokémon only has while something happens, and those that start that way */
export const ER_TRIGGERED = new Set([
  ...['Flash Fire', 'Elemental Vortex', 'Illusion', 'Stakeout', 'Overwatch', 'Unburden'],
  ...['Sugar Rush', 'Avenger', 'Slow Start', 'Lethargy', 'Ambush', "Hunter's Mark", 'Plus'],
  ...['Minus', 'Rivalry', 'Empress', 'Cosmic Daze', 'Cosmic Dust', 'Violent Rush'],
  ...['Rapid Response', 'Showdown Mode', 'Readied Action', 'Demolitionist', 'Power Outage'],
  ...['Drakelp Head', 'Chuckster', 'Soothsayer', 'Generator', 'Electromorphosis', 'Wind Power'],
  ...['Energized', 'Madness Enhancement', 'Overrule', 'Tangled Feet', 'Protosynthesis'],
  ...['Quark Drive', 'Lawnmower', 'Turf War', 'Curse of Famine', 'No Turning Back'],
  ...['Intrepid Sword', 'Crowned Sword', 'Dauntless Shield', 'Crowned Shield', "Let's Roll"],
  ...['Curlipede', 'Headstrong', 'Petal Shield', 'Majestic Moth', 'Berserk DNA', 'Embody Aspect'],
  ...['Sun Worship', 'Sea Guardian', 'Greater Spirit', 'Furnace', 'Molten Core', 'Download'],
  'Spyware',
]);
export const ER_STARTS_ON = new Set([
  ...['Illusion', 'Slow Start', 'Drakelp Head', 'Chuckster', 'Soothsayer', 'Power Outage'],
  ...['Intrepid Sword', 'Crowned Sword', 'Dauntless Shield', 'Crowned Shield', "Let's Roll"],
  ...['Curlipede', 'Headstrong', 'Petal Shield', 'Majestic Moth', 'Berserk DNA', 'Embody Aspect'],
  ...['Sun Worship', 'Sea Guardian', 'Greater Spirit', 'Furnace', 'Molten Core', 'Download'],
  'Spyware',
]);

const ADDED_TYPES: Readonly<Record<string, string>> = Object.fromEntries(
  (
    [
      ['Fire', 'Turboblaze', 'Ignition', 'Lightsaber'],
      ['Electric', 'Teravolt', 'Lightning Born', 'Bioluminescent', 'Charge Spores'],
      ['Ground', 'Grounded'],
      ['Ice', 'Ice Age'],
      ['Dragon', 'Half Drake', 'Dragonfly', 'Draconic Might', 'Komodo', 'Dragonfruit'],
      ['Water', 'Aquatic', 'Waterborne'],
      ['Steel', 'Metallic', 'Metallic Jaws', 'Voltron'],
      ['Ghost', 'Phantom', 'Ominous Shroud', 'Dead Bark'],
      ['Fairy', 'Fairy Tale', 'Fey Flight'],
      ['Psychic', 'Hover', 'Smarty Pants', 'Witch Broom'],
      ['Dark', 'Bad Guy'],
      ['Flying', 'Bird Type'],
      ['Bug', 'Creepy Crawlie'],
      ['Fighting', 'Bruiser'],
      ['Rock', 'Rocky Exterior', 'Rock Armor'],
      ['Grass', 'Chlorophyllo'],
    ] as const
  ).flatMap(([type, ...names]) => names.map((name) => [name, type])),
);

/** Items known by their name: the configuration of the game does not list them all */
const POWER_ITEMS = /^(Macho Brace|Iron Ball|Power \w+)$/;

function battler(mon: Fighter, side: SideState): Battler {
  const { species } = mon;
  const abilities = [mon.ability, ...(mon.innates ?? [])]
    .flatMap((a) => (a ? [a.name] : []))
    .reverse();
  const raw = computeStats(
    species.baseStats,
    mon.ivs,
    mon.evs,
    mon.level,
    mon.nature,
    species.baseStats.hp === 1,
  );
  const own = species.types.map((t) => t.name);
  const added = abilities.map((name) => ADDED_TYPES[name]).find((type) => !!type);
  const useless = abilities.includes('Klutz');
  return {
    ...{ mon, side, abilities, raw, maxHp: raw.hp, status: mon.status },
    types: [...new Set(added ? [...own, added] : own)],
    hp: Math.max(1, Math.ceil((raw.hp * mon.hp) / 100 - 1e-6)),
    item: useless ? '' : (mon.item?.name ?? ''),
    held: (!useless && mon.item && ITEMS[mon.item.id]) || {},
  };
}

/** The abilities of the target that still work against this hit */
const standing = ({ target, breaks }: Hit) =>
  breaks ? target.abilities.filter((name) => !BREAKABLE.has(name)) : target.abilities;

/** Those of Mold Breaker */
const BREAKABLE = new Set(
  (
    'Battle Armor/Volt Absorb/Water Absorb/Immunity/Flash Fire/Wonder Guard/Levitate/' +
    'Lightning Rod/Magma Armor/Soundproof/Thick Fat/Heavy Metal/Hyper Cutter/Shell Armor/' +
    'Motor Drive/Rivalry/Heatproof/Dry Skin/Stall/Unaware/Filter/Storm Drain/Solid Rock/' +
    'Flower Gift/Multiscale/Telepathy/Overcoat/Sap Sipper/Fur Coat/Bulletproof/' +
    'Water Compaction/Water Bubble/Steelworker/Queenly Majesty/Fluffy/Dazzling/Punk Rock/' +
    'Ice Scales/Prism Scales/Aerodynamics/Christmas Spirit/Lead Coat/Fossilized/Nocturnal/' +
    'Liquified/Dragonfly/Dragonslayer/Insect Eater/Mountaineer/Permafrost/Primal Armor/' +
    'Bad Luck/Raw Wood/Smoldering Wood/Seaweed/Poison Absorb/Weather Control/Ice Dew/' +
    'Arctic Fur/Gifted Mind/Dune Terror/Radiance/Fae Hunter/Evaporate/Lumberjack/' +
    'Well Baked Body/Earth Eater/Sand Guard/Wind Rider/Bass Boosted/Monster Hunter/Chrome Coat/' +
    'Parroting/Purifying Salt/Armor Tail/Fire Scales/Good As Gold/Thick Skin/Sun Basking/' +
    'Noise Cancel/Aerialist/Tera Shell/Apple Enlightenment/Old Mariner/Flame Bubble/Bad Omen/' +
    'Fluffiest/Way of Precision/Iron Giant/Imposing Wings/Terastal Treasure/Dream State/' +
    'Flame Shield/Hover/Sludgy Mix/Teraform Zero/Breakwater/Reservoir/Crust Coat/Puffy/' +
    'Faraday Cage/Deep Freeze/Soothsayer/Blight Scale/Firefighter/Sepia Lens/Glacial Ghost/' +
    'Stainless Steel/Atlantic Ruler/Guardian Coat/Fey Flight/Hyper Cleanse/Royal Decree/' +
    'Haste Makes Waste/Heat Sink/Lightning Aspect/Fire Aspect/Ice Plumes/Molten Core/' +
    'Stonecutter/Crystalline Armor/Soul Harvest/Sand Fiend/Empress/Massive Pelt/Angelic Wings/' +
    'Witch Broom/Chestnut Shield/Brain Mass/Tummyache/Sumo Guard/Toxic Shell/Lepidopteran/' +
    'Mucus Membrane/Voltron/Lucha Libre/Fire Ruler/Rainbow Scales/Shattered Armor/Fortress/' +
    'Feathercoat/Thermal Entropy/Droideka/Petroleum Jelly/Thermal Dweller/Packed Ice/' +
    'Dazzling Wings/High Rise/Sour Apple'
  ).split('/'),
);

// ---------- Weather, terrain, ground ----------
const NO_WEATHER = ['Cloud Nine', 'Air Lock', 'Clueless'];

type Sky = 'Sun' | 'Rain' | 'Sand' | 'Hail' | 'Fog' | 'Strong Winds';

function skyOf({ weather }: FieldState, ...mons: Battler[]): Sky | null {
  if (!weather || mons.some((b) => has(b, ...NO_WEATHER))) return null;
  if (weather === 'Heavy Rain') return 'Rain';
  if (weather === 'Vicious Sandstorm') return 'Sand';
  return weather === 'Snow' ? 'Hail' : weather;
}

/** The weather this Pokémon feels */
function skyFor(b: Battler, field: FieldState, other: Battler): Sky | null {
  const sky = skyOf(field, b, other);
  return b.item === 'Utility Umbrella' && (sky === 'Sun' || sky === 'Rain') ? null : sky;
}

const FLOATING = [
  ...['Levitate', 'Dragonfly', 'Aerialist', 'Imposing Wings', 'Hover', 'Fey Flight'],
  ...['Angelic Wings', 'Witch Broom', 'Sour Apple'],
];
const held = (b: Battler, field: FieldState) => field.gravity || b.item === 'Iron Ball';
const floats = (b: Battler, abilities = b.abilities) =>
  b.item === 'Air Balloon' || FLOATING.some((name) => abilities.includes(name));

function onGround(b: Battler, field: FieldState): boolean {
  return held(b, field) || (!b.types.includes('Flying') && !floats(b));
}

const FEELS_TERRAIN: Readonly<Record<string, readonly string[]>> = {
  Electric: ['Electro Surge', 'Hadron Engine', 'Supercell', 'Power Leak'],
  Psychic: ['Psychic Surge', 'Brain Overload', 'Mana Coat', 'Zen Garden'],
  Misty: ['Misty Surge'],
  Grassy: ['Grassy Surge', 'Seed Sower', 'Harukaze', 'Mega Sol', 'Zen Garden'],
  Toxic: ['Toxic Surge'],
};
const TERRAIN_TYPES: Readonly<Record<string, string>> = {
  ...{ Electric: 'Electric', Psychic: 'Psychic', Grassy: 'Grass', Misty: 'Fairy' },
  Toxic: 'Poison',
};

function terrainOf({ terrain }: FieldState, ...mons: Battler[]): string | null {
  return mons.some((b) => has(b, 'Clueless')) ? null : terrain;
}
/** The terrain under this Pokémon, if it has an effect on it */
function terrainFor(b: Battler, field: FieldState, other: Battler): string | null {
  const terrain = terrainOf(field, b, other);
  return terrain && (onGround(b, field) || has(b, ...FEELS_TERRAIN[terrain])) ? terrain : null;
}

// ---------- Categories of moves ----------
const RECOIL = ['Electric Burst', 'Infernal Rage', 'Super Strain', 'Doom Blast', 'Two-Faced'];

function flagged({ user, move, type }: Pick<Hit, 'user' | 'move' | 'type'>, flag: string): boolean {
  const base = (name: string) => !!move.traits.flags?.includes(name);
  if (base(flag)) return true;
  const own = move.type.name;
  switch (flag) {
    case 'punch':
      return (
        (has(user, 'Brawling Wyvern') && own === 'Dragon') ||
        (has(user, 'JunshiSanda') && base('kick')) ||
        (has(user, 'Mixed Martial Arts') && own === 'Normal')
      );
    case 'kick':
      return (
        (has(user, 'JunshiSanda') && base('punch')) ||
        (has(user, 'Mixed Martial Arts') && own === 'Normal') ||
        (has(user, 'Backstreet Boy') && base('dance'))
      );
    case 'sound':
      return (
        (has(user, 'Festivities') && base('dance')) ||
        (has(user, 'Reverberate') && own === 'Normal') ||
        (has(user, 'Rippling Punch') && base('punch'))
      );
    case 'slicing':
      return has(user, 'Chestnut Axe') && type === 'Grass';
    case 'reckless':
      return (
        has(user, 'Berserk DNA') ||
        (RECOIL.some((name) => has(user, name)) && recoils(user, type)) ||
        isOn(user, 'Madness Enhancement') ||
        isOn(user, 'Overrule')
      );
  }
  return false;
}
const recoils = (user: Battler, type: string) =>
  has(user, 'Super Strain') ||
  (has(user, 'Electric Burst') && type === 'Electric') ||
  (has(user, 'Infernal Rage') && type === 'Fire') ||
  (has(user, 'Doom Blast') && type === 'Dark') ||
  (has(user, 'Two-Faced') && ['Electric', 'Dark'].includes(type));

function contact(hit: Hit): boolean {
  const { user, move } = hit;
  const touches =
    move.traits.flags?.includes('contact') || (move.name === 'Shell Side Arm' && hit.physical);
  if (!touches || has(user, 'Long Reach') || user.item === 'Protective Pads') return false;
  return !(user.item === 'Punching Glove' && flagged(hit, 'punch'));
}

// ---------- What the abilities do to the damage ----------
/** Multipliers, one after the other */
type Rule = (hit: Hit) => number | readonly number[];
const rules = (...groups: [names: string, rule: Rule][]): ReadonlyMap<string, readonly Rule[]> => {
  const map = new Map<string, Rule[]>();
  for (const [names, rule] of groups)
    for (const name of names.split('/')) map.set(name, [...(map.get(name) ?? []), rule]);
  return map;
};
const onType =
  (x: number, ...types: string[]): Rule =>
  ({ type }) =>
    types.includes(type) ? x : 1;
/** Stronger under a third of the HP */
const swarm =
  (type: string, low = 1.5, usual = 1.2): Rule =>
  (hit) =>
    hit.type !== type ? 1 : hit.user.hp <= Math.floor(hit.user.maxHp / 3) ? low : usual;
const onFlag =
  (flag: string, x: number): Rule =>
  (hit) =>
    flagged(hit, flag) ? x : 1;
const onPhysical =
  (x: number): Rule =>
  ({ physical }) =>
    physical ? x : 1;
const onSpecial =
  (x: number): Rule =>
  ({ physical }) =>
    physical ? 1 : x;
const against =
  (type: string, x: number): Rule =>
  ({ target }) =>
    target.types.includes(type) ? x : 1;
const from =
  (type: string, x: number): Rule =>
  ({ user }) =>
    user.types.includes(type) ? x : 1;
const strong = ({ effect, field }: Hit) => effect >= superEffective(field);
const superEffective = (field: FieldState) => (field.hell ? 1536 : 2048);
const onStrong =
  (x: number): Rule =>
  (hit) =>
    strong(hit) ? x : 1;
const always =
  (x: number): Rule =>
  () =>
    x;
const active =
  (name: string, rule: Rule): Rule =>
  (hit) =>
    isOn(hit.user, name) ? rule(hit) : 1;
const lowered = (b: Battler) => Object.values(b.mon.boosts).some((stage) => stage < 0);
const last: Rule = ({ first, facts }) => (!first && facts.effect !== 'FUTURE_SIGHT' ? 1.3 : 1);
const resisted: Rule = ({ effect }) => (effect <= 512 ? 2 : 1);
const lateGame = (hit: Hit) => skyFor(hit.user, hit.field, hit.target);

const OFFENSE = rules(
  ['Flash Fire', active('Flash Fire', onType(1.5, 'Fire'))],
  ['Elemental Vortex', active('Elemental Vortex', onType(1.5, 'Fire'))],
  ['Levitate/Aerialist/Imposing Wings/Angelic Wings', onType(1.25, 'Flying')],
  ['Hustle', always(1.4)],
  ['Plus', active('Plus', always(2))],
  ['Minus', active('Minus', always(2))],
  ['Guts', ({ user, physical }) => (statused(user) && physical ? 1.5 : 1)],
  ['Overgrow', swarm('Grass')],
  ['Blaze', swarm('Fire')],
  ['Torrent', swarm('Water')],
  ['Swarm/Lepidopteran', swarm('Bug')],
  ['Vengeance/Vengeful Spirit', swarm('Ghost')],
  ['Earthbound', swarm('Ground')],
  ['Short Circuit', swarm('Electric')],
  ['Psychic Mind', swarm('Psychic')],
  ['Flock/Aerialist', swarm('Flying')],
  ['Fighter', swarm('Fighting')],
  ['Rockhard Will', swarm('Rock')],
  ["Foul Energy/Reaper's Embarce", swarm('Dark')],
  ['Frosty', swarm('Ice')],
  ['Poison Upsurge', swarm('Poison')],
  ['Hellblaze', swarm('Fire', 1.8, 1.3)],
  ['Riptide/3 > 1', swarm('Water', 1.8, 1.3)],
  ['Forest Rage', swarm('Grass', 1.8, 1.3)],
  ['Purgatory', swarm('Ghost', 1.8, 1.3)],
  ['Gladiator', swarm('Fighting', 1.8, 1.3)],
  ['We Will Rock You', swarm('Rock', 1.8, 1.3)],
  ['Overwhelming Mind', swarm('Psychic', 1.8, 1.3)],
  // shortcut: same gender when it is active; the damage taken from the other gender is not counted
  ['Rivalry', active('Rivalry', always(1.25))],
  ['Empress', active('Empress', always(1.25))],
  [
    'Iron Fist/Power Fists/Nika/Magical Fists/Icicle Fist/Combat Specialist/Atomic Punch',
    onFlag('punch', 1.3),
  ],
  ['Striker/Combat Specialist/Twinkle Toes/Samba/Backstreet Boy/Power Shoes', onFlag('kick', 1.3)],
  ['Steely Spirit/Atomic Punch', onType(1.3, 'Steel')],
  ['Sniper/Super Sniper/To The Bone/Sharpshooter', ({ crit }) => (crit ? 1.5 : 1)],
  ["Technician/Kunoichi's Blade/Bandit", ({ power }) => (power <= 60 ? 1.5 : 1)],
  ['Tinted Lens/Sepia Lens/Drake Of Rage', resisted],
  ['Overrule', (hit) => (hit.crit && hit.effect < 1024 ? 2 : 1)],
  ['Reckless/Brute Force/Current Crash', onFlag('reckless', 1.2)],
  ['Sheer Force', onFlag('sheerForce', 1.3)],
  ['Toxic Boost', ({ user, physical }) => (poisoned(user) && physical ? 1.5 : 1)],
  [
    "Big Pecks/Tough Claws/Lead Claws/Bird of Prey/Apex Predator/Ice Picks/Reaper's Embarce",
    (hit) => (contact(hit) ? 1.3 : 1),
  ],
  ['Nosferatu', (hit) => (contact(hit) ? 1.2 : 1)],
  ['Analytic/Calculative/Strategic Pause/Haste Makes Waste', last],
  ['Neuroforce/Calculative', onStrong(1.35)],
  ['Winged King/Iron Serpent', onStrong(1.33)],
  ['Arcane Force', onStrong(1.1)],
  ['Illusion', active('Illusion', always(1.3))],
  [
    'Strong Jaw/Devourer/Mind Crunch/Flaming Maw/Shocking Maw/Megabite/Hungry Maws/' +
      'Crushing Jaw/Gnashing Cannon',
    onFlag('bite', 1.3),
  ],
  [
    'Mega Launcher/Iron Barrage/Master Hand/Super Scope/Gunman/Nihil Blaster/Gnashing Cannon/' +
      'Sharpshooter',
    onFlag('pulse', 1.3),
  ],
  ['Stakeout', active('Stakeout', always(2))],
  ['Overwatch', active('Overwatch', always(2))],
  ['Water Bubble/Flame Bubble', onType(2, 'Water')],
  ['Long Reach/Venoblaze Pincers', onPhysical(1.2)],
  ['Liquid Voice/Sand Song/Banshee/Snow Song/Power Metal', onFlag('sound', 1.2)],
  ['Punk Rock/Amplifier/Sludgy Mix/Wind Chimes', onFlag('sound', 1.3)],
  ['Bass Boosted', (hit) => (flagged(hit, 'sound') ? [1.3, 1.3] : 1)],
  ['Blood Price', always(1.3)],
  ['Gorilla Tactics', onPhysical(1.5)],
  ['Sage Power', onSpecial(1.5)],
  ['Transistor/Hydro Circuit', onType(1.5, 'Electric')],
  ["Dragon's Maw", onType(1.5, 'Dragon')],
  [
    "Sharpness/Mystic Blades/Blademaster/Molten Blades/Power Edge/Chestnut Axe/Blade's Essence/" +
      'Sinister Claws',
    onFlag('slicing', 1.3),
  ],
  ["Blade's Essence", onFlag('slicing', 1.3)],
  ['Antarctic Bird', onType(1.3, 'Flying', 'Ice')],
  ['Crystallize', ({ type, converted }) => (type === 'Ice' && converted ? 1.1 : 1)],
  ['Electrocytes', onType(1.25, 'Electric')],
  ['Avenger', active('Avenger', always(1.5))],
  ['Fossilized/Stonecutter', onType(1.2, 'Rock')],
  ['Dreamcatcher/Dreamscape', ({ target }) => (asleep(target) ? 2 : 1)],
  ['Dreamscape', always(1.2)],
  ['Nocturnal', onType(1.25, 'Dark')],
  ['Dragonslayer', against('Dragon', 1.5)],
  ['Insect Eater', against('Bug', 1.5)],
  ['Marine Apex', against('Water', 1.5)],
  ['Fae Hunter', against('Fairy', 1.5)],
  ['Lumberjack', against('Grass', 1.5)],
  ['Monster Hunter', against('Dark', 1.5)],
  ['Firefighter', against('Fire', 1.5)],
  ['Electric Burst', onType(1.35, 'Electric')],
  ['Infernal Rage', onType(1.35, 'Fire')],
  ['Doom Blast', onType(1.35, 'Dark')],
  ['Two-Faced', onType(1.35, 'Electric', 'Dark')],
  ['Raw Wood/Smoldering Wood', onType(1.2, 'Grass')],
  [
    'Seaweed/Old Mariner',
    ({ type, target }) => (type === 'Grass' && target.types.includes('Fire') ? 2 : 1),
  ],
  ['Field Explorer/Depth Explorer', onFlag('field', 1.5)],
  [
    'Giant Wings/Imposing Wings/Angelic Wings/Wind Rage/Lucky Wings/Butterfly Wings/' +
      'Dazzling Wings',
    onFlag('air', 1.3),
  ],
  [
    "Mighty Horn/Hunter's Horn/Unicorn/Energy Horns/Venom Crown/Impaler/Warrior's Spear/" +
      'Crimson Crown/Mega Drill',
    onFlag('horn', 1.3),
  ],
  ['Mega Drill', onFlag('drill', 1.3)],
  // shortcut: active on the first two turns, out of the five it takes to lose all of it
  ['Lethargy', active('Lethargy', always(0.2))],
  [
    'Pretty Princess',
    ({ user, target }) => (lowered(target) && !unaware(user, user.abilities) ? 1.5 : 1),
  ],
  ['Dune Terror', onType(1.2, 'Ground')],
  ['Rocky Payload', (hit) => (hit.type === 'Rock' || flagged(hit, 'throwing') ? 1.5 : 1)],
  ['Devious Present', (hit) => (hit.type === 'Ice' || flagged(hit, 'throwing') ? 1.5 : 1)],
  ['Plasma Lamp', onType(1.2, 'Fire', 'Electric')],
  ['Archer/Mythical Arrows', onFlag('arrow', 1.3)],
  ['Super Slammer', onFlag('hammer', 1.3)],
  ['Soul Crusher', onFlag('hammer', 1.1)],
  ['Hammer Fist', (hit) => (flagged(hit, 'punch') || flagged(hit, 'hammer') ? 1.25 : 1)],
  ['Determination', ({ user, physical }) => (statused(user) && !physical ? 1.5 : 1)],
  ['Rage Point', ({ user }) => (statused(user) ? 1.5 : 1)],
  ['Combustion', onType(1.5, 'Fire')],
  ['Cosmic Daze', active('Cosmic Daze', always(2))],
  ['Cosmic Dust', active('Cosmic Dust', always(2))],
  ['Airborne', onType(1.3, 'Flying')],
  ['Flourish', (hit) => (hit.type === 'Grass' && ground(hit) === 'Grassy' ? 1.5 : 1)],
  ['Static Bloom', (hit) => (hit.type === 'Electric' && ground(hit) === 'Electric' ? 1.5 : 1)],
  [
    'Mana Coat',
    ({ field, user, target, physical }) =>
      physical && terrainOf(field, user, target) === 'Psychic' ? 1.3 : 1,
  ],
  ['Higher Rank', ({ priority }) => (priority > 0 ? 1.2 : 1)],
  ['Blood Stigma', ({ target }) => (target.status === 'bld' ? 2 : 1)],
  ['Color Spectrum', (hit) => (stab(hit) > 1 ? 1.2 : 1)],
  ['Aquatic Dweller/Atlantic Ruler', onType(1.5, 'Water')],
  ['Deep Freeze', onType(1.25, 'Water', 'Ice')],
  ['Warmonger', onType(1.3, 'Rock', 'Steel', 'Fighting')],
  ['Echolocation', (hit) => (lateGame(hit) === 'Fog' ? 1.2 : 1)],
  ['Foggy Eye', (hit) => (hit.type === 'Ghost' && lateGame(hit) === 'Fog' ? 1.5 : 1)],
  ['Power Outage', active('Power Outage', onType(2, 'Electric'))],
  ['Photokinesis/Photon Burst', onFlag('light', 1.3)],
);

/** Those that work for every Pokémon of the battle */
const AURAS: Readonly<Record<string, string>> = {
  ...{ 'Dark Aura': 'Dark', 'Fairy Aura': 'Fairy', 'Pixie Power': 'Fairy' },
};
const NO_AURA = ['Aura Break', 'Nihil Blaster'];

const FILTER =
  'Filter/Permafrost/Solid Rock/Prism Armor/Refrigerator/Flame Shield/Thick Skin/Fire Ruler/' +
  'Fortress';
const ARMOR =
  'Battle Armor/Parry/Shell Armor/Dream State/Crust Coat/Voltron/Shattered Armor/Ultra Instinct/' +
  'Deflect/Faraday Cage/Toxic Shell/Fortress/Droideka';
const touched =
  (x: number): Rule =>
  (hit) =>
    contact(hit) ? x : 1;

const DEFENSE = rules(
  [ARMOR, always(0.8)],
  ['Immunity/Hyper Cleanse/Petroleum Jelly', onType(0.5, 'Poison')],
  ['Magma Armor', onType(0.7, 'Water', 'Ice')],
  ['Thick Fat/Tummyache/Sumo Guard', onType(0.5, 'Fire', 'Ice')],
  ['Heavy Metal', onType(0.5, 'Ghost', 'Dark')],
  [
    'Heatproof/Deep Freeze/Water Bubble/Flame Bubble/Iron Giant/Thermal Entropy/' +
      'Thermal Dweller/Droideka',
    onType(0.5, 'Fire'),
  ],
  ['Dry Skin', onType(1.25, 'Fire')],
  ['Stall/Breakwater/Haste Makes Waste', ({ first }) => (first ? 0.7 : 1)],
  [FILTER, onStrong(0.65)],
  [
    'Multiscale/Brain Mass/Shadow Shield/Blight Scale/Ominous Shroud',
    ({ target }) => (fullHp(target) ? 0.5 : 1),
  ],
  ['Overcoat', onSpecial(0.8)],
  ['Fur Coat/Apple Enlightenment', onPhysical(0.5)],
  ['Water Compaction', onType(0.5, 'Water')],
  ['Fluffy/Fluffiest/Puffy/Massive Pelt', onType(2, 'Fire')],
  ['Fluffy/Fluffiest/Puffy/Massive Pelt', touched(0.5)],
  ['Punk Rock/Bass Boosted/Sludgy Mix', onFlag('sound', 0.5)],
  ['Ice Scales/Fire Scales/Ice Plumes/Rainbow Scales', onSpecial(0.5)],
  ['Prism Scales/Angelic Wings', onSpecial(0.7)],
  ['Christmas Spirit', (hit) => (skyBelow(hit) === 'Hail' ? 0.5 : 1)],
  ['Lead Coat', onPhysical(0.6)],
  ['Chrome Coat', onSpecial(0.6)],
  ['Fossilized/Stonecutter', onType(0.5, 'Rock')],
  ['Nocturnal', onType(0.75, 'Dark', 'Fairy')],
  ['Liquified/Petroleum Jelly', onType(2, 'Water')],
  ['Liquified/Petroleum Jelly', touched(0.5)],
  ['Dragonslayer', from('Dragon', 0.5)],
  ['Insect Eater', from('Bug', 0.5)],
  ['Fae Hunter', from('Fairy', 0.5)],
  ['Lumberjack', from('Grass', 0.5)],
  ['Monster Hunter', from('Dark', 0.5)],
  ['Firefighter', from('Fire', 0.5)],
  ['Primal Armor', onStrong(0.5)],
  ['Raw Wood/Smoldering Wood', onType(0.5, 'Grass')],
  [
    'Seaweed/Old Mariner',
    ({ type, target }) => (type === 'Fire' && target.types.includes('Grass') ? 0.5 : 1),
  ],
  ['Arctic Fur/Aura Armor', always(0.65)],
  ['Dune Terror', (hit) => (skyBelow(hit) === 'Sand' ? 0.65 : 1)],
  ['Prismatic Fur', always(0.5)],
  [
    'Sand Guard/Sepia Lens/Sand Fiend',
    (hit) => (!hit.physical && lateGame(hit) === 'Sand' ? 0.5 : 1),
  ],
  ['Purifying Salt', onType(0.5, 'Ghost')],
  ['Sun Basking', (hit) => (hit.physical && skyBelow(hit) === 'Sun' ? 0.5 : 1)],
  ['Bad Omen', ({ crit }) => (crit ? 0.25 : 1)],
  ['Terastal Treasure', always(0.6)],
  ['Madness Enhancement', ({ target }) => (isOn(target, 'Madness Enhancement') ? 0.8 : 1)],
  ['Guardian Coat', onPhysical(0.8)],
  ['Chuckster', (hit) => (isOn(hit.target, 'Chuckster') && contact(hit) ? 0.5 : 1)],
  ['Thick Blubber', onType(0.25, 'Fire', 'Ice')],
  ['Strong Foundation', onType(0.5, 'Water', 'Ground')],
  ['Rock Armor', always(0.9)],
  ['Dead Bark', (hit) => (strong(hit) ? 0.7 : 0.85)],
  ['Mucus Membrane', always(0.7)],
  ['Drakelp Head', ({ target }) => (isOn(target, 'Drakelp Head') ? 0.65 : 1)],
  ['Elemental Aegis', onType(0.5, 'Fire', 'Water', 'Electric')],
  ['Aegis Ward', onType(0.5, 'Ghost', 'Dark', 'Psychic')],
  ['Feathercoat', ({ effect }) => (effect < 1024 ? 0.7 : 0.85)],
);

const asleep = (b: Battler) => b.status === 'slp' || has(b, 'Comatose', 'Dreamscape');
const ground = ({ user, field, target }: Hit) => terrainFor(user, field, target);
/** The weather the target feels */
const skyBelow = ({ target, field, user }: Hit) => skyFor(target, field, user);

const FORT_KNOX = [
  'Wonder Skin',
  'Fort Knox',
  'Prim and Proper',
  'Wonder Scale',
  'Stainless Steel',
];

function abilityModifier(hit: Hit): number {
  const { user, target, type } = hit;
  let modifier = 1024;
  const apply = (names: readonly string[], table: ReadonlyMap<string, readonly Rule[]>) => {
    for (const name of names)
      for (const rule of table.get(name) ?? [])
        for (const x of [rule(hit)].flat()) if (x !== 1) modifier = times(modifier, x);
  };
  const auras = (b: Battler) => {
    for (const name of b.abilities)
      if (AURAS[name] === type)
        modifier = times(modifier, has(user, ...NO_AURA) || has(target, ...NO_AURA) ? 0.75 : 1.33);
  };
  if (!has(target, ...FORT_KNOX)) {
    apply(user.abilities, OFFENSE);
    auras(user);
    auras(target);
  }
  apply(standing(hit), DEFENSE);
  return modifier;
}

// ---------- Stats ----------
const UNAWARE = ['Unaware', 'Sword of Damnation', 'Lepidopteran', 'Contempt'];
const unaware = (_: Battler, abilities: readonly string[]) =>
  UNAWARE.some((name) => abilities.includes(name));

const staged = (value: number, stage: number) =>
  Math.floor((value * (stage > 0 ? 2 + stage : 2)) / (stage < 0 ? 2 - stage : 2));
/** Bleeding, or poisoned by Hemolysis: the boosts are lost */
const stageOf = (b: Battler, stat: StatId, other: Battler) => {
  const stage = b.mon.boosts[stat];
  const lost = b.status === 'bld' || (poisoned(b) && has(other, 'Hemolysis'));
  return lost ? Math.min(0, stage) : stage;
};
const bestAttack = (b: Battler, other: Battler): StatId =>
  staged(b.raw.spa, stageOf(b, 'spa', other)) > staged(b.raw.atk, stageOf(b, 'atk', other))
    ? 'spa'
    : 'atk';
const bestStat = (b: Battler, other: Battler): StatId =>
  (['atk', 'def', 'spe', 'spa', 'spd'] as const).reduce((best, stat) =>
    staged(b.raw[stat], stageOf(b, stat, other)) > staged(b.raw[best], stageOf(b, best, other))
      ? stat
      : best,
  );

interface StatContext {
  b: Battler;
  stat: StatId;
  sky: Sky | null;
  terrain: string | null;
  /** The one opposite */
  other: Battler;
  field: FieldState;
}
type StatRule = (context: StatContext) => number;
const inSky =
  (sky: Sky, x: number, ...stats: StatId[]): StatRule =>
  (c) =>
    stats.includes(c.stat) && c.sky === sky ? x : 1;
const attackInSky =
  (sky: Sky): StatRule =>
  (c) =>
    c.sky === sky && c.stat === bestAttack(c.b, c.other) ? 1.5 : 1;
const boost =
  (x: number, ...stats: StatId[]): StatRule =>
  ({ stat }) =>
    stats.includes(stat) ? x : 1;
const switched =
  (name: string, rule: StatRule): StatRule =>
  (c) =>
    isOn(c.b, name) ? rule(c) : 1;
const onTerrain =
  (terrain: string, x: number, ...stats: StatId[]): StatRule =>
  (c) =>
    stats.includes(c.stat) && c.terrain === terrain ? x : 1;
/** Whether the Pokémon is on the ground or not */
const anyTerrain =
  (terrain: string, x: number, stat: StatId): StatRule =>
  (c) =>
    c.stat === stat && terrainOf(c.field, c.b, c.other) === terrain ? x : 1;
const fallen = ({ mon }: Battler) => Math.min(5, mon.fainted ?? 0);
const paradox =
  (name: string, on: (c: StatContext) => boolean): StatRule =>
  (c) =>
    (on(c) || c.b.item === 'Booster Energy' || isOn(c.b, name)) && c.stat === bestStat(c.b, c.other)
      ? c.stat === 'spe'
        ? 1.5
        : 1.3
      : 1;

const STAT_RULES: ReadonlyMap<string, readonly StatRule[]> = (() => {
  const groups: [string, StatRule][] = [
    [
      'Swift Swim/Seaborne/Way of Swiftness/Breakwater/Atlantic Ruler/Propeller Tail',
      inSky('Rain', 1.5, 'spe'),
    ],
    ['Chlorophyll/Big Leaves/Rite Of Spring', inSky('Sun', 1.5, 'spe')],
    ['Solar Power/Big Leaves/Rite Of Spring', attackInSky('Sun')],
    ['Raging Storm', attackInSky('Rain')],
    ['Sand Force/Sand Bender/Sand Fiend', attackInSky('Sand')],
    ['Whiteout', attackInSky('Hail')],
    ['Ectoplasm', attackInSky('Fog')],
    ['Huge Power', boost(2, 'atk')],
    ['Cryptic Power/Pure Power', boost(2, 'spa')],
    ["Majestic Bird/Aurora's Gale", boost(1.5, 'spa')],
    ['Dead Power', boost(1.5, 'atk')],
    ['Polarity', (c) => (c.stat === bestStat(c.b, c.other) ? 1.3 : 1)],
    ['Marvel Scale', ({ b, stat }) => (stat === 'def' && statused(b) ? 1.5 : 1)],
    ['Unburden', switched('Unburden', boost(2, 'spe'))],
    ['Sugar Rush', switched('Sugar Rush', boost(2, 'spe'))],
    ['Quick Feet', ({ b, stat }) => (stat === 'spe' && statused(b) ? 1.5 : 1)],
    ['Slow Start', switched('Slow Start', boost(0.5, 'atk', 'spa', 'spe'))],
    ['Flower Gift', inSky('Sun', 1.5, 'spa', 'spd')],
    [
      'Defeatist',
      ({ b, stat }) =>
        (stat === 'atk' || stat === 'spa') && b.hp <= Math.floor(b.maxHp / 3) ? 0.5 : 1,
    ],
    ['Light Metal', boost(1.3, 'spe')],
    ['Flare Boost', ({ b, stat }) => (stat === 'spa' && b.status === 'brn' ? 1.5 : 1)],
    ['Sand Rush', inSky('Sand', 1.5, 'spe')],
    ['Slush Rush/Glacial Ghost/Ice Picks', inSky('Hail', 1.5, 'spe')],
    ['Thermal Slide', inSky('Hail', 1.5, 'spe')],
    ['Thermal Slide', inSky('Sun', 1.5, 'spe')],
    ['Ethereal Rush', inSky('Fog', 1.5, 'spe')],
    ['Abominable Monster', inSky('Hail', 1.5, 'spd')],
    ['Grass Pelt', onTerrain('Grassy', 1.5, 'def')],
    ['Flower Necklace', onTerrain('Grassy', 1.5, 'spd')],
    ['Hadron Engine', onTerrain('Electric', 4 / 3, 'spa')],
    ['Orichalcum Pulse', inSky('Sun', 4 / 3, 'atk')],
    ['Surge Surfer', anyTerrain('Electric', 1.5, 'spe')],
    ['Jungle Fever', anyTerrain('Grassy', 1.5, 'spe')],
    ['Biofilm', anyTerrain('Toxic', 1.5, 'spd')],
    ['Lead Coat/Chrome Coat', boost(0.9, 'spe')],
    ['Terastal Treasure', boost(0.8, 'spe')],
    ['Thick Blubber', boost(0.5, 'spe')],
    ['Protosynthesis', paradox('Protosynthesis', (c) => c.sky === 'Sun')],
    ['Quark Drive', paradox('Quark Drive', (c) => terrainOf(c.field, c.b, c.other) === 'Electric')],
    ['Supreme Overlord', (c) => boost(1 + fallen(c.b) / 10, 'atk', 'spa')(c)],
    ['Soul Harvest', (c) => (c.stat === 'spe' ? 1 : 1 + fallen(c.b) / 20)],
    [
      'Last Stand',
      ({ b, stat }) =>
        stat === 'def' || stat === 'spd' ? 1 + (0.6 * (b.maxHp - b.hp)) / b.maxHp : 1,
    ],
    [
      'Rat King',
      ({ b }) =>
        Object.values(b.mon.species.baseStats).reduce((sum, stat) => sum + stat, 0) < 400 ? 1.5 : 1,
    ],
  ];
  const map = new Map<string, StatRule[]>();
  for (const [names, rule] of groups)
    for (const name of names.split('/')) map.set(name, [...(map.get(name) ?? []), rule]);
  return map;
})();

/** They lower a stat of every other Pokémon, once, but for those that have the same */
const RUIN: Readonly<Record<string, StatId>> = {
  ...{ 'Tablets Of Ruin': 'atk', 'Vessel Of Ruin': 'spa', 'Sword Of Ruin': 'def' },
  ...{ 'Sword of Damnation': 'def', 'Beads Of Ruin': 'def' },
};
const isMega = ({ mon }: Battler) => /\b(Mega|Primal)\b/.test(mon.species.name);

/** What the abilities of both sides do to a stat */
function withAbilities(
  value: number,
  b: Battler,
  stat: StatId,
  other: Battler,
  field: FieldState,
  own: readonly string[],
): number {
  const c = {
    ...{ b, stat, other, field },
    sky: skyFor(b, field, other),
    terrain: terrainFor(b, field, other),
  };
  for (const name of own)
    for (const rule of STAT_RULES.get(name) ?? []) value = Math.floor(value * rule(c) + 1e-9);
  const ruins = (x: Battler) => x.abilities.some((name) => RUIN[name] === stat);
  if (ruins(other) && !ruins(b)) value = Math.floor(value * 0.75);
  if (has(other, 'Eternal Flower') && !has(b, 'Eternal Flower') && isMega(b))
    value = Math.floor(value * 0.8);
  return value;
}

/** Its Speed, without its item nor its stage */
function innerSpeed(b: Battler, other: Battler, field: FieldState): number {
  let speed = withAbilities(b.raw.spe, b, 'spe', other, field, b.abilities);
  for (const name of ['Violent Rush', 'Rapid Response', 'Showdown Mode'])
    if (has(b, name) && isOn(b, name)) speed = Math.floor((speed * 150) / 100);
  if (b.status === 'par' && !has(b, 'Quick Feet')) speed = Math.floor(speed / 2);
  return speed;
}

function fullSpeed(b: Battler, other: Battler, field: FieldState): number {
  let speed = innerSpeed(b, other, field);
  if (b.side.tailwind) speed *= 2;
  if (POWER_ITEMS.test(b.item)) speed = Math.floor(speed / 2);
  else if (b.item === 'Choice Scarf') speed = Math.floor((speed * 150) / 100);
  else if (b.item === 'Quick Powder' && b.mon.species.name === 'Ditto') speed *= 2;
  return staged(speed, stageOf(b, 'spe', other));
}

const COOL_BURN = [
  ...['Guts', 'Heatproof', 'Flare Boost', 'Iron Giant', 'Rage Point', 'Thermal Entropy'],
  ...['Droideka', 'Thermal Dweller'],
];

interface StatOptions {
  /** Added: this share of another stat, in % */
  plus?: Readonly<Partial<Record<StatId, number>>>;
  attacking: boolean;
  /** Critical hit, or a move that ignores the stages */
  crit: boolean;
  unaware: boolean;
}

function battleStat(
  hit: Pick<Hit, 'user' | 'target' | 'field' | 'facts' | 'breaks'>,
  b: Battler,
  stat: StatId,
  { plus, attacking, crit, unaware: ignored }: StatOptions,
  secondary = false,
): number {
  const { user, target, field, facts } = hit;
  const other = b === user ? target : user;
  let value = b.raw[stat];
  if (stat === 'atk') {
    for (const name of ['Violent Rush', 'Showdown Mode'])
      if (has(b, name) && isOn(b, name)) value = Math.floor((value * 6) / 5);
    if (['Readied Action', 'Demolitionist'].some((name) => has(b, name) && isOn(b, name)))
      value *= 2;
    if (b.status === 'brn' && facts.effect !== 'FACADE' && !has(b, ...COOL_BURN))
      value = Math.floor(value / 2);
  } else if (stat === 'spa') {
    if (has(b, 'Rapid Response') && isOn(b, 'Rapid Response')) value = Math.floor((value * 6) / 5);
    if (b.status === 'frz' && facts.effect !== 'FACADE' && !has(b, 'Determination', 'Rage Point'))
      value = Math.floor(value / 2);
  } else if (stat === 'def') {
    if (b.types.includes('Ice') && skyFor(b, field, other) === 'Hail')
      value = Math.floor((value * 3) / 2);
  } else if (stat === 'spd') {
    if (b.types.includes('Rock') && skyFor(b, field, other) === 'Sand')
      value = Math.floor((value * 3) / 2);
  } else {
    value = innerSpeed(b, other, field);
    if (secondary && b.side.tailwind) value *= 2;
  }
  // The game counts the abilities that change the Speed a second time here
  const own = b === target ? standing(hit as Hit) : b.abilities;
  value = withAbilities(value, b, stat, other, field, own);

  let stage = ignored ? 0 : stageOf(b, stat, other);
  if (crit && !ignored) stage = attacking ? Math.max(0, stage) : Math.min(0, stage);
  if (!secondary && plus) {
    if (stat !== 'spe' && plus[stat]) value = Math.floor((value * (100 + plus[stat])) / 100);
    if (stat === 'spe' && plus.spe) value = staged(value, stage);
    for (const [name, share] of Object.entries(plus) as [StatId, number][])
      if (name !== stat || stat === 'spe')
        value += Math.floor(
          (battleStat(hit, b, name, { attacking, crit, unaware: ignored }, true) * share) / 100,
        );
    if (stat === 'spe' && plus.spe) return value;
  }
  return staged(value, stage);
}

const LIGHT_BALL: Readonly<Record<string, number>> = { Pikachu: 2, Pichu: 2, Raichu: 1.5 };
const BASE_NAME = (b: Battler) => b.mon.species.name;

function attackStat(hit: Hit): number {
  const { user, target, physical, facts, field } = hit;
  let stat: StatId = physical ? 'atk' : 'spa';
  let owner = user;
  let ignored = unaware(target, standing(hit));
  const plus: Partial<Record<StatId, number>> = {};
  const add = (name: StatId, share: number) => (plus[name] = (plus[name] ?? 0) + share);
  const touches = !!hit.move.traits.flags?.includes('contact');
  if (facts.effect === 'FOUL_PLAY') {
    owner = target;
    ignored = unaware(user, user.abilities);
  } else if (facts.effect === 'BODY_PRESS') stat = 'def';
  else
    for (const name of user.abilities)
      switch (name) {
        case 'Ancient Idol':
          stat = physical ? 'def' : 'spd';
          break;
        case 'Juggernaut':
        case 'Iron Giant':
        case 'Sumo Guard':
        case 'Sand Titan':
          if (touches) add('def', 20);
          break;
        case 'Speed Force':
          if (touches) add('spe', 20);
          break;
        case 'Power Core':
        case 'Unstable Core':
          add(physical ? 'def' : 'spd', 20);
          break;
        case 'Momentum':
          if (touches) stat = 'spe';
          break;
        case 'Impulse':
          if (!touches) stat = 'spe';
          break;
        case 'Equinox': {
          const options = { attacking: true, crit: hit.crit, unaware: ignored };
          const [atk, spa] = (['atk', 'spa'] as const).map((s) =>
            battleStat(hit, user, s, options),
          );
          if (atk !== spa) stat = atk > spa ? 'atk' : 'spa';
          break;
        }
        case 'Terminal Velocity':
          if (!physical) add('spe', 20);
          break;
        case 'Slipstream':
        case 'Max Acceleration':
        case 'Mach 3':
          add('spe', 20);
          break;
        case 'Mind Crunch':
        case 'Megabite':
        case 'Gnashing Cannon':
          if (flagged(hit, 'bite')) stat = 'spa';
          break;
        case 'Magical Fists':
          if (flagged(hit, 'punch')) stat = 'spa';
          break;
        case 'Best Offense':
        case 'Magus Blades':
          if (flagged(hit, 'slicing')) add('def', 20);
          break;
      }
  const crit = hit.crit || facts.effect === 'LASH_OUT';
  const value = battleStat(hit, owner, stat, { plus, attacking: true, crit, unaware: ignored });
  let modifier = 1024;
  if (target.types.includes('Ghost') && skyFor(target, field, user) === 'Fog')
    modifier = times(modifier, 0.8);
  const name = BASE_NAME(user);
  const x =
    user.item === 'Choice Band'
      ? physical && 1.5
      : user.item === 'Choice Specs'
        ? !physical && 1.5
        : user.item === 'Thick Club'
          ? physical && /^(Cubone|Marowak)/.test(name) && 2
          : user.item === 'DeepSeaTooth'
            ? !physical && name === 'Clamperl' && 2
            : user.item === 'Leek'
              ? physical && /^Farfetch/.test(name) && 2
              : user.item === 'Light Ball' &&
                (LIGHT_BALL[name] ?? (/^Pikachu/.test(name) ? 1.6 : /^Pichu/.test(name) && 2));
  if (x) modifier = times(modifier, x);
  return mul(modifier, value);
}

const isLati = (b: Battler) => /^Lati[ao]s/.test(BASE_NAME(b));

function defenseStat(hit: Hit): number {
  const { user, target, physical, facts, crit } = hit;
  const options = {
    attacking: false,
    crit: crit || !!facts.ignoresBoosts,
    unaware: unaware(user, user.abilities),
  };
  const weaker = (): StatId | null => {
    const [def, spd] = (['def', 'spd'] as const).map((s) => battleStat(hit, target, s, options));
    return def === spd ? null : def < spd ? 'def' : 'spd';
  };
  let stat: StatId | null = null;
  const plus: Partial<Record<StatId, number>> = {};
  for (const name of user.abilities)
    switch (name) {
      case 'Power Fists':
        if (flagged(hit, 'punch')) stat = 'spd';
        break;
      case 'Power Shoes':
        if (flagged(hit, 'kick')) stat = 'spd';
        break;
      case 'Exploit Weakness':
      case 'Relentless':
        if (statused(target)) stat = weaker() ?? stat;
        break;
      case 'Deadeye':
      case "Hunter's Mark":
        if (crit) stat = weaker() ?? stat;
        break;
      case 'Roundhouse':
        if (flagged(hit, 'kick')) stat = weaker() ?? stat;
        break;
      case 'Soul Crusher':
        if (flagged(hit, 'hammer')) stat = 'spd';
        break;
      case 'Photon Burst':
        if (flagged(hit, 'light')) stat = 'def';
        break;
    }
  if (!stat) {
    if (has(target, 'Tangled Feet') && isOn(target, 'Tangled Feet')) stat = 'spe';
    if (has(target, 'Blur') && contact(hit)) stat = 'spe';
    if (has(target, 'Elude') && !contact(hit)) stat = 'spe';
    if (has(target, 'Sleek Scales')) plus.spe = 15;
  }
  stat ??=
    facts.split === 'HITS_SPDEF' ? 'spd' : facts.split === 'HITS_DEF' || physical ? 'def' : 'spd';
  const value = battleStat(hit, target, stat, { ...options, plus });
  const x =
    target.item === 'Eviolite'
      ? !!target.mon.evolves && 1.5
      : target.item === 'Assault Vest'
        ? stat === 'spd' && 1.5
        : target.item === 'Tactical Vest'
          ? stat === 'def' && 1.5
          : target.item === 'DeepSeaScale'
            ? stat === 'spd' && BASE_NAME(target) === 'Clamperl' && 2
            : target.item === 'Soul Dew'
              ? stat === 'spd' && isLati(target) && 1.5
              : target.item === 'Metal Powder' &&
                stat === 'def' &&
                BASE_NAME(target) === 'Ditto' &&
                2;
  return mul(x ? times(1024, x) : 1024, value);
}

// ---------- Type of a move, and how effective it is ----------
const ATE: Readonly<Record<string, string>> = {
  ...{ Refrigerate: 'Ice', Pixilate: 'Fairy', Aerilate: 'Flying', Steelworker: 'Steel' },
  ...{ Galvanize: 'Electric', Immolate: 'Fire', 'Fighting Spirit': 'Fighting' },
  ...{ Tectonize: 'Ground', Hydrate: 'Water', Intoxicate: 'Poison', Pollinate: 'Bug' },
  ...{ Spectralize: 'Ghost', Mineralize: 'Rock', Draconize: 'Dragon', 'Atomic Burst': 'Electric' },
  ...{ Emanate: 'Psychic', Fertilize: 'Grass', Unicorn: 'Fairy', Deviate: 'Dark' },
  ...{ 'Stainless Steel': 'Steel', 'Draconic Might': 'Dragon', 'Molten Coat': 'Rock' },
  ...{ 'Lead Claws': 'Rock', 'Mob Boss': 'Dark', "Warrior's Spear": 'Fighting' },
  ...{ 'Butterfly Wings': 'Bug', 'Guerilla Fighter': 'Fighting', 'Solar Flare': 'Fire' },
  ...{ 'Thermal Dweller': 'Fire', 'Spectral Shroud': 'Ghost', Enlightened: 'Psychic' },
  ...{ 'Steel Beetle': 'Bug', 'Sludgy Mix': 'Poison', 'Twinkle Toes': 'Fairy' },
  ...{ Qigong: 'Fighting', 'High Rise': 'Steel' },
};
/** Normal sound moves only */
const SINGERS: Readonly<Record<string, string>> = {
  ...{ 'Liquid Voice': 'Water', 'Sand Song': 'Ground', Banshee: 'Ghost', 'Snow Song': 'Ice' },
  ...{ 'Power Metal': 'Steel' },
};
/** What turns a type other than Normal into another */
const SWITCHES: Readonly<Record<string, readonly [string, string]>> = {
  ...{ Crystallize: ['Rock', 'Ice'], Superconductor: ['Steel', 'Electric'] },
  ...{ 'Cosmic Wings': ['Flying', 'Fairy'] },
};
const CHLOROPLAST = ['Chloroplast', 'Solar Flare', 'Big Leaves', 'Mega Sol'];
const SKY_TYPES: Readonly<Partial<Record<Sky, string>>> = {
  ...{ Rain: 'Water', Sun: 'Fire', Sand: 'Rock', Hail: 'Ice', Fog: 'Ghost' },
};
const MASKS: Readonly<Record<string, string>> = {
  ...{ Hearthflame: 'Fire', Wellspring: 'Water', Cornerstone: 'Rock' },
};

function typeOf(
  user: Battler,
  target: Battler,
  field: FieldState,
  move: Move,
  facts: MoveFacts,
): { type: string; converted: boolean } {
  const set = (type: string | undefined) => (type ? { type, converted: false } : null);
  const given = () => {
    if (move.name === 'Struggle') return 'Normal';
    if (move.name === 'Raging Bull') {
      const breed = /(Combat|Blaze|Aqua) Breed/.exec(BASE_NAME(user))?.[1];
      return breed && { Combat: 'Fighting', Blaze: 'Fire', Aqua: 'Water' }[breed];
    }
    if (facts.effect === 'WEATHER_BALL') {
      if (has(user, ...CHLOROPLAST)) return 'Fire';
      if (has(user, 'Aurora Borealis')) return 'Ice';
      return SKY_TYPES[skyOf(field, user, target) ?? 'Strong Winds'];
    }
    if (move.traits.hiddenPower)
      return user.mon.hiddenPower ?? hiddenPowerType(user.mon.ivs) ?? undefined;
    switch (facts.effect) {
      case 'CHANGE_TYPE_ON_ITEM':
        return user.held.effect === (move.name === 'Judgment' ? 'PLATE' : 'MEMORY')
          ? user.held.type
          : undefined;
      case 'REVELATION_DANCE':
      case 'SPIT_UP':
        return user.types[0];
      case 'IVY_CUDGEL':
        return MASKS[/Hearthflame|Wellspring|Cornerstone/.exec(BASE_NAME(user))?.[0] ?? ''];
      case 'SYNCHRONOISE':
        return user.mon.species.types[1]?.name ?? user.types[0];
      case 'NATURAL_GIFT':
        return user.held.gift?.[1] as string | undefined;
      case 'TERRAIN_PULSE':
        return TERRAIN_TYPES[terrainFor(user, field, target) ?? ''];
    }
    return undefined;
  };
  const found = set(given());
  if (found) return found;
  const own = move.type.name;
  for (const name of user.abilities) {
    if (name === 'Normalize') return { type: 'Normal', converted: false };
    if (ATE[name] && own === 'Normal') return { type: ATE[name], converted: true };
    if (SINGERS[name] && own === 'Normal' && move.traits.flags?.includes('sound'))
      return { type: SINGERS[name], converted: false };
    if (SWITCHES[name]?.[0] === own) return { type: SWITCHES[name][1], converted: true };
  }
  return { type: own, converted: false };
}

const NATURAL_STAB: Readonly<Record<string, readonly string[]>> = {
  'Aurora Borealis': ['Ice'],
  ...{ Amphibious: ['Water'], 'Hand Barnacles': ['Water'], 'Old Mariner': ['Water'] },
  // Its text says Poison, the source gives the Water of Amphibious
  'Acidic Slime': ['Water'],
  ...{ 'Lunar Eclipse': ['Dark', 'Fairy'], 'Moon Spirit': ['Dark', 'Fairy'] },
  ...{ 'Tender Affection': ['Fairy'], 'Storm Cloud': ['Electric'] },
};
const EVERY_STAB = [
  ...['Protean', 'RKS System', 'Libero', 'Mystic Power', 'Prismatic Fur', 'Arcane Force'],
  ...['Pattern Change', 'Unown Power', 'Versatile'],
];

/** ×1, ×1.5 or ×2 */
function stab({ user, target, type, move }: Hit): number {
  if (move.name === 'Struggle' || has(target, 'Relic Stone')) return 1;
  const own =
    user.types.includes(type) ||
    has(user, ...EVERY_STAB) ||
    user.abilities.some((name) => ATE[name] === type || NATURAL_STAB[name]?.includes(type));
  return !own ? 1 : has(user, 'Adaptability', 'RKS System', 'Waterborne') ? 2 : 1.5;
}

const chart = (type: string, target: string) =>
  (CHART.get(toID(type))?.effectiveness as Readonly<Record<string, number>> | undefined)?.[
    target
  ] ?? 1;

const CORROSIVE = [
  ...['Corrosion', 'Pyroclastic Flow', 'Trash Heap', 'Acidic Slime', 'Tummyache', 'Sour Apple'],
];

/** What the abilities of the user change to one type matchup */
function matchup(hit: Hit, on: string): number {
  const { user, target, field, type, facts, move } = hit;
  const strongly = superEffective(field);
  let value = fp(chart(type, on));
  let changed = false;
  for (const name of user.abilities) {
    if (changed) break;
    const set = (when: boolean, to: number) => {
      if (when && !changed) [value, changed] = [to, true];
    };
    switch (name) {
      case 'Normalize':
        set(type === 'Normal' && value > 0 && value < 1024, 1024);
        break;
      case 'Scrappy':
      case "Mind's Eye":
      case 'Blind Rage':
      case 'Bird of Prey':
        set(['Normal', 'Fighting'].includes(type) && on === 'Ghost' && !value, 1024);
        break;
      case 'Overwhelm':
        set(type === 'Dragon' && on === 'Fairy' && !value, 1024);
        break;
      case 'Draconize':
      case 'Draconic Might':
        set(user.types.includes('Dragon') && type === 'Dragon' && on === 'Fairy' && !value, 1024);
        break;
      case 'Phantom Pain':
      case 'Soul Devourer':
        set(type === 'Ghost' && on === 'Normal' && !value, 1024);
        break;
      case 'Corrupted Mind':
        if (type === 'Psychic') value = Math.max(1024, value);
        break;
      case "Angel's Wrath":
        set(move.name === 'Poison Sting' && on === 'Steel', strongly);
        set(move.name === 'Electroweb' && on === 'Ground', strongly);
        break;
    }
    set(CORROSIVE.includes(name) && type === 'Poison' && on === 'Steel', strongly);
    set(
      ['Molten Down', 'Magma Eater', 'Pyroclastic Flow'].includes(name) &&
        type === 'Fire' &&
        on === 'Rock',
      strongly,
    );
    set(
      ['Ground Shock', 'Overclock'].includes(name) &&
        type === 'Electric' &&
        on === 'Ground' &&
        !value,
      512,
    );
    set(
      ['Overcharge', 'Depravity', 'Overclock'].includes(name) &&
        type === 'Electric' &&
        on === 'Electric',
      strongly,
    );
  }
  if (!changed && !value && target.item === 'Ring Target') value = 1024;
  if (type === 'Ground' && on === 'Flying' && !value && onGround(target, field)) value = 1024;
  if (facts.vs === on) value = 2048;
  if (facts.effect === 'IGNORE_TYPE_IMMUNITY' && !value) value = 1024;
  if (on === 'Flying' && value >= 2048 && skyOf(field, user, target) === 'Strong Winds')
    value = 1024;
  return value;
}

/** 1024: neutral */
function effectiveness(hit: Hit): number {
  const { user, target, field, type, move, facts } = hit;
  if (move.name === 'Struggle') return 1024;
  const each = target.types.map((on) => matchup(hit, on));
  let value = each.reduce(mul, 1024);
  if (field.hell) value = value === 2048 ? 1536 : value === 4096 ? 2560 : value;
  const abilities = standing(hit);
  if (type === 'Ground' && value && !held(target, field) && floats(target, abilities)) value = 0;
  const reaches = move.name === 'Thousand Arrows' || move.name === 'Mud Bomb';
  if (reaches && type === 'Ground' && !value && !onGround(target, field)) value = 1024;
  const strongly = superEffective(field);
  const soft = () => (value >= 1024 ? 512 : value);
  for (const name of [...abilities, ...user.abilities.filter((n) => FROM_USER.has(n))])
    switch (name) {
      case 'Wonder Guard':
        if (value < strongly) value = 0;
        break;
      case 'Steelworker':
      case 'Stainless Steel':
      case 'High Rise':
        if (abilities.includes(name) && target.types.includes('Steel'))
          if (type === 'Dark' || type === 'Ghost') value = Math.floor(value / 2);
        break;
      case 'Mountaineer':
        if (type === 'Rock') value = 0;
        break;
      case 'Gifted Mind':
        if (['Bug', 'Ghost', 'Dark'].includes(type)) value = 0;
        break;
      case 'Tera Shell':
      case 'Teraform Zero':
        if (fullHp(target)) value = soft();
        break;
      case 'Soothsayer':
        if (isOn(target, 'Soothsayer')) value = soft();
        break;
      case 'Bone Zone':
        if (facts.bone && value < 1024) {
          if (!value) value = each.reduce((total, x) => (x ? mul(total, x) : total), 1024);
          if (value < 1024) value = mul(value, strongly);
        }
        break;
      case 'Desert Spirit':
        if (!value && type === 'Ground' && !onGround(target, field) && lateGame(hit) === 'Sand')
          value = 1024;
        break;
      case 'Unown Power':
        if (['Hidden Power', 'Secret Power'].includes(move.name)) value = Math.max(value, strongly);
        break;
      case 'Foggy Eye':
        if (abilities.includes(name) && type === 'Ghost' && skyBelow(hit) === 'Fog')
          value = Math.min(value, 512);
        break;
    }
  return value;
}
const FROM_USER = new Set(['Bone Zone', 'Desert Spirit', 'Unown Power']);

// ---------- What stops a move ----------
const ABSORBS: Readonly<Record<string, readonly string[]>> = {
  Electric: ['Volt Absorb', 'Lightning Rod', 'Motor Drive', 'Lightning Aspect'],
  Water: [
    ...['Water Absorb', 'Dry Skin', 'Storm Drain', 'Evaporate', 'Elemental Vortex', 'Reservoir'],
  ],
  Fire: [...['Flash Fire', 'Well Baked Body', 'Elemental Vortex', 'Heat Sink', 'Fire Aspect']],
  ...{ Dark: ['Justified', 'Radiance'], Grass: ['Sap Sipper'], Flying: ['Aerodynamics'] },
  ...{ Poison: ['Poison Absorb'], Ice: ['Ice Dew', 'Packed Ice'], Ground: ['Earth Eater'] },
  Rock: ['Molten Core'],
};
const NO_PRIORITY = [
  ...['Queenly Majesty', 'Dazzling', 'Armor Tail', 'Royal Decree', 'Empress', 'Lucha Libre'],
  'Dazzling Wings',
];

function stopped(hit: Hit): boolean {
  const { user, target, field, type, move, facts, priority } = hit;
  const names = standing(hit);
  const any = (...list: string[]) => list.some((name) => names.includes(name));
  if (any(...(ABSORBS[type] ?? []))) return true;
  if (type === 'Dark' && has(user, 'Radiance')) return true;
  if (move.traits.flags?.includes('air') && any('Wind Rider')) return true;
  if (flagged(hit, 'sound') && any('Soundproof', 'Parroting', 'Noise Cancel')) return true;
  if (facts.ballistic && any('Bulletproof', 'Chestnut Shield')) return true;
  if (facts.weather && any('Delta Stream', 'Weather Control')) return true;
  if (priority > 0) {
    if (any(...NO_PRIORITY) || terrainFor(target, field, user) === 'Psychic') return true;
    const sky = skyBelow(hit);
    if (sky === 'Sand' && any('Sand Guard', 'Sepia Lens', 'Sand Fiend')) return true;
    if (sky === 'Sun' && any('Sun Basking')) return true;
  }
  // Primal weathers put out the moves of the other type
  const sky = skyOf(field, user, target);
  const primal = (...names: string[]) => has(user, ...names) || has(target, ...names);
  return (
    (type === 'Fire' &&
      sky === 'Rain' &&
      (field.weather === 'Heavy Rain' || primal('Primordial Sea'))) ||
    (type === 'Water' && sky === 'Sun' && primal('Desolate Land', 'Blistering Sun'))
  );
}

const GALE: Readonly<Record<string, string>> = {
  ...{ 'Gale Wings': 'Flying', 'Flaming Soul': 'Fire', 'Flame Bubble': 'Fire' },
  ...{ 'Frozen Soul': 'Ice', 'Volt Rush': 'Electric', 'Early Grave': 'Ghost' },
  ...{ 'Stygian Rush': 'Dark', 'Tidal Rush': 'Water', 'Pretty Privilege': 'Fairy' },
  ...{ 'Bush Rush': 'Grass', 'Guerilla Fighter': 'Grass' },
};

function priorityOf(hit: Hit): number {
  const { user, target, field, move, type } = hit;
  let { priority } = move;
  for (const name of user.abilities) {
    const quick =
      (GALE[name] === type && fullHp(user)) ||
      (name === 'Galeforce Wings' && type === 'Flying') ||
      (name === 'Blitz Boxer' && flagged(hit, 'punch') && fullHp(user)) ||
      (name === 'Presto' && flagged(hit, 'sound') && fullHp(user)) ||
      (name === 'Perfectionist' && !!move.power && move.power <= 25) ||
      (name === 'Opportunist' && target.hp <= Math.floor(target.maxHp / 2));
    if (quick) priority++;
    if (name === 'Triage' && move.traits.flags?.includes('heal')) priority += 3;
    if (['Sighting System', 'Iron Barrage'].includes(name) && move.accuracy && move.accuracy < 80)
      priority -= 3;
    if (name === 'Temporal Rupture' && move.name === 'Roar of Time') priority = 0;
  }
  if (move.name === 'Grassy Glide' && terrainFor(user, field, target) === 'Grassy') priority++;
  if (move.name === 'Thief' && !user.item && target.item) priority++;
  return priority;
}

// ---------- Power ----------
const step = (value: number, limits: readonly number[], powers: readonly number[]) =>
  powers[limits.filter((limit) => value >= limit).length];
const rises = ({ mon }: Battler, sign: 1 | -1) =>
  Object.values(mon.boosts).reduce((sum, stage) => sum + Math.max(0, stage * sign), 0);

function weightOf(b: Battler): number {
  // Some of its own Pokémon weigh nothing in the game
  let weight = Math.round((b.mon.species.weight ?? 0) * 10);
  for (const name of b.abilities) {
    if (name === 'Heavy Metal') weight *= 2;
    if (name === 'Light Metal') weight = Math.floor(weight / 2);
    if (['Lead Coat', 'Terastal Treasure', 'Chrome Coat'].includes(name)) weight *= 3;
  }
  if (b.item === 'Float Stone') weight = Math.floor(weight / 2);
  return Math.max(1, weight);
}

/** The power that the move has in this battle, before what makes it stronger */
function basePower(hit: Hit, speeds: readonly [number, number]): number {
  const { user, target, field, move, facts, first } = hit;
  let power = move.power ?? 0;
  const sky = lateGame(hit);
  switch (facts.effect) {
    case 'LOW_KICK':
      power = step(weightOf(target), [100, 250, 500, 1000, 2000], [20, 40, 60, 80, 100, 120]);
      break;
    case 'HEAT_CRASH':
      power = [40, 40, 60, 80, 100, 120][
        Math.min(5, Math.floor(weightOf(user) / weightOf(target)))
      ];
      break;
    case 'WEATHER_BALL':
      if (has(user, ...CHLOROPLAST, 'Aurora Borealis') || skyOf(field, user, target)) power *= 2;
      break;
    case 'NATURAL_GIFT':
      power = (user.held.gift?.[0] as number | undefined) ?? 0;
      break;
    case 'WAKE_UP_SLAP':
      if (asleep(target)) power *= 2;
      break;
    case 'SMELLINGSALT':
      if (target.status === 'par') power *= 2;
      break;
    case 'ERUPTION':
      power = Math.max(1, Math.floor((user.hp * power) / user.maxHp));
      break;
    case 'PUNISHMENT':
      power = Math.min(200, 60 + 20 * rises(target, 1));
      break;
    case 'STORED_POWER':
      power += 20 * rises(user, 1);
      break;
    case 'LASH_OUT':
      power = Math.min(140, power + 20 * rises(user, -1));
      break;
    case 'ELECTRO_BALL':
      power = [40, 60, 80, 120, 150][Math.min(4, Math.floor(speeds[0] / speeds[1]))];
      break;
    case 'GYRO_BALL':
      power = Math.min(150, Math.floor((25 * speeds[1]) / speeds[0]) + 1);
      break;
    case 'HEX':
      if (statused(target)) power *= 2;
      break;
    case 'INFERNAL_PARADE':
      if (statused(target)) power = Math.floor(power * 1.5);
      break;
    case 'TERRAIN_PULSE':
      if (ground(hit)) power *= 2;
      break;
    case 'RISING_VOLTAGE':
      if (terrainFor(target, field, user) === 'Electric') power *= 2;
      break;
    case 'EXPANDING_FORCE':
      if (ground(hit) === 'Psychic') power = 120;
      break;
    case 'MISTY_TERRAIN_BOOST':
      if (ground(hit) === 'Misty') power = Math.floor(power * 1.3);
      break;
    case 'ELECTRIC_TERRAIN_BOOST':
      if (ground(hit) === 'Electric') power = Math.floor(power * 1.5);
      break;
    case 'GRAV_APPLE':
      if (field.gravity) power = Math.floor(power * 1.5);
      break;
    case 'ACROBATICS':
      if (!user.item || user.held.effect === 'GEMS') power = Math.floor(power * 1.5);
      break;
    case 'BOLT_BEAK':
      if (first) power *= 2;
      break;
    case 'PAYBACK':
      if (!first) power *= 2;
      break;
    case 'FOG':
      if (sky === 'Fog') power *= facts.by ?? 1;
      break;
    case 'BLEED':
      if (target.status === 'bld') power = Math.floor(power * (facts.by ?? 1));
      break;
    case 'FAINTED_MON_BOOST':
      power += 10 * (user.mon.fainted ?? 0);
      break;
  }
  if (move.name === 'Fling' && user.item === 'Iron Ball') power = 130;
  // The one that comes out most often
  if (move.name === 'Magnitude') power = 70;
  if (move.name === 'Beat Up') power = Math.floor(user.mon.species.baseStats.atk / 10) + 5;
  if (move.name === 'Water Shuriken') {
    if (BASE_NAME(user) === 'Ash-Greninja') power = 20;
    else if (has(user, 'Giant Shuriken')) power = 100;
  }
  if (move.name === 'Dragon Darts' && has(user, 'Parental Bond')) power = Math.floor(power * 1.25);
  if (move.name === 'Dream Invasion' && target.status === 'slp') power *= 2;
  if (move.name === 'Flying Press' && has(user, 'Wrestle Showman')) power += 10;
  if (move.name === 'Roar of Time' && has(user, 'Temporal Rupture')) power = 100;
  if (has(user, "Angel's Wrath")) power = ANGEL[move.name] ?? power;
  return power;
}
const ANGEL: Readonly<Record<string, number>> = {
  ...{ Tackle: 100, 'Poison Sting': 120, Electroweb: 155, 'Bug Bite': 140 },
};
const CHARGED = ['Generator', 'Electromorphosis', 'Wind Power', 'Energized'];

function finalPower(hit: Hit): number {
  const { user, target, field, facts, physical, type, power } = hit;
  const { effect, strength = 0, type: boosted } = user.held;
  let modifier = 1024;
  const by = (when: unknown, x: number) => {
    if (when) modifier = times(modifier, x);
  };
  by(facts.vsMega && isMega(target), 2);
  const item = 1 + strength / 100;
  by(effect === 'MUSCLE_BAND' && physical, item);
  by(effect === 'WISE_GLASSES' && !physical, item);
  by(effect === 'SOUL_DEW' && !physical && isLati(user), item);
  by(['GEMS', 'PLATE', 'TYPE_POWER'].includes(effect ?? '') && boosted === type, item);
  if (facts.effect === 'DOUBLE_DMG_IF_STATUS1')
    by(facts.status === 'STATUS1_PARALYSIS' ? target.status === 'par' : poisoned(target), 2);
  by(facts.effect === 'FACADE' && user.status && user.status !== 'slp', 2);
  const sky = lateGame(hit);
  by(
    facts.effect === 'SOLARBEAM' &&
      ['Hail', 'Sand', 'Rain', 'Fog'].includes(sky ?? '') &&
      !has(user, ...CHLOROPLAST),
    0.5,
  );
  by(facts.effect === 'KNOCK_OFF' && target.mon.item, 1.5);
  by(user.side.helpingHand, 1.5);
  by(type === 'Electric' && CHARGED.some((name) => has(user, name) && isOn(user, name)), 2);
  by(TERRAIN_TYPES[ground({ ...hit, field }) ?? ''] === type, 1.3);
  return mul(modifier, Math.max(1, power));
}

// ---------- Critical hits ----------
const NO_CRIT = [
  ...['Battle Armor', 'Bad Luck', 'Stalwart', 'Shell Armor', 'Dream State', 'Crust Coat'],
  ...['Crystalline Armor', 'Voltron', 'Shattered Armor', 'Faraday Cage', 'Toxic Shell'],
  ...['Fortress', 'Droideka'],
];

function critical(hit: Hit, wanted: boolean): boolean {
  const { user, target, move, facts, field } = hit;
  if (standing(hit).some((name) => NO_CRIT.includes(name))) return false;
  if (wanted || move.traits.crits) return true;
  if (facts.effect === 'FLAIL' && user.hp <= Math.floor(user.maxHp / 2)) return true;
  const helpless =
    poisoned(target) ||
    ['par', 'bld'].includes(target.status) ||
    target.mon.boosts.spe < 0 ||
    target.item === 'Iron Ball';
  return user.abilities.some(
    (name) =>
      (['Showdown Mode', 'Ambush', "Hunter's Mark"].includes(name) && isOn(user, name)) ||
      (['Merciless', 'Depravity', 'Relentless'].includes(name) && helpless) ||
      (['Fatal Precision', 'Final Blow', 'Flawless Precision'].includes(name) &&
        hit.effect >= superEffective(field)) ||
      (name === 'Heaven Asunder' && move.name === 'Spacial Rend') ||
      (name === 'Ape Shift' && BASE_NAME(user) === 'Slaking Mega Ape Shift'),
  );
}

/** Some abilities make a move that has one target hit both foes */
const hitsBoth = (hit: Hit) =>
  hit.field.doubles &&
  (!!hit.move.spread ||
    (has(hit.user, 'Sweeping Edge', 'Blademaster') && flagged(hit, 'slicing')) ||
    (has(hit.user, 'Artillery', 'Super Scope') && flagged(hit, 'pulse')) ||
    (has(hit.user, 'Amplifier', 'Bass Boosted', 'Wind Chimes') && flagged(hit, 'sound')));

// ---------- Several hits ----------
const BOND = [
  ...['Parental Bond', 'Hyper Aggressive', 'Raging Goddess', 'Balloon Blitz'],
  ...['Frenzied Phantom', 'Witch Broom', 'Ghost Frenzy'],
];
const HEADS = ['Multi-Headed', 'Hydra', 'Hand Barnacles', '3 > 1'];
const DESPITE_FORT_KNOX = new Set([...HEADS, 'Parental Bond', 'Familia Bond']);
const SKILL_LINK = ['Skill Link', "Kunoichi's Blade"];

/** One hit: what it multiplies the power, then the damage by */
type Strike = readonly [power: number, damage: number];
const repeat = (length: number): Strike[] => Array.from({ length }, () => [1, 1]);

/** An ability that makes any move hit 2 to 5 times */
const unrelenting = (user: Battler, move: Move) =>
  has(user, 'Unrelenting') && !move.traits.hits && !move.traits.single;

function strikes(hit: Hit, hits: number | undefined): Strike[] {
  const { user, target, move, facts, field } = hit;
  if (move.name === 'Water Shuriken') {
    if (BASE_NAME(user) === 'Ash-Greninja') return repeat(3);
    if (has(user, 'Giant Shuriken')) return repeat(1);
  }
  if (facts.effect === 'TRIPLE_KICK') return [1, 2, 3].map((x) => [x, 1]);
  const own = move.traits.hits;
  if (typeof own === 'number') return repeat(own);
  if (own)
    return repeat(has(user, ...SKILL_LINK) ? 5 : (hits ?? (user.item === 'Loaded Dice' ? 4 : 3)));

  const charged =
    facts.effect === 'SOLARBEAM' && (lateGame(hit) === 'Sun' || has(user, ...CHLOROPLAST));
  if (move.traits.single && !charged && !(has(user, 'Accelerate') && TWO_TURNS.has(move.name)))
    return repeat(1);
  if (hitsBoth(hit)) return repeat(1);
  const closed = has(target, ...FORT_KNOX);
  for (const name of user.abilities) {
    if (closed && !DESPITE_FORT_KNOX.has(name)) continue;
    const again = (...factors: number[]): Strike[] => factors.map((x) => [1, x]);
    if (BOND.includes(name)) return again(1, 0.25);
    if (HEADS.includes(name)) {
      const { heads } = user.mon.species;
      if (heads === 2) return again(1, 0.25);
      if (heads === 3) return again(1, 0.2, 0.15);
    }
    if (['Raging Boxer', 'Steel Beetle'].includes(name) && flagged(hit, 'punch'))
      return again(1, 0.4);
    if (['Primal Maw', 'Devourer', 'Metallic Jaws'].includes(name) && flagged(hit, 'bite'))
      return again(1, 0.4);
    if (name === 'Dual Wield' && (flagged(hit, 'pulse') || flagged(hit, 'slicing')))
      return again(0.7, 0.7);
    if (name === 'Raging Moth' && hit.type === 'Fire') return again(0.7, 0.7);
    if (name === 'Jackhammer' && flagged(hit, 'hammer')) return again(0.7, 0.7);
    if (name === 'Magus Blades' && flagged(hit, 'slicing')) return again(1, 0.6);
    if (name === 'Familia Bond') return again(1, 0.5);
    if (name === 'Ice Cold Hunter' && hit.type === 'Ice' && lateGame(hit) === 'Hail')
      return again(1, 1);
    // shortcut: a full team whose members are healthy, but for those that fainted
    if (name === 'Minion Control')
      return again(1, ...Array<number>(Math.max(0, 5 - (user.mon.fainted ?? 0))).fill(0.1));
    if (name === 'Unrelenting') return repeat(hits ?? 3);
  }
  return repeat(1);
}
const TWO_TURNS = new Set([
  ...['Solar Beam', 'Solar Blade', 'Skull Bash', 'Sky Attack', 'Meteor Beam', 'Electro Shot'],
  ...['Freeze Shock', 'Ice Burn', 'Fly', 'Dig', 'Dive', 'Bounce', 'Shadow Force'],
  ...['Phantom Force', 'Sky Drop'],
]);

// ---------- Damage ----------
const INFILTRATES = ['Infiltrator', 'Marine Apex', 'Duality', 'King of the Jungle'];
const BREAKS_SCREENS = ['Fighting Spirit', 'Qigong', "Warrior's Spear", 'Guerilla Fighter'];
const UNNERVE = [
  'Unnerve',
  'As One',
  'As One (Ice Rider)',
  'As One (Shadow Rider)',
  'Crowned King',
];
const RIPEN = ['Sugar Rush', 'Apple Cake', 'Ripen'];

function pastScreens(hit: Hit): boolean {
  const { user, type, facts } = hit;
  return (
    hit.crit ||
    facts.effect === 'BRICK_BREAK' ||
    has(user, ...INFILTRATES) ||
    (has(user, ...BREAKS_SCREENS) && user.types.includes('Fighting') && type === 'Fighting') ||
    (has(user, 'Demolitionist') && isOn(user, 'Demolitionist')) ||
    (has(user, 'Pinnacle Blade') && flagged(hit, 'slicing'))
  );
}

/** The Berry of the target halves this hit */
const eaten = ({ user, target, type, effect }: Hit) =>
  target.held.effect === 'RESIST_BERRY' &&
  target.held.type === type &&
  (type === 'Normal' || effect >= 2048) &&
  !has(user, ...UNNERVE);

function damageOf(hit: Hit, factor: number): number {
  const { user, target, field, move, facts, type, effect, physical, crit } = hit;
  let damage = Math.floor((user.mon.level * 2) / 5) + 2;
  damage = Math.floor((damage * finalPower(hit) * attackStat(hit)) / Math.max(1, defenseStat(hit)));
  damage = Math.floor(damage / 50) + 2;

  let modifier = 1024;
  const by = (when: unknown, x: number) => {
    if (when) modifier = times(modifier, x);
  };
  const now = (x: number) => (damage = mul(fp(x), damage));
  by(hitsBoth(hit), 0.75);
  modifier = mul(modifier, effect);
  modifier = mul(modifier, abilityModifier(hit));
  if (crit) now(facts.effect === 'INCREASED_CRIT_DAMAGE' ? 2 : 1.5);
  if (field.hell) {
    if (target.mon.guarded) now(0.9);
    now(0.75);
  }
  const sky = lateGame(hit);
  if (sky === 'Rain' || sky === 'Sun') {
    const more = field.lasting ? 1.2 : 1.5;
    const both = has(user, 'Catastrophe');
    const [good, bad] = sky === 'Rain' ? ['Water', 'Fire'] : ['Fire', 'Water'];
    if (facts.effect === 'WEATHER_BOOST') now(both ? more * more : more);
    else if (type === good) now(more);
    else if (type === bad) {
      const spared = sky === 'Sun' && (has(user, 'Nika') || move.name === 'Steam Eruption');
      now(both ? more : spared ? 1 : 0.5);
    }
  }
  by(stab(hit) > 1, stab(hit));
  const { side } = target;
  const screen = (physical ? side.reflect : side.lightScreen) || side.auroraVeil;
  by(screen && !pastScreens(hit), field.doubles ? 0.66 : 0.5);
  by(factor !== 1, factor);
  by(side.friendGuard, 0.75);
  by(user.item === 'Expert Belt' && effect >= 2048, 1.2);
  by(user.item === 'Life Orb', 1.3);
  by(user.item === 'Amulet Coin' && /^Meowth Partner/.test(BASE_NAME(user)), 1.3);
  by(user.item === 'Punching Glove' && flagged(hit, 'punch'), 1.1);
  by(eaten(hit), has(target, ...RIPEN) ? 0.25 : 0.5);
  by(facts.effect === 'SUPEREFFECTIVE_BOOST' && effect >= 2048, 4 / 3);
  return Math.max(1, mul(modifier, damage));
}

const ALL_ROLLS = Array.from({ length: 16 }, (_, i) => 85 + i);

function rollsOf(hit: Hit, factor: number): number[] {
  const damage = damageOf(hit, factor);
  const unlucky = has(hit.target, 'Bad Luck', 'Bad Omen');
  return ALL_ROLLS.map((roll) => Math.max(1, Math.floor((damage * (unlucky ? 85 : roll)) / 100)));
}

const SWAPS_SPLIT: Readonly<Record<string, string>> = {
  ...{ 'Mystic Blades': 'slicing', "Blade's Essence": 'slicing', 'Best Offense': 'slicing' },
  ...{ 'Magus Blades': 'slicing', 'Sinister Claws': 'slicing', 'Mythical Arrows': 'arrow' },
  'Energy Horns': 'horn',
};

function isPhysical(hit: Hit): boolean {
  const { user, target, move, facts } = hit;
  const options = { attacking: true, crit: hit.crit, unaware: false };
  const [atk, spa] = (['atk', 'spa'] as const).map((s) => battleStat(hit, user, s, options));
  if (facts.split === 'USE_HIGHEST_OFFENSE') return atk >= spa;
  if (facts.split === 'USE_HIGHEST_DAMAGE') {
    const [def, spd] = (['def', 'spd'] as const).map((s) =>
      battleStat(hit, target, s, { ...options, attacking: false }),
    );
    return atk * spd >= spa * def;
  }
  let physical = move.category === 'physical';
  if (physical && user.abilities.some((n) => SWAPS_SPLIT[n] && flagged(hit, SWAPS_SPLIT[n])))
    physical = false;
  return user.item === 'Swirly Glasses' ? !physical : physical;
}

const MOLD_BREAKER = ['Mold Breaker', 'Turboblaze', 'Teravolt', 'Blind Rage'];

function breaksMold(hit: Hit): boolean {
  const { user, target, type, facts, effect, field, crit } = hit;
  if (target.item === 'Ability Shield') return false;
  return (
    !!facts.ignoresAbility ||
    has(user, ...MOLD_BREAKER) ||
    (has(user, 'Stonecutter') && type === 'Rock') ||
    (has(user, 'Third-Degree Burn') && type === 'Fire') ||
    (has(user, 'Overrule') && crit) ||
    (has(user, 'Deadly Precision', 'Mach 3', 'Flawless Precision') &&
      effect >= superEffective(field))
  );
}

/** Damage that no stat changes; null for the other moves */
function fixedDamage({ user, target, move, facts }: Hit): number | null {
  if (facts.effect === 'LEVEL_DAMAGE' || move.name === 'Seismic Toss') return user.mon.level;
  if (facts.effect?.startsWith('SUPER_FANG')) return Math.max(1, Math.floor(target.hp / 2));
  if (facts.effect === 'FINAL_GAMBIT') return user.hp;
  if (facts.effect === 'ENDEAVOR') return Math.max(0, target.hp - user.hp);
  return null;
}

interface Outcome {
  type: string;
  power: number;
  /** 1024: neutral */
  effect: number;
  /** It ignores the abilities that Mold Breaker does */
  breaks: boolean;
  /** Of one use, then of the next ones: the first can meet a full HP bar, or a Berry */
  uses: readonly [readonly number[][], readonly number[][]];
}

function outcome(
  base: Pick<Hit, 'user' | 'target' | 'field' | 'move' | 'facts'>,
  speeds: readonly [number, number],
  type: string,
  converted: boolean,
  options: MoveOptions,
  /** Of an attack that an ability adds: no other power, nor priority */
  added = 0,
): Outcome | null {
  const { user, target, field, move, facts } = base;
  const hit: Hit = {
    ...base,
    ...{ type, converted, power: 0, physical: move.category === 'physical', effect: 1024 },
    ...{ crit: false, first: true, priority: 0, breaks: true },
  };
  hit.priority = added ? 0 : priorityOf(hit);
  // shortcut: the target is taken to answer with a move of usual priority
  hit.first =
    hit.priority !== 0
      ? hit.priority > 0
      : field.trickRoom
        ? speeds[0] <= speeds[1]
        : speeds[0] >= speeds[1];
  hit.effect = effectiveness(hit);
  hit.crit = critical(hit, !!options.crit);
  hit.breaks = breaksMold(hit);
  hit.effect = effectiveness(hit);
  hit.crit = critical(hit, !!options.crit);
  hit.physical = isPhysical(hit);
  if (!hit.effect || stopped(hit)) return null;
  const { effect, breaks } = hit;
  const fixed = fixedDamage(hit);
  if (fixed !== null) {
    const later = facts.effect?.startsWith('SUPER_FANG') ? Math.max(1, fixed >> 1) : fixed;
    return fixed ? { type, power: 0, effect, breaks, uses: [[[fixed]], [[later]]] } : null;
  }
  const power = added || basePower(hit, speeds);
  if (!power) return null;
  const hurt = { ...target, hp: Math.min(target.hp, target.maxHp - 1) };
  if (eaten(hit)) hurt.held = {};
  const all = strikes(hit, options.hits);
  const use = (first: Battler) =>
    all.map(([x, factor], i) =>
      rollsOf({ ...hit, target: i ? hurt : first, power: power * x }, factor),
    );
  return { type, power, effect, breaks, uses: [use(target), use(hurt)] };
}

// ---------- Attacks that an ability adds ----------
type Added = readonly [
  name: string,
  type: string,
  category: 'physical' | 'special',
  flags: readonly MoveFlag[],
  spread: MoveSpread | null,
  facts?: MoveFacts,
];
const added = (id: number, ...[name, type, category, flags, spread, facts = {}]: Added) => ({
  move: {
    id,
    name,
    type: { name: type },
    category,
    spread,
    priority: 0,
    traits: { flags },
  } as Move,
  facts,
});
const RAPID_SPIN = added(229, 'Rapid Spin', 'Normal', 'physical', ['contact'], null);
const ICE_BEAM = added(58, 'Ice Beam', 'Ice', 'special', ['pulse', 'sheerForce'], null);
const BLIZZARD = added(59, 'Blizzard', 'Ice', 'special', ['air', 'sheerForce'], 'foes');
const EXPLOSION = added(153, 'Explosion', 'Normal', 'physical', [], 'all');
const OUTBURST = added(760, 'Outburst', 'Normal', 'special', [], 'all');
const SMITE = added(759, 'Smite', 'Electric', 'physical', ['contact', 'sheerForce'], null);
const ERUPTION = added(284, 'Eruption', 'Fire', 'special', ['pulse'], 'foes');
const MAGNITUDE = added(222, 'Magnitude', 'Ground', 'physical', [], 'all');
const SURF = added(57, 'Surf', 'Water', 'special', ['field', 'sheerForce'], 'all');
const EARTHQUAKE = added(89, 'Earthquake', 'Ground', 'physical', [], 'all');
const LEAF_BLADE = added(
  348,
  'Leaf Blade',
  'Grass',
  'physical',
  ['contact', 'slicing', 'sheerForce'],
  null,
);
const VENOM_BOLT = added(799, 'Venom Bolt', 'Poison', 'physical', ['arrow', 'sheerForce'], null);
const THUNDERBOLT = added(85, 'Thunderbolt', 'Electric', 'special', ['sheerForce'], null);
const POISON_GAS = added(139, 'Poison Gas', 'Poison', 'special', ['air', 'sheerForce'], 'foes', {
  vs: 'Flying',
});
const CHIP_AWAY = added(498, 'Chip Away', 'Normal', 'physical', ['contact', 'sheerForce'], null, {
  ignoresBoosts: true,
});
const MOONGEIST_BEAM = added(668, 'Moongeist Beam', 'Ghost', 'special', ['pulse'], null, {
  ignoresAbility: true,
});
const REVELATION_DANCE = added(649, 'Revelation Dance', 'Normal', 'special', ['dance'], null, {
  effect: 'REVELATION_DANCE',
});

type FollowUp = (hit: Hit) => readonly [ReturnType<typeof added>, power: number] | false;
const FOLLOW_UPS: Readonly<Record<string, FollowUp>> = {
  'Volcano Rage': ({ type }) => type === 'Fire' && [ERUPTION, 50],
  'Frost Burn': ({ type }) => type === 'Fire' && [ICE_BEAM, 40],
  Thundercall: ({ type }) => type === 'Electric' && [SMITE, 24],
  'Current Crash': ({ type }) => type === 'Electric' && [SMITE, 24],
  'Pyro Shells': (hit) =>
    flagged(hit, 'pulse') && [hit.move.category === 'physical' ? EXPLOSION : OUTBURST, 50],
  Aftershock: () => [MAGNITUDE, 65],
  'High Tide': ({ type }) => type === 'Water' && [SURF, 50],
  'Two Step': (hit) => dances(hit) && [REVELATION_DANCE, 50],
  'Blade Dance': (hit) => dances(hit) && [LEAF_BLADE, 50],
  Backflip: (hit) => dances(hit) && [CHIP_AWAY, 50],
  'Chunky Bass Line': (hit) => flagged(hit, 'sound') && [EARTHQUAKE, 40],
  'Glacial Rage': ({ type }) => type === 'Ice' && [BLIZZARD, 50],
  'Frost Dragon': ({ type }) => (type === 'Ice' || type === 'Dragon') && [BLIZZARD, 50],
  'Purple Haze': () => [POISON_GAS, 20],
  'Sludge Spit': () => [VENOM_BOLT, 35],
  'Lunar Wrath': ({ type }) => type === 'Ghost' && [MOONGEIST_BEAM, 50],
  'Break it Down': () => [RAPID_SPIN, 20],
  'Thunder Clouds': ({ move }) => move.category === 'special' && [THUNDERBOLT, 35],
};
const dances = (hit: Hit) =>
  flagged(hit, 'dance') ||
  has(hit.user, 'Taekkyeon') ||
  (has(hit.user, 'Festivities') && flagged(hit, 'sound'));

/** The hits of the abilities that attack once more after this move */
function followUps(
  base: Pick<Hit, 'user' | 'target' | 'field' | 'move' | 'facts'>,
  type: string,
  speeds: readonly [number, number],
): Outcome[] {
  const { user, target, field } = base;
  return user.abilities.flatMap((name) => {
    const found = FOLLOW_UPS[name]?.({ ...base, type } as Hit);
    if (!found) return [];
    const [{ move, facts }, power] = found;
    const is = typeOf(user, target, field, move, facts);
    const next = { user, target, field, move, facts };
    return outcome(next, speeds, is.type, is.converted, {}, power) ?? [];
  });
}

/** In the order of the game, which keeps the first that resists the most */
const COLORS = (
  'Normal/Fighting/Flying/Poison/Ground/Rock/Bug/Ghost/Steel/Fire/Water/Grass/Electric/' +
  'Psychic/Ice/Dragon/Dark/Fairy'
).split('/');
/** Color Change: the target takes the type that resists the move before it lands */
function recolored(target: Battler, type: string): Battler {
  if (!has(target, 'Color Change', 'Prismatic Fur')) return target;
  const best = [target.types[0], ...COLORS].reduce((least, color) =>
    chart(type, color) < chart(type, least) ? color : least,
  );
  return target.types.includes(best) ? target : { ...target, types: [best] };
}

// ---------- Chances of KO ----------
const MAGIC_GUARD = [
  ...['Magic Guard', 'Impenetrable', 'Cosmic Dust', 'Apple Enlightenment', 'Conjurer Of Deceit'],
  ...['Immovable Object', 'Chestnut Shield'],
];
const SAND_SAFE = [
  ...['Sand Veil', 'Overcoat', 'Sand Rush', 'Sand Force', 'Sand Spit', 'Desert Cloak'],
  ...['Dune Terror', 'Sand Guard', 'Desert Spirit', 'Sand Bender', 'Sepia Lens'],
  ...['Guardian Coat', 'Sand Fiend', 'Dune Veil', 'Sand Titan'],
];
const HAIL_SAFE = [
  ...['Snow Cloak', 'Ice Body', 'Overcoat', 'Slush Rush', 'Ice Face', 'Whiteout'],
  ...['Christmas Spirit', 'Aurora Borealis', 'North Wind', 'Cryo Proficiency'],
  ...['Ice Cold Hunter', 'Glacial Ghost', 'Guardian Coat', "Aurora's Gale"],
  ...['Christmas Nightmare', 'Sundae', 'Ice Picks'],
];

/** HP lost when it comes in */
function hazards(b: Battler, field: FieldState): readonly [hp: number, text: string][] {
  if (has(b, ...MAGIC_GUARD) || b.item === 'Heavy-Duty Boots') return [];
  const lost: [number, string][] = [];
  if (b.side.stealthRock && !has(b, 'Mountaineer', 'Molten Core')) {
    const effect = b.types.reduce((total, on) => total * chart('Rock', on), 1);
    lost.push([Math.floor((b.maxHp / 8) * effect), 'Stealth Rock']);
  }
  if (b.side.spikes && onGround(b, field)) {
    const text = b.side.spikes > 1 ? `${b.side.spikes} layers of Spikes` : 'Spikes';
    lost.push([Math.floor(b.maxHp / ((5 - b.side.spikes) * 2)), text]);
  }
  return lost;
}

/** HP won or lost at the end of each turn, Toxic apart */
function residuals(b: Battler, field: FieldState, other: Battler): readonly [number, string][] {
  const part = (by: number) => Math.max(1, Math.floor(b.maxHp / by));
  const list: [number, string][] = [];
  const guarded = has(b, ...MAGIC_GUARD);
  const sky = skyFor(b, field, other);
  const type = (...types: string[]) => types.some((t) => b.types.includes(t));
  const goggles = b.item === 'Safety Goggles';
  if (sky === 'Sand' && !type('Rock', 'Ground', 'Steel') && !has(b, ...SAND_SAFE))
    if (!guarded && !goggles) list.push([-part(16), 'sandstorm damage']);
  if (sky === 'Hail' && !type('Ice') && !has(b, ...HAIL_SAFE))
    if (!guarded && !goggles) list.push([-part(16), 'hail damage']);
  if (b.item === 'Leftovers') list.push([part(16), 'Leftovers recovery']);
  if (b.item === 'Black Sludge')
    if (type('Poison')) list.push([part(16), 'Black Sludge recovery']);
    else if (!guarded) list.push([-part(8), 'Black Sludge damage']);
  if (terrainFor(b, field, other) === 'Grassy' && onGround(b, field))
    list.push([part(16), 'Grassy Terrain recovery']);
  if (guarded) return list;
  if (b.side.leechSeed && !type('Grass')) list.push([-part(8), 'Leech Seed damage']);
  if (b.status === 'psn') list.push([-part(8), 'poison damage']);
  if (b.status === 'brn') list.push([-part(16), 'burn damage']);
  if (b.status === 'frz') list.push([-part(16), 'frostbite damage']);
  if (b.status === 'bld') list.push([-part(16), 'bleed damage']);
  if (b.status === 'tox') list.push([0, 'toxic damage']);
  return list;
}

/** Odds of each amount of damage of one use, whose hits have their own rolls */
function spreadOf(hits: readonly number[][]): Map<number, number> {
  let odds = new Map([[0, 1]]);
  for (const rolls of hits) {
    const next = new Map<number, number>();
    for (const [sum, chance] of odds)
      for (const roll of rolls)
        next.set(sum + roll, (next.get(sum + roll) ?? 0) + chance / rolls.length);
    odds = next;
  }
  return odds;
}

const MOST_TURNS = 4;
const and = (parts: readonly string[]) =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

function koText({ uses }: Outcome, target: Battler, field: FieldState, user: Battler): string {
  const entry = hazards(target, field);
  const each = residuals(target, field, user);
  const start = target.hp - entry.reduce((sum, [hp]) => sum + hp, 0);
  const after = (turns: number) => {
    const parts = [...entry.map(([, text]) => text)];
    if (turns > 1) parts.push(...each.map(([, text]) => text));
    return parts.length ? ` after ${and(parts)}` : '';
  };
  if (start <= 0) return `guaranteed OHKO${after(1)}`;
  const change = each.reduce((sum, [hp]) => sum + hp, 0);
  const toxic = (turn: number) =>
    target.status === 'tox' && !has(target, ...MAGIC_GUARD)
      ? Math.floor((target.maxHp * turn) / 16)
      : 0;
  let left = new Map([[start, 1]]);
  let fainted = 0;
  const spreads = uses.map(spreadOf);
  for (let turn = 1; turn <= MOST_TURNS; turn++) {
    const next = new Map<number, number>();
    for (const [hp, chance] of left)
      for (const [damage, odds] of spreads[turn > 1 ? 1 : 0]) {
        const rest = hp - damage;
        if (rest <= 0) fainted += chance * odds;
        else next.set(rest, (next.get(rest) ?? 0) + chance * odds);
      }
    if (fainted > 0) {
      const name = turn === 1 ? 'OHKO' : `${turn}HKO`;
      if (fainted > 1 - 1e-9) return `guaranteed ${name}${after(turn)}`;
      const percent = Math.max(0.1, Math.min(99.9, Math.round(fainted * 1000) / 10));
      return `${percent}% chance to ${name}${after(turn)}`;
    }
    left = new Map();
    for (const [hp, chance] of next) {
      const rest = Math.min(target.maxHp, hp + change - toxic(turn));
      if (rest <= 0) fainted += chance;
      else left.set(rest, (left.get(rest) ?? 0) + chance);
    }
  }
  const total = (turns: number, pick: 0 | 15) => {
    const sum = (hits: readonly number[][]) =>
      hits.reduce((all, rolls) => all + (rolls[pick] ?? rolls[0]), 0);
    let hp = start;
    for (let turn = 1; turn <= turns; turn++) {
      hp -= sum(uses[turn > 1 ? 1 : 0]);
      if (hp <= 0) return true;
      hp = Math.min(target.maxHp, hp + change - toxic(turn));
    }
    return hp <= 0;
  };
  for (let turns = MOST_TURNS + 1; turns < 10; turns++) {
    if (total(turns, 0)) return `guaranteed ${turns}HKO${after(turns)}`;
    if (total(turns, 15)) return `possible ${turns}HKO${after(turns)}`;
  }
  return '';
}

// ---------- What survives a KO ----------
/** Abilities that save their Pokémon, unless the attacker has Mold Breaker */
const BREAKABLE_SAVIOURS = new Set([
  ...['Sturdy', 'Disguise', 'Patchwork', 'Ice Face', 'Gallantry', 'Survivor Bias'],
]);

function saviour(best: Outcome, target: Battler, user: Battler, field: FieldState, hits: number) {
  return savedBy({
    item: target.item === 'Focus Sash' && has(user, ...UNNERVE) ? '' : target.item,
    abilities: best.breaks
      ? target.abilities.filter((name) => !BREAKABLE_SAVIOURS.has(name))
      : target.abilities,
    hits,
    full: fullHp(target) && !hazards(target, field).some(([hp]) => hp > 0),
    resisted: best.effect < 1024,
    fog: skyOf(field, target, user) === 'Fog',
    electric: field.terrain === 'Electric',
  });
}

// ---------- What the page asks ----------
const NO_POISON = [
  ...['Immunity', 'Pastel Veil', 'Comatose', 'Dreamscape', 'Hyper Cleanse', 'Petroleum Jelly'],
  ...['Purifying Salt', 'Poison Absorb'],
];

function onToxicSpikes(b: Battler, field: FieldState): Battler {
  const { toxicSpikes } = b.side;
  if (!toxicSpikes || b.status || field.terrain === 'Misty' || !onGround(b, field)) return b;
  if (b.types.some((type) => type === 'Poison' || type === 'Steel')) return b;
  const item = ['Heavy-Duty Boots', 'Lum Berry', 'Pecha Berry'].includes(b.item);
  return item || has(b, ...NO_POISON) ? b : { ...b, status: toxicSpikes > 1 ? 'tox' : 'psn' };
}

const MIMICRY: Readonly<Record<string, string>> = {
  ...{ Electric: 'Electric', Misty: 'Fairy', Grassy: 'Grass', Psychic: 'Psychic' },
};
/** The stage that some abilities raise as their Pokémon enters the battle */
const RAISES: Readonly<Record<string, StatId>> = {
  ...{ 'Intrepid Sword': 'atk', 'Crowned Sword': 'atk', 'Dauntless Shield': 'def' },
  ...{ 'Crowned Shield': 'def', "Let's Roll": 'def', Curlipede: 'def', Headstrong: 'spd' },
};
/** The four Embody Aspects have the same name */
const EMBODIED: Readonly<Record<number, StatId>> = {
  795: 'spe',
  796: 'atk',
  797: 'def',
  798: 'spd',
};
const BEST_IN: Readonly<Record<string, Sky>> = {
  ...{ 'Sun Worship': 'Sun', 'Sea Guardian': 'Rain', 'Greater Spirit': 'Fog' },
};
/** What Spyware raises, by the best stat of the one opposite */
const SPIED: Readonly<Record<StatId, StatId>> = {
  ...{ atk: 'def', def: 'atk', spa: 'spd', spd: 'spa', spe: 'spe' },
};

/** Its types and its stages once its abilities worked as it entered the battle */
function entered(b: Battler, field: FieldState, other: Battler | null): Battler {
  const opposite = other ?? { ...b, abilities: [] };
  const types = has(b, 'Mimicry') && MIMICRY[field.terrain ?? ''];
  let boosts = b.mon.boosts;
  const sign = has(b, 'Contrary') ? -1 : has(b, 'Simple') ? 2 : 1;
  const raise = (stat: StatId, by = 1) => {
    boosts = { ...boosts, [stat]: Math.max(-6, Math.min(6, boosts[stat] + by * sign)) };
  };
  const now = () => ({ ...b, mon: { ...b.mon, boosts } });
  for (const { id, name } of [b.mon.ability, ...(b.mon.innates ?? [])].flatMap((a) => a ?? [])) {
    if (!isOn(b, name)) continue;
    const stat = RAISES[name] ?? (name === 'Embody Aspect' && EMBODIED[id]);
    if (stat) raise(stat);
    else if (name === 'Petal Shield') boosts = { ...boosts, def: 6 };
    else if (name === 'No Turning Back')
      for (const each of ['atk', 'def', 'spa', 'spd', 'spe'] as const) raise(each);
    else if (name === 'Berserk DNA') raise(bestAttack(now(), opposite), 2);
    else if (name === 'Majestic Moth' || name === 'Turf War') raise(bestStat(now(), opposite));
    else if (BEST_IN[name]) {
      if (skyFor(b, field, opposite) === BEST_IN[name]) raise(bestStat(now(), opposite));
    } else if (name === 'Lawnmower' || name === 'Curse of Famine')
      // shortcut: they remove the terrain; without one chosen, taken as Electric or Grassy
      raise(['Toxic', 'Psychic', 'Misty'].includes(field.terrain ?? '') ? 'spd' : 'def');
    else if (name === 'Furnace' || name === 'Molten Core') {
      if (b.side.stealthRock) raise('spe', 2);
    } else if (other && name === 'Spyware') raise(SPIED[bestStat(other, b)], 2);
    else if (other && name === 'Download') {
      const [def, spd] = (['def', 'spd'] as const).map((s) =>
        staged(other.raw[s], stageOf(other, s, b)),
      );
      raise(def >= spd ? 'spa' : 'atk');
    }
  }
  return { ...now(), types: types ? [types] : b.types };
}

export function erAttack(
  attacker: Fighter,
  defender: Fighter,
  field: FieldState,
  from: SideState,
  to: SideState,
  options: readonly MoveOptions[],
  details: boolean,
): Attack {
  const [one, two] = [battler(attacker, from), battler(defender, to)];
  const user = onToxicSpikes(entered(one, field, two), field);
  const target = onToxicSpikes(entered(two, field, one), field);
  const speeds = [fullSpeed(user, target, field), fullSpeed(target, user, field)] as const;
  const results = attacker.moves.map((move, i): MoveResult => {
    const nothing: MoveResult = {
      ...{ move, type: move.type.name, power: move.power ?? 0, rolls: [], ko: '' },
      ...{ damage: [0, 0], percent: [0, 0] },
    };
    if (move.category === 'status') return nothing;
    const facts = MOVES[move.id] ?? {};
    const { type, converted } = typeOf(user, target, field, move, facts);
    const base = { user, target: recolored(target, type), field, move, facts };
    const wanted = options[i] ?? {};
    const tries = [outcome(base, speeds, type, converted, wanted)];
    // The better of its two types
    if (facts.type2 && facts.type2 !== type)
      tries.push(outcome(base, speeds, facts.type2, false, wanted));
    const most = (o: Outcome) => o.uses[0].reduce((sum, rolls) => sum + rolls.at(-1)!, 0);
    const best = tries.filter((o) => !!o).sort((a, b) => most(b) - most(a))[0];
    if (!best) return { ...nothing, type };
    const more = followUps(base, best.type, speeds);
    const uses = [0, 1].map((i) => [best, ...more].flatMap((o) => o.uses[i])) as [
      number[][],
      number[][],
    ];
    const [first] = uses;
    const rolls = first[0].map((_, r) => first.reduce((sum, hit) => sum + (hit[r] ?? hit[0]), 0));
    const [min, max] = [rolls[0], rolls.at(-1)!];
    const share = (hp: number) => Math.floor((hp * 1000) / target.maxHp) / 10;
    return {
      ...nothing,
      ...{ type: best.type, power: best.power, rolls },
      damage: [min, max],
      percent: [share(min), share(max)],
      ko: details ? koText({ ...best, uses }, target, field, user) : '',
      saved: max >= target.hp ? saviour(best, target, user, field, first.length) : '',
    };
  });
  return { results, speed: speeds[0] };
}

export function erSpeed(mon: Fighter, field: FieldState, side: SideState): number {
  const b = onToxicSpikes(entered(battler(mon, side), field, null), field);
  return fullSpeed(b, { ...b, abilities: [] }, field);
}

export const erStats = (mon: Fighter): Stats => battler(mon, NO_SIDE).raw;

export function erHp(mon: Fighter): { max: number; left: number } {
  const { maxHp, hp } = battler(mon, NO_SIDE);
  return { max: maxHp, left: hp };
}
const NO_SIDE: SideState = {
  ...{ reflect: false, lightScreen: false, auroraVeil: false, stealthRock: false, spikes: 0 },
  ...{ toxicSpikes: 0, tailwind: false, helpingHand: false, friendGuard: false, leechSeed: false },
};

export function erHitChoices(move: Move, mon: Fighter): readonly number[] {
  const user = battler(mon, NO_SIDE);
  const special = move.name === 'Water Shuriken' && BASE_NAME(user) === 'Ash-Greninja';
  if (special || (move.name === 'Water Shuriken' && has(user, 'Giant Shuriken'))) return [];
  if (unrelenting(user, move)) return [2, 3, 4, 5];
  if (typeof move.traits.hits !== 'string' || move.traits.hits === 'rising') return [];
  if (has(user, ...SKILL_LINK)) return [];
  return user.item === 'Loaded Dice' || move.traits.hits === '4-5' ? [4, 5] : [2, 3, 4, 5];
}

// ---------- As it enters the battle ----------
type Drop = StatId | 'attack' | 'defense';
const ENTRY: Readonly<Record<string, { stats: readonly Drop[]; by?: number }>> = {
  Intimidate: { stats: ['atk'] },
  "Champion's Entrance": { stats: ['atk'] },
  Scare: { stats: ['spa'] },
  'Gleam Eyes': { stats: ['spa'] },
  Scarecrow: { stats: ['spa'] },
  Fearmonger: { stats: ['atk', 'spa'] },
  "Fire's Wrath": { stats: ['atk', 'spa'] },
  'Yuki Onna': { stats: ['atk', 'spa'] },
  'Monkey Business': { stats: ['atk', 'def'] },
  Malicious: { stats: ['attack', 'defense'] },
  Terrify: { stats: ['spa'], by: 2 },
  'Mob Boss': { stats: ['spa'], by: 2 },
  Petrify: { stats: ['spe'] },
};
const FEARLESS = [
  ...['Oblivious', 'Own Tempo', 'Inner Focus', 'Vital Spirit', 'Scrappy', 'Overwhelm'],
  ...['Discipline', 'Enlightened', 'Unlocked Potential', 'Way of Precision', 'Blind Rage'],
  ...['Bird of Prey', 'Fearless'],
];
const ALL_STATS = { atk: 1, def: 1, spa: 1, spd: 1 };
/** What one of its stats going down gives back */
const REACTIONS: Readonly<Record<string, Partial<Record<StatId, number>>>> = {
  ...{ Defiant: { atk: 2 }, Contempt: { atk: 2 }, 'Lucha Libre': { atk: 2 } },
  ...{ Competitive: { spa: 2 }, Duality: { spa: 2 }, 'Run Away': { spe: 2 } },
  ...{ "King's Wrath": { atk: 1, def: 1 }, 'Fire Ruler': { atk: 1, def: 1 } },
  ...{ "Queen's Mourning": { spa: 1, spd: 1 }, "Emperor's Wrath": ALL_STATS },
  Narcissist: { atk: 2, spa: 2 },
};

/** Its abilities that lower the stats of the one opposite as it enters the battle */
export const erScares = (mon: Fighter): string[] =>
  battler(mon, NO_SIDE).abilities.filter((name) => ENTRY[name]);

/**
 * The stages of a Pokémon once the one opposite entered the battle.
 * shortcut: Mirror Armor only blocks, the drops do not go back to the other one.
 */
export function erIntimidated(
  mon: Fighter,
  by: Fighter,
  field: FieldState,
): Readonly<Fighter['boosts']> {
  const it = battler(mon, NO_SIDE);
  const other = battler(by, NO_SIDE);
  if (has(it, ...FEARLESS)) return mon.boosts;
  const immune =
    has(it, 'Clear Body', 'Full Metal Body', 'Mirror Armor', 'Crystalline Armor') ||
    it.item === 'Clear Amulet' ||
    (has(it, 'Flower Veil', "Jungle's Guard") && it.types.includes('Grass')) ||
    (has(it, 'Desert Cloak', 'Dune Veil') && skyFor(it, field, other) === 'Sand');
  if (immune) return mon.boosts;
  const boosts = { ...mon.boosts };
  const change = (stat: StatId, by: number) => {
    const sign = has(it, 'Contrary') ? -1 : has(it, 'Simple') ? 2 : 1;
    boosts[stat] = Math.max(-6, Math.min(6, boosts[stat] + by * sign));
    return by * sign;
  };
  const best = (...stats: [StatId, StatId]) => {
    const [first, second] = stats.map((stat) => staged(it.raw[stat], boosts[stat]));
    return first >= second ? stats[0] : stats[1];
  };
  let changed = false;
  for (const name of erScares(by)) {
    const { stats, by: many = 1 } = ENTRY[name];
    for (const wanted of stats) {
      const stat =
        wanted === 'attack'
          ? best('atk', 'spa')
          : wanted === 'defense'
            ? best('def', 'spd')
            : wanted;
      if (has(it, 'Hyper Cutter') && (stat === 'atk' || stat === 'spa')) continue;
      changed = true;
      if (change(stat, has(it, 'Guard Dog') ? many : -many) >= 0) continue;
      for (const own of it.abilities) {
        for (const [raised, more] of Object.entries(REACTIONS[own] ?? {})) {
          change(raised as StatId, more);
        }
      }
    }
  }
  return changed ? boosts : mon.boosts;
}

const bringers = <T>(...groups: [value: T, names: string][]) =>
  new Map(groups.flatMap(([value, names]) => names.split(', ').map((name) => [name, value])));
/** What an ability brings as it enters the battle. The Sun and Rain that nothing replaces: as usual */
export const ER_WEATHER = bringers<WeatherId>(
  ['Rain', 'Drizzle, Seaborne, Storm Cloud, Supercell, Primordial Sea'],
  ['Sun', 'Drought, Orichalcum Pulse, Desolate Land, Blistering Sun'],
  ['Sand', 'Sand Stream, Desert Spirit, Sand Bender, Sand Titan'],
  ['Hail', 'Snow Warning, Snowy Wrath, Sundae'],
  ['Fog', 'Low Visibility, Overcast'],
  ['Strong Winds', 'Delta Stream'],
);
export const ER_TERRAIN = bringers<TerrainId>(
  ['Electric', 'Electro Surge, Hadron Engine, Supercell'],
  ['Psychic', 'Psychic Surge, Zen Garden'],
  ['Misty', 'Misty Surge'],
  ['Grassy', 'Grassy Surge, King of the Jungle, Mega Sol'],
  ['Toxic', 'Toxic Surge'],
);
export const ER_TRICK_ROOM = 'Twist. Dimension';
export const ER_GRAVITY = ['Atlas', 'Gravity Well'];
/** Those that count the allies that fainted */
export const ER_COUNTS_FAINTED = ['Supreme Overlord', 'Soul Harvest', 'Minion Control'];
