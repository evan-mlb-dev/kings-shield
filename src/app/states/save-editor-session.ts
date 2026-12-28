import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { Analytics } from '../services/analytics';
import { Pokemon } from '../services/pokemon.models';
import { createSaveEditor } from '../services/elite-redux-editor';
import { startingMoves } from '../services/elite-redux-starter';
import {
  AbilityChoice,
  isOwner,
  isShinyPersonality,
  MAX_FRIENDSHIP,
  natureOf,
  SaveEditError,
  SaveEditor,
} from '../services/save-editor';
import {
  type GameId,
  ParsedPokemon,
  ParsedSave,
  SaveFileParser,
  type Stats,
} from '../services/save-file-parser';
import { SaveFileWriter } from '../services/save-file-writer';
import { experienceForLevel, type GrowthRate, levelFromExperience } from '../shared/experience';
import type { RunOptions } from '../shared/elite-redux-options';
import type { Combo, Target } from '../shared/elite-redux-personality';
import { type EliteReduxEdition, withEdition } from '../shared/elite-redux-edition';
import { ownedTmNumbers } from '../shared/learnset';
import { ballName, BALLS } from '../shared/balls';
import { describeSpread, type Training, trainingOf } from '../shared/training';
import type { PlayerLook } from '../shared/player-looks';
import { writeCharacter } from '../services/radical-red-player';
import { GameStateService, MAX_TEAM_SIZE, markTwins, pokemonKey } from './game-state';
import { MoveRemindersState } from './move-reminders';
import { LevelGains } from './level-gains';
import { PrioritiesState } from './priorities';
import { SaveBytesState } from './save-bytes';
import { SoulLinkService } from './soul-link';
import { UnrestrictedState } from './unrestricted';

/** What can be changed on one Pokémon at once */
export interface PokemonEdit {
  /** Evolution (new species) */
  species?: number;
  /** New nickname (10 characters max) */
  nickname?: string;
  /** Original trainer ID (visible) and secret ID; the secret ID is kept when not given */
  trainerId?: number;
  secretId?: number;
  level?: number;
  nature?: number;
  shiny?: boolean;
  /** Elite Redux: 0 not shiny, 1 shiny, 2 rare, 3 legendary */
  shinyTier?: number;
  /** Elite Redux: new personality value, for its individual colors */
  color?: { name: string; personality: number };
  /** 0 = ability 1, 1 = ability 2, 2 = hidden */
  ability?: AbilityChoice;
  /** Any ability (Renegade Platinum, Elite Redux) */
  abilityId?: number;
  /** Elite Redux: slot (0 to 2) and ability ID */
  innate?: { slot: number; id: number };
  /** Elite Redux: several at once, one of those combos() found */
  combo?: ComboChoice;
  /** Held item ID (0: none) */
  item?: number;
  /** Ball it was caught in */
  ball?: number;
  ivs?: Stats;
  evs?: Stats;
  moves?: number[];
}

export interface Compatible {
  ids: ReadonlySet<number>;
  /** Names of the ability and innates that stay with them */
  kept: readonly string[];
}

/** One way to have some abilities together */
export interface ComboChoice extends Combo {
  /** Its ability then its innates ; wanted: one of those asked for */
  parts: readonly { target: Target; name: string; wanted: boolean }[];
  /** The Pokémon has it already */
  current: boolean;
}

/** What stays when another one is picked, until the player says otherwise */
const FIRST_LOCKS: ReadonlySet<Target> = new Set<Target>(['ability']);

/** Pending changes of one Pokémon, for the summary */
export interface PendingChange {
  /** Current key (after a nature / shiny change) */
  key: string;
  name: string;
  species: string;
  /** Not in the save that was opened */
  added?: boolean;
  evolvedFrom?: string;
  /** Nickname before a rename (the first one, when renamed twice) */
  renamedFrom?: string;
  /** Only the changed fields are set */
  level?: number;
  /** Its level before the first change */
  levelBefore?: number;
  nature?: string;
  shiny?: boolean;
  /** Elite Redux */
  shinyTier?: number;
  color?: string;
  ability?: string;
  /** The picked ones, by slot */
  innates?: readonly (string | undefined)[];
  /** Held item name ("None" when taken off) */
  item?: string;
  ball?: string;
  friendship?: number;
  /** New original trainer ID, as shown in the game (5 digits) */
  trainerId?: string;
  /** New IVs and EVs of the stats that changed: "31 Spe", "252 Atk / 4 SpD" */
  ivs?: string;
  evs?: string;
  /** IVs and EVs before the first change */
  spreadBefore?: { ivs: Stats; evs: Stats };
  moves?: string[];
}

type ChangedFields = Pick<
  PendingChange,
  | 'added'
  | 'evolvedFrom'
  | 'renamedFrom'
  | 'level'
  | 'levelBefore'
  | 'nature'
  | 'shiny'
  | 'shinyTier'
  | 'color'
  | 'ability'
  | 'innates'
  | 'item'
  | 'ball'
  | 'friendship'
  | 'trainerId'
  | 'ivs'
  | 'evs'
  | 'spreadBefore'
  | 'moves'
>;

/** Items that change the ability: other slot (pill), hidden ability (patch, none in Unbound) */
export const ABILITY_ITEMS: Readonly<
  Record<GameId, { pill: string | null; patch: string | null }>
> = {
  'radical-red': { pill: 'Ability Pill', patch: 'Dream Patch' },
  unbound: { pill: 'Ability Capsule', patch: null },
  // Never asked for: the game lets the player switch freely between the three abilities
  'elite-redux': { pill: 'Ability Capsule', patch: null },
  // Generation 4: no item changes an ability
  'renegade-platinum': { pill: null, patch: null },
  // Item names of the game, cut to 14 letters
  'run-and-bun': { pill: 'AbilityCapsle', patch: 'AbilityPatch' },
  // Nor in generation 3
  'emerald-kaizo': { pill: null, patch: null },
  'emerald-imperium': { pill: 'Ability Capsule', patch: 'Ability Patch' },
  'emerald-seaglass': { pill: 'Ability Capsule', patch: 'Ability Patch' },
  'soul-gold': { pill: 'Ability Capsule', patch: 'Ability Patch' },
};

/** Their bag is read as a whole: the data of the items tells their pocket */
const EVERY_POCKET: readonly GameId[] = [
  'elite-redux',
  'run-and-bun',
  'emerald-kaizo',
  'emerald-imperium',
  'emerald-seaglass',
  'soul-gold',
];

