import { computeStats } from '../shared/battle-stats';
import type { AbilityPart } from '../shared/ability-parts';
import type { ArchetypeId } from '../shared/archetypes';
import type { SpriteTint } from '../shared/individual-colors';
import { randomizedAbilityIds } from '../shared/ability-randomizer';
import {
  randomizeEliteReduxAbility,
  randomizeEliteReduxTypes,
} from '../shared/elite-redux-randomizer';
import { type GrowthRate, levelFromExperience } from '../shared/experience';
import { hiddenPowerType } from '../shared/hidden-power';
import type { MoveHits } from '../shared/move-hits';
import { type MoveFlag, type MoveRule, type RuledMove, ruleApplies } from '../shared/move-rules';
import type { ParsedPokemon, Stats } from './save-file-parser';

export class PokemonType {
  constructor(
    public readonly id: number,
    public readonly name: string,
    /** Types this type deals double damage to */
    public readonly strongAgainst: readonly string[] = [],
    /** Types this type deals half damage to */
    public readonly weakAgainst: readonly string[] = [],
    /** Types this type cannot damage at all */
    public readonly noEffectAgainst: readonly string[] = [],
  ) {
    Object.freeze(this);
  }

  effectivenessAgainst(defender: string): number {
    if (this.noEffectAgainst.includes(defender)) return 0;
    if (this.strongAgainst.includes(defender)) return 2;
    if (this.weakAgainst.includes(defender)) return 0.5;
    return 1;
  }
}

/** What an ability changes in type matchups (known for Elite Redux only) */
export interface AbilityEffect {
  /** Type given to its owner */
  adds?: string;
  /** Damage multiplier by attacking type */
  takes?: Readonly<Record<string, number>>;
}

/** An ability. Immutable once created. */
export class Ability {
  constructor(
    /** Radical Red internal ability ID */
    public readonly id: number,
    public readonly name: string,
    public readonly description: string,
    public readonly effect?: AbilityEffect,
    /** The abilities this one combines (Elite Redux) */
    public readonly parts: readonly AbilityPart[] = [],
    /** What it does to the moves of its owner */
    public readonly rules: readonly MoveRule[] = [],
    /** What it is mostly about (Elite Redux) */
    public readonly archetype: ArchetypeId | null = null,
    /** The name to show: Radical Red joins those of the abilities that do the same ("A / B") */
    public readonly label: string = name.split(' / ')[0],
  ) {
    Object.freeze(this);
  }

  /** The same ability, under the name it has on some species */
  as(label: string): Ability {
    const { id, name, description, effect, parts, rules, archetype } = this;
    return new Ability(id, name, description, effect, parts, rules, archetype, label);
  }

  /** Its description, then those of the abilities it combines */
  get fullDescription(): string {
    return [this.description, ...this.parts.map((p) => `• ${p.name}: ${p.description}`)].join('\n');
  }
}

/** An ability active on top of the chosen one (Elite Redux) */
export interface Innate {
  /** 0 to 2 */
  slot: number;
  ability: Ability;
  /** Level that unlocks it */
  level: number;
  unlocked: boolean;
}

/** A held item. Immutable once created. */
export class Item {
  constructor(
    /** Radical Red internal item ID, as found in the save file */
    public readonly id: number,
    public readonly name: string,
    public readonly description: string,
    /** Bag pocket (Elite Redux, whose bag is a single list) */
    public readonly pocket?: 'hold' | 'berry',
    /** What it does to the moves of its holder */
    public readonly rules: readonly MoveRule[] = [],
  ) {
    Object.freeze(this);
  }
}

export type NatureStat = 'atk' | 'def' | 'spe' | 'spa' | 'spd';

export class Nature {
  constructor(
    public readonly id: number,
    public readonly name: string,
    public readonly increasedStat: NatureStat | null,
    public readonly decreasedStat: NatureStat | null,
  ) {
    Object.freeze(this);
  }
}

export type MoveCategory = 'physical' | 'special' | 'status';

/** What a move does: entry hazards, stat changes, weather or terrain, status condition, stalling */
export type MoveTag = 'hazard' | 'stats' | 'field' | 'ailment' | 'stall';

