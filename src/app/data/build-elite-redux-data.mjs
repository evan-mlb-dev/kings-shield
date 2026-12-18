// Usage:  node src/app/data/build-elite-redux-data.mjs [2.65.5 | 2.65-final]
// Then, for 2.65.5 only:   node src/app/data/fetch-item-icons.mjs, for the icons Radical Red does not have
//
// Pokémon Elite Redux data, in the shapes the app uses for Radical Red, from ForwardFeed's dex:
// https://github.com/ForwardFeed/ER-nextdex (GPL-3.0). Location names come from pokeemerald.
// Radical Red's data gives the sprites, item icons and item descriptions both games share.
// Which species are forms of another, the bag pocket of each item, and which moves set hazards or
// terrains or change stats, come from the game's
// configuration: https://github.com/mattfleu99/er-config
// move-rules.json says which moves abilities boost (punches, bites…) and which hit several times: worked out by hand from the
// source code of the game, https://github.com/uepoch/eliteredux-source (commit 800646c).
// 2.65 final only adds IDs, so both versions share sprites, item icons and most of the rules:
// move-rules-final.json has what it changes, from the descriptions of its dex and from
// https://github.com/Lactozilla/eliteredux-source. Its configuration is not public: FINAL_ONLY says
// what is needed of its new Pokémon.
// Sprites only Elite Redux has are saved in public/images/pokemon/elite-redux/.

import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import { moveTags } from './elite-redux-move-tags.mjs';

const VERSION = process.argv[2] ?? '2.65.5';
const FINAL = VERSION === '2.65-final';
if (!FINAL && VERSION !== '2.65.5') throw new Error(`Unknown version: ${VERSION}`);
const DEX = 'https://raw.githubusercontent.com/ForwardFeed/ER-nextdex/main/static/';
const GRAPHICS =
  'https://raw.githubusercontent.com/uepoch/eliteredux-source/upcoming/graphics/pokemon/';
const CONFIG = 'https://raw.githubusercontent.com/mattfleu99/er-config/upcoming/';
const LOCATIONS =
  'https://raw.githubusercontent.com/pret/pokeemerald/master/src/data/region_map/region_map_sections.json';
const FINAL_GRAPHICS = GRAPHICS.replace('/uepoch/', '/Lactozilla/');
const out = new URL(`./elite-redux/game-data${FINAL ? '-final' : ''}.json`, import.meta.url);
/** The new Pokémon of 2.65 final */
const FINAL_ONLY = {
  // Megas are told by their name
  battleOnly: ['SPECIES_MINIOR_REDUX_INFLATE'],
  drafted: 'MINIOR MINUN PLUSLE AERODACTYL PICHU PIKACHU RAICHU KLINK KLANG'
    .split(' ')
    .map((name) => `SPECIES_${name}_REDUX`)
    .concat('SPECIES_KLIFTOFF'),
  // Folder of the picture
  graphics: {
    2340: 'minior/redux',
    2341: 'minior/inflated',
    2342: 'minun/redux',
    2343: 'plusle/redux',
    2346: 'pichu/redux',
    2347: 'pikachu/redux',
    2348: 'raichu/redux',
    2349: 'raichu/mr',
  },
  // No picture published yet: shown like the Pokémon they come from
  sameAs: { 2344: 142, 2345: 'AERODACTYL_MEGA', 2350: 599, 2351: 600, 2352: 601 },
  items: {
    ITEM_AERODACTYLITE_R: { description: 'Enables Aerodactyl Redux to Mega Evolve.', icon: 750 },
    ITEM_RAICHUNITE_R: { description: 'Enables Raichu Redux to Mega Evolve.', icon: 745 },
  },
  // From, item, Mega
  megas: [
    ['SPECIES_AERODACTYL_REDUX', 'ITEM_AERODACTYLITE_R', 2345],
    ['SPECIES_RAICHU_REDUX', 'ITEM_RAICHUNITE_R', 2349],
  ],
};
const spriteDir = new URL('../../../public/images/pokemon/elite-redux/', import.meta.url);

async function get(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
}
const local = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
const norm = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