const place = (p: ParsedPokemon) => [p.location, p.box, p.slot].join();

/** Changes with what the player can choose about themselves */
function playerOf(save: ParsedSave | null): string | null {
  const player = save?.character;
  return player ? `${save.trainerName}|${player.gender}|${player.look?.name}` : null;
}

@Injectable({
  providedIn: 'root',
})
export class SaveEditorSession {
  private readonly db = inject(PokemonDb);
  private readonly unrestricted = inject(UnrestrictedState);
  private readonly parser = inject(SaveFileParser);
  private readonly saveBytes = inject(SaveBytesState);
  private readonly gameState = inject(GameStateService);
  private readonly soulLink = inject(SoulLinkService);
  private readonly analytics = inject(Analytics);
  private readonly reminders = inject(MoveRemindersState);
  private readonly priorities = inject(PrioritiesState);
  private readonly gains = inject(LevelGains);

  private editor: SaveEditor | null = null;
  private original: Uint8Array | null = null;
  private renamed = new Map<string, string>();

  /** Elite Redux: what each Pokémon keeps when its ability or an innate is picked, by key */
  private readonly locks = signal<ReadonlyMap<string, ReadonlySet<Target>>>(new Map());

  /** Elite Redux: the last ability out of its own that each Pokémon had, by key, to go back to it */
  private readonly otherAbilities = signal<ReadonlyMap<string, number>>(new Map());

  /** The working copy, parsed again after every edit */
  readonly save = signal<ParsedSave | null>(null);

  readonly plannedTeam = computed<ParsedPokemon[] | null>(() => {
    const save = this.save();
    this._changes(); // renamed keys
    const added = this.joining();
    let keys = this.gameState.team().map(pokemonKey);
    if (!keys.length && added.length) keys = save?.team.map(pokemonKey) ?? [];
    if (!save || !(keys.length || added.length)) return null;
    const byKey = new Map([...save.team, ...save.pc].map((p) => [pokemonKey(p), p]));
    const team = [...keys, ...added]
      .map((k) => byKey.get(this.renamed.get(k) ?? k))
      .filter((p): p is ParsedPokemon => !!p)
      .slice(0, MAX_TEAM_SIZE);
    return team.length ? team : null;
  });

  /** Added Pokémon that join the team, by the key they were given */
  private readonly joining = signal<readonly string[]>([]);
  /** Pokémon can be added (see SpeciesAdder) */
  readonly canAdd = signal(false);

  readonly partyChanged = computed(() => {
    const planned = this.plannedTeam();
    const party = this.save()?.team ?? [];
    return (
      !!planned &&
      (planned.length !== party.length ||
        planned.some((p, i) => pokemonKey(p) !== pokemonKey(party[i])))
    );
  });

  /** EVs and IVs of the run, as found when the save was opened (null: it does not use them) */
  readonly training = signal<Training | null>(null);

  /** Move slots as laid out in the editor, by Pokémon key (the save keeps them packed) */
  readonly moveLayouts = signal(new Map<string, number[]>());

  readonly editable = computed<{ team: ParsedPokemon[]; pc: ParsedPokemon[] }>(() => {
    const save = this.save();
    if (!save) return { team: [], pc: [] };
    const fainted = new Set(this.gameState.fainted().map(pokemonKey));
    const keep = (p: ParsedPokemon) => !p.isEgg && !fainted.has(pokemonKey(p));
    const team = this.plannedTeam() ?? save.team;
    const inTeam = new Set(team.map(pokemonKey));
    const pc = [...save.team, ...save.pc].filter((p) => !inTeam.has(pokemonKey(p)));
    return { team: team.filter(keep), pc: pc.filter(keep) };
  });
  readonly ownedTms = computed<ReadonlySet<number> | null>(() => {
    const tmCase = this.save()?.tmCase;
    return tmCase ? ownedTmNumbers(tmCase, this.db) : null;
  });

  readonly abilityItems = computed<{ pill: boolean; patch: boolean } | null>(() => {
    const bag = this.save()?.bagItems;
    if (!bag) return null;
    const names = new Set(bag.map((id) => this.db.items.get(id)?.name));
    const items = ABILITY_ITEMS[this.db.game()];
    return {
      pill: items.pill !== null && names.has(items.pill),
      patch: items.patch !== null && names.has(items.patch),
    };
  });

  readonly holdableItems = computed<{ items: number[]; berries: number[] } | null>(() => {
    const save = this.save();
    if (!save?.bagItems) return null;
    if (EVERY_POCKET.includes(save.game!)) {
      const inPocket = (pocket: string) =>
        save.bagItems!.filter((id) => this.db.items.get(id)?.pocket === pocket);
      return { items: inPocket('hold'), berries: inPocket('berry') };
    }
    return { items: save.bagItems, berries: save.bagBerries ?? [] };
  });

  readonly unavailable = signal<string | null>(null);
  private readonly _changes = signal<PendingChange[]>([]);
  readonly changes = this._changes.asReadonly();
  /** Player's trainer ID when the save was opened */
  private readonly openedTrainerId = signal<{ trainerId: number; secretId: number } | null>(null);

  /** The player's own trainer ID was changed (randomizer seed) */
  readonly playerIdChanged = computed(() => {
    const save = this.save();
    const opened = this.openedTrainerId();
    return (
      !!save &&
      !!opened &&
      (save.trainerId !== opened.trainerId || save.secretId !== opened.secretId)
    );
  });

  /** Elite Redux: options of the run when the save was opened */
  private readonly openedRun = signal<RunOptions | null>(null);
  readonly runChanged = computed(() => {
    const [run, opened] = [this.save()?.run, this.openedRun()];
    return (
      !!run &&
      !!opened &&
      (run.gender !== opened.gender ||
        run.season !== opened.season ||
        run.evs !== opened.evs ||
        run.innates !== opened.innates)
    );
  });

  /** Radical Red: name and character of the player when the save was opened */
  private readonly openedPlayer = signal<string | null>(null);
  readonly playerChanged = computed(() => playerOf(this.save()) !== this.openedPlayer());

  /** Elite Redux: any ability can be given since an edit */
  readonly extended = signal(false);