/** What the moves are filtered by: a category, those that go first, or what they do */
export type MoveKind = MoveCategory | 'priority' | MoveTag;

/** A move (attack). Immutable once created. */
export type MoveSpread = 'all' | 'foes';

/** What other rules need to know about a move */
export interface MoveTraits {
  /** Takes the Hidden Power type of its user */
  hiddenPower?: boolean;
  /** The heavier its user than the target, the stronger */
  byWeight?: boolean;
  /** Abilities never change its type */
  fixedType?: boolean;
  /** Punch, bite, sound… */
  flags?: readonly MoveFlag[];
  /** Hits of one use (undefined: one) */
  hits?: MoveHits;
  /** No ability makes it hit again */
  single?: boolean;
  /** Physical or special, whichever is better for its user */
  bestAttack?: boolean;
  /** Always a critical hit */
  crits?: boolean;
  tags?: readonly MoveTag[];
}

export class Move {
  constructor(
    /** Radical Red internal move ID, as found in the save file */
    public readonly id: number,
    public readonly name: string,
    public readonly type: PokemonType,
    public readonly category: MoveCategory,
    /** Base power, or null for status / variable-power moves */
    public readonly power: number | null,
    public readonly accuracy: number | null,
    public readonly basePp: number,
    public readonly description = '',
    public readonly spread: MoveSpread | null = null,
    public readonly priority = 0,
    public readonly traits: MoveTraits = {},
  ) {
    Object.freeze(this);
  }
}

/** Species data needed to build a Pokémon. */
export interface SpeciesEntry {
  name: string;
  /** National Pokédex number, shared by the forms of a species (0: not a real one) */
  dex?: number;
  types: readonly PokemonType[];
  /** [hidden, ability 1, ability 2], 0 = empty slot */
  abilityIds: readonly number[];
  /** Abilities active on top of the chosen one (Elite Redux) */
  innateIds?: readonly number[];
  baseStats: Readonly<Stats>;
  growthRate: GrowthRate | null;
  tier: string | null;
  /** Smogon dex page after /dex/, in the highest tier with an analysis */
  smogonPath: string | null;
  /** In kg; null when not known */
  weight?: number | null;
  /** Elite Redux: Multi-Headed hits once per head */
  heads?: number;
}

export interface PokemonLookup {
  /** Learnsets and evolutions of another game than Radical Red (see shared/learnset, evolutions) */
  learnsets?: unknown;
  evolutions?: unknown;
  species: ReadonlyMap<number, SpeciesEntry>;
  /** Elite Redux: species ID -> every form of it, itself included */
  forms?: ReadonlyMap<number, readonly number[]>;
  /** Elite Redux: species ID -> item -> the Mega it gives */
  megas?: ReadonlyMap<number, ReadonlyMap<number, number>>;
  moves: ReadonlyMap<number, Move>;
  types?: ReadonlyMap<string, PokemonType>;
  abilities: ReadonlyMap<number, Ability>;
  /** With the name it has on this species, when there are several */
  abilityOf?(speciesId: number, abilityId: number): Ability | undefined;
  items: ReadonlyMap<number, Item>;
  natures: readonly Nature[];
}

export class Pokemon {
  readonly baseStatTotal: number;
  /** Its types in battle: its own, plus those its abilities add */
  readonly battleTypes: readonly PokemonType[];
  /** The chosen ability and the unlocked innates */
  readonly activeAbilities: readonly Ability[];
  private readonly effects: readonly AbilityEffect[];

  get smogonUrl(): string | null {
    return this.smogonPath ? `https://www.smogon.com/dex/${this.smogonPath}` : null;
  }

