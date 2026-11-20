import type { PokemonDb } from '../models/pokemon/pokemon-db';
import {
  type Ability,
  type Item,
  type Move,
  type Nature,
  Pokemon,
} from '../services/pokemon.models';
import type { GameId, ParsedPokemon } from '../services/save-file-parser';
import { evolutionLine } from './evolutions';
import { learnsetOf } from './learnset';
import { STAT_LABELS } from './training';

/** What a player posts: the columns of database/builds.sql */
export interface NewBuild {
  game: GameId;
  species: number;
  ability: number;
  innates: number[];
  item: number;
  nature: number;
  moves: number[];
  /** HP, Atk, Def, SpA, SpD, Spe */
  evs: number[];
  /** Needs abilities or moves the Pokémon does not have by itself */
  unrestricted: boolean;
  /** The one it was made for */
  level_cap: number;
  title: string;
  note: string;
  author: string;
}

export interface SharedBuild extends NewBuild {
  id: number;
  created_at: string;
  upvotes?: number;
  downvotes?: number;
}

/** Same limits as the database */
export const LIMITS = { title: [3, 40], author: [2, 20], note: [0, 400] } as const;

/** Title of a build the player gave none */
export const defaultTitle = (species: string, cap: number) =>
  `${species.slice(0, LIMITS.title[1] - 10)} - Lvl ${cap}`;

const EV_ORDER = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;
/** Signs the builds that come with the site: nobody else can */
export const OFFICIAL_AUTHOR = "King's Shield";
const LINK = /https?:|www\.|discord\.gg/i;

/** Letters of other alphabets and small capitals that look like these ones */
const LOOK_ALIKES = [
  'авеікмнорстухѕјһԁӏցոαβεικνορτυχηᴀʙᴄᴅᴇɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢı',
  'abeikmhopctyxsjhdlgnabeikvoptuxnabcdeghijklmnoprstuvwyzi',
];
const DIGITS = ['01!|35$', 'oiiiess'];
const swap = (text: string, [from, to]: readonly string[]) =>
  [...text].map((c) => to[from.indexOf(c)] ?? c).join('');

/** "King's Shield" and what looks like it, "K1ng $h13ld"…: the same rule as in database/builds.sql */
function isReserved(name: string): boolean {
  const plain = swap(name.toLowerCase(), DIGITS).normalize('NFKD').toLowerCase();
  return /k+[iyl]+n+q*g+[sz]+h+([iyl]*e[iyle]*[iyl]|[iyl]{2,})d/.test(
    swap(plain, LOOK_ALIKES).replace(/[^\p{L}\p{N}]/gu, ''),
  );
}

/** Why one of the texts cannot be posted; null: it can */
export function textProblem(field: keyof typeof LIMITS, text: string): string | null {
  const [min, max] = LIMITS[field];
  const { length } = [...text.trim()];
  if (length < min) return `At least ${min} characters.`;
  if (length > max) return `${max} characters at most.`;
  if (field === 'author' && isReserved(text)) return 'This one is reserved.';
  return LINK.test(text) ? 'No links, please.' : null;
}

/** The build of a Pokémon of the save; null when a part of it is not known */
export function buildOf(
  parsed: ParsedPokemon,
  game: GameId,
  db: PokemonDb,
): Omit<NewBuild, 'title' | 'note' | 'author' | 'level_cap'> | null {
  const mon = Pokemon.fromParsed(parsed, db);
  const species = db.species.get(parsed.speciesId);
  if (!species || parsed.isEgg || !mon.ability || !mon.nature || !mon.moves.length) return null;
  const innates = mon.innates.map((innate) => innate.ability.id);
  const own = (species.innateIds ?? []).filter((id) => id);
  if (innates.length !== own.length) return null;
  const moves = mon.moves.map((move) => move.id);
  return {
    game,
    species: parsed.speciesId,
    ability: mon.ability.id,
    innates,
    item: mon.heldItem?.id ?? 0,
    nature: mon.nature.id,
    moves,
    evs: EV_ORDER.map((stat) => parsed.evs[stat]),
    unrestricted:
      !(species.abilityIds ?? []).includes(mon.ability.id) ||
      innates.some((id, i) => id !== own[i]) ||
      !learns(parsed.speciesId, moves, db),
  };
}