  /** Changes made in the Save Editor, whoever is in the team */
  readonly hasEdits = computed(
    () =>
      this._changes().length > 0 ||
      this.playerIdChanged() ||
      this.playerChanged() ||
      this.runChanged(),
  );
  readonly hasChanges = computed(() => this.hasEdits() || this.partyChanged());

  /** Its level before the last ones it gained: here, or between two saves loaded */
  levelBefore(key: string): number | undefined {
    return this._changes().find((c) => c.key === key)?.levelBefore ?? this.gains.before(key);
  }

  constructor() {
    effect(() => this.saveBytes.unsaved.set(this.hasEdits()));
    effect(() => {
      this.saveBytes.bytes();
      untracked(() => this.restart());
    });
  }

  /** Drops every pending change: back to the loaded save */
  restart(): void {
    this.editor = null;
    this.renamed = new Map();
    this.locks.set(new Map());
    this.otherAbilities.set(new Map());
    this.joining.set([]);
    this._changes.set([]);
    this.extended.set(false);
    this.save.set(null);
    this.openedPlayer.set(null);
    this.training.set(null);
    const bytes = this.saveBytes.bytes();
    if (!bytes) {
      this.unavailable.set(
        this.gameState.pkmnData()
          ? 'Load your save file again (Load Save button) to edit it: the site only kept its Pokémon.'
          : 'Load your save file (Load Save button) to edit it.',
      );
      return;
    }
    const opened = SaveFileWriter.open(bytes);
    if (!opened.ok) {
      this.unavailable.set(opened.reason);
      return;
    }
    this.unavailable.set(null);
    this.editor = createSaveEditor(opened.editor, this.db);
    this.original = bytes.slice();
    this.reparse();
    const first = this.save();
    this.training.set(first ? trainingOf(first) : null);
    this.openedRun.set(first?.run ?? null);
    this.openedPlayer.set(playerOf(first));
    this.openedTrainerId.set(
      first ? { trainerId: first.trainerId, secretId: first.secretId } : null,
    );
  }

  apply(mon: ParsedPokemon, edit: PokemonEdit): void {
    const editor = this.editor;
    if (!editor) throw new SaveEditError('No save to edit.');
    const backup = editor.writer.bytes.slice();
    const oldKey = pokemonKey(mon);
    const fields: ChangedFields = {};
    /** Keys of the other Pokémon this changes */
    const renames = new Map<string, string>();
    const wasOpen = editor.random.abilities;
    let locks = this.locksOf(mon);
    let other = this.otherAbilityOf(mon);
    try {
      let current = mon;
      if (edit.species !== undefined && edit.species !== mon.speciesId) {
        current = editor.setSpecies(current, edit.species);
        fields.evolvedFrom = this.db.species.get(mon.speciesId)?.name;
        if (editor.random.innates) {
          fields.innates = undefined;
          locks = FIRST_LOCKS;
        }
      }
      // After an evolution, which may rename a Pokémon named after its species
      if (edit.nickname !== undefined && edit.nickname !== current.nickname) {
        const before = current.nickname;
        current = editor.setNickname(current, edit.nickname);
        fields.renamedFrom = before;
      }
      // Before nature / shiny: shininess is worked out with the new ID
      if (edit.trainerId !== undefined) {
        const secretId = edit.secretId ?? current.secretId;
        if (edit.trainerId !== current.trainerId || secretId !== current.secretId) {
          current = editor.setTrainerId(current, edit.trainerId, secretId);
          fields.trainerId = String(edit.trainerId).padStart(5, '0');
        }
      }
      if (edit.color) {
        current = editor.setPersonality(current, edit.color.personality);
        fields.color = edit.color.name;
      }
      if (edit.nature !== undefined || edit.shiny !== undefined || edit.shinyTier !== undefined) {
        const before = current;
        current = editor.setNatureAndShiny(current, {
          nature: edit.nature,
          shiny: edit.shiny,
          shinyTier: edit.shinyTier,
        });
        if (natureOf(current) !== natureOf(before)) {
          fields.nature = this.db.natures[natureOf(current)]?.name;
        }
        if (current.isShiny !== before.isShiny || current.shinyTier !== before.shinyTier) {
          fields.shiny = current.isShiny;
          fields.shinyTier = current.shinyTier;
        }
      }
      if (edit.ability !== undefined) {
        const before = current;
        current = editor.setAbility(current, edit.ability);
        if (current !== before) {
          const ids = this.db.species.get(current.speciesId)?.abilityIds ?? [];
          const id = ids[edit.ability === 2 ? 0 : 1 + edit.ability];
          fields.ability = this.db.abilityOf(current.speciesId, id)?.label ?? `#${id}`;
        }
      }
      if (edit.ball !== undefined && edit.ball !== current.ball) {
        current = editor.setBall(current, edit.ball);
        fields.ball = ballName(edit.ball);
      }
      if (edit.item !== undefined && edit.item !== current.heldItem) {
        current = editor.setHeldItem(current, edit.item);
        fields.item = edit.item ? (this.db.items.get(edit.item)?.name ?? `#${edit.item}`) : 'None';
      }
      // After the species, the colours and the item
      const abilityId = this.wantedAbility(mon, current, edit);
      if (abilityId !== undefined && abilityId !== this.abilityOf(current)) {
        if (this.isEliteRedux() && !editor.random.abilities)
          current = this.extend(current, renames);
        fields.ability = this.db.abilityOf(current.speciesId, abilityId)?.label ?? `#${abilityId}`;
      }
      const picks: [Target, number][] = [];
      if (abilityId !== undefined) picks.push(['ability', abilityId]);
      if (edit.abilityId !== undefined && this.isEliteRedux()) {
        const own = this.db.species.get(current.speciesId)?.abilityIds ?? [];
        other =
          [edit.abilityId, this.abilityOf(mon)].find((id) => id && !own.includes(id)) ?? other;
      }
      if (edit.innate) picks.push([edit.innate.slot, edit.innate.id]);
      for (const [target, id] of picks) {
        const before = pokemonKey(current);
        const kept = this.give(current, target, id, locks);
        current = this.again(current);
        locks = new Set([target, ...kept]);
        if (pokemonKey(current) === before || !editor.random.innates) continue;
        if (target !== 'ability' && editor.random.abilities && !kept.includes('ability')) {
          fields.ability = undefined;
        }
        const previous = this._changes().find((c) => c.key === oldKey)?.innates;
        fields.innates = this.pickedInnates(
          current,
          'innates' in fields ? fields.innates : previous,
          new Set([target]),
        );
      }
      if (edit.combo) {
        const { parts } = edit.combo;
        const before = this.abilityOf(current);
        editor.setCombo(current, edit.combo);
        current = this.again(current);
        const ability = this.abilityOf(current);
        if (ability !== before) fields.ability = this.nameOf(ability);
        const own = this.db.species.get(current.speciesId)?.abilityIds ?? [];
        other = [ability, before].find((id) => id && !own.includes(id)) ?? other;
        locks = new Set(parts.filter((part) => part.wanted).map((part) => part.target));
        const previous = this._changes().find((c) => c.key === oldKey)?.innates;
        fields.innates = this.pickedInnates(current, previous, locks);
      }
      if (edit.ivs || edit.evs) {
        const { ivs, evs } = current;
        current = editor.setSpread(current, edit.ivs ?? ivs, edit.evs ?? evs);
        if (describeSpread(ivs, current.ivs) || describeSpread(evs, current.evs)) {
          // Told against the save as opened, whatever the number of edits
          const start = this._changes().find((c) => c.key === oldKey)?.spreadBefore ?? { ivs, evs };
          fields.spreadBefore = start;
          fields.ivs = describeSpread(start.ivs, current.ivs);
          fields.evs = describeSpread(start.evs, current.evs);
        }
      }
      if (edit.level !== undefined) {
        fields.levelBefore = this.levelOf(current);
        editor.setLevel(current, edit.level);
        fields.level = edit.level;
      }
      if (edit.moves) {
        editor.setMoves(current, edit.moves);
        fields.moves = edit.moves.map((id) => this.db.moves.get(id)?.name ?? `#${id}`);
      }
      // The edit may have given it the personality of another one
      const { twin } = this.byPlace().get(place(current)) ?? {};
      const newKey = pokemonKey({ ...current, twin });
      if (Object.keys(fields).length === 0) {
        this.setLocks(oldKey, locks);
        return;
      }

      for (const [from, to] of renames) this.follow(from, to);
      if (!wasOpen && editor.random.abilities) this.extended.set(true);
      if (newKey !== oldKey) this.rename(oldKey, newKey);
      this.setLocks(newKey, locks);
      this.setOtherAbility(newKey, other);
      this.recordChange(oldKey, newKey, current, fields);
      this.reparse();
    } catch (error) {
      editor.writer.bytes.set(backup);
      throw error;
    }
  }