const er = await (await get(`${DEX}js/data/gameDataV${VERSION}.json`)).json();
const rrSpecies = await local('./species.json');
const rrItems = new Map((await local('./items.json')).map((i) => [norm(i.name), i]));
const moveRules = await local('./elite-redux/move-rules.json');
if (FINAL) {
  const changes = await local('./elite-redux/move-rules-final.json');
  Object.assign(moveRules.abilities, changes.abilities);
  Object.assign(moveRules.moves, changes.moves);
}
const realTypes = new Set((await local('./types.json')).map((t) => t.name));
realTypes.delete('???');
const typeName = (index) => (er.typeT[index] === 'Mystery' ? '???' : er.typeT[index]);

// ---------- Abilities ----------
// What an ability changes in type matchups:
//   adds: type given to its owner, takes: damage multiplier by attacking type
const SPECIAL = {
  'Volt Absorb': { takes: { Electric: 0 } },
  'Water Absorb': { takes: { Water: 0 } },
  'Flash Fire': { takes: { Fire: 0 } },
  'Motor Drive': { takes: { Electric: 0 } },
  'Dry Skin': { takes: { Water: 0 } },
  'Earth Eater': { takes: { Ground: 0 } },
  Evaporate: { takes: { Water: 0 } },
  'Magma Armor': { takes: { Water: 0.7, Ice: 0.7 } },
  'Heavy Metal': { takes: { Ghost: 0.5, Dark: 0.5 } },
  'Water Bubble': { takes: { Fire: 0.5 } },
  Fluffy: { takes: { Fire: 2 } },
  Fluffiest: { takes: { Fire: 4 } },
  Puffy: { takes: { Fire: 2 } },
  Liquified: { takes: { Water: 2 } },
  Nocturnal: { takes: { Dark: 0.75, Fairy: 0.75 } },
  'Primordial Sea': { takes: { Fire: 0 } },
  'Desolate Land': { takes: { Water: 0 } },
  'Molten Core': { takes: { Rock: 0 } },
  // Its owners are Grass types
  Seaweed: { takes: { Fire: 0.5 } },
  'Sour Apple': { takes: { Ground: 0 } },
  'Da Vinci': { adds: 'Flying' },
  Beachball: { takes: { Normal: 0.5 } },
};
const byAbilityName = new Map();
for (const a of er.abilities) if (!byAbilityName.has(a.name)) byAbilityName.set(a.name, a);

const typesIn = (text) => text.match(/[A-Z][a-z]+/g)?.filter((t) => realTypes.has(t)) ?? [];

function readEffect(text) {
  const effect = {};
  const take = (types, multiplier) => {
    for (const t of types) (effect.takes ??= {})[t] = multiplier;
  };
  let m;
  if ((m = /Adds (\w+)(?:[- ][Tt]ype)?(?: type)?(?: on entry| to itself|\.|$)/.exec(text)))
    if (realTypes.has(m[1])) effect.adds = m[1];
  if ((m = /Immune to (\w+)-type (?:moves|attacks)/.exec(text))) take(typesIn(m[1]), 0);
  if (/Avoids Ground attacks/.test(text)) take(['Ground'], 0);
  if ((m = /(?:Redirects|Redirects and absorbs|Absorbs) (\w+) moves/.exec(text)))
    take(typesIn(m[1][0].toUpperCase() + m[1].slice(1)), 0);
  if ((m = /instead of being hit by (\w+)-type moves/.exec(text))) take(typesIn(m[1]), 0);
  if (
    (m =
      /(?:Takes?|Halves) (1\/2|0\.5x|1\/4)? ?(?:damage|dmg)(?: taken)? from ([^.]*?)(?:-type)?(?: moves| attacks|\.|$)/.exec(
        text,
      ))
  )
    take(typesIn(m[2]), m[1] === '1/4' ? 0.25 : 0.5);
  return effect;
}

function merge(into, effect) {
  if (effect.adds) into.adds ??= effect.adds;
  for (const [type, multiplier] of Object.entries(effect.takes ?? {}))
    (into.takes ??= {})[type] = Math.min(into.takes?.[type] ?? Infinity, multiplier);
  return into;
}

