// Usage: node src/app/data/build-elite-redux-trainers.mjs
//
// Writes, in the numbers of this app's data:
// - elite-redux/trainers-{ace,elite,hell}.json: the teams of the trainers of 2.65.5, by difficulty
// - elite-redux/calc-data.json: what the damage calc needs to know of the moves and of the items
//
// Teams and names: ER-nextdex, https://github.com/ForwardFeed/ER-nextdex (GPL-3.0). Classes, move
// behaviours, items and the skills of the trainers of Hell mode: the public configuration of the
// game, https://github.com/mattfleu99/er-config
import { readFile, writeFile } from 'node:fs/promises';

const DEX = 'https://raw.githubusercontent.com/ForwardFeed/ER-nextdex/main/static/';
const CONFIG = 'https://raw.githubusercontent.com/mattfleu99/er-config/upcoming/';
const out = new URL('./elite-redux/', import.meta.url);
const get = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
};
const er = JSON.parse(await get(`${DEX}js/data/gameDataV2.65.5.json`));
const game = JSON.parse(await readFile(new URL('game-data.json', out), 'utf8'));
/** Top-level "name { … }" blocks of a textproto file */
const blocks = (text, name) =>
  [...text.replace(/\r/g, '').matchAll(new RegExp(`^${name} \\{\\n([\\s\\S]*?)^\\}`, 'gm'))].map(
    (m) => m[1],
  );
const field = (block, name) => new RegExp(`^ *${name}: "?([^"\\n]+)`, 'm').exec(block)?.[1];
const title = (constant) =>
  constant
    .split('_')
    .map((word) => word[0] + word.slice(1).toLowerCase())
    .join(' ');

