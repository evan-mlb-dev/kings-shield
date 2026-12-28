import { computed, Injectable, signal, untracked } from '@angular/core';
import {
  Ability,
  type AbilityEffect,
  Item,
  Move,
  type MoveSpread,
  type MoveTag,
  MoveCategory,
  Nature,
  NatureStat,
  PokemonLookup,
  PokemonType,
  SpeciesEntry,
} from '../../services/pokemon.models';
import type { Stats } from '../../services/save-file-parser';
import type { GameId } from '../../services/save-file-parser';

import abilitiesJson from '../../data/abilities.json';
import itemsJson from '../../data/items.json';
import moveFlagsJson from '../../data/move-flags.json';
import movesJson from '../../data/moves.json';
import naturesJson from '../../data/natures.json';
import speciesJson from '../../data/species.json';
import growthRatesJson from '../../data/growth-rates.json';
import abilityNamesJson from '../../data/radical-red/ability-names.json';
import radicalRedGrowthRatesJson from '../../data/radical-red/growth-rates.json';
import smogonJson from '../../data/smogon.json';
import typesJson from '../../data/types.json';
import weightsJson from '../../data/weights.json';
import radicalRedEncountersJson from '../../data/radical-red/encounters.json';
import { abilitiesByName, abilityParts } from '../../shared/ability-parts';
import { type ArchetypeId, archetypesByAbility } from '../../shared/archetypes';
import type { RawBuild } from '../../shared/builds';
import type { GameEdition } from '../../shared/game-edition';
import type { GrowthRate } from '../../shared/experience';
import { itemRules } from '../../shared/item-rules';
import { type MoveHits, neverHitsAgain, officialHits } from '../../shared/move-hits';
import { officialTags } from '../../shared/move-tags';
import { ALWAYS_CRITS, FIXED_TYPE, type MoveRule, officialRules } from '../../shared/move-rules';
import type { ShinyTierName } from '../../shared/shiny-tiers';
import { TYPE_ORDER } from '../../shared/type-order';
import type { Place } from '../../shared/encounters';
import { mergedPlaces } from '../../shared/random-species';
import { metLocationName, metLocationNickname } from '../../shared/met-locations';

interface RawSpecies {
  dex: number;
  name: string;
  types: string[];
  abilityIds: number[];
  /** Elite Redux: abilities active on top of the chosen one */
  innateIds?: number[];
  baseStats: Stats;
  /** In kg; Radical Red and Unbound: see weights.json */
  weight?: number;
  /** Elite Redux: number of heads, when there are several */
  heads?: number;
  /** Given directly by the Unbound data, worked out from the Pokédex number for Radical Red */
  growthRate?: string | null;
}

interface RawMove {
  id: number;
  name: string;
  type: string;
  category: string;
  power: number | null;
  accuracy: number | null;
  pp: number;
  description: string;
  spread?: string;
  priority?: number;
  /** Other moves than Hidden Power that take its type */
  hiddenPower?: boolean;
  /** Elite Redux: punch, bite, sound… */
  flags?: string[];
  /** Elite Redux, Emerald Kaizo: hits of one use, when there are several */
  hits?: MoveHits;
  /** Elite Redux: no ability makes it hit again */
  single?: boolean;
  /** Elite Redux: physical or special, whichever is better */
  bestAttack?: boolean;
  /** Elite Redux: always a critical hit */
  crits?: boolean;
  /** Elite Redux: what it does, such as setting hazards */
  tags?: string[];
}

interface RawNamed {
  id: number;
  name: string;
  description: string;
}

interface RawAbility extends RawNamed {
  effect?: AbilityEffect;
  /** Elite Redux: what it does to the moves of its owner */
  rules?: MoveRule[];
}