/** Many abilities are several others in one: "Flash Fire + Water Absorb." */
function effectOf(ability, seen = new Set()) {
  if (seen.has(ability.name)) return {};
  seen.add(ability.name);
  const effect = merge({}, SPECIAL[ability.name] ?? readEffect(ability.desc));
  const parts = ability.desc.split(/\s*\+\s*/).map((p) => p.replace(/\.\s*$/, '').trim());
  if (parts.length > 1)
    for (const part of parts) {
      const other = byAbilityName.get(part);
      if (other) merge(effect, effectOf(other, seen));
    }
  return effect;
}

const abilities = er.abilities
  .filter((a) => a.id > 0)
  .map((a) => {
    const effect = effectOf(a);
    return {
      id: a.id,
      name: a.name,
      description: a.desc,
      ...(Object.keys(effect).length ? { effect } : {}),
      ...(moveRules.abilities[a.id] ? { rules: moveRules.abilities[a.id] } : {}),
    };
  });

// ---------- Moves ----------
const CATEGORIES = {
  PHYSICAL: 'physical',
  SPECIAL: 'special',
  STATUS: 'status',
  HITS_DEF: 'special',
  HITS_SPDEF: 'physical',
};
const moves = er.moves
  .filter((m) => m.id > 0)
  .map((m) => {
    const target = er.targetT[m.target];
    return {
      id: m.id,
      name: m.name,
      type: typeName(m.types[0]),
      // "Highest offense" moves pick a side in battle: shown as special
      category: CATEGORIES[er.splitT[m.split]] ?? 'special',
      power: m.pwr > 1 ? m.pwr : null,
      accuracy: m.acc || null,
      pp: m.pp,
      description: m.lDesc || m.desc,
      ...(target === 'FOES_AND_ALLY' ? { spread: 'all' } : {}),
      ...(target === 'BOTH' ? { spread: 'foes' } : {}),
      ...(m.prio ? { priority: m.prio } : {}),
      ...(m.usesHpType ? { hiddenPower: true } : {}),
      ...(moveRules.moves[m.id] ? { flags: moveRules.moves[m.id] } : {}),
      ...(moveRules.hits[m.id] ? { hits: moveRules.hits[m.id] } : {}),
      ...(moveRules.single.includes(m.id) ? { single: true } : {}),
      ...(/^USE_HIGHEST/.test(er.splitT[m.split]) ? { bestAttack: true } : {}),
      ...(m.flags.some((f) => er.flagsT[f] === 'Always Crits') ? { crits: true } : {}),
    };
  });

// ---------- Items ----------
/** Top-level "name { … }" blocks of a textproto file */
const blocks = (text, name) =>
  [...text.replace(/\r/g, '').matchAll(new RegExp(`^${name} \\{\\n([\\s\\S]*?)^\\}`, 'gm'))].map(
    (m) => m[1],
  );
const tagsOf = new Map(
  blocks(await (await get(`${CONFIG}MoveList.textproto`)).text(), 'moves').map((block) => [
    /^ {2}id: (\w+)/m.exec(block)?.[1],
    moveTags(block),
  ]),
);
for (const move of moves) {
  const tags = tagsOf.get(er.moves.find((m) => m.id === move.id).NAME);
  if (tags?.length) move.tags = tags;
}
// Always lowers the Speed of the foe in 2.65 final
if (FINAL) moves.find((m) => m.name === 'Ice Wall').tags = ['stats'];
/** "Pok\\303\\251mon" -> "Pokémon" (bytes written in octal) */
const unescape = (s) =>
  Buffer.from(
    s.replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8))).replace(/\\(.)/g, '$1'),
    'latin1',
  ).toString('utf8');
