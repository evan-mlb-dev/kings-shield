import type { PokemonDb } from '../models/pokemon/pokemon-db';
import {
  type Ability,
  type Item,
  type Move,
  type Nature,
  Pokemon,
} from '../services/pokemon.models';
import type { ParsedPokemon } from '../services/save-file-parser';

/** A recommended build, by the names the game uses */
export interface RawBuild {
  /** Its archetype: Sweeper, Wall, Rain Attacker... */
  name?: string;
  ability: string;
  item: string;
  nature: string;
  moves: string[];
  /** Why it works, innates included */
  why: string;
  /** At least three of its moves are in a set of the game's trainers, with the same ability or stone */
  trainers?: boolean;
  /** A Mega or a primal form: the species that holds the stone */
  base?: number;
}

export interface Build {
  name: string;
  ability: Ability;
  item: Item;
  nature: Nature;
  moves: Move[];
  why: string;
  trainers: boolean;
  /** The Pokémon with this build: what its moves are worth */
  mon: Pokemon;
}

const ALL = (n: number) => ({ hp: n, atk: n, def: n, spa: n, spd: n, spe: n });

/** Recommended builds of a species, the best first (those the data does not know a part of are left out) */
export function buildsOf(speciesId: number, db: PokemonDb): Build[] {
  return (db.builds[speciesId] ?? []).flatMap((raw) => resolve(speciesId, raw, db) ?? []);
}

function resolve(speciesId: number, raw: RawBuild, db: PokemonDb): Build | null {
  const species = db.species.get(speciesId);
  if (!species) return null;
  const slot = (species.abilityIds ?? []).findIndex(
    (id) => db.abilities.get(id)?.name === raw.ability,
  );
  const ability = db.abilities.get(species.abilityIds?.[slot] ?? 0);
  const item = [...db.items.values()].find((i) => i.name === raw.item);
  const nature = db.natures.find((n) => n.name === raw.nature);
  const byName = new Map([...db.moves.values()].map((m) => [m.name, m]));
  const moves = raw.moves.map((name) => byName.get(name)).filter((m): m is Move => !!m);
  if (!ability || !item || !nature || moves.length !== raw.moves.length) return null;
  const mon = Pokemon.fromParsed(
    {
      speciesId,
      nickname: '',
      moves: moves.map((m) => m.id),
      ivs: ALL(31),
      evs: ALL(0),
      level: 100,
      experience: 0,
      friendship: 255,
      // The hidden ability comes first
      abilitySlot: Math.max(0, slot - 1),
      hiddenAbility: slot === 0,
      heldItem: item.id,
      nature: nature.id,
      personality: 0,
      isEgg: false,
      isShiny: false,
      location: 'box',
      slot: 0,
    } as unknown as ParsedPokemon,
    db,
  );
  return {
    name: raw.name ?? '',
    ability,
    item,
    nature,
    moves,
    why: raw.why,
    trainers: !!raw.trainers,
    mon,
  };
}

export interface BuildChoice {
  /** The species itself, or one of its Megas */
  speciesId: number;
  name: string;
  build: Build;
  /** It becomes another species in battle: the ability of the build comes with the stone */
  mega: boolean;
}

/** What a form adds to the name of its species: "Charizard Mega X" → "Mega X" */
export function formName(form: string, species: string): string {
  const known = new Set(species.split(' '));
  return (
    form
      .split(' ')
      .filter((word) => !known.has(word))
      .join(' ') || form
  );
}

/** The builds a Pokémon of this species can use: its own, then those of its Megas */
export function buildChoices(speciesId: number, db: PokemonDb): BuildChoice[] {
  const megas = Object.entries(db.builds)
    .filter(([, raws]) => raws.some((raw) => raw.base === speciesId))
    .map(([id]) => Number(id));
  const nameOf = (id: number) => db.species.get(id)?.name ?? `#${id}`;
  return [speciesId, ...megas].flatMap((id) => {
    const mega = id !== speciesId;
    const form = mega ? formName(nameOf(id), nameOf(speciesId)) : '';
    return buildsOf(id, db).map((build) => ({
      speciesId: id,
      name: [form, build.name].filter(Boolean).join(': ') || nameOf(id),
      build,
      mega,
    }));
  });
}