  private isEliteRedux(): boolean {
    return this.db.game() === 'elite-redux';
  }

  /** The ability it has in the game */
  private abilityOf(mon: ParsedPokemon): number | undefined {
    return Pokemon.fromParsed(mon, this.db).ability?.id;
  }

  private nameOf(abilityId: number | undefined): string {
    return this.db.abilities.get(abilityId ?? 0)?.name ?? `#${abilityId}`;
  }

  /** Elite Redux: its ability and its innates in the game, those of its Mega with the stone */
  private picksOf(mon: ParsedPokemon): Map<Target, number> {
    const speciesId = this.db.megas.get(mon.speciesId)?.get(mon.heldItem) ?? mon.speciesId;
    const { innates } = Pokemon.fromParsed({ ...mon, speciesId }, this.db);
    const picks = new Map<Target, number>(innates.map((i) => [i.slot, i.ability.id]));
    const ability = this.abilityOf(mon);
    if (ability) picks.set('ability', ability);
    return picks;
  }

  locksOf(mon: ParsedPokemon): ReadonlySet<Target> {
    return this.locks().get(pokemonKey(mon)) ?? FIRST_LOCKS;
  }

  /** Still offered once another ability is chosen */
  otherAbilityOf(mon: ParsedPokemon): number | undefined {
    return this.otherAbilities().get(pokemonKey(mon));
  }

  private setOtherAbility(key: string, id: number | undefined): void {
    this.otherAbilities.update((all) => {
      const next = new Map(all);
      if (id) next.set(key, id);
      else next.delete(key);
      return next;
    });
  }

  private setLocks(key: string, locks: ReadonlySet<Target>): void {
    this.locks.update((all) => new Map(all).set(key, locks));
  }

  toggleLock(mon: ParsedPokemon, target: Target): void {
    const locks = new Set(this.locksOf(mon));
    if (!locks.delete(target)) locks.add(target);
    this.setLocks(pokemonKey(mon), locks);
  }

  /** What has to stay when the target changes */
  private keptWith(
    mon: ParsedPokemon,
    target: Target,
    locks: ReadonlySet<Target>,
  ): Map<Target, number> {
    const { abilities, innates } = this.editor!.random;
    const kept = [...this.picksOf(mon)].filter(
      ([other]) =>
        other !== target && locks.has(other) && (other === 'ability' ? abilities : innates),
    );
    return new Map(kept);
  }

  /** Returns what stayed, among what is locked */
  private give(
    mon: ParsedPokemon,
    target: Target,
    id: number,
    locks: ReadonlySet<Target>,
  ): readonly Target[] {
    const kept = this.keptWith(mon, target, locks);
    if (target !== 'ability' || kept.size) {
      return this.editor!.givePick(mon, target, id, kept);
    }
    this.editor!.setAnyAbility(mon, id);
    return [];
  }

  /** The innates picked so far that it still has, and the new ones */
  private pickedInnates(
    mon: ParsedPokemon,
    before: PendingChange['innates'],
    given: ReadonlySet<Target>,
  ): PendingChange['innates'] {
    const now = this.picksOf(mon);
    const picked = [0, 1, 2].map((slot) => {
      const name = now.has(slot) ? this.nameOf(now.get(slot)) : undefined;
      return given.has(slot) || before?.[slot] === name ? name : undefined;
    });
    return picked.some(Boolean) ? picked : undefined;
  }

  /** The ability its species has in its slot */
  private slotAbilityOf(mon: ParsedPokemon): number | undefined {
    const ids = this.db.species.get(mon.speciesId)?.abilityIds ?? [];
    return (mon.hiddenAbility && ids[0]) || ids[1 + mon.abilitySlot] || ids[1] || undefined;
  }