/** Everything that differs between the supported games */
interface GameData {
  species: Record<string, RawSpecies>;
  moves: RawMove[];
  abilities: RawAbility[];
  items: (RawNamed & { pocket?: 'hold' | 'berry' })[];
  /** Unset for Radical Red: the learnset and evolution modules carry its data */
  learnsets?: unknown;
  evolutions?: unknown;
  /** Elite Redux: no tier, its stats are not the official ones */
  smogon: Record<string, { tier?: string; path: string }>;
  /** Species shown with the sprite of another (Radical Red) species ID, or a sprite of its own */
  sprites?: Record<string, number | string>;
  /** Items shown with the icon of another (Radical Red) item ID */
  itemIcons?: Record<string, number | string>;
  /** Elite Redux: groups of species that are forms of each other */
  forms?: number[][];
  /** Elite Redux: what a species becomes in battle with an item, as [item ID, species ID] */
  megas?: Record<string, [number, number][]>;
  /** Elite Redux: species with their own rare / legendary shiny sprites */
  shinyTiers?: Record<string, ShinyTierName[]>;
  /** Places by ID; unset: Kanto */
  locations?: Record<string, string>;
  /** Wild Pokémon of each map; Elite Redux: gifts and static Pokémon too */
  encounters?: Place[];
  growthRate?: (s: RawSpecies, id: string) => GrowthRate | null;
  /** Radical Red: abilities that have another name on a species, by species ID then ability ID */
  abilityNames?: Record<string, Record<string, string>>;
  /** Elite Redux: species the Soul Link draft can offer */
  draftPool?: number[];
  /** Elite Redux: recommended builds, by species ID */
  builds?: Record<string, RawBuild[]>;
  /** Elite Redux: names of the abilities of each archetype */
  archetypes?: Partial<Record<ArchetypeId, string[]>>;
  /** Species weights in kg, when the species do not carry them */
  weights?: Record<string, number>;
}

/** The games with several versions, and the one shown when none is asked for */
const FIRST_EDITIONS: Partial<Record<GameId, GameEdition>> = {
  'elite-redux': '2.65.5',
  'renegade-platinum': 'classic',
};

/** Of generations 3 and 4 */
const OLD_GAMES: ReadonlySet<GameId> = new Set(['renegade-platinum', 'emerald-kaizo']);

const moveFlags = moveFlagsJson as Record<string, string[] | undefined>;
const moveKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

const growthRates = growthRatesJson as Record<string, string>;
/** Those of Radical Red that are not the official ones, by species ID */
const radicalRedGrowthRates = radicalRedGrowthRatesJson as Record<string, string>;

const RADICAL_RED: GameData = {
  species: speciesJson as Record<string, RawSpecies>,
  moves: movesJson as RawMove[],
  abilities: abilitiesJson,
  items: itemsJson,
  smogon: smogonJson as Record<string, { tier: string; path: string }>,
  weights: weightsJson['radical-red'],
  encounters: radicalRedEncountersJson as unknown as Place[],
  growthRate: (s, id) =>
    ((radicalRedGrowthRates[id] ?? growthRates[s.dex]) as GrowthRate | undefined) ?? null,
  abilityNames: abilityNamesJson,
};

/** Elite Redux 2.65 final: its data, and the builds that are not those of 2.65.5 */
async function loadFinal() {
  const [data, builds] = await Promise.all([
    import('../../data/elite-redux/game-data-final.json'),
    import('../../data/elite-redux/builds-final.json'),
  ]);
  return { data: data.default as unknown as GameData, builds: builds.default };
}

/** Renegade Platinum Complete: what is not the same as in Classic */
async function withComplete(classic: GameData): Promise<GameData> {
  const { default: complete } = await import('../../data/renegade-platinum/complete.json');
  const learnsets = classic.learnsets as { species: object };
  return {
    ...classic,
    species: { ...classic.species, ...(complete.species as unknown as GameData['species']) },
    learnsets: { ...learnsets, species: { ...learnsets.species, ...complete.learnsets } },
    evolutions: { ...(classic.evolutions as object), ...complete.evolutions },
  };
}