const POCKETS = {
  POCKET_BERRIES: 'berry',
  POCKET_ITEMS: 'hold',
  // Single-use held items (Throat Spray, herbs, seeds...): the game has no potions there
  POCKET_MEDICINE: 'hold',
  POCKET_BATTLE: 'hold',
  POCKET_MEGA_STONES: 'hold',
};
const itemConfig = new Map();
for (const file of ['Battle', 'Berries', 'Items', 'Medicine', 'MegaStones']) {
  for (const block of blocks(
    await (await get(`${CONFIG}items/${file}List.textproto`)).text(),
    'item',
  )) {
    itemConfig.set(/^ {2}id: (\w+)/m.exec(block)?.[1], {
      description: unescape(/^ {2}description: "(.*)"$/m.exec(block)?.[1] ?? ''),
      pocket: POCKETS[/^ {2}grouping: (\w+)/m.exec(block)?.[1]],
    });
  }
}
const items = [];
const itemIcons = {};
for (const i of er.items) {
  if (i.id <= 0) continue;
  const known = rrItems.get(norm(i.name));
  const config = itemConfig.get(i.NAME) ?? FINAL_ONLY.items[i.NAME];
  items.push({
    id: i.id,
    name: i.name,
    description: config?.description || known?.description || '',
    ...(config?.pocket ? { pocket: config.pocket } : {}),
  });
  if (known) itemIcons[i.id] = known.id;
}
// Icons found by fetch-item-icons.mjs
const icons = await local('./elite-redux/game-data.json').then(
  (data) => data.itemIcons,
  () => ({}),
);
for (const i of items)
  itemIcons[i.id] =
    icons[i.id] ??
    icons[FINAL_ONLY.items[er.items.find((x) => x.id === i.id).NAME]?.icon] ??
    itemIcons[i.id] ??
    0;

// ---------- Species ----------
const rrByName = new Map();
for (const [id, s] of Object.entries(rrSpecies))
  if (!rrByName.has(norm(s.name))) rrByName.set(norm(s.name), { id: Number(id), dex: s.dex });

// The plain form has the lowest ID
const rrByDex = new Map();
for (const { id, dex } of rrByName.values()) if (!rrByDex.has(dex)) rrByDex.set(dex, id);

const species = {};
const sprites = {};
const ownSprites = [];
const speciesId = new Map(er.species.map((s) => [s.NAME, s.id]));
for (const s of er.species) {
  if (s.id <= 0) continue;
  const [hp, atk, def, spa, spd, spe] = s.stats.base;
  const [first, second, third] = s.stats.abis;
  species[s.id] = {
    dex: s.dex.id,
    name: s.name,
    types: [...new Set(s.stats.types.map(typeName))].filter((t) => realTypes.has(t)),
    baseStats: { hp, atk, def, spa, spd, spe },
    // The app lists the third choice (hidden ability) first
    abilityIds: [third, first, second],
    innateIds: s.stats.inns,
    // In the Pokédex in hectograms; 0: not filled in yet
    ...(s.dex.hw[1] ? { weight: s.dex.hw[1] / 10 } : {}),
    // Elite Redux uses one experience curve for every species
    growthRate: 'slow',
  };
  const known = rrByName.get(norm(s.name));
  if (known && known.dex === s.dex.id && !s.NAME.includes('REDUX')) sprites[s.id] = known.id;
  else if (FINAL_ONLY.sameAs[s.id] === 'AERODACTYL_MEGA')
    sprites[s.id] = sprites[speciesId.get('SPECIES_AERODACTYL_MEGA')];
  else if (FINAL_ONLY.sameAs[s.id]) sprites[s.id] = rrByDex.get(FINAL_ONLY.sameAs[s.id]);
  else if (FINAL_ONLY.graphics[s.id]) sprites[s.id] = `elite-redux/${s.id}`;
  else {
    sprites[s.id] = `elite-redux/${s.id}`;
    ownSprites.push([s.id, s.NAME.replace('SPECIES_', '')]);
  }
}