  /** The ability to write; undefined: nothing to write */
  private wantedAbility(
    before: ParsedPokemon,
    after: ParsedPokemon,
    edit: PokemonEdit,
  ): number | undefined {
    if (!this.isEliteRedux()) {
      return edit.abilityId === before.abilityId ? undefined : edit.abilityId;
    }
    const own = this.slotAbilityOf(after);
    if (!this.editor!.random.abilities) return edit.abilityId === own ? undefined : edit.abilityId;
    if (!this.unrestricted.on()) return undefined;
    if (edit.abilityId !== undefined) return edit.abilityId;
    // One of its own, by its slot: the one shown, not what the run draws from it
    if (edit.ability !== undefined) return own;
    if (this.editor!.random.others) return undefined;
    const current = this.abilityOf(before);
    return current === this.slotAbilityOf(before) ? own : current;
  }

  private extend(mon: ParsedPokemon, renames: Map<string, string>): ParsedPokemon {
    const editor = this.editor!;
    const save = this.save()!;
    if (editor.random.others) {
      throw new SaveEditError('Not available in a run with random innates, types or moves.');
    }
    const others = [...save.team, ...save.pc].filter((p) => place(p) !== place(mon));
    this.turnOnAbilities(others, renames);
    return this.byPlace().get(place(mon))!;
  }

  /** These Pokémon keep the ability they have */
  private turnOnAbilities(others: readonly ParsedPokemon[], renames: Map<string, string>): void {
    const editor = this.editor!;
    editor.extend();
    const open = this.byPlace();
    for (const other of others) {
      const ability = this.abilityOf(other);
      if (ability) editor.setAnyAbility(open.get(place(other))!, ability);
    }
    const now = this.byPlace();
    for (const other of others) {
      const key = pokemonKey(now.get(place(other))!);
      if (key !== pokemonKey(other)) renames.set(pokemonKey(other), key);
    }
  }

  /** The working copy as it is now */
  private byPlace(): Map<string, ParsedPokemon> {
    const save = this.parse(this.editor!.writer.toBytes());
    return new Map([...(save?.team ?? []), ...(save?.pc ?? [])].map((p) => [place(p), p]));
  }

  /** Elite Redux: the Pokémon read again after an edit */
  private again(mon: ParsedPokemon): ParsedPokemon {
    return this.isEliteRedux() ? (this.byPlace().get(place(mon)) ?? mon) : mon;
  }

  /** Elite Redux: what can be picked without losing what is locked; null: anything */
  compatible(mon: ParsedPokemon, target: Target): Compatible | null {
    const { editor } = this;
    if (!this.save() || !editor?.random.innates) return null;
    if (target === 'ability' && !editor.random.abilities) return null;
    const kept = this.keptWith(mon, target, this.locksOf(mon));
    if (!kept.size) return null;
    return {
      ids: new Set(editor.compatible(mon, target, kept)),
      kept: [...kept.values()].map((id) => this.nameOf(id)),
    };
  }

  /** Elite Redux: every way to have these abilities together, as ability or innates */
  combos(mon: ParsedPokemon, wanted: readonly number[]): ComboChoice[] {
    if (!this.save() || !this.editor) return [];
    return this.editor.combos(mon, wanted).map((combo) => this.choiceOf(combo, wanted, mon));
  }

  private choiceOf(combo: Combo, wanted: readonly number[], mon: ParsedPokemon): ComboChoice {
    return {
      ...combo,
      parts: [...combo.picks].map(([target, id]) => ({
        target,
        name: this.nameOf(id),
        wanted: wanted.includes(id),
      })),
      current:
        combo.personality === mon.personality >>> 0 &&
        combo.picks.get('ability') === this.abilityOf(mon),
    };
  }

  /** The slots of the innates that can be chosen */
  choosableInnates(speciesId: number): number[] {
    return this.save() ? (this.editor?.choosableInnates(speciesId) ?? []) : [];
  }

  /** A Pokémon changed along with another: same pending changes, new key */
  private follow(oldKey: string, newKey: string): void {
    this.rename(oldKey, newKey);
    this._changes.update((changes) =>
      changes.map((c) => (c.key === oldKey ? { ...c, key: newKey } : c)),
    );
  }

  /**
   * A new Pokémon of the player, in the team or in the PC when it is full: best IVs, no EVs, and the
   * last moves its species learns by this level.
   */
  add(speciesId: number, level: number): { mon: ParsedPokemon; inTeam: boolean } {
    const { editor } = this;
    const save = this.save();
    if (!editor || !save) throw new SaveEditError('No save to edit.');
    const abilityIds = this.db.species.get(speciesId)?.abilityIds;
    if (!abilityIds) throw new SaveEditError(`Unknown species #${speciesId}.`);
    const models = [...save.team, ...save.pc].filter((p) => !p.isEgg);
    const model = models.find((p) => isOwner(p, save)) ?? models[0];
    if (!model) throw new SaveEditError('This save has no Pokémon yet.');

    const backup = editor.writer.bytes.slice();
    const known = new Set([...save.team, ...save.pc].map(pokemonKey));
    try {
      const personality = newPersonality(save);
      editor.insertCopy(model, personality, save);
      const copy = this.parse(editor.writer.toBytes())?.pc.find(
        (p) => p.personality === personality && !known.has(pokemonKey(p)),
      );
      if (!copy) throw new SaveEditError('The new Pokémon could not be written.');

      let mon = editor.setSpecies(copy, speciesId);
      mon = editor.setNickname(mon, editor.defaultName(speciesId));
      if (abilityIds[1]) mon = editor.setAbility(mon, 0);
      else if (abilityIds[0] && save.game !== 'renegade-platinum') mon = editor.setAbility(mon, 2);
      mon = editor.setNatureAndShiny(mon, {
        nature: crypto.getRandomValues(new Uint8Array(1))[0] % 25,
        shiny: false,
      });
      mon = editor.setHeldItem(mon, 0);
      mon = editor.setBall(mon, BALLS.indexOf('Master Ball'));
      mon = editor.setFriendship(mon, NEW_FRIENDSHIP);
      mon = editor.setSpread(mon, { ...BEST_IVS }, { ...NO_EVS });
      const ability = this.slotAbilityOf(mon);
      if (editor.random.abilities && this.unrestricted.on() && ability) {
        mon = this.again(editor.setAnyAbility(mon, ability));
      }
      editor.setLevel(mon, level);
      const moves = startingMoves(speciesId, level, this.db, mon.randomMoves);
      const kept = moves.filter((id) => editor.canStore(id));
      editor.setMoves(mon, kept.length ? kept : [TACKLE]);

      const key = pokemonKey(mon);
      const size = (this.plannedTeam() ?? save.team).length;
      if (size < MAX_TEAM_SIZE) this.joining.update((keys) => [...keys, key]);
      this.recordChange(key, key, mon, { added: true, level });
      this.reparse();
      return { mon, inTeam: size < MAX_TEAM_SIZE };
    } catch (error) {
      editor.writer.bytes.set(backup);
      throw error;
    }
  }