async function loadGameData(game: GameId, edition: GameEdition | null): Promise<GameData> {
  switch (game) {
    case 'unbound': {
      const [data, encounters, locations] = await Promise.all([
        import('../../data/unbound/game-data.json'),
        import('../../data/unbound/encounters.json'),
        import('../../data/unbound/locations.json'),
      ]);
      return {
        ...(data.default as unknown as GameData),
        encounters: encounters.default as unknown as Place[],
        locations: locations.default,
        weights: weightsJson.unbound,
      };
    }
    case 'elite-redux': {
      const [data, builds, archetypes] = await Promise.all([
        edition === '2.65-final'
          ? loadFinal()
          : import('../../data/elite-redux/game-data.json').then((json) => ({
              data: json.default as unknown as GameData,
              builds: {},
            })),
        import('../../data/elite-redux/builds.json'),
        import('../../data/elite-redux/ability-archetypes.json'),
      ]);
      return {
        ...data.data,
        builds: { ...builds.default, ...data.builds } as Record<string, RawBuild[]>,
        archetypes: archetypes.default,
      };
    }
    case 'renegade-platinum': {
      const [data, encounters] = await Promise.all([
        import('../../data/renegade-platinum/game-data.json'),
        import('../../data/renegade-platinum/encounters.json'),
      ]);
      const classic = data.default as unknown as GameData;
      return {
        ...(edition === 'complete' ? await withComplete(classic) : classic),
        encounters: encounters.default as unknown as Place[],
      };
    }
    case 'run-and-bun': {
      const [data, encounters] = await Promise.all([
        import('../../data/run-and-bun/game-data.json'),
        import('../../data/run-and-bun/encounters.json'),
      ]);
      return {
        ...(data.default as unknown as GameData),
        encounters: encounters.default as unknown as Place[],
      };
    }
    case 'emerald-kaizo': {
      const [data, encounters] = await Promise.all([
        import('../../data/emerald-kaizo/game-data.json'),
        import('../../data/emerald-kaizo/encounters.json'),
      ]);
      return {
        ...(data.default as unknown as GameData),
        encounters: encounters.default as unknown as Place[],
      };
    }
    case 'emerald-imperium': {
      const [data, encounters] = await Promise.all([
        import('../../data/emerald-imperium/game-data.json'),
        import('../../data/emerald-imperium/encounters.json'),
      ]);
      return {
        ...(data.default as unknown as GameData),
        encounters: mergedPlaces(encounters.default as unknown as Place[]),
      };
    }
    case 'emerald-seaglass': {
      const [data, encounters] = await Promise.all([
        import('../../data/emerald-seaglass/game-data.json'),
        import('../../data/emerald-seaglass/encounters.json'),
      ]);
      return {
        ...(data.default as unknown as GameData),
        encounters: encounters.default as unknown as Place[],
      };
    }
    case 'soul-gold': {
      const [data, encounters] = await Promise.all([
        import('../../data/soul-gold/game-data.json'),
        import('../../data/soul-gold/encounters.json'),
      ]);
      return {
        ...(data.default as unknown as GameData),
        encounters: encounters.default as unknown as Place[],
      };
    }
    default:
      return RADICAL_RED;
  }
}

const TYPES = new Map(
  typesJson.map((t) => [
    t.name,
    new PokemonType(t.id, t.name, t.strongAgainst, t.weakAgainst, t.noEffectAgainst),
  ]),
);
/** Before the sixth generation: no Fairy, and Steel still resists Ghost and Dark */
const OLD_TYPES = new Map(
  typesJson
    .filter(({ name }) => name !== 'Fairy')
    .map((t) => {
      const [strong, weak, none] = [t.strongAgainst, t.weakAgainst, t.noEffectAgainst].map(
        (names: string[]) => names.filter((name) => name !== 'Fairy'),
      );
      if (t.name === 'Ghost' || t.name === 'Dark') weak.push('Steel');
      return [t.name, new PokemonType(t.id, t.name, strong, weak, none)];
    }),
);

/** A map of the loaded game: its readers update when another game is loaded */
class GameMap<K, V> extends Map<K, V> {
  constructor(private readonly loaded: () => unknown) {
    super();
  }

  override get(key: K): V | undefined {
    this.loaded();
    return super.get(key);
  }

  override has(key: K): boolean {
    this.loaded();
    return super.has(key);
  }
}