  constructor(
    public readonly speciesId: number,
    public readonly speciesName: string,
    /** Nickname set by the player (may equal the species name) */
    public readonly nickname: string,
    public readonly types: readonly PokemonType[],
    public readonly moves: readonly Move[],
    public readonly ability: Ability | null,
    /** Null when there is no item or its ID is unknown */
    public readonly heldItem: Item | null,
    public readonly nature: Nature | null,
    public readonly level: number | null,
    public readonly experience: number,
    public readonly friendship: number,
    public readonly ivs: Readonly<Stats>,
    public readonly evs: Readonly<Stats>,
    public readonly isEgg: boolean,
    public readonly isShiny: boolean,
    public readonly location: 'party' | 'box',
    public readonly box: number | null,
    /** Party position (1-6) or box position (1-30) */
    public readonly slot: number,
    /** Species base stats; null when the species is unknown */
    public readonly baseStats: Readonly<Stats> | null = null,
    public readonly tier: string | null = null,
    public readonly smogonPath: string | null = null,
    public readonly innates: readonly Innate[] = [],
    private readonly typeTable: ReadonlyMap<string, PokemonType> | null = null,
    /** 2 rare, 3 legendary (Elite Redux) */
    public readonly shinyTier: number = isShiny ? 1 : 0,
    /** Colours of its own (Elite Redux) */
    public readonly tint: SpriteTint | null = null,
    /** Type of its Hidden Power */
    public readonly hiddenPower: PokemonType | null = null,
    /** Weight of the species in kg, abilities and item not counted */
    public readonly weight: number | null = null,
    public readonly heads = 1,
  ) {
    Object.freeze(this.types);
    Object.freeze(this.moves);
    Object.freeze(this.ivs);
    Object.freeze(this.evs);
    this.baseStatTotal = baseStats
      ? baseStats.hp + baseStats.atk + baseStats.def + baseStats.spa + baseStats.spd + baseStats.spe
      : 0;

    const active = [ability, ...innates.filter((i) => i.unlocked).map((i) => i.ability)];
    this.activeAbilities = [...new Set(active)].filter((a) => !!a);
    this.effects = this.activeAbilities.map((a) => a.effect).filter((e) => !!e);
    const added = this.effects
      .map((e) => (e.adds ? typeTable?.get(e.adds) : undefined))
      .filter((t): t is PokemonType => !!t);
    this.battleTypes = Object.freeze([...new Set([...types, ...added])]);
    Object.freeze(this);
  }

  /** Its stats in battle; null when the species or the level is unknown */
  get stats(): Stats | null {
    if (!this.baseStats || !this.level) return null;
    return computeStats(this.baseStats, this.ivs, this.evs, this.level, this.nature);
  }

  private prefersAttack(): boolean {
    const stats = this.stats;
    return !!stats && stats.atk > stats.spa;
  }

  /** Multiplier of the damage it takes from moves of a type */
  damageTakenFrom(attacker: PokemonType): number {
    const byTypes = this.battleTypes.reduce((m, t) => m * attacker.effectivenessAgainst(t.name), 1);
    return this.effects.reduce((m, e) => m * (e.takes?.[attacker.name] ?? 1), byTypes);
  }

  /** One of its moves as the rules of abilities see it, with the type it has for this Pokémon */
  ruledMove(move: Move): RuledMove {
    const base: RuledMove = {
      user: this.speciesName,
      heads: this.heads,
      name: move.name,
      type: move.type.name,
      category: move.traits.bestAttack && this.prefersAttack() ? 'physical' : move.category,
      power: move.traits.byWeight ? null : move.power,
      priority: move.priority,
      flags: new Set(move.traits.flags),
      converted: false,
      own: false,
    };
    // Innates come before the chosen ability
    const rules = [...this.activeAbilities].reverse().flatMap((a) => a.rules);
    const added = rules.filter((r) => r.adds && ruleApplies(r, base)).flatMap((r) => r.adds!);
    const flags = new Set([...base.flags, ...added]);
    if (this.avoidsContact(flags)) flags.delete('contact');
    let type = base.type;
    if (move.traits.hiddenPower && this.hiddenPower) {
      // Abilities leave it alone
      type = this.hiddenPower.name;
    } else if (!move.traits.fixedType) {
      type = rules.find((r) => r.becomes && ruleApplies(r, { ...base, flags }))?.becomes ?? type;
    }
    return {
      ...base,
      flags,
      type,
      converted: type !== base.type && !move.traits.hiddenPower,
      own: this.battleTypes.some((t) => t.name === type),
    };
  }