  /** Elite Redux: why one cannot be added with a combo; null: it can, once the innates are random */
  readonly comboBlocked = computed<string | null>(() => {
    const save = this.save();
    if (save?.game !== 'elite-redux') return 'Load an Elite Redux save first.';
    const { abilities, innates, types, learnsets } = save.randomizer ?? {};
    return !abilities && (innates || types || learnsets)
      ? 'Not possible in this run: it has random innates, types or moves, but not abilities.'
      : null;
  });

  /** Elite Redux: adds one that already has this ability and these innates */
  addWithCombo(
    speciesId: number,
    level: number,
    combo: Combo,
    wanted: readonly number[],
  ): { mon: ParsedPokemon; inTeam: boolean } {
    const random = this.editor?.random;
    if (!random?.abilities || !random.innates) {
      throw new SaveEditError(this.comboBlocked() ?? 'Random innates have to be turned on.');
    }
    const mons = () => [...(this.save()?.team ?? []), ...(this.save()?.pc ?? [])];
    // They could not be told apart
    if (mons().some((p) => p.personality >>> 0 === combo.personality)) {
      throw new SaveEditError('You already have this exact one.');
    }
    const { mon, inTeam } = this.add(speciesId, level);
    const at = place(mon);
    this.apply(mon, { combo: this.choiceOf(combo, wanted, mon) });
    const added = mons().find((p) => place(p) === at)!;
    this.lastAdded.set(pokemonKey(added));
    return { mon: added, inTeam };
  }

  /** Added from another page: the editor opens on it */
  readonly lastAdded = signal<string | null>(null);

  /** The boxes only keep the experience */
  private levelOf(mon: ParsedPokemon): number | undefined {
    const growth = this.growthRate(mon);
    return mon.level ?? (growth ? levelFromExperience(growth, mon.experience) : undefined);
  }

  levelCapAction(mon: ParsedPokemon, cap: number): 'raise' | 'lower' | 'unknown' | null {
    const growth = this.growthRate(mon);
    if (!growth) return 'unknown';
    const level = mon.level ?? levelFromExperience(growth, mon.experience);
    if (level < cap) return 'raise';
    return mon.experience > experienceForLevel(growth, cap) ? 'lower' : null;
  }

  applyLevelCap(
    cap: number,
    raiseOnly = false,
  ): { raised: number; lowered: number; skipped: number } {
    const editor = this.editor;
    const { team, pc } = this.editable();
    if (!editor || !this.save()) throw new SaveEditError('No save to edit.');
    const level = Math.max(1, Math.min(100, Math.round(cap)));
    const backup = editor.writer.bytes.slice();
    const changesBackup = this._changes();
    const count = { raised: 0, lowered: 0, skipped: 0 };
    try {
      for (const mon of [...team, ...pc]) {
        const action = this.levelCapAction(mon, level);
        if (action === 'unknown') count.skipped++;
        if (action !== 'raise' && (action !== 'lower' || raiseOnly)) continue;
        const levelBefore = this.levelOf(mon);
        editor.setLevel(mon, level);
        const key = pokemonKey(mon);
        this.recordChange(key, key, mon, { level, levelBefore });
        count[action === 'raise' ? 'raised' : 'lowered']++;
      }
    } catch (error) {
      editor.writer.bytes.set(backup);
      this._changes.set(changesBackup);
      this.reparse();
      throw error;
    }
    this.reparse();
    return count;
  }

  /** Every Pokémon (team and PC) gets the ball ballOf gives; null leaves it as it is */
  setBallToAll(ballOf: (mon: ParsedPokemon) => number | null): number {
    const editor = this.editor;
    const { team, pc } = this.editable();
    if (!editor || !this.save()) throw new SaveEditError('No save to edit.');
    const backup = editor.writer.bytes.slice();
    const changesBackup = this._changes();
    let changed = 0;
    try {
      for (const mon of [...team, ...pc]) {
        const ball = ballOf(mon);
        if (ball === null || ball === mon.ball) continue;
        editor.setBall(mon, ball);
        const key = pokemonKey(mon);
        this.recordChange(key, key, mon, { ball: ballName(ball) });
        changed++;
      }
    } catch (error) {
      editor.writer.bytes.set(backup);
      this._changes.set(changesBackup);
      this.reparse();
      throw error;
    }
    this.reparse();
    return changed;
  }

  /** Renames every Pokémon (team and PC) with the name nameOf gives; null leaves it as it is */
  setNicknameToAll(nameOf: (mon: ParsedPokemon) => string | null): number {
    const editor = this.editor;
    const { team, pc } = this.editable();
    if (!editor || !this.save()) throw new SaveEditError('No save to edit.');
    const backup = editor.writer.bytes.slice();
    const changesBackup = this._changes();
    let changed = 0;
    try {
      for (const mon of [...team, ...pc]) {
        const name = nameOf(mon);
        if (name === null || name === mon.nickname) continue;
        const renamed = editor.setNickname(mon, name);
        const key = pokemonKey(mon);
        this.recordChange(key, key, renamed, { renamedFrom: mon.nickname });
        changed++;
      }
    } catch (error) {
      editor.writer.bytes.set(backup);
      this._changes.set(changesBackup);
      this.reparse();
      throw error;
    }
    this.reparse();
    return changed;
  }