@Injectable({
  providedIn: 'root',
})
export class PokemonDb implements PokemonLookup {
  readonly natures: readonly Nature[];
  // Filled again in place when the game changes, so every holder keeps the same maps
  readonly types = new GameMap<string, PokemonType>(() => this.game());
  readonly species = new GameMap<number, SpeciesEntry>(() => this.game());
  readonly moves = new GameMap<number, Move>(() => this.game());
  readonly abilities = new GameMap<number, Ability>(() => this.game());
  readonly items = new GameMap<number, Item>(() => this.game());
  /** Elite Redux: species ID -> every form of it, itself included */
  readonly forms = new GameMap<number, readonly number[]>(() => this.game());
  /** Elite Redux: what a species becomes in battle (Mega, Primal), by item ID */
  readonly megas = new GameMap<number, ReadonlyMap<number, number>>(() => this.game());
  /** Elite Redux: species ID -> the shinies it has on top of the usual one */
  readonly shinyTiers = new GameMap<number, readonly ShinyTierName[]>(() => this.game());

  /** Game whose data is loaded; tells its readers even when only the version changes */
  readonly game = signal<GameId>('radical-red', { equal: () => false });
  /** Elite Redux, Renegade Platinum: version whose data is loaded */
  readonly edition = signal<GameEdition | null>(null);
  /** The types of the loaded game, in the official order ("???" left out) */
  readonly typeList = computed<readonly PokemonType[]>(() =>
    TYPE_ORDER.map((name) => this.types.get(name)).filter((t) => !!t),
  );

  /** Learnsets and evolutions of the loaded game, when it is not Radical Red */
  learnsets?: unknown;
  evolutions?: unknown;
  /** Elite Redux: species the Soul Link draft can offer */
  draftPool: readonly number[] = [];
  /** Elite Redux: recommended builds, by species ID */
  builds: Readonly<Record<string, RawBuild[]>> = {};
  /** Wild Pokémon, gifts and static Pokémon of each map; empty when the game's are not known */
  encounters: readonly Place[] = [];

  private readonly namedAbilities = new Map<string, Ability>();
  private sprites: Record<string, number | string> = {};
  private locations: Record<string, string> | null = null;
  private itemIcons: Record<string, number | string> = {};

  constructor() {
    this.natures = naturesJson.map(
      (n) =>
        new Nature(
          n.id,
          n.name,
          n.increasedStat as NatureStat | null,
          n.decreasedStat as NatureStat | null,
        ),
    );

    this.fill(RADICAL_RED, 'radical-red');
  }

  /** Loads the data of a game (other games than Radical Red are downloaded the first time) */
  async useGame(game: GameId, version?: GameEdition): Promise<void> {
    const first = FIRST_EDITIONS[game];
    const edition = first ? (version ?? first) : null;
    if (untracked(() => game === this.game() && edition === this.edition())) return;
    this.fill(await loadGameData(game, edition), game);
    this.edition.set(edition);
    this.game.set(game);
  }

  /** An ability, with the name it has on this species */
  abilityOf(speciesId: number, abilityId: number): Ability | undefined {
    return this.namedAbilities.get(`${speciesId} ${abilityId}`) ?? this.abilities.get(abilityId);
  }

  /** Species ID whose sprite shows this species */
  spriteId(speciesId: number): number | string {
    return this.sprites[speciesId] ?? speciesId;
  }

  /** Where a Pokémon was caught */
  locationName(id: number): string {
    return this.locations?.[id] ?? metLocationName(id);
  }

  hasLocation(id: number): boolean {
    return !!this.locations && id in this.locations;
  }

  /** The same, short enough for a nickname */
  locationNickname(id: number): string | null {
    if (!this.locations) return metLocationNickname(id);
    const name = this.locations[id]?.replace(/^Route /, 'R.').replace(/ (City|Town)$/, '');
    return name ? name.slice(0, 10).trim() : null;
  }

  /** Icon of this item: the ID of a Radical Red item, or "extra/<name>" */
  itemIconId(itemId: number): number | string {
    return this.itemIcons[itemId] ?? itemId;
  }