/** Itself, or one of its family before it evolved */
function learns(speciesId: number, moves: readonly number[], db: PokemonDb): boolean {
  const known = new Set(
    evolutionLine(speciesId, db)
      .flat()
      .flatMap((member) => Object.values(learnsetOf(member.speciesId, db)).flat())
      .map(({ move }) => move.id),
  );
  return moves.every((id) => known.has(id));
}

export interface ShownBuild {
  build: SharedBuild;
  species: string;
  types: string[];
  ability: Ability;
  innates: Ability[];
  item: Item | null;
  nature: Nature;
  moves: Move[];
  /** "252 Atk / 252 Spe"; empty: none */
  evs: string;
  /** The Pokémon with this build: what its moves are worth */
  mon: Pokemon;
  /** One of those that come with the site: its level cap is when it has its moves */
  recommended?: boolean;
  /** A Mega: the species that holds its stone */
  base?: number;
  /** It holds a stone: the Mega it becomes, with its abilities */
  mega?: { id: number; name: string; ability: Ability; innates: Ability[] };
}

/** Those it fights with: of its Mega when it holds the stone */
export const abilitiesOf = ({ mega, ability, innates }: ShownBuild) => [
  (mega ?? { ability }).ability,
  ...(mega ?? { innates }).innates,
];

/**
 * A Mega has its ability in the same slot. Not known for an ability or innates the species does not
 * have: the game then draws those of the Mega from the Pokémon itself.
 */
function megaOf(build: SharedBuild, db: PokemonDb): ShownBuild['mega'] {
  const id = db.megas.get(build.species)?.get(build.item);
  const mega = id && db.species.get(id);
  const own = db.species.get(build.species);
  const ability = db.abilities.get(
    mega ? (mega.abilityIds?.[own?.abilityIds?.indexOf(build.ability) ?? -1] ?? 0) : 0,
  );
  const ownInnates = (own?.innateIds ?? []).filter((innate) => innate);
  if (!id || !mega || !ability || ownInnates.join() !== build.innates.join()) return undefined;
  const innates = (mega.innateIds ?? []).flatMap((innate) => db.abilities.get(innate) ?? []);
  return { id, name: mega.name, ability, innates };
}

/** With the data of its game; null when a part of it is not known there */
export function showBuild(build: SharedBuild, db: PokemonDb): ShownBuild | null {
  const species = db.species.get(build.species);
  const ability = db.abilityOf(build.species, build.ability);
  const nature = db.natures[build.nature];
  const innates = build.innates.map((id) => db.abilities.get(id)).filter((a) => !!a);
  const moves = build.moves.map((id) => db.moves.get(id)).filter((m) => !!m);
  const item = db.items.get(build.item) ?? null;
  if (!species || !ability || !nature || (build.item && !item)) return null;
  if (innates.length !== build.innates.length || moves.length !== build.moves.length) return null;
  const evs = Object.fromEntries(EV_ORDER.map((stat, i) => [stat, build.evs[i] ?? 0]));
  const mega = megaOf(build, db);
  const form = mega?.id ?? build.species;
  const parsed = {
    speciesId: form,
    nickname: '',
    moves: build.moves,
    ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
    evs,
    level: 100,
    experience: 0,
    friendship: 255,
    abilitySlot: 0,
    abilityId: mega?.ability.id ?? build.ability,
    heldItem: build.item,
    nature: build.nature,
    personality: 0,
    isEgg: false,
    isShiny: false,
    location: 'box',
    slot: 0,
  } as unknown as ParsedPokemon;
  // With the innates of the build instead of those of the species
  const innateIds = mega?.innates.map((innate) => innate.id) ?? build.innates;
  const withInnates = new Map([[form, { ...(db.species.get(form) ?? species), innateIds }]]);
  const lookup = {
    species: withInnates,
    moves: db.moves,
    types: db.types,
    abilities: db.abilities,
    abilityOf: db.abilityOf.bind(db),
    items: db.items,
    natures: db.natures,
  };
  return {
    build,
    species: species.name,
    types: species.types.map((type) => type.name),
    ability,
    innates,
    mega,
    item,
    nature,
    moves,
    evs: STAT_LABELS.filter(([stat]) => evs[stat])
      .map(([stat, label]) => `${evs[stat]} ${label}`)
      .join(' / '),
    mon: Pokemon.fromParsed(parsed, lookup),
  };
}