// ---------- Smogon ----------
// Pages of the Pokémon that exist in the official games, as a hint: Elite Redux changes their
// stats and abilities. No tier, for the same reason; nothing for Redux and other original forms.
const pages = new Map(
  Object.values(await local('./smogon.json')).map((s) => [s.path.split('/')[2], s.path]),
);
// Official forms Radical Red has no page for, by the newest generation that has one
const MORE_PAGES = {
  sv: `vulpix-alola meowth-alola meowth-galar slowpoke-galar articuno-galar voltorb-hisui
    tauros-paldea-combat rotom-fan meloetta-pirouette meowstic-m meowstic-f oricorio-pau
    lycanroc-midnight necrozma-dawn-wings scream-tail`,
  ss: `mr-mime-galar zigzagoon-galar darumaka-galar yamask-galar darmanitan-galar-zen
    pumpkaboo-small pumpkaboo-large pumpkaboo-super gourgeist-small gourgeist-large
    gourgeist-super`,
  sm: `kyogre-primal groudon-primal necrozma-ultra charizard-mega-x charizard-mega-y beedrill-mega
    pidgeot-mega alakazam-mega slowbro-mega kangaskhan-mega pinsir-mega aerodactyl-mega
    mewtwo-mega-x mewtwo-mega-y steelix-mega scizor-mega heracross-mega houndoom-mega
    tyranitar-mega sceptile-mega blaziken-mega swampert-mega gardevoir-mega sableye-mega
    mawile-mega aggron-mega medicham-mega manectric-mega sharpedo-mega camerupt-mega altaria-mega
    absol-mega glalie-mega salamence-mega metagross-mega latias-mega latios-mega lopunny-mega
    garchomp-mega abomasnow-mega gallade-mega audino-mega diancie-mega rayquaza-mega`,
};
for (const [gen, slugs] of Object.entries(MORE_PAGES)) {
  for (const slug of slugs.split(/\s+/)) {
    if (!pages.has(slug)) pages.set(slug, `${gen}/pokemon/${slug}/`);
  }
}
const REGIONS = { ALOLAN: 'ALOLA', GALARIAN: 'GALAR', HISUIAN: 'HISUI', PALDEAN: 'PALDEA' };
const SLUGS = {
  meowstic: 'meowstic-m',
  'meowstic-female': 'meowstic-f',
  'indeedee-female': 'indeedee-f',
  'calyrex-ice-rider': 'calyrex-ice',
  'calyrex-shadow-rider': 'calyrex-shadow',
  'urshifu-rapid-strike-style': 'urshifu-rapid-strike',
  'darmanitan-zen-mode-galar': 'darmanitan-galar-zen',
};
// Official forms that play like their species, or that Smogon covers on its page
const SAME_PAGE = new RegExp(
  '^(' +
    [
      'pikachu-(cosplay|rock-star|belle|pop-star|ph-d|libre|original|hoenn|sinnoh|unova|kalos|alola|partner|partner-cap|world)',
      'pichu-spiky.*|(eevee|meowth)-partner|unown-([b-z]|emark|qmark)|castform-(sunny|rainy|snowy)',
      'burmy-(sandy|trash).*|cherrim-sunshine|(shellos|gastrodon)-east.*|arceus-(?!mega|primal).*',
      'basculin-(blue|white).*|darmanitan-zen.*|(deerling|sawsbuck)-(summer|autumn|winter)',
      'keldeo-resolute|genesect-.*-drive|greninja-(battle-bond|ash)|vivillon-(?!mega).*',
      '(flabebe|floette|florges)-(yellow|orange|blue|white).*|furfrou-(?!mega).*|aegislash-blade',
      'xerneas-active|zygarde-(10|50)-power-construct|zygarde-complete|rockruff-own-tempo',
      'wishiwashi-school|silvally-dragon|minior-(?!mega).*|mimikyu-busted|magearna-original.*',
      'cramorant-(gulping|gorging)|toxtricity-low-key|(sinistea|polteageist)-antique',
      'alcremie-(?!mega).*|eiscue-noice.*|morpeko-hangry|zarude-dada|palafin-hero',
      'dudunsparce-three.*|maushold-four.*|tatsugiri-(curly|stretchy|droopy)',
      'squawkabilly-(green|blue|yellow|white).*',
    ].join('|') +
    ')$',
);
const smogon = {};
for (const s of er.species) {
  if (s.id <= 0 || s.NAME.includes('REDUX')) continue;
  const name = s.NAME.replace('SPECIES_', '')
    .split('_')
    .map((word) => REGIONS[word] ?? word)
    .join('-')
    .toLowerCase()
    .replace(/-(breed|mask|cloak|sword|shield|cap|color)$/, '');
  const slug = SLUGS[name] ?? name;
  const path = pages.get(slug) ?? (SAME_PAGE.test(slug) ? pages.get(slug.split('-')[0]) : null);
  if (path) smogon[s.id] = { path };
}