  /**
   * New trainer ID for the player (the randomizer seed of a Radical Red run). The player's own
   * Pokémon follow it, so they stay theirs (shininess kept); returns how many of them changed.
   */
  setPlayerTrainerId(trainerId: number, secretId: number): number {
    const editor = this.editor;
    const save = this.save();
    if (!editor || !save) throw new SaveEditError('No save to edit.');
    const old = { trainerId: save.trainerId, secretId: save.secretId };
    if (old.trainerId === trainerId && old.secretId === secretId) return 0;
    const { team, pc } = this.editable();
    const backup = editor.writer.bytes.slice();
    const changesBackup = this._changes();
    const renamedBackup = new Map(this.renamed);
    const label = String(trainerId).padStart(5, '0');
    let changed = 0;
    try {
      editor.setPlayerTrainerId(trainerId, secretId);
      for (const mon of [...team, ...pc]) {
        if (mon.trainerId !== old.trainerId || mon.secretId !== old.secretId) continue;
        const edited = editor.setTrainerId(mon, trainerId, secretId);
        // The key holds the IDs: follow it, as for a nature change
        const oldKey = pokemonKey(mon);
        const newKey = pokemonKey(edited);
        if (newKey !== oldKey) this.rename(oldKey, newKey);
        this.recordChange(oldKey, newKey, edited, { trainerId: label });
        changed++;
      }
    } catch (error) {
      editor.writer.bytes.set(backup);
      this._changes.set(changesBackup);
      this.renamed = renamedBackup;
      this.reparse();
      throw error;
    }
    this.reparse();
    return changed;
  }

  /** Radical Red: name of the player and, unless null, their gender and costume */
  setPlayer(name: string, look: PlayerLook | null): void {
    const { editor } = this;
    if (!editor || !this.save()?.character) throw new SaveEditError('No save to edit.');
    editor.setPlayerName(name);
    const { writer } = editor;
    if (look) writeCharacter(writer.view, (id) => writer.sectionOffset(id), look);
    this.nameOwned(editor);
    this.reparse();
  }

  /** The player's Pokémon carry their name and gender: otherwise the game takes them for traded */
  private nameOwned(editor: SaveEditor): void {
    const save = this.parse(editor.writer.toBytes());
    if (!save?.character) return;
    for (const mon of [...save.team, ...save.pc]) {
      if (isOwner(mon, save)) editor.setOwnerName(mon, save.trainerName, save.character.gender);
    }
  }

  /** Elite Redux: gender of the player, season, EVs, random innates */
  setRun(change: Partial<RunOptions>): void {
    const editor = this.editor;
    const save = this.save();
    if (!editor || !save) throw new SaveEditError('No save to edit.');
    const mons = [...save.team, ...save.pc].filter((p) => isOwner(p, save));
    const backup = editor.writer.bytes.slice();
    const renames = new Map<string, string>();
    // Along with the innates: afterwards, the others could not keep both
    const { abilities, others } = editor.random;
    const extend = !!change.innates && !abilities && !others;
    try {
      if (extend) this.turnOnAbilities([...save.team, ...save.pc], renames);
      editor.setRun(change, mons);
      if (change.evs !== undefined) {
        editor.countEvs(save.team, change.evs);
      }
    } catch (error) {
      editor.writer.bytes.set(backup);
      throw error;
    }
    for (const [from, to] of renames) this.follow(from, to);
    if (extend) this.extended.set(true);
    if (change.innates !== undefined) {
      this.locks.set(new Map());
      this._changes.update((all) => all.map((c) => ({ ...c, innates: undefined })));
    }
    this.reparse();
    if (this.extended() && !this.hasChanges()) {
      this.restart();
      return;
    }
    const now = this.save();
    if (change.evs !== undefined && now) this.training.set(trainingOf(now));
  }

  /** Every Pokémon (team and PC) gets the highest friendship; returns how many changed */
  maxFriendshipToAll(): number {
    const editor = this.editor;
    const { team, pc } = this.editable();
    if (!editor || !this.save()) throw new SaveEditError('No save to edit.');
    const backup = editor.writer.bytes.slice();
    const changesBackup = this._changes();
    let changed = 0;
    try {
      for (const mon of [...team, ...pc]) {
        if (mon.friendship === MAX_FRIENDSHIP) continue;
        editor.setFriendship(mon, MAX_FRIENDSHIP);
        const key = pokemonKey(mon);
        this.recordChange(key, key, mon, { friendship: MAX_FRIENDSHIP });
        changed++;
      }
    } catch (error) {
      editor.writer.bytes.set(backup);
      this._changes.set(changesBackup);
      this.reparse();
      throw error;
    }
    this.reparse();
    return changed;
  }

  /** Every Pokémon (team and PC) holds the item; returns how many changed */
  giveItemToAll(itemId: number): number {
    const editor = this.editor;
    const { team, pc } = this.editable();
    if (!editor || !this.save()) throw new SaveEditError('No save to edit.');
    const name = this.db.items.get(itemId)?.name ?? `#${itemId}`;
    const backup = editor.writer.bytes.slice();
    const changesBackup = this._changes();
    let changed = 0;
    try {
      for (const mon of [...team, ...pc]) {
        if (mon.heldItem === itemId) continue;
        editor.setHeldItem(mon, itemId);
        const key = pokemonKey(mon);
        this.recordChange(key, key, mon, { item: name });
        changed++;
      }
    } catch (error) {
      editor.writer.bytes.set(backup);
      this._changes.set(changesBackup);
      this.reparse();
      throw error;
    }
    this.reparse();
    return changed;
  }

  revert(mon: ParsedPokemon): string {
    const editor = this.editor;
    const original = this.original;
    if (!editor || !original) throw new SaveEditError('No save to edit.');
    const key = pokemonKey(mon);
    editor.restore(mon, original);
    if (this.playerChanged()) this.nameOwned(editor);
    const evs = this.save()?.run?.evs;
    if (evs !== undefined && evs !== this.openedRun()?.evs) {
      const restored = this.parse(editor.writer.toBytes())?.team ?? [];
      editor.countEvs(
        restored.filter((p) => p.slot === mon.slot && mon.location === 'party'),
        evs,
      );
    }
    const originalKey = [...this.renamed].find(([, current]) => current === key)?.[0] ?? key;
    this.renamed.delete(originalKey);
    this.joining.update((keys) => keys.filter((k) => k !== originalKey));
    this.reminders.set(key, []);
    this.setLocks(originalKey, FIRST_LOCKS);
    this.setOtherAbility(originalKey, undefined);
    this._changes.update((changes) => changes.filter((c) => c.key !== key));
    if (this.extended()) {
      if (!this._changes().length && !this.runChanged() && !this.playerIdChanged()) {
        this.restart();
        return originalKey;
      }
      this.reparse();
      return this.keepAbility(originalKey, this.parse(original));
    }
    this.reparse();
    return originalKey;
  }

