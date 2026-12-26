import type { GameId } from '../services/save-file-parser';
import type { MoveRule } from './move-rules';

/** Held items that raise the power of one type, incenses and plates included */
const TYPE_ITEMS: Readonly<Record<string, readonly string[]>> = {
  Normal: ['Silk Scarf'],
  Fighting: ['Black Belt', 'Fist Plate'],
  Flying: ['Sharp Beak', 'Sky Plate'],
  Poison: ['Poison Barb', 'Toxic Plate'],
  Ground: ['Soft Sand', 'Earth Plate'],
  Rock: ['Hard Stone', 'Rock Incense', 'Stone Plate'],
  Bug: ['Silver Powder', 'Insect Plate'],
  Ghost: ['Spell Tag', 'Spooky Plate'],
  Steel: ['Metal Coat', 'Iron Plate', 'Steel Feather'],
  Fire: ['Charcoal', 'Flame Plate'],
  Water: ['Mystic Water', 'Sea Incense', 'Wave Incense', 'Splash Plate'],
  Grass: ['Miracle Seed', 'Rose Incense', 'Meadow Plate'],
  Electric: ['Magnet', 'Zap Plate'],
  Psychic: ['Twisted Spoon', 'Odd Incense', 'Mind Plate'],
  Ice: ['Never-Melt Ice', 'Icicle Plate'],
  Dragon: ['Dragon Fang', 'Draco Plate'],
  Dark: ['Black Glasses', 'Dread Plate'],
  Fairy: ['Fairy Feather', 'Pixie Plate'],
};

/** The games do not agree on spaces and capitals ("SilverPowder", "Never-MeltIce") */
const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

const typeOfItem = new Map(
  Object.entries(TYPE_ITEMS).flatMap(([type, names]) => names.map((n) => [key(n), type] as const)),
);

type Rules = Readonly<Record<string, readonly MoveRule[]>>;

const EVERYWHERE: Rules = {
  lifeorb: [{ x: 1.3 }],
  choiceband: [{ category: 'physical', x: 1.5 }],
  choicespecs: [{ category: 'special', x: 1.5 }],
  expertbelt: [{ x: 1.2, when: 'when super effective' }],
  thickclub: [{ species: ['Cubone', 'Marowak'], category: 'physical', x: 2 }],
  deepseatooth: [{ species: ['Clamperl'], category: 'special', x: 2 }],
};

const WEAK_BANDS: Rules = {
  muscleband: [{ category: 'physical', x: 1.1 }],
  wiseglasses: [{ category: 'special', x: 1.1 }],
};

const ORBS: Rules = {
  adamantorb: [{ species: ['Dialga'], types: ['Steel', 'Dragon'], x: 1.2 }],
  lustrousorb: [{ species: ['Palkia'], types: ['Water', 'Dragon'], x: 1.2 }],
  griseousorb: [{ species: ['Giratina'], types: ['Ghost', 'Dragon'], x: 1.2 }],
  lightball: [{ species: ['Pikachu'], x: 2 }],
};

const MODERN: Rules = {
  punchingglove: [{ flags: ['punch'], x: 1.1 }],
  loadeddice: [{ flags: ['multiHit'], strikes: '4-5', text: 'hits 4 or 5 times' }],
};

const PLATINUM: Rules = {
  ...EVERYWHERE,
  ...WEAK_BANDS,
  ...ORBS,
  souldew: [{ species: ['Latias', 'Latios'], category: 'special', x: 1.5 }],
  metronome: [{ text: 'up to ×2', when: 'when used in a row' }],
};

/** Generation 3: a type item gives 10%, Light Ball only counts for the special moves */
const EMERALD: Rules = {
  ...EVERYWHERE,
  seaincense: [{ types: ['Water'], x: 1.05 }],
  lightball: [{ species: ['Pikachu'], category: 'special', x: 2 }],
  souldew: [{ species: ['Latias', 'Latios'], category: 'special', x: 1.5 }],
};

/** Radical Red and Unbound: values of the engine they share (Complete Fire Red Upgrade) */
const FIRE_RED: Rules = {
  ...EVERYWHERE,
  ...WEAK_BANDS,
  ...ORBS,
  ...MODERN,
  souldew: [{ species: ['Latias', 'Latios'], types: ['Psychic', 'Dragon'], x: 1.2 }],
  metronome: [{ text: 'up to ×2', when: 'when used in a row' }],
};

/** From the source code of the game (commit 800646c) */
const ELITE_REDUX: Rules = {
  ...EVERYWHERE,
  ...MODERN,
  muscleband: [{ category: 'physical', x: 1.15 }],
  wiseglasses: [{ category: 'special', x: 1.15 }],
  souldew: [{ species: ['Latias', 'Latios'], category: 'special', x: 1.5 }],
  leek: [{ species: ["Farfetch'd"], category: 'physical', x: 2 }],
  lightball: [
    { species: ['Pichu'], x: 2 },
    { species: ['Raichu'], x: 1.5 },
    { species: ['Pikachu'], exactSpecies: true, x: 2 },
    {
      species: ['Belle', 'Cosplay', 'Libre', 'Partner', 'Ph D', 'Pop Star', 'Rock Star'].map(
        (form) => `Pikachu ${form}`,
      ),
      exactSpecies: true,
      x: 1.6,
    },
  ],
};

const GEM = /^(\w+) Gem$/;

/** What a held item does to the moves of its holder */
export function itemRules(item: string, game: GameId): readonly MoveRule[] {
  const redux = game === 'elite-redux';
  const type = typeOfItem.get(key(item));
  if (game === 'emerald-kaizo')
    return EMERALD[key(item)] ?? (type ? [{ types: [type], x: 1.1 }] : []);
  if (type) return [{ types: [type], x: redux ? 1.3 : 1.2 }];
  const gem = GEM.exec(item)?.[1];
  if (gem && gem in TYPE_ITEMS) return [{ types: [gem], x: redux ? 1.5 : 1.3, when: 'once' }];
  const rules = redux ? ELITE_REDUX : game === 'renegade-platinum' ? PLATINUM : FIRE_RED;
  return rules[key(item)] ?? [];
}