// ---------- Forms ----------
// Species sharing a Pokédex number, without those that only exist in battle (Megas, Primals…)
// or follow a held item
const battleOnly = new Set();
// What the Soul Link draft offers: no battle form, no form the player switches to, no look-alike
const draftPool = [];
/** Base stat total under which a Pokémon is not offered, even when it evolves into a strong one */
const MIN_DRAFT_TOTAL = 400;
const NOT_DRAFTED =
  /^ {2}((mega|primal|battle_form) \{|form_shift_of:|randomizer_banned: (IN_BATTLE|BANNED_OTHER))/m;
// Rare and legendary shinies: [species ID, tier, palette file, picture file]
const tierSprites = [];
const shinyTiers = {};
// What a Pokémon becomes in battle with an item: [item ID, species ID] by species
const megas = {};
const itemIds = new Map(er.items.map((i) => [i.NAME, i.id]));
const addMega = (from, item, to) => {
  const base = speciesId.get(from);
  if (species[base] && species[to] && itemIds.has(item))
    (megas[base] ??= []).push([itemIds.get(item), to]);
};
for (const block of blocks(await (await get(`${CONFIG}SpeciesList.textproto`)).text(), 'species')) {
  if (/^ {2}(mega|primal|battle_form) \{/m.test(block))
    battleOnly.add(/^ {2}id: (\w+)/m.exec(block)?.[1]);
  const id = speciesId.get(/^ {2}id: (\w+)/m.exec(block)?.[1]);
  if (species[id] && !NOT_DRAFTED.test(block)) draftPool.push(id);
  for (const [, from, item] of block.matchAll(
    /^ {2}(?:mega|primal) \{\n {4}from: (\w+)\n {4}item: (\w+)/gm,
  ))
    addMega(from, item, id);
  // Multi-Headed: one hit per head
  const heads = /^ {2}heads: (\d)/m.exec(block)?.[1];
  if (heads && species[id]) species[id].heads = Number(heads);
  ['rare', 'legendary'].forEach((tier) => {
    const palette = new RegExp(`^ {4}${tier}: "(.*)"`, 'm').exec(block)?.[1];
    if (!palette || !species[id]) return;
    // "anim_front" holds two frames: the still picture is next to it
    const front = /^ {4}front \{\n {6}path: "(.*)"/m.exec(block)[1].replace(/anim_front$/, 'front');
    tierSprites.push([id, tier, palette, front]);
    shinyTiers[id] = [...(shinyTiers[id] ?? []), tier];
  });
}
// Newer than the public configuration
addMega('SPECIES_SALAMENCE_REDUX', 'ITEM_SALAMENCITE_R', 2327);
addMega('SPECIES_METAGROSS_REDUX', 'ITEM_METAGROSSITE_R', 2331);
if (FINAL) {
  for (const name of FINAL_ONLY.battleOnly) battleOnly.add(name);
  draftPool.push(...FINAL_ONLY.drafted.map((name) => speciesId.get(name)));
  for (const mega of FINAL_ONLY.megas) addMega(...mega);
}
const ITEM_FORMS = /_MEGA|_PRIMAL|^SPECIES_(ARCEUS|SILVALLY|GENESECT|OGERPON)/;
const groups = new Map();
for (const s of er.species) {
  if (s.id <= 0 || battleOnly.has(s.NAME) || ITEM_FORMS.test(s.NAME)) continue;
  groups.set(s.dex.id, [...(groups.get(s.dex.id) ?? []), s.id]);
}
const forms = [...groups.values()].filter((ids) => ids.length > 1);

// ---------- Learnsets and evolutions ----------
// Tutor moves have no place nor order in the data: one entry per move
const tutorMoves = [...new Set(er.species.flatMap((s) => s.tutor))].sort((a, b) => a - b);
const tutorIndex = new Map(tutorMoves.map((move, i) => [move, i]));
const learnsets = {
  tms: [],
  tutors: tutorMoves.map((move, i) => [i, move, 0, '']),
  caps: [],
  species: {},
};
const EVOLUTION_METHODS = { EVO_LEVEL: 4, EVO_LEVEL_MALE: 101, EVO_LEVEL_FEMALE: 102 };
const evolutions = {};
for (const s of er.species) {
  if (s.id <= 0) continue;
  learnsets.species[s.id] = {
    levelup: s.levelUpMoves.map((m) => [m.id, m.lv]),
    tm: [],
    tutor: s.tutor.map((move) => tutorIndex.get(move)),
  };
  const list = s.evolutions
    // "in" is a position in the list of species, not a species ID
    .map((e) => ({
      method: EVOLUTION_METHODS[er.evoKindT[e.kd]],
      level: e.rs,
      to: er.species[e.in],
    }))
    .filter((e) => e.method && species[e.to?.id])
    .map((e) => [e.method, Number(e.level), e.to.id]);
  if (list.length) evolutions[s.id] = list;
}
const baseStatTotal = (id) =>
  Object.values(species[id].baseStats).reduce((sum, stat) => sum + stat, 0);

// ---------- Locations ----------
const locations = {};
const sections = (await (await get(LOCATIONS)).json()).map_sections;
sections.forEach((s, id) => {
  if (s.name)
    locations[id] = s.name
      .toLowerCase()
      .replace(/(^|[\s.'-])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase());
});

// ---------- Wild encounters ----------
// Each map lists its slots as [min level, max level, index in er.species]; the slot chances are the
// same everywhere. A species found in several slots is listed once, chances added up.
const rates = er.locations;
const rods = {
  oldRod: [0, rates.rodGrade[0]],
  goodRod: [rates.rodGrade[0] + 1, rates.rodGrade[1]],
  superRod: [rates.rodGrade[1] + 1, rates.rodGrade[2]],
};
const tableOf = (slots, chances, from = 0, to = slots.length - 1) => {
  const found = new Map();
  for (let i = from; i <= to && i < slots.length; i++) {
    const [min, max, index] = slots[i];
    const id = er.species[index]?.id;
    if (!index || !id || !species[id]) continue;
    const seen = found.get(id);
    if (seen) {
      seen[0] = Math.min(seen[0], min);
      seen[1] = Math.max(seen[1], max);
      seen[3] += chances[i];
    } else found.set(id, [min, max, id, chances[i]]);
  }
  return [...found.values()].sort((a, b) => b[3] - a[3] || a[0] - b[0]);
};
const encounters = [];
for (const map of rates.maps) {
  const tables = {};
  const put = (name, table) => table.length && (tables[name] = table);
  if (map.land) put('land', tableOf(map.land, rates.landRate));
  if (map.water) put('water', tableOf(map.water, rates.waterRate));
  if (map.fish)
    for (const [rod, [from, to]] of Object.entries(rods)) {
      const chances = rates.fishRate.slice(from, to + 1);
      const total = chances.reduce((sum, c) => sum + c, 0);
      put(
        rod,
        tableOf(
          map.fish,
          rates.fishRate.map((c) => Math.round((c * 100) / total)),
          from,
          to,
        ),
      );
    }
  if (map.honey) put('honey', tableOf(map.honey, rates.honeyRate));
  if (map.rock) put('rock', tableOf(map.rock, rates.rockRate));
  if (map.hidden) put('hidden', tableOf(map.hidden, rates.hiddenRate));
  if (Object.keys(tables).length) encounters.push({ map: er.mapsT[map.id], tables });
}
// Gifts, starters, prizes and static Pokémon (0: a battle, the others: given)
const gifts = er.species.flatMap((s) =>
  species[s.id] ? s.SEnc.map((e) => ({ map: er.mapsT[e.map], id: s.id, battle: e.how === 0 })) : [],
);
for (const { map } of gifts)
  if (!encounters.some((e) => e.map === map)) encounters.push({ map, tables: {} });
for (const place of encounters) {
  const here = gifts.filter((g) => g.map === place.map);
  if (here.length) place.gifts = here.map(({ id, battle }) => [id, battle ? 1 : 0]);
}
encounters.sort((a, b) => a.map.localeCompare(b.map, 'en', { numeric: true }));
// Altering Cave has one table per event: numbered
const tables = new Map();
for (const { map } of encounters) tables.set(map, (tables.get(map) ?? 0) + 1);
const named = new Map();
for (const place of encounters) {
  if (tables.get(place.map) === 1) continue;
  const count = (named.get(place.map) ?? 0) + 1;
  named.set(place.map, count);
  place.map += ` (${count})`;
}

await mkdir(new URL('./', out), { recursive: true });
await writeFile(
  out,
  JSON.stringify({
    species,
    moves,
    abilities,
    items,
    learnsets,
    evolutions,
    forms,
    megas,
    shinyTiers,
    smogon,
    sprites,
    itemIcons,
    locations,
    encounters,
    draftPool: draftPool.filter((id) => baseStatTotal(id) >= MIN_DRAFT_TOTAL).sort((a, b) => a - b),
  }),
);
console.log(
  `${Object.keys(species).length} species, ${moves.length} moves, ${abilities.length} abilities ` +
    `(${abilities.filter((a) => a.effect).length} change matchups), ${items.length} items, ` +
    `${forms.length} species with several forms`,
);

// ---------- Sprites only Elite Redux has ----------
await mkdir(new URL('shiny/', spriteDir), { recursive: true });
const queue = ownSprites.flatMap(([id, name]) => [
  [new URL(`${id}.png`, spriteDir), `${DEX}sprites/${name}.png`],
  [new URL(`shiny/${id}.png`, spriteDir), `${DEX}sprites/${name}_SHINY.png`],
]);
let failed = 0;
await Promise.all(
  Array.from({ length: 16 }, async () => {
    for (let job = queue.pop(); job; job = queue.pop()) {
      const [file, url] = job;
      if (
        await access(file).then(
          () => true,
          () => false,
        )
      )
        continue;
      try {
        await writeFile(file, Buffer.from(await (await get(url)).arrayBuffer()));
      } catch (error) {
        failed++;
        console.warn(error.message);
      }
    }
  }),
);
console.log(`${ownSprites.length} species with their own sprite, ${failed} files missing`);

// ---------- Rare and legendary shinies ----------
/** PNG chunk: length, type, data, CRC */
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** The same indexed PNG with other colours; the first one is the transparent background */
function recolour(png, colours) {
  const parts = [png.subarray(0, 8)];
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    if (type === 'PLTE') parts.push(chunk('PLTE', colours), chunk('tRNS', Buffer.from([0])));
    else if (type !== 'tRNS') parts.push(png.subarray(at, at + size + 12));
    at += size + 12;
  }
  return Buffer.concat(parts);
}

/** Colours of a JASC palette file */
async function paletteOf(url) {
  const lines = (await (await get(url)).text()).trim().split(/\r?\n/);
  return Buffer.from(lines.slice(3).flatMap((l) => l.trim().split(/\s+/).map(Number)));
}

for (const [id, tier, palette, front] of tierSprites) {
  const colours = await paletteOf(`${GRAPHICS}${palette}.pal`);
  const png = Buffer.from(await (await get(`${GRAPHICS}${front}.png`)).arrayBuffer());
  await mkdir(new URL(`${tier}/`, spriteDir), { recursive: true });
  await writeFile(new URL(`${tier}/${id}.png`, spriteDir), recolour(png, colours));
}
if (FINAL) {
  for (const [id, folder] of Object.entries(FINAL_ONLY.graphics)) {
    const png = Buffer.from(
      await (await get(`${FINAL_GRAPHICS}${folder}/front.png`)).arrayBuffer(),
    );
    for (const [dir, name] of [
      ['', 'normal'],
      ['shiny/', 'shiny'],
    ])
      await writeFile(
        new URL(`${dir}${id}.png`, spriteDir),
        recolour(png, await paletteOf(`${FINAL_GRAPHICS}${folder}/${name}.pal`)),
      );
  }
}
console.log(`${tierSprites.length} rare or legendary shiny sprites`);