  private fill(data: GameData, game: GameId): void {
    // Elite Redux has its own rules; the others stay close to the official games
    const official = game !== 'elite-redux';
    const types = game === 'emerald-kaizo' ? OLD_TYPES : TYPES;
    this.types.clear();
    for (const [name, type] of types) this.types.set(name, type);
    this.species.clear();
    for (const [id, s] of Object.entries(data.species)) {
      this.species.set(Number(id), {
        name: s.name,
        dex: s.dex,
        types: s.types.map((name) => types.get(name)).filter((t): t is PokemonType => !!t),
        abilityIds: s.abilityIds,
        innateIds: s.innateIds ?? [],
        baseStats: s.baseStats,
        growthRate: data.growthRate
          ? data.growthRate(s, id)
          : ((s.growthRate as GrowthRate | null | undefined) ?? null),
        tier: data.smogon[id]?.tier ?? null,
        smogonPath: data.smogon[id]?.path ?? null,
        weight: s.weight ?? data.weights?.[id] ?? null,
        heads: s.heads,
      });
    }

    this.moves.clear();
    for (const m of data.moves) {
      this.moves.set(
        m.id,
        new Move(
          m.id,
          m.name,
          types.get(m.type) ?? types.get('Normal')!,
          m.category as MoveCategory,
          m.power,
          m.accuracy,
          m.pp,
          m.description,
          (m.spread as MoveSpread | undefined) ?? null,
          m.priority ?? 0,
          {
            hiddenPower: m.hiddenPower || m.name === 'Hidden Power',
            byWeight: m.name === 'Heavy Slam' || m.name === 'Heat Crash',
            fixedType: official && FIXED_TYPE.has(m.name),
            flags: official ? moveFlags[moveKey(m.name)] : m.flags,
            hits:
              official && game !== 'emerald-kaizo'
                ? officialHits(m.name, moveFlags[moveKey(m.name)])
                : m.hits,
            single: official ? neverHitsAgain(m.name) : m.single,
            bestAttack: official
              ? m.name === 'Photon Geyser' ||
                (game === 'emerald-imperium' && m.name === 'Draco Barrage')
              : m.bestAttack,
            crits: official ? ALWAYS_CRITS.has(m.name) : m.crits,
            tags: official
              ? officialTags(moveKey(m.name), m.description)
              : (m.tags as MoveTag[] | undefined),
          },
        ),
      );
    }

    this.abilities.clear();
    const byName = abilitiesByName(
      data.abilities.map((a) => new Ability(a.id, a.name, a.description)),
    );
    const archetypes = archetypesByAbility(data.archetypes ?? {});
    for (const a of data.abilities) {
      const rules = official ? officialRules(a.name, OLD_GAMES.has(game)) : a.rules;
      const parts = abilityParts(a, byName);
      const archetype = archetypes.get(a.name) ?? null;
      this.abilities.set(
        a.id,
        new Ability(a.id, a.name, a.description, a.effect, parts, rules, archetype),
      );
    }
    this.namedAbilities.clear();
    for (const [species, names] of Object.entries(data.abilityNames ?? {})) {
      for (const [id, name] of Object.entries(names)) {
        const ability = this.abilities.get(Number(id));
        if (ability) this.namedAbilities.set(`${species} ${id}`, ability.as(name));
      }
    }
    this.items.clear();
    for (const i of data.items)
      this.items.set(
        i.id,
        new Item(i.id, i.name, i.description, i.pocket, itemRules(i.name, game)),
      );

    this.shinyTiers.clear();
    for (const [id, tiers] of Object.entries(data.shinyTiers ?? {})) {
      this.shinyTiers.set(Number(id), tiers);
    }

    this.forms.clear();
    for (const group of data.forms ?? []) for (const id of group) this.forms.set(id, group);
    this.megas.clear();
    for (const [id, stones] of Object.entries(data.megas ?? {})) {
      this.megas.set(Number(id), new Map(stones));
    }

    this.sprites = data.sprites ?? {};
    this.itemIcons = data.itemIcons ?? {};
    this.locations = data.locations ?? null;
    this.learnsets = data.learnsets;
    this.evolutions = data.evolutions;
    this.draftPool = data.draftPool ?? [];
    this.builds = data.builds ?? {};
    this.encounters = data.encounters ?? [];
  }
}