// ---------- Moves and items ----------
/** Behaviours that change the power, the stats or the type matchup of a move */
const EFFECTS = new Set(
  (
    'ERUPTION LOW_KICK HEAT_CRASH FLAIL HEX INFERNAL_PARADE ACROBATICS PUNISHMENT STORED_POWER ' +
    'ELECTRO_BALL GYRO_BALL PAYBACK BOLT_BEAK RETALIATE LASH_OUT GRAV_APPLE TERRAIN_PULSE ' +
    'RISING_VOLTAGE EXPANDING_FORCE FREEZE_DRY WEATHER_BALL WAKE_UP_SLAP SMELLINGSALT FACADE ' +
    'BRINE VENOSHOCK DOUBLE_DMG_IF_STATUS1 SOLARBEAM KNOCK_OFF FOUL_PLAY BODY_PRESS TRIPLE_KICK ' +
    'WEATHER_BOOST IGNORE_TYPE_IMMUNITY REVELATION_DANCE SPIT_UP SYNCHRONOISE NATURAL_GIFT ' +
    'CHANGE_TYPE_ON_ITEM SUPER_FANG SUPER_FANG_HAZE LEVEL_DAMAGE FINAL_GAMBIT ENDEAVOR ' +
    'BRICK_BREAK SMACK_DOWN MISTY_TERRAIN_BOOST FUTURE_SIGHT SPARKLING_ARIA'
  ).split(' '),
);
const superEffective = new Map(
  blocks(await get(`${CONFIG}MoveBehaviorConfigList.textproto`), '\\w+').map((block) => [
    field(block, 'id'),
    field(block, 'super_effective_vs'),
  ]),
);
const config = new Map(
  blocks(await get(`${CONFIG}MoveList.textproto`), 'moves').map((b) => [field(b, 'id'), b]),
);
const nameOf = new Map(er.moves.map((m) => [m.id, m.NAME]));
const moves = {};
for (const move of game.moves) {
  const block = config.get(nameOf.get(move.id));
  if (!block) continue; // Newest moves: nothing but their damage
  const effect = field(block, 'effect')?.replace('EFFECT_', '');
  const vs = field(block, 'super_effective_vs') ?? superEffective.get(`EFFECT_${effect}`);
  const type2 = field(block, 'type2');
  const argument = field(block, 'misc') ?? field(block, 'status');
  const misc = effect === 'MISC_HIT' || effect === 'SYNCHRONOISE';
  const split = field(block, 'split_modifier');
  const on = (name) => new RegExp(`^ {2}${name}: true`, 'm').test(block);
  // Doubled, or half stronger, on a foe that bleeds or in the fog
  const damage = /damage \{[\s\S]*?(STATUS1_BLEED|WEATHER_FOG_ANY)[\s\S]*?multiply: ([\d.]+)/.exec(
    block,
  );
  const facts = {
    ...(EFFECTS.has(effect) ? { effect } : {}),
    ...(EFFECTS.has(effect) && effect.startsWith('DOUBLE_DMG') ? { status: argument } : {}),
    ...(misc && argument ? { effect: argument.replace('MISC_EFFECT_', '') } : {}),
    ...(effect === 'SPARKLING_ARIA' ? { effect: undefined } : {}),
    ...(damage ? { effect: damage[1].split('_')[1], by: +damage[2] } : {}),
    ...(vs ? { vs: title(vs.replace('TYPE_', '')) } : {}),
    ...(type2 ? { type2: title(type2.replace('TYPE_', '')) } : {}),
    ...(split ? { split } : {}),
    ...(on('ignores_stat_stages') ? { ignoresBoosts: true } : {}),
    ...(on('ignores_ability') ? { ignoresAbility: true } : {}),
    ...(on('double_damage_vs_mega') ? { vsMega: true } : {}),
    ...(on('ballistic') ? { ballistic: true } : {}),
    ...(on('weather') ? { weather: true } : {}),
    ...(on('bone') ? { bone: true } : {}),
    ...(/^ {2}crit: HIGH/m.test(block) ? { highCrit: true } : {}),
  };
  if (Object.keys(facts).some((key) => facts[key] !== undefined)) moves[move.id] = facts;
}

const HOLD = new Set(
  (
    'MUSCLE_BAND WISE_GLASSES SOUL_DEW GEMS PLATE TYPE_POWER THICK_CLUB DEEP_SEA_TOOTH LIGHT_BALL ' +
    'LEEK CHOICE_BAND CHOICE_SPECS CHOICE_SCARF DEEP_SEA_SCALE METAL_POWDER EVIOLITE ' +
    'ASSAULT_VEST TACTICAL_VEST EXPERT_BELT LIFE_ORB PUNCHING_GLOVE RESIST_BERRY IRON_BALL ' +
    'MACHO_BRACE POWER_ITEM AIR_BALLOON SWIRLY_GLASSES PROTECTIVE_PADS UTILITY_UMBRELLA ' +
    'RING_TARGET ABILITY_SHIELD MEMORY QUICK_POWDER BOOSTER_ENERGY SCOPE_LENS HEAVY_DUTY_BOOTS'
  ).split(' '),
);
const itemId = new Map(er.items.map((i) => [i.NAME, i.id]));
const items = {};
for (const file of ['Battle', 'Berries', 'Items', 'Medicine', 'MegaStones'])
  for (const block of blocks(await get(`${CONFIG}items/${file}List.textproto`), 'item')) {
    const own = field(block, 'id');
    let effect = field(block, 'hold_effect')?.replace('HOLD_EFFECT_', '');
    // The effects that belong to one item have its name
    if (effect === 'CUSTOM') effect = own.replace('ITEM_', '');
    const gift = /natural_gift \{\s*power: (\d+)\s*type: TYPE_(\w+)/.exec(block);
    const id = itemId.get(own);
    if (!id || (!HOLD.has(effect) && !gift)) continue;
    const type = field(block, 'hold_effect_type');
    const strength = field(block, 'hold_effect_strength');
    items[id] = {
      ...(HOLD.has(effect) ? { effect } : {}),
      ...(strength ? { strength: +strength } : {}),
      ...(type ? { type: title(type.replace('TYPE_', '')) } : {}),
      ...(gift ? { gift: [+gift[1], title(gift[2])] } : {}),
    };
  }
await writeFile(new URL('calc-data.json', out), JSON.stringify({ moves, items }) + '\n');

// ---------- When each trainer is met ----------
const STEVEN = 'Ever Grande City Champions Room';
/** Places in the order of the story, one line for each Badge */
const STORY = [
  ['Route 103', 'Route 102', 'Route 104', 'Petalburg Woods', 'Rustboro City Gym'],
  [
    ...['Route 116', 'Rusturf Tunnel', 'Rustboro City', 'Route 106', 'Granite Cave Stevens Room'],
    ...['Granite Cave B2F', 'Petalburg Woods 3', 'Dewford Manor 1F', 'Dewford Town Gym'],
  ],
  [
    ...['Route 109', 'Route 109 Seashore House', 'Slateport City Oceanic Museum 2F'],
    ...['Slateport City', 'Route 110', 'Route 110 Trick House Puzzle 1', 'Route 103 East'],
    ...['Route 117', 'Verdanturf Meadow', 'Mauville City', 'Mauville City Game Corner'],
    'Mauville City Gym',
  ],
  [
    ...['Route 110 Trick House Puzzle 2', 'Route 111', 'Route 112', 'Route 113', 'Route 114'],
    ...['Meteor Falls 1F 1R', 'Route 115', 'Mt Chimney', 'Ashen Woods', 'Jagged Pass'],
    ...['Lavaridge Town Pokemon Center 1F', 'Lavaridge Town Gym B1F', 'Lavaridge Town Gym 1F'],
  ],
  [
    ...['Route 110 Trick House Puzzle 3', 'Route 111 Desert', 'Route 111 Ruins Exterior'],
    ...['Route 111 Sunhollow Ruins', 'Route 111 Sunhollow Ruins Museum', 'Petalburg City Gym'],
  ],
  [
    ...['Route 110 Trick House Puzzle 4', 'Route 105', 'Route 107', 'Route 108'],
    ...['Abandoned Ship Rooms 1F', 'Abandoned Ship Corridors 1F', 'Abandoned Ship Rooms 2 1F'],
    ...['Abandoned Ship Corridors B1F', 'Abandoned Ship Hidden Floor Rooms', 'Seaspray Cave B1F'],
    ...['Meteor Falls 1F 2R', 'Route 118', 'Route 119', 'Route 119 Weather Institute 1F'],
    ...['Route 119 Weather Institute 2F', 'Fortree City Mart', 'Fortree City Gym'],
  ],
  [
    ...['Route 120', 'Route 121', 'Lilycove City', 'Lilycove City Cove Lily Motel 2F'],
    ...['Mt Pyre 2F', 'Mt Pyre 3F', 'Mt Pyre 4F', 'Mt Pyre 5F', 'Mt Pyre 6F', 'Mt Pyre Exterior'],
    ...['Mt Pyre Summit', 'Route 123', 'Route 110 Trick House Puzzle 6', 'Magma Hideout 1F'],
    ...['Magma Hideout 2F 1R', 'Magma Hideout 2F 2R', 'Magma Hideout 3F 1R'],
    ...['Magma Hideout 3F 2R', 'Magma Hideout 4F', 'Aqua Hideout 1F', 'Aqua Hideout B1F'],
    ...['Aqua Hideout B2F', 'Altering Cave B1F', 'Route 124', 'Route 125', 'Mossdeep City Gym'],
  ],
  [
    ...['Route 110 Trick House Puzzle 7', 'Mossdeep City Space Center 1F'],
    ...['Mossdeep City Space Center 2F', 'Route 126', 'Route 127', 'Route 128'],
    ...['Seafloor Cavern Room 1', 'Seafloor Cavern Room 3', 'Seafloor Cavern Room 4'],
    ...['Seafloor Cavern Room 9', 'Sootopolis City Gym B1F', 'Sootopolis City Gym 1F'],
  ],
  [
    ...['Route 129', 'Route 130', 'Route 131', 'Sky Pillar Outside', 'Route 132', 'Route 133'],
    ...['Route 134', 'Route 110 Trick House Puzzle 8', 'Victory Road 1F', 'Victory Road B1F'],
    ...['Victory Road B2F', 'Victory Road Urshifus', 'Ever Grande City Pokemon League 1F'],
    ...['Ever Grande City Sidneys Room', 'Ever Grande City Phoebes Room'],
    ...['Ever Grande City Glacias Room', 'Ever Grande City Drakes Room', STEVEN],
  ],
];
const BOSSES = [
  ...['Roxanne', 'Brawly', 'Wattson', 'Flannery', 'Norman', 'Winona', 'Tate & Liza', 'Juan'],
  ...['Champion', 'Postgame'],
];
/** Level caps of the game, by Badges: "more" (Ace), then Elite and Hell; the last one after them */
const CAPS = {
  ace: [18, 25, 40, 50, 55, 70, 85, 92, 100, 100],
  elite: [16, 23, 36, 45, 50, 55, 60, 70, 100, 100],
};
CAPS.hell = CAPS.elite;
/** Where the dex puts them is not where they fight */
const MOVED = [
  [/ Lilycove /, 'Lilycove City'],
  [/^(Daisy|Rhett|Marcos|Andrew|Miguel|Amy And Liv|Pete|Isabelle)\b/, 'Route 103 East'],
  [/^Tate And Liza/, 'Mossdeep City Gym'],
  [/^Grunt Weather Inst [134]$/, 'Route 119 Weather Institute 1F'],
  [/^Steven$/, STEVEN],
  [/ Meteor Falls$/, 'Meteor Falls 1F 1R', /^(May|Brendan) /],
];
const at = new Map(
  STORY.flatMap((places, split) => places.map((place, i) => [place, { split, i }])),
);
const PLACES = {
  'Route 103 East': 'Route 103',
  [STEVEN]: 'Ever Grande City',
  'Victory Road Urshifus': 'Victory Road',
  'Evergrande City Mono Champ Room 1': 'Ever Grande City',
};
const placeName = (map) =>
  (PLACES[map] ?? map)
    .replace(/^(Ever Grande City|Granite Cave) \w+s Room$/, '$1')
    .replace(/ Gym .*$/, ' Gym')
    .replace(/ (Rooms?|Corridors)( \d)? ?B?\d?F?$/, '')
    .replace('SSTidal', 'SS Tidal')
    .replace('Mt ', 'Mt. ')
    .replace('Pokemon', 'Pokémon');

// ---------- Trainers ----------
const abilityId = new Map(er.abilities.map((a) => [a.NAME ?? a.name, a.id]));
const byLabel = new Map(er.abilities.map((a) => [a.name.toUpperCase().replace(/\W/g, ''), a.id]));
const trainerConfig = new Map(
  blocks(await get(`${CONFIG}TrainerList.textproto`), '\\w+').map((b) => [field(b, 'id'), b]),
);
const CLASSES = {
  COOLTRAINER: 'Cooltrainer',
  COOLTRAINER_2: 'Cooltrainer',
  LEADER: 'Leader',
  TEAM_AQUA: 'Aqua Grunt',
  TEAM_MAGMA: 'Magma Grunt',
  PKMN_BREEDER: 'Pokémon Breeder',
  PKMN_RANGER: 'Pokémon Ranger',
  SR_AND_JR: 'Sr. & Jr.',
  SIS_AND_BRO: 'Sis & Bro',
  MAGIKARP_GUY: '',
  BUFFEL: '',
  JOHTO_CHAMP: 'Champion',
  ELITE_FOUR: 'Elite Four',
};
/** What the skills of Hell mode bring to a whole team, that the calc counts */
const skillText = await get(`${CONFIG}BattleSkillList.textproto`);
const skillAbilities = new Map(
  [...skillText.replace(/\r/g, '').matchAll(/^ {2}impl \{\n([\s\S]*?)^ {2}\}/gm)].map((m) => [
    field(m[1], 'id'),
    [...m[1].matchAll(/ability: ABILITY_(\w+)/g)].map((a) => a[1]),
  ]),
);
const SKILL_FIELD = {
  SKILL_PERMANENT_RAIN: { weather: 'Rain' },
  SKILL_PERMANENT_PRIMORDIAL_SEA: { weather: 'Heavy Rain' },
  SKILL_PERMANENT_SUN: { weather: 'Sun' },
  SKILL_PERMANENT_SANDSTORM: { weather: 'Sand' },
  SKILL_PERMANENT_FOG: { weather: 'Fog' },
  SKILL_PERMANENT_ELECTRIC_TERRAIN: { terrain: 'Electric' },
};
const unknown = new Set();
const skills = new Map();
for (const block of blocks(
  await get(`${CONFIG}TrainerBattleSkillList.textproto`),
  'trainer_skill',
)) {
  const own = { abilities: [], field: {} };
  for (const [, id, target] of block.matchAll(/skill_id: (\w+)\s*target \{ ?(\w+)/g)) {
    // shortcut: the skills of some Pokémon of a team only are left out, five trainers have them
    if (target !== 'all') continue;
    Object.assign(own.field, SKILL_FIELD[id]);
    for (const name of skillAbilities.get(id) ?? []) {
      const ability = abilityId.get(`ABILITY_${name}`) ?? byLabel.get(name.replace(/_/g, ''));
      if (ability) own.abilities.push(ability);
      else unknown.add(name);
    }
  }
  skills.set(field(block, 'trainer_id'), own);
}

const constant = (name) => `TRAINER_${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
const names = new Set(er.trainers.map((t) => t.name));
const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const spread = (values, usual) =>
  values.every((value) => value === usual)
    ? null
    : Object.fromEntries(STATS.map((stat, i) => [stat, values[i]]));
const HIDDEN = new Set(game.moves.filter((m) => m.hiddenPower).map((m) => m.id));

function teamOf(party, cap) {
  return party.map((mon) => {
    const moves = mon.moves.map((index) => er.moves[index].id).filter((id) => id);
    const { abilityIds } = game.species[er.species[mon.spc].id];
    const own = er.species[mon.spc].stats.abis[mon.abi] || abilityIds.find((id) => id);
    const ivs = spread(mon.ivs, 31);
    const evs = spread(mon.evs, 0);
    return {
      species: er.species[mon.spc].id,
      level: cap,
      item: Math.max(0, er.items[mon.item].id),
      moves,
      ability: own,
      nature: mon.nature,
      ...(ivs ? { ivs } : {}),
      ...(evs ? { evs } : {}),
      ...(moves.some((id) => HIDDEN.has(id)) ? { hiddenPower: er.typeT[mon.hpType] } : {}),
    };
  });
}

const met = er.trainers.flatMap((trainer, index) => {
  if (!trainer.party.length || /^(New T|Oldplayer)/.test(trainer.name)) return [];
  const [, base, number] = /^(.*?)(?: (\d+))?$/.exec(trainer.name);
  const first = er.trainers.find((t) => t.name === `${base} 1` || t.name === base);
  // "Grunt Museum 2" is another trainer, "Sawyer 2" is Sawyer again
  const again =
    +number > 1 && !/Grunt|Sage|Blackbelt|Sunhollow/.test(base) && first && first !== trainer;
  const map = er.mapsT[(trainer.map < 0 ? first : trainer)?.map] ?? '';
  const [, moved = map] = MOVED.find(([who]) => who.test(trainer.name)) ?? [];
  const found = at.get(moved);
  const block = trainerConfig.get(constant(trainer.name)) ?? '';
  const id = field(block, 'class')?.replace('TRAINER_CLASS_', '') ?? '';
  let kind = CLASSES[id] ?? title(id || 'X').replace(/ (M|F)$/, '');
  let name = field(block, 'name') ?? base;
  if (name === name.toUpperCase()) name = title(name);
  name = name.replace('&', ' & ').replace(/  +/g, ' ');
  const starter = /\b(Treecko|Torchic|Mudkip)\b/.exec(trainer.name)?.[1];
  if (/^(May|Brendan)$/.test(name) && starter) [kind, name] = ['Rival', `${name} (${starter})`];
  else if (/^PKMN_TRAINER/.test(id) || !id) kind = 'Pokémon Trainer';
  if (id === 'MONOTYPE_CHAMPION') name = `(${trainer.name.replace('Monochamp ', '')})`;
  if (name === 'Grunt') name = '';
  const variant = /^Steven.*?((Doubles|Legends).*)$/.exec(trainer.name)?.[1].toLowerCase();
  const last = again || variant || !found || base.startsWith('Wallace');
  return {
    trainer,
    order: last ? [BOSSES.length - 1, 0] : [found.split, found.i],
    index,
    is: {
      ids: [trainer.id],
      name:
        [kind, name].filter((part) => part).join(' ') +
        (again ? ` (rematch${+number > 2 ? ` ${number - 1}` : ''})` : '') +
        (variant ? ` (${variant})` : ''),
      place: placeName(moved || 'Hoenn'),
      ...(field(block, 'gender') === 'FEMALE' ? { woman: true } : {}),
    },
    boss:
      !last && (id === 'LEADER' || id === 'ELITE_FOUR' || (id === 'CHAMPION' && found.split === 8)),
    double: trainer.db || field(block, 'forced_double') === 'true',
    skills: skills.get(constant(trainer.name)),
  };
});
met.sort(
  (a, b) =>
    a.order[0] - b.order[0] || a.order[1] - b.order[1] || +a.boss - +b.boss || a.index - b.index,
);

for (const [mode, key] of [
  ['ace', 'party'],
  ['elite', 'insane'],
  ['hell', 'hell'],
]) {
  const splits = BOSSES.map((boss, i) => ({ cap: CAPS[mode][i], boss }));
  const trainers = met.map(({ trainer, is, order: [split], boss, double, skills: extra }) => {
    const known = trainer[key]?.length > 0;
    return {
      ...is,
      split,
      ...(boss ? { boss } : {}),
      ...(double ? { double } : {}),
      // No team of their own in this difficulty: the one of Ace, said on the page
      ...(known ? {} : { from: 'Ace' }),
      ...(mode === 'hell' && extra?.abilities.length ? { abilities: extra.abilities } : {}),
      ...(mode === 'hell' && Object.keys(extra?.field ?? {}).length ? { field: extra.field } : {}),
      party: teamOf(known ? trainer[key] : trainer.party, CAPS[mode][split]),
    };
  });
  await writeFile(
    new URL(`trainers-${mode}.json`, out),
    JSON.stringify({ splits, trainers }).replaceAll('},{"ids"', '},\n{"ids"') + '\n',
  );
  console.log(
    mode,
    trainers.length,
    'trainers,',
    trainers.filter((t) => t.from).length,
    'from Ace',
  );
}
const lost = new Set(
  met
    .filter(({ order: [split], trainer }) => split === 9 && trainer.map >= 0)
    .map(({ trainer }) => `${trainer.name} @ ${er.mapsT[trainer.map]}`),
);
console.log('after the story:', [...lost].join(', '));
console.log('unknown abilities:', [...unknown].join(' ') || 'none');
console.log(Object.keys(moves).length, 'moves,', Object.keys(items).length, 'items');