  private keepAbility(key: string, opened: ParsedSave | null): string {
    const all = (save: ParsedSave | null) => [...(save?.team ?? []), ...(save?.pc ?? [])];
    const before = all(opened).find((p) => pokemonKey(p) === key);
    const now = all(this.save()).find((p) => pokemonKey(p) === key);
    const ability = before && this.abilityOf(before);
    if (!now || !ability) return key;
    const newKey = pokemonKey(this.again(this.editor!.setAnyAbility(now, ability)));
    if (newKey !== key) this.rename(key, newKey);
    this.reparse();
    return newKey;
  }

  /** Something to download: pending changes, or a save made here not downloaded yet */
  readonly canDownload = computed(() => this.hasChanges() || this.saveBytes.edited());

  /** The changes become the site's save (Team Building, Soul Link...), no file downloaded */
  saveToSite(): void {
    const editor = this.editor;
    if (!editor || !this.hasChanges()) throw new SaveEditError('Nothing to save.');
    const bytes = this.withPlannedParty(editor.writer.toBytes());
    this.adopt(bytes, this.gameState.saveName() ?? 'radical-red.sav', true);
    this.analytics.event('save-saved');
  }

  download(): string {
    const editor = this.editor;
    if (!editor || !this.canDownload()) throw new SaveEditError('Nothing to download.');
    // Already saved here: the site's save is the file to give
    const bytes = this.hasChanges()
      ? this.withPlannedParty(editor.writer.toBytes())
      : this.saveBytes.bytes()!.slice();
    const name = editedFileName(this.gameState.saveName());

    const url = URL.createObjectURL(
      new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/octet-stream' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    this.adopt(bytes, name, false);
    this.analytics.event('save-downloaded');
    return name;
  }

  /** The edited save becomes the site's save */
  private adopt(bytes: Uint8Array, name: string, edited: boolean): void {
    const parsed = this.parse(bytes);
    const renamed = this.renamed;
    if (parsed) {
      this.gameState.replaceSaveData(parsed, renamed);
      // The added ones are in the party of the edited save, not yet in the team of the site
      if (this.joining().length) {
        for (const mon of parsed.team)
          if (!this.gameState.isTeamFull()) this.gameState.addToTeam(mon);
      }
      this.soulLink.renameMine(renamed);
      this.gameState.setSaveName(name);
    }
    this.saveBytes.set(bytes, edited);
  }

  private withPlannedParty(bytes: Uint8Array): Uint8Array {
    const team = this.plannedTeam();
    const save = this.save();
    if (!team || !save || !this.partyChanged()) return bytes;
    const opened = SaveFileWriter.open(bytes);
    if (!opened.ok) throw new SaveEditError(opened.reason);
    createSaveEditor(opened.editor, this.db).setParty(team, save);
    return opened.editor.toBytes();
  }

  /** Read with the version of the game in use, whatever the save tells */
  private parse(bytes: Uint8Array): ParsedSave | null {
    const save = this.parser.parseSaveFile(bytes.slice().buffer);
    if (save) markTwins(save, untracked(this.save) ?? untracked(this.gameState.pkmnData));
    const { edition: known, editionGuessed } = untracked(this.gameState.pkmnData) ?? {};
    if (save?.game === 'renegade-platinum') return { ...save, edition: known, editionGuessed };
    const edition = untracked(this.db.edition);
    if (save?.game !== 'elite-redux' || !edition || untracked(this.db.game) !== save.game)
      return save;
    return { ...withEdition(save, edition as EliteReduxEdition), editionGuessed };
  }

  private reparse(): void {
    const editor = this.editor;
    const save = editor ? this.parse(editor.writer.toBytes()) : null;
    if (editor) editor.party = save?.team ?? [];
    this.save.set(save);
  }

  growthRate(mon: ParsedPokemon): GrowthRate | null {
    this.save();
    return this.editor?.growthRate(mon) ?? null;
  }

  private rename(oldKey: string, newKey: string): void {
    // Chains: original -> a -> b becomes original -> b
    const original = [...this.renamed].find(([, current]) => current === oldKey)?.[0] ?? oldKey;
    this.renamed.set(original, newKey);
    this.reminders.rename(oldKey, newKey);
    this.priorities.rename(oldKey, newKey);
    this.gains.rename(oldKey, newKey);
    const locks = this.locks().get(oldKey);
    if (locks) this.setLocks(newKey, locks);
    this.setOtherAbility(newKey, this.otherAbilities().get(oldKey));
  }

  private recordChange(
    oldKey: string,
    newKey: string,
    mon: ParsedPokemon,
    fields: ChangedFields,
  ): void {
    const species = this.db.species.get(mon.speciesId)?.name ?? `#${mon.speciesId}`;
    this._changes.update((changes) => {
      const previous = changes.find((c) => c.key === oldKey);
      // Evolving or renaming twice: keep the first species and name
      const evolvedFrom = previous?.evolvedFrom ?? fields.evolvedFrom;
      const renamedFrom = previous?.renamedFrom ?? fields.renamedFrom;
      const levelBefore = previous?.levelBefore ?? fields.levelBefore;
      return [
        ...changes.filter((c) => c.key !== oldKey),
        {
          ...previous,
          ...fields,
          evolvedFrom,
          renamedFrom,
          levelBefore,
          key: newKey,
          name: mon.nickname || species,
          species,
        },
      ];
    });
  }
}

const NEW_FRIENDSHIP = 70;
/** For a species without any move in the data; the same move in every game */
const TACKLE = 33;
const BEST_IVS: Stats = { hp: 31, atk: 31, def: 31, spe: 31, spa: 31, spd: 31 };
const NO_EVS: Stats = { hp: 0, atk: 0, def: 0, spe: 0, spa: 0, spd: 0 };

/** Random, for the first ability and not shiny with the IDs of the player */
function newPersonality({ trainerId, secretId }: ParsedSave): number {
  for (;;) {
    const value = (crypto.getRandomValues(new Uint32Array(1))[0] & ~1) >>> 0;
    if (value && !isShinyPersonality(value, trainerId, secretId)) return value;
  }
}

function editedFileName(saveName: string | null): string {
  const name = saveName ?? 'radical-red.sav';
  // .dsv: the DeSmuME emulator (Nintendo DS)
  const extension = /\.dsv$/i.test(name) ? '.dsv' : '.sav';
  const base = name.replace(/\.(sav|dsv)$/i, '').replace(/-edited$/, '');
  return `${base}-edited${extension}`;
}