  private avoidsContact(flags: ReadonlySet<MoveFlag>): boolean {
    const item = this.workingItem?.name;
    return (
      item === 'Protective Pads' ||
      (item === 'Punching Glove' && flags.has('punch')) ||
      this.activeAbilities.some((a) => a.name === 'Long Reach')
    );
  }

  /** Its held item, unless its ability keeps it from using it */
  get workingItem(): Item | null {
    return this.activeAbilities.some((a) => a.name === 'Klutz') ? null : this.heldItem;
  }

  /** Type of one of its moves for this Pokémon, its abilities applied */
  moveType(move: Move): PokemonType {
    return this.typeTable?.get(this.ruledMove(move).type) ?? move.type;
  }

  static fromParsed(parsed: ParsedPokemon, lookup: PokemonLookup): Pokemon {
    const species = lookup.species.get(parsed.speciesId);
    const speciesName = species?.name ?? `Unknown #${parsed.speciesId}`;
    const level =
      parsed.level ??
      (species?.growthRate ? levelFromExperience(species.growthRate, parsed.experience) : null);
    const ability = parsed.unknown?.abilities
      ? null
      : (parsed.abilityId && lookup.abilities.get(parsed.abilityId)) ||
        Pokemon.resolveAbility(
          randomizedAbilityIds(species?.abilityIds ?? [], parsed.speciesId, parsed.randomAbilities),
          parsed.abilitySlot,
          !!parsed.hiddenAbility,
          lookup.abilities,
        );
    const innates = parsed.unknown?.innates
      ? []
      : (species?.innateIds ?? []).flatMap((id, i): Innate[] => {
          const random = parsed.randomInnates;
          const ability = lookup.abilities.get(
            random ? randomizeEliteReduxAbility(id, parsed.speciesId, random) : id,
          );
          const unlock = parsed.innateLevels?.[i] ?? 1;
          return ability
            ? [{ slot: i, ability, level: unlock, unlocked: (level ?? 100) >= unlock }]
            : [];
        });

    return new Pokemon(
      parsed.speciesId,
      speciesName,
      parsed.nickname || speciesName,
      parsed.unknown?.types ? [] : Pokemon.typesOf(parsed, parsed.speciesId, lookup),
      parsed.moves.map((id) => lookup.moves.get(id)).filter((m): m is Move => !!m),
      (ability && lookup.abilityOf?.(parsed.speciesId, ability.id)) ?? ability,
      lookup.items.get(parsed.heldItem) ?? null,
      lookup.natures[parsed.nature ?? parsed.personality % 25] ?? null,
      level,
      parsed.experience,
      parsed.friendship,
      { ...parsed.ivs },
      { ...parsed.evs },
      parsed.isEgg,
      parsed.isShiny,
      parsed.location,
      parsed.box ?? null,
      parsed.slot,
      species?.baseStats ?? null,
      species?.tier ?? null,
      species?.smogonPath ?? null,
      innates,
      lookup.types ?? null,
      parsed.shinyTier,
      parsed.tint,
      // An Elite Redux save cached before this was read: not known
      parsed.innateLevels && parsed.hiddenPower === undefined
        ? null
        : (lookup.types?.get(hiddenPowerType(parsed.ivs, parsed.hiddenPower) ?? '') ?? null),
      species?.weight ?? null,
      species?.heads ?? 1,
    );
  }

  /** Types of the species, or those the run gave this Pokémon when they are random */
  static typesOf(
    parsed: Pick<ParsedPokemon, 'randomTypes'>,
    speciesId: number,
    lookup: PokemonLookup,
  ): readonly PokemonType[] {
    const types = lookup.species.get(speciesId)?.types ?? [];
    if (!parsed.randomTypes || !lookup.types) return types;
    return randomizeEliteReduxTypes(
      types.map((t) => t.name),
      speciesId,
      parsed.randomTypes,
    ).flatMap((name) => lookup.types?.get(name) ?? []);
  }

  private static resolveAbility(
    abilityIds: readonly number[],
    slot: number,
    hidden: boolean,
    abilities: ReadonlyMap<number, Ability>,
  ): Ability | null {
    const id = (hidden && abilityIds[0]) || abilityIds[1 + slot] || abilityIds[1] || 0;
    return abilities.get(id) ?? null;
  }
}
