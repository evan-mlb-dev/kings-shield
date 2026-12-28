import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import {
  type Ability,
  type Move,
  type MoveKind,
  Pokemon,
  type PokemonType,
} from '../../services/pokemon.models';
import { ParsedPokemon, Stats } from '../../services/save-file-parser';
import {
  type AbilityChoiceOption,
  AbilityPanel,
  OTHER_ABILITY,
} from '../../components/ability-panel/ability-panel';
import { AbilityPicker } from '../../components/ability-picker/ability-picker';
import { ItemPicker } from '../../components/item-picker/item-picker';
import { ChangesTable } from '../../components/changes-table/changes-table';
import { MonCoverage } from '../../components/mon-coverage/mon-coverage';
import { MOVE_KINDS, MoveFilters } from '../../components/move-filters/move-filters';
import { MoveLearner } from '../../components/move-learner/move-learner';
import { MoveDamagePanel } from '../../components/move-damage-panel/move-damage-panel';
import { MoveReminder } from '../../components/move-reminder/move-reminder';
import { MoveRow } from '../../components/move-row/move-row';
import {
  type MassAction,
  MassActionMenu,
} from '../../components/mass-action-menu/mass-action-menu';
import { NaturePicker } from '../../components/nature-picker/nature-picker';
import { type ColorOption, ColorToggle } from '../../components/color-toggle/color-toggle';
import { type FormOption, FormToggle } from '../../components/form-toggle/form-toggle';
import { ShinyTierToggle } from '../../components/shiny-tier-toggle/shiny-tier-toggle';
import { ShinyToggle } from '../../components/shiny-toggle/shiny-toggle';
import { SpeciesAdder } from '../../components/species-adder/species-adder';
import { NumberStepper } from '../../components/number-stepper/number-stepper';
import { StatChange } from '../../components/stat-change/stat-change';
import { COLOR_TARGETS, personalityForColor, tintOf } from '../../shared/individual-colors';
import { SHINY_TIERS } from '../../shared/shiny-tiers';
import { bestItems } from '../../shared/best-items';
import { buildChoices, formName } from '../../shared/builds';
import { capStep, levelCapsOf } from '../../shared/level-caps';
import { averageDefense } from '../../shared/average-defense';
import { Evolution, evolutionsOf } from '../../shared/evolutions';
import {
  LearnableMove,
  learnableMoves,
  progressStage,
  unrestrictedMoves,
} from '../../shared/learnset';
import { isOfKindFor, moveInsight } from '../../shared/move-insight';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';
import { TypeIcon } from '../../shared/icons/type-icon';
import { TypeSymbols } from '../../shared/icons/type-symbols';
import { typeColor } from '../../shared/type-colors';
import { MAX_TEAM_SIZE, pokemonKey } from '../../states/game-state';
import { randomizedAbilityIds } from '../../shared/ability-randomizer';
import { BallPicker } from '../../components/ball-picker/ball-picker';
import { BallMatcher } from '../../services/ball-matcher';
import { MoveRemindersState } from '../../states/move-reminders';
import { BuildLoader } from '../../states/build-loader';
import { BuildPoster } from '../../states/build-poster';
import { BuildsState } from '../../states/builds';
import { LevelCapState } from '../../states/level-cap';
import {
  ABILITY_ITEMS,
  type ComboChoice,
  type PokemonEdit,
  SaveEditorSession,
} from '../../states/save-editor-session';
import { givableAbilities, type Target } from '../../shared/elite-redux-personality';
import type { RunOptions } from '../../shared/elite-redux-options';
import { BuildOptions } from '../../components/build-options/build-options';
import { type PlayerChange, PlayerOptions } from '../../components/player-options/player-options';
import { RunOptionsBar } from '../../components/run-options/run-options';
import { FitOneLine } from '../../shared/fit-one-line';
import { GameWarning } from '../../components/game-warning/game-warning';
import { ShownGame } from '../../states/shown-game';
import { UnrestrictedState } from '../../states/unrestricted';
import { PcFiltersState } from '../../states/pc-filters';
import { SidePanelState } from '../../states/side-panel';
import { StatChanges } from '../../states/stat-changes';

const SMOGON_DEX = 'https://www.smogon.com/dex/';

const MASS_ITEMS = ['Sitrus Berry', 'Oran Berry'];
import { type AbilityChoice } from '../../services/save-editor';
import {
  evTotal,
  MAX_IV,
  MAX_TOTAL_EVS,
  maxEv,
  STAT_LABELS,
  type StatKey,
} from '../../shared/training';

/** A Pokémon of the working copy, as listed */
interface Entry {
  key: string;
  parsed: ParsedPokemon;
  mon: Pokemon;
  /** "Team" or "PC" (list group) */
  place: string;
  /** Where it is in the PC: "Box 3, slot 12" */
  position: string;
}

const BATTLE_STATS = ['atk', 'def', 'spe', 'spa', 'spd'] as const;
const NO_STATS: Stats = { hp: 0, atk: 0, def: 0, spe: 0, spa: 0, spd: 0 };
const MAX_IVS: Stats = {
  hp: MAX_IV,
  atk: MAX_IV,
  def: MAX_IV,
  spe: MAX_IV,
  spa: MAX_IV,
  spd: MAX_IV,
};

/** What was typed, from 0 to max; not a number: the value it had */
function clamp(text: string, max: number, before: number): number {
  const value = text.trim() === '' ? NaN : Math.round(Number(text));
  return Number.isFinite(value) ? Math.max(0, Math.min(max, value)) : before;
}

function withoutStats(mon: ParsedPokemon, ignored: { ivs: boolean; evs: boolean }) {
  return { ivs: ignored.ivs ? NO_STATS : mon.ivs, evs: ignored.evs ? NO_STATS : mon.evs };
}

@Component({
  selector: 'app-save-editor-page',
  imports: [
    NgTemplateOutlet,
    PlayerOptions,
    RunOptionsBar,
    FitOneLine,
    BuildOptions,
    BallPicker,
    MassActionMenu,
    PokemonSprite,
    TypeIcon,
    TypeSymbols,
    NumberStepper,
    NaturePicker,
    MoveLearner,
    MoveDamagePanel,
    MoveReminder,
    MoveRow,
    ShinyToggle,
    ColorToggle,
    FormToggle,
    ShinyTierToggle,
    MoveFilters,
    ChangesTable,
    AbilityPicker,
    AbilityPanel,
    ItemPicker,
    MonCoverage,
    RouterLink,
    SpeciesAdder,
    GameWarning,
    StatChange,
  ],
  templateUrl: './save-editor.html',
  styleUrl: './save-editor.scss',
})
export class SaveEditorPage {
  private readonly db = inject(PokemonDb);
  protected readonly typeColor = typeColor;
  protected readonly session = inject(SaveEditorSession);
  protected readonly shown = inject(ShownGame);
  private readonly pcFilters = inject(PcFiltersState);
  private readonly ballMatcher = inject(BallMatcher);

  /** Forms, innates and free ability changes exist in this game only */
  protected readonly isEliteRedux = computed(() => this.db.game() === 'elite-redux');

  /** The trainer ID is also the seed of the in-game randomizer */
  protected readonly idIsSeed = computed(
    () =>
      ![
        'elite-redux',
        'renegade-platinum',
        'run-and-bun',
        'emerald-kaizo',
        'emerald-seaglass',
        'soul-gold',
      ].includes(this.db.game()),
  );

  protected readonly unrestricted = inject(UnrestrictedState).on;
  /** The save holds the ability itself, not only which one of its species */
  private readonly holdsAnyAbility = computed(() => this.db.game() === 'renegade-platinum');
  protected readonly unrestrictedHint = computed(
    () =>
      'Add any Pokémon, and give any move, even those it never learns. ' +
      (this.isEliteRedux()
        ? this.session.save()?.randomizer?.innates
          ? 'Any ability and innates too, as long as the game has them together.'
          : 'Any ability too. Turn on Random innates to pick the innates as well.'
        : this.holdsAnyAbility()
          ? 'Any ability too, until it evolves.'
          : 'Abilities stay those of its species: the save only holds which one it has.'),
  );

  protected toggleUnrestricted(): void {
    this.unrestricted.update((on) => !on);
    this.message.set({
      kind: 'ok',
      text: this.unrestricted()
        ? `Unrestricted mode on. ${this.unrestrictedHint()}`
        : 'Unrestricted mode off. The moves and abilities already given stay.',
    });
  }

  protected readonly search = signal('');

  private readonly levelCapState = inject(LevelCapState);
  protected readonly levelCap = this.levelCapState.cap;

  protected readonly averageDefense = computed(() => {
    this.db.game(); // Each game has its own Pokémon
    return averageDefense(this.levelCap(), this.db);
  });

  protected readonly offCap = computed(
    () =>
      this.entries().filter((e) => {
        const action = this.session.levelCapAction(e.parsed, this.levelCap());
        return action === 'raise' || action === 'lower';
      }).length,
  );

  /** Where the cap comes from */
  protected readonly levelCapNote = computed(() => {
    const detected = this.levelCapState.detected();
    if (detected === null) return '';
    return this.levelCap() === detected
      ? 'Read from the save: your progress and the options of the run'
      : `Set by you; the save says ${detected}`;
  });

  protected setLevelCap(value: number): void {
    this.levelCapState.set(value);
  }

  protected applyLevelCap(): void {
    try {
      const cap = this.levelCap();
      const { raised, lowered, skipped } = this.session.applyLevelCap(cap);
      const parts = [
        raised ? `${raised} raised to level ${cap}` : '',
        lowered ? `${lowered} brought back to level ${cap}` : '',
        skipped ? `${skipped} skipped (unknown experience curve)` : '',
      ].filter(Boolean);
      this.message.set({
        kind: 'ok',
        text: parts.length ? `${parts.join(', ')}.` : 'Every Pokémon is already at the cap.',
      });
    } catch (error) {
      this.message.set({ kind: 'error', text: (error as Error).message });
    }
  }

  protected readonly massActions = computed<MassAction[]>(() => {
    const bag = this.session.holdableItems();
    const owned = new Set([...(bag?.items ?? []), ...(bag?.berries ?? [])]);
    const byName = new Map([...this.db.items.values()].map((i) => [i.name, i.id]));
    const items = MASS_ITEMS.flatMap((name) => {
      const id = byName.get(name);
      if (id === undefined) return [];
      return {
        id: `item:${id}`,
        label: `Give ${withArticle(name)}`,
        itemId: id,
        blocked: owned.has(id) ? undefined : 'Not in the bag',
      };
    });
    const sootheBell = [...this.db.items.values()].find((i) => i.name === 'Soothe Bell')?.id;
    return [
      ...items,
      { id: 'friendship:max', label: 'Max friendship', itemId: sootheBell },
      {
        id: 'ball:colors',
        label: 'Match balls to colors',
        itemId: [...this.db.items.values()].find((i) => i.name === 'Premier Ball')?.id,
        blocked: this.matchingBalls() ? 'Working…' : undefined,
      },
      { id: 'rename:location', label: 'Name after met location' },
    ];
  });

  protected runMassAction(action: string): void {
    const [kind, id] = action.split(':');
    if (kind === 'rename') {
      this.renameAfterMetLocation();
      return;
    }
    if (kind === 'friendship') {
      this.maxFriendship();
      return;
    }
    if (kind === 'ball') {
      void this.matchBallsToColors();
      return;
    }
    if (kind !== 'item') return;
    try {
      const name = withArticle(this.db.items.get(Number(id))?.name ?? 'item');
      const changed = this.session.giveItemToAll(Number(id));
      this.message.set({
        kind: 'ok',
        text: changed
          ? `${changed} Pokémon now hold ${name}.`
          : `Every Pokémon already holds ${name}.`,
      });
    } catch (error) {
      this.message.set({ kind: 'error', text: (error as Error).message });
    }
  }

  /** The player's own trainer ID and secret ID, from the save */
  protected readonly myTrainerId = computed(() => {
    const save = this.session.save();
    return save ? { trainerId: save.trainerId, secretId: save.secretId } : null;
  });

  /** ID the toolbar gives to every Pokémon: the player's own by default */
  /** The player's own ID, shown in the toolbar */
  protected readonly otForAll = computed(() => this.myTrainerId()?.trainerId ?? 0);

  /** Typed in the toolbar: the player's ID changes, their secret ID is kept */
  protected setOtForAll(input: HTMLInputElement): void {
    const text = input.value.trim();
    const id = Number(text);
    const mine = this.myTrainerId();
    if (!/^\d{1,5}$/.test(text) || id > 0xffff || !mine) {
      input.value = this.trainerIdLabel(this.otForAll());
      this.message.set({ kind: 'error', text: 'A trainer ID is a number from 0 to 65535.' });
      return;
    }
    this.changePlayerId(id, mine.secretId);
    input.value = this.trainerIdLabel(this.otForAll());
  }

  /** A new random trainer ID and secret ID for the player: a new randomizer seed */
  protected randomOtForAll(): void {
    const [id, secret] = crypto.getRandomValues(new Uint16Array(2));
    this.changePlayerId(id, secret);
  }

  private changePlayerId(id: number, secretId: number): void {
    try {
      const changed = this.session.setPlayerTrainerId(id, secretId);
      const options = this.session.save()?.randomizer;
      const seed =
        this.idIsSeed() && (options?.abilities || options?.learnsets)
          ? ' Random abilities and learnsets follow the new seed.'
          : '';
      this.message.set({
        kind: 'ok',
        text:
          `Your trainer ID is now ${this.trainerIdLabel(id)}` +
          (changed ? `, and ${changed} of your Pokémon with it.` : '.') +
          seed,
      });
    } catch (error) {
      this.message.set({ kind: 'error', text: (error as Error).message });
    }
  }

  protected trainerIdLabel(id: number): string {
    return String(id).padStart(5, '0');
  }

  protected setPlayer({ name, look }: PlayerChange): void {
    try {
      this.session.setPlayer(name, look);
      this.message.set({
        kind: 'ok',
        text: `You now play as ${name}${look ? `, with the sprite ${look.name}` : ''}. Your Pokémon follow.`,
      });
    } catch (error) {
      this.message.set({ kind: 'error', text: (error as Error).message });
    }
  }

  protected setRun(change: Partial<RunOptions>): void {
    // Its key can change with the innates
    const place = this.selected()?.parsed;
    try {
      this.session.setRun(change);
      const save = this.session.save();
      const same = [...(save?.team ?? []), ...(save?.pc ?? [])].find(
        (p) => p.location === place?.location && p.box === place.box && p.slot === place.slot,
      );
      if (same) this.selectedKey.set(pokemonKey(same));
      if (change.innates !== undefined) {
        const text = change.innates
          ? 'Innates are random: you can now pick those of each Pokémon.'
          : 'Every Pokémon has the innates of its species again.';
        this.message.set({ kind: 'ok', text });
        return;
      }
      const text =
        change.gender !== undefined
          ? `You now play as a ${change.gender.toLowerCase()}. Your house and your rival follow.`
          : change.season !== undefined
            ? `Season: ${change.season === 'Automatic' ? 'automatic, by date' : change.season.toLowerCase()}.`
            : change.evs
              ? 'EVs are on: they count in the stats of every Pokémon.'
              : 'EVs are off: they are kept, but no longer count in the stats.';
      this.message.set({ kind: 'ok', text });
    } catch (error) {
      this.message.set({ kind: 'error', text: (error as Error).message });
    }
  }

  protected readonly teamFull = computed(
    () => this.session.editable().team.length >= MAX_TEAM_SIZE,
  );

  protected addPokemon(speciesId: number): void {
    try {
      const { mon, inTeam } = this.session.add(speciesId, this.levelCap());
      this.search.set('');
      this.selectedKey.set(pokemonKey(mon));
      this.message.set({
        kind: 'ok',
        text: `${mon.nickname} ${inTeam ? 'joined your team' : 'went to the PC: your team is full'}.`,
      });
    } catch (error) {
      this.message.set({ kind: 'error', text: (error as Error).message });
    }
  }

  private applyEdit(entry: Entry, edit: PokemonEdit): boolean {
    try {
      this.session.apply(entry.parsed, edit);
      const after = this.session.changes().at(-1)?.key;
      if (after) this.selectedKey.set(after);
      return true;
    } catch (error) {
      this.message.set({ kind: 'error', text: (error as Error).message });
      return false;
    }
  }

  /** Applied on blur / Enter, not on every key */
  protected rename(input: HTMLInputElement): void {
    const entry = this.selected();
    if (!entry) return;
    const name = input.value.trim();
    if (!name || name === entry.parsed.nickname) {
      input.value = entry.parsed.nickname;
      return;
    }
    try {
      this.session.apply(entry.parsed, { nickname: name });
      const after = this.session.changes().at(-1)?.key;
      if (after) this.selectedKey.set(after);
    } catch (error) {
      input.value = entry.parsed.nickname;
      this.message.set({ kind: 'error', text: (error as Error).message });
    }
  }

  protected readonly matchingBalls = signal(false);

  /** Reads every sprite first (async), then writes all the balls at once */
  private async matchBallsToColors(): Promise<void> {
    const { team, pc } = this.session.editable();
    this.matchingBalls.set(true);
    try {
      const balls = await this.ballMatcher.match([...team, ...pc], pokemonKey);
      const changed = this.session.setBallToAll((mon) => balls.get(pokemonKey(mon)) ?? null);
      this.message.set({
        kind: 'ok',
        text: changed
          ? `${changed} Pokémon got the ball matching their colors.`
          : 'Every Pokémon already has the ball matching its colors.',
      });
    } catch (error) {
      this.message.set({ kind: 'error', text: (error as Error).message });
    } finally {
      this.matchingBalls.set(false);
    }
  }

  private maxFriendship(): void {
    try {
      const changed = this.session.maxFriendshipToAll();
      this.message.set({
        kind: 'ok',
        text: changed
          ? `${changed} Pokémon now have the highest friendship.`
          : 'Every Pokémon already has the highest friendship.',
      });
    } catch (error) {
      this.message.set({ kind: 'error', text: (error as Error).message });
    }
  }

  private renameAfterMetLocation(): void {
    try {
      const renamed = this.session.setNicknameToAll((mon) =>
        this.db.locationNickname(mon.metLocation),
      );
      this.message.set({
        kind: 'ok',
        text: renamed
          ? `${renamed} Pokémon named after where they were caught.`
          : 'Every Pokémon already has the name of where it was caught.',
      });
    } catch (error) {
      this.message.set({ kind: 'error', text: (error as Error).message });
    }
  }

  /** At first, the one just added from the Dex */
  protected readonly selectedKey = signal<string | null>(this.session.lastAdded());
  protected readonly message = signal<{ kind: 'ok' | 'error'; text: string } | null>(null);

  /** Only the first time */
  private readonly forgetAdded = effect(() => this.session.lastAdded.set(null));

  private readonly hideMessage = effect((onCleanup) => {
    const message = this.message();
    if (!message) return;
    const timer = setTimeout(() => this.message.set(null), message.kind === 'error' ? 7000 : 4000);
    onCleanup(() => clearTimeout(timer));
  });

  protected readonly entries = computed<Entry[]>(() => {
    const { team, pc: pcMons } = this.session.editable();
    // Where it is in the save now
    const savedAt = (p: ParsedPokemon) =>
      p.location === 'party' ? `Team, slot ${p.slot}` : `Box ${p.box}, slot ${p.slot}`;
    const toEntry = (parsed: ParsedPokemon, place: string, position: string): Entry => ({
      key: pokemonKey(parsed),
      parsed,
      mon: Pokemon.fromParsed(parsed, this.db),
      place,
      position,
    });
    const teamEntries = team.map((p, i) =>
      toEntry(
        p,
        'Team',
        p.location === 'party' && p.slot === i + 1
          ? savedAt(p)
          : `Team, slot ${i + 1} (now ${savedAt(p)})`,
      ),
    );
    // Same split as Team Building: the PC, then the Pokémon set aside in the reserve
    const reserveOrder = this.pcFilters.reserve();
    const reserved = new Set(reserveOrder);
    const where = (p: ParsedPokemon, place: string) =>
      p.location === 'party' ? `${place} (now ${savedAt(p)})` : savedAt(p);
    const pc = pcMons
      .filter((p) => !reserved.has(pokemonKey(p)))
      .map((p) => toEntry(p, 'PC · by base stats', where(p, 'PC')))
      .sort((a, b) => b.mon.baseStatTotal - a.mon.baseStatTotal);
    const byKey = new Map(pcMons.map((p) => [pokemonKey(p), p]));
    const reserve = reserveOrder
      .map((key) => byKey.get(key))
      .filter((p): p is ParsedPokemon => !!p)
      .map((p) => toEntry(p, 'Reserve', where(p, 'Reserve')));
    return [...teamEntries, ...pc, ...reserve];
  });

  protected readonly visible = computed(() => {
    const query = this.search().trim().toLowerCase();
    if (!query) return this.entries();
    return this.entries().filter(
      (e) =>
        e.mon.nickname.toLowerCase().includes(query) ||
        e.mon.speciesName.toLowerCase().includes(query),
    );
  });

  protected readonly editedKeys = computed(() => new Set(this.session.changes().map((c) => c.key)));

  protected readonly selected = computed(
    () => this.entries().find((e) => e.key === this.selectedKey()) ?? null,
  );

  protected readonly level = linkedSignal(() => this.selected()?.mon.level ?? 1);
  protected readonly typeNames = (types: readonly PokemonType[]) => types.map((t) => t.name);
  protected readonly nature = linkedSignal(() => this.selected()?.mon.nature?.id ?? 0);
  protected readonly shiny = linkedSignal(() => this.selected()?.mon.isShiny ?? false);

  /** Elite Redux: 0 not shiny, 1 shiny, 2 rare, 3 legendary */
  protected readonly shinyTier = linkedSignal(() => this.selected()?.mon.shinyTier ?? 0);

  /** Shinies to pick from; null: the plain on / off button is enough */
  protected readonly shinyChoices = computed<number[] | null>(() => {
    const entry = this.selected();
    if (!entry || !this.isEliteRedux()) return null;
    const own = this.db.shinyTiers.get(this.evolveTo() ?? entry.parsed.speciesId);
    if (!own?.length) return null;
    return SHINY_TIERS.flatMap((t, i) => (!t.sprites || own.includes(t.sprites) ? [i] : []));
  });

  private readonly colorsLocked = computed(() => {
    const parsed = this.selected()?.parsed;
    return !!parsed?.unknown || isEliteReduxRandom(parsed, this.unrestricted());
  });

  protected readonly colors = computed<ColorOption[]>(() => {
    const parsed = this.selected()?.parsed;
    if (!parsed || !this.isEliteRedux() || parsed.isAlpha || this.colorsLocked()) return [];
    return COLOR_TARGETS.map(({ name, target }) => {
      const personality = personalityForColor(parsed.personality, target);
      return {
        name,
        personality,
        tint: tintOf(personality, true, false)!,
        current: personality === parsed.personality,
      };
    });
  });

  protected readonly colorNote = computed(() => {
    if (this.selected()?.parsed.isAlpha) return 'Alpha Pokémon are always red.';
    if (this.colorsLocked()) {
      return 'Locked: it would change the random abilities, innates, types or moves of this Pokémon.';
    }
    return this.session.save()?.individualColors
      ? null
      : 'Individual Colors is off in this save: turn it on in the options of the game to see them.';
  });

  protected pickColor({ name, personality }: ColorOption): void {
    const entry = this.selected();
    if (entry) this.applyEdit(entry, { color: { name, personality } });
  }

  /** Held item (0: none) */
  protected readonly heldItem = linkedSignal(() => this.selected()?.parsed.heldItem ?? 0);

  /** null: a save read before balls were (the ball is not known) */
  protected readonly ball = linkedSignal(() => this.selected()?.parsed.ball ?? null);

  protected readonly currentAbility = computed<AbilityChoice>(() => {
    const parsed = this.selected()?.parsed;
    if (!parsed) return 0;
    const ids = this.db.species.get(parsed.speciesId)?.abilityIds ?? [];
    if (parsed.hiddenAbility && ids[0]) return 2;
    return parsed.abilitySlot === 1 && ids[2] ? 1 : 0;
  });
  protected readonly ability = linkedSignal<AbilityChoice>(() => this.currentAbility());
  /** The ability its species has in this slot */
  private slotAbility(speciesId: number, choice: AbilityChoice): number | undefined {
    const ids = this.db.species.get(speciesId)?.abilityIds;
    return ids?.[choice === 2 ? 0 : 1 + choice] || undefined;
  }

  /** Renegade Platinum: the ability itself. Elite Redux, unrestricted: one that is not in its slot */
  private readonly storedAbility = computed(() => {
    const entry = this.selected();
    if (!entry || !this.isEliteRedux()) return entry?.parsed.abilityId;
    const id = entry.mon.ability?.id;
    const own = this.slotAbility(entry.parsed.speciesId, this.currentAbility());
    return this.unrestricted() && id !== own ? id : undefined;
  });
  private readonly abilityId = linkedSignal(() => this.storedAbility());

  /** Elite Redux: every ability the game can give, by name */
  protected readonly anyAbilities = computed<readonly Ability[]>(() => {
    this.db.edition();
    if (!this.isEliteRedux()) return [];
    const ids = [...this.db.abilities.keys()];
    return givableAbilities(ids, Math.max(...ids))
      .map((id) => this.db.abilities.get(id)!)
      .sort((a, b) => a.name.localeCompare(b.name));
  });
  /** The slot that has this ability, the one of the form first */
  private ownChoice(id: number | undefined): AbilityChoice | undefined {
    const speciesId = this.evolveTo() ?? this.selected()?.parsed.speciesId;
    if (speciesId === undefined || !id) return undefined;
    return ([this.ability(), 0, 1, 2] as const).find(
      (choice) => this.slotAbility(speciesId, choice) === id,
    );
  }

  /** The one shown as chosen. In a random run, one of its own can come from another slot */
  protected readonly shownAbility = computed<number>(() => {
    const id = this.isEliteRedux() ? this.abilityId() : undefined;
    return id === undefined ? this.ability() : (this.ownChoice(id) ?? OTHER_ABILITY);
  });

  /** The last one out of its own, chosen or not */
  protected readonly otherAbility = computed(() => {
    const entry = this.selected();
    if (!entry || !this.isEliteRedux() || !this.unrestricted()) return null;
    const chosen = this.shownAbility() === OTHER_ABILITY;
    const id = chosen ? this.abilityId() : this.session.otherAbilityOf(entry.parsed);
    if (!id || (!chosen && this.ownChoice(id) !== undefined)) return null;
    return this.db.abilities.get(id) ?? null;
  });

  protected chooseAnyAbility(ability: Ability): void {
    if (!this.selected() || !this.unrestricted()) return;
    const own = this.ownChoice(ability.id);
    if (own !== undefined) this.chooseAbility(own);
    else this.abilityId.set(ability.id);
  }

  protected readonly choosableInnates = computed(() => {
    const parsed = this.selected()?.parsed;
    if (!parsed || !this.unrestricted()) return [];
    return this.session.choosableInnates(this.mega()?.speciesId ?? parsed.speciesId);
  });

  protected readonly locks = computed<ReadonlySet<Target>>(() => {
    const parsed = this.selected()?.parsed;
    return parsed ? this.session.locksOf(parsed) : new Set();
  });

  protected toggleLock(target: Target): void {
    const entry = this.selected();
    if (entry) this.session.toggleLock(entry.parsed, target);
  }

  protected readonly compatible = (target: Target) => {
    const parsed = this.selected()?.parsed;
    return parsed && this.choosableInnates().length
      ? this.session.compatible(parsed, target)
      : null;
  };

  protected readonly combos = (ids: readonly number[]): readonly ComboChoice[] => {
    const parsed = this.selected()?.parsed;
    return parsed && ids.length > 1 ? this.session.combos(parsed, ids) : [];
  };

  protected chooseCombo(combo: ComboChoice): void {
    const entry = this.selected();
    if (!entry || !this.choosableInnates().length) return;
    if (!this.applyEdit(entry, { combo })) return;
    const names = combo.parts.filter((part) => part.wanted).map((part) => part.name);
    const { randomTypes, randomMoves } = entry.parsed;
    const drawn = [...(randomTypes ? ['types'] : []), ...(randomMoves ? ['moves to learn'] : [])];
    const text = [
      `It now has ${names.slice(0, -1).join(', ')} and ${names.at(-1)}.`,
      ...(drawn.length ? [`Drawn again: its ${drawn.join(', ')}.`] : []),
    ].join(' ');
    this.message.set({ kind: 'ok', text });
  }

  protected chooseInnate({ slot, ability }: { slot: number; ability: Ability }): void {
    const entry = this.selected();
    if (!entry || !this.choosableInnates().includes(slot)) return;
    const locks = this.locks();
    if (!this.applyEdit(entry, { innate: { slot, id: ability.id } })) return;
    this.tellDrawn(entry, `${ability.name} is now its innate ${slot + 1}.`, slot, locks);
  }

  /** Run with random innates: what changed along with the ability or the innate */
  private tellDrawn(before: Entry, done: string, picked: Target, locks: ReadonlySet<Target>): void {
    const after = this.selected();
    if (!after || after.key === before.key) return;
    const { randomTypes, randomMoves } = before.parsed;
    const changes = [
      { target: 'ability' as Target, old: before.mon.ability, now: after.mon.ability },
      ...this.innatesOf(before).map(({ slot, ability }) => ({
        target: slot as Target,
        old: ability,
        now: this.innatesOf(after).find((i) => i.slot === slot)?.ability,
      })),
    ].filter(({ target, old, now }) => target !== picked && old && old.id !== now?.id);
    const lost = changes.filter(({ target }) => locks.has(target)).map(({ old }) => old!.name);
    const drawn = [
      ...changes.map(({ target }) => (target === 'ability' ? 'ability' : `innate ${+target + 1}`)),
      ...(randomTypes ? ['types'] : []),
      ...(randomMoves ? ['moves to learn'] : []),
    ];
    const text = [
      done,
      ...(lost.length ? [`No match that keeps ${lost.join(' and ')}.`] : []),
      ...(drawn.length ? [`Drawn again: its ${drawn.join(', ')}.`] : []),
    ].join(' ');
    this.message.set({ kind: 'ok', text });
  }

  /** What the list of abilities shows as chosen */
  protected readonly pickedAbility = computed(() =>
    this.holdsAnyAbility() ? (this.abilityId() ?? 0) : this.ability(),
  );

  protected readonly abilityOptions = computed(() => {
    const entry = this.selected();
    if (!entry) return [];
    const speciesId = this.evolveTo() ?? entry.parsed.speciesId;
    const unrestricted = this.unrestricted();
    if (this.holdsAnyAbility() && this.abilityId() !== undefined) {
      const own = (this.db.species.get(speciesId)?.abilityIds ?? []).filter((id) => id);
      const mine = new Set([...own, this.abilityId()!]);
      return [...this.db.abilities.values()]
        .filter((ability) => unrestricted || mine.has(ability.id))
        .sort(
          (a, b) => Number(mine.has(b.id)) - Number(mine.has(a.id)) || a.name.localeCompare(b.name),
        )
        .map((ability) => {
          const allowed = unrestricted || ability.id === this.abilityId();
          return {
            choice: ability.id,
            name: ability.label,
            description: ability.description,
            allowed,
            missing: allowed ? [] : ['an item this game does not have'],
          };
        });
    }
    const ids = randomizedAbilityIds(
      this.db.species.get(speciesId)?.abilityIds ?? [],
      speciesId,
      entry.parsed.randomAbilities,
    );
    const current = this.currentAbility();
    const owned = this.session.abilityItems();
    return ([1, 2, 0] as const)
      .filter((i) => ids[i])
      .map((i) => {
        const ability = this.db.abilityOf(speciesId, ids[i]);
        const choice = (i === 0 ? 2 : i - 1) as AbilityChoice;
        const items = ABILITY_ITEMS[this.db.game()];
        const needed: string[] = [];
        if ((choice === 2) !== (current === 2)) {
          needed.push(items.patch ?? 'an item this game does not have');
        }
        if (choice !== 2 && choice !== entry.parsed.abilitySlot) {
          needed.push(items.pill ?? 'an item this game does not have');
        }
        const missing = needed.filter((item) =>
          item === items.pill ? !owned?.pill : !owned?.patch,
        );
        return {
          choice,
          name: (ability?.label ?? `#${ids[i]}`) + (i === 0 ? ' (hidden)' : ''),
          description: ability?.description ?? '',
          allowed: unrestricted || choice === current || missing.length === 0,
          missing,
        };
      });
  });

  /** Elite Redux: the Mega (or Primal) the Pokémon becomes in battle with the item of the form */
  protected readonly mega = computed(() => {
    const parsed = this.selected()?.parsed;
    if (!parsed || !this.isEliteRedux()) return null;
    const base = this.evolveTo() ?? parsed.speciesId;
    const speciesId = this.db.megas.get(base)?.get(this.heldItem());
    const name = speciesId && this.db.species.get(speciesId)?.name;
    if (!speciesId || !name) return null;
    return { speciesId, name, form: formName(name, this.db.species.get(base)?.name ?? '') };
  });

  /** Elite Redux: the three abilities, free to change. A Mega has its own, in the same slots */
  protected readonly abilityChoices = computed<AbilityChoiceOption[]>(() => {
    const entry = this.selected();
    if (!entry) return [];
    const speciesId = this.mega()?.speciesId ?? this.evolveTo() ?? entry.parsed.speciesId;
    const ids = randomizedAbilityIds(
      this.db.species.get(speciesId)?.abilityIds ?? [],
      speciesId,
      this.unrestricted() ? undefined : entry.parsed.randomAbilities,
    );
    const hidden = !!entry.parsed.unknown?.abilities;
    const shown = this.shownAbility();
    const current = shown === OTHER_ABILITY ? this.ability() : shown;
    const order = [ids[1], ids[2], ids[0]];
    return order.flatMap((id, choice) => {
      // Some species have the same ability twice: shown once, the current choice first
      const repeated = order.some(
        (o, i) => o === id && (i === current || i < choice) && i !== choice,
      );
      if (!id || (!hidden && choice !== current && repeated)) return [];
      const ability = this.db.abilities.get(id);
      return hidden
        ? { choice, name: `Ability ${choice + 1}`, description: 'Randomized: see it in the game' }
        : {
            choice,
            name: ability?.name ?? `#${id}`,
            description: ability?.description ?? '',
            parts: ability?.parts,
            archetype: ability?.archetype,
          };
    });
  });

  /** Elite Redux: the Pokémon with the level and species of the form */
  protected readonly previewMon = computed(() => (this.isEliteRedux() ? this.moveUser() : null));

  private innatesOf({ parsed }: Entry) {
    const speciesId = this.db.megas.get(parsed.speciesId)?.get(parsed.heldItem);
    return Pokemon.fromParsed({ ...parsed, speciesId: speciesId ?? parsed.speciesId }, this.db)
      .innates;
  }

  /** Elite Redux: the innates, those of the Mega with its stone */
  protected readonly innates = computed(() => {
    const parsed = this.selected()?.parsed;
    const mega = this.mega();
    if (!parsed || !mega) return this.previewMon()?.innates ?? [];
    return Pokemon.fromParsed(
      { ...parsed, speciesId: mega.speciesId, level: this.level() },
      this.db,
    ).innates;
  });

  /**
   * Elite Redux: which IVs and EVs count depends on the difficulty and the options of the run. The
   * set that gives the stats of the party is the right one.
   */
  private readonly ignoredStats = computed(() => {
    const save = this.session.save();
    if (!save || !this.isEliteRedux()) return { ivs: false, evs: false };
    const party = save.team.filter((p) => p.stats);
    const matches = (ignored: { ivs: boolean; evs: boolean }) =>
      party.filter((p) => {
        const stats = Pokemon.fromParsed({ ...p, ...withoutStats(p, ignored) }, this.db).stats;
        return stats && BATTLE_STATS.every((stat) => stats[stat] === p.stats![stat]);
      }).length;
    const evs = !!save.evsDisabled;
    const options = [
      { ivs: false, evs },
      { ivs: false, evs: !evs },
      { ivs: true, evs },
      { ivs: true, evs: !evs },
    ];
    return options.reduce((best, option) => (matches(option) > matches(best) ? option : best));
  });

  private countedStats(parsed: ParsedPokemon) {
    return this.isEliteRedux() ? withoutStats(parsed, this.ignoredStats()) : {};
  }

  /** The Pokémon as the form makes it: its type, weight and abilities change some moves */
  protected readonly moveUser = computed(() => {
    const parsed = this.selected()?.parsed;
    if (!parsed) return null;
    const speciesId = this.evolveTo() ?? parsed.speciesId;
    const ability = this.ability();
    return Pokemon.fromParsed(
      {
        ...parsed,
        speciesId,
        level: this.level(),
        heldItem: this.heldItem(),
        nature: this.nature(),
        abilityId:
          this.abilityId() ??
          (this.isEliteRedux() && this.unrestricted()
            ? this.slotAbility(speciesId, ability)
            : undefined),
        ...this.countedStats(parsed),
        // Same numbering as currentAbility
        ...(ability === this.currentAbility()
          ? {}
          : {
              abilitySlot: ability === 2 ? parsed.abilitySlot : ability,
              hiddenAbility: ability === 2,
            }),
      },
      this.db,
    );
  });

  private readonly hasOwnAbility = computed(() => {
    const entry = this.selected();
    return (
      !!entry &&
      entry.mon.ability?.id === this.slotAbility(entry.parsed.speciesId, this.currentAbility())
    );
  });

  /** First in the list of items */
  protected readonly bestItems = computed(() => {
    const mon = this.moveUser();
    const bag = this.session.holdableItems();
    const owned = new Set([...(bag?.items ?? []), ...(bag?.berries ?? [])]);
    const parsed = this.selected()?.parsed;
    const random = !!parsed?.unknown || isEliteReduxRandom(parsed, this.hasOwnAbility());
    return mon ? bestItems(mon, this.db, random, owned) : [];
  });

  protected readonly forms = computed<FormOption[]>(() => {
    const id = this.selected()?.parsed.speciesId;
    if (id === undefined || !this.isEliteRedux()) return [];
    return (this.db.forms.get(id) ?? []).map((speciesId) => ({
      speciesId,
      name: this.db.species.get(speciesId)?.name ?? `#${speciesId}`,
    }));
  });

  protected readonly abilityLock = computed(() => {
    const missing = new Set(
      this.abilityOptions()
        .filter((o) => !o.allowed)
        .flatMap((o) => o.missing),
    );
    if (!missing.size) return null;
    const items = ABILITY_ITEMS[this.db.game()];
    if (!items.pill && !items.patch) return 'No item of this game changes abilities.';
    return this.session.abilityItems()
      ? `Needs ${[...missing].join(' / ')} in the bag.`
      : 'The bag could not be read: abilities stay as they are.';
  });

  protected chooseAbility(value: number): void {
    if (this.isEliteRedux()) {
      this.ability.set(value as AbilityChoice);
      this.abilityId.set(undefined);
      return;
    }
    const option = this.abilityOptions().find((o) => o.choice === value);
    if (!option?.allowed) return;
    if (this.holdsAnyAbility()) this.abilityId.set(value);
    else this.ability.set(value as AbilityChoice);
  }

  protected readonly abilityDescription = computed(
    () => this.abilityOptions().find((o) => o.choice === this.pickedAbility())?.description ?? '',
  );

  /** Species to evolve into (null: no evolution) */
  protected readonly evolveTo = linkedSignal<number | null>(() => {
    this.selected();
    return null;
  });

  protected readonly previewSpecies = computed(() => {
    const id = this.evolveTo();
    const species = id === null ? undefined : this.db.species.get(id);
    const parsed = this.selected()?.parsed;
    if (!species || !parsed) return null;
    return { id: id!, name: species.name, types: Pokemon.typesOf(parsed, id!, this.db) };
  });

  private readonly statChanges = inject(StatChanges);
  protected readonly baseStats = computed(() => {
    const entry = this.selected();
    if (!entry) return null;
    const id = this.evolveTo() ?? entry.parsed.speciesId;
    const stats = this.db.species.get(id)?.baseStats;
    if (!stats) return null;
    const changes = this.statChanges.bySpecies().get(id);
    const rows = STAT_LABELS.map(([key, label]) => ({
      key,
      label,
      value: stats[key],
      change: changes?.[key] ?? 0,
      percent: Math.min(100, (stats[key] / 180) * 100),
      hue: Math.round(Math.min(1, Math.max(0, (stats[key] - 60) / 70)) * 180),
    }));
    return {
      rows,
      total: rows.reduce((sum, r) => sum + r.value, 0),
      change: rows.reduce((sum, r) => sum + r.change, 0),
      changed: rows.some((r) => r.change),
    };
  });

  // ---------- EVs and IVs ----------
  /** What the run uses (null: neither, the columns are not shown) */
  protected readonly training = this.session.training;
  protected readonly maxTotalEvs = MAX_TOTAL_EVS;

  /** EVs, IVs and final stats of the selected Pokémon */
  protected readonly spread = computed(() => {
    const parsed = this.selected()?.parsed;
    if (!parsed || !this.training()) return null;
    const { evs } = parsed;
    const ivs = this.ignoredStats().ivs ? NO_STATS : parsed.ivs;
    return { evs, ivs, total: evTotal(evs), stats: this.moveUser()?.stats ?? null };
  });

  protected maxEvOf(stat: StatKey): number {
    const evs = this.selected()?.parsed.evs;
    return evs ? maxEv(evs, stat) : 0;
  }

  /** A typed value out of range becomes the nearest one allowed */
  protected setEv(stat: StatKey, input: HTMLInputElement): void {
    const entry = this.selected();
    if (!entry) return;
    const value = clamp(input.value, this.maxEvOf(stat), entry.parsed.evs[stat]);
    input.value = String(value);
    if (value !== entry.parsed.evs[stat]) {
      this.applyEdit(entry, { evs: { ...entry.parsed.evs, [stat]: value } });
    }
  }

  /** 252, or what the other stats leave */
  protected fillEv(stat: StatKey): void {
    const entry = this.selected();
    if (entry) this.applyEdit(entry, { evs: { ...entry.parsed.evs, [stat]: this.maxEvOf(stat) } });
  }

  protected setIv(stat: StatKey, input: HTMLInputElement | HTMLSelectElement): void {
    const entry = this.selected();
    if (!entry) return;
    const value = clamp(input.value, MAX_IV, entry.parsed.ivs[stat]);
    input.value = String(value);
    if (value !== entry.parsed.ivs[stat]) {
      this.applyEdit(entry, { ivs: { ...entry.parsed.ivs, [stat]: value } });
    }
  }

  protected maxIvs(): void {
    const entry = this.selected();
    if (entry) this.applyEdit(entry, { ivs: { ...MAX_IVS } });
  }

  protected clearEvs(): void {
    const entry = this.selected();
    if (entry) this.applyEdit(entry, { evs: { ...NO_STATS } });
  }

  protected readonly sidePanel = inject(SidePanelState);

  private readonly smogonPage = computed(() => {
    const link = this.smogonLink();
    return link ? { url: link.url, title: `Smogon · ${link.name}` } : null;
  });

  private readonly followSelection = effect(() => {
    const page = this.smogonPage();
    const shown = untracked(() => this.sidePanel.page());
    if (page && shown?.url.startsWith(SMOGON_DEX) && shown.url !== page.url) {
      untracked(() => this.sidePanel.open(page));
    }
  });

  protected readonly smogonOpen = computed(
    () => !!this.smogonPage() && this.sidePanel.page()?.url === this.smogonPage()!.url,
  );

  protected toggleSmogon(event: MouseEvent): void {
    const page = this.smogonPage();
    if (page) this.sidePanel.handleClick(event, page);
  }

  protected readonly smogonLink = computed(() => {
    const entry = this.selected();
    if (!entry) return null;
    const id = this.evolveTo() ?? entry.parsed.speciesId;
    const species = this.db.species.get(id);
    return species?.smogonPath
      ? { name: species.name, url: `${SMOGON_DEX}${species.smogonPath}` }
      : null;
  });

  /** Direct evolutions of the selected Pokémon */
  protected readonly evolutions = computed<Evolution[]>(() => {
    const entry = this.selected();
    return entry ? evolutionsOf(entry.parsed.speciesId, this.db) : [];
  });

  protected isBlockedByCap(evolution: Evolution): boolean {
    return evolution.level !== null && evolution.level > this.levelCap();
  }

  protected isAllowed(evolution: Evolution, mon?: Entry): boolean {
    return (
      evolution.kind !== 'other' &&
      !this.missingItems(evolution).length &&
      !this.missingMoves(evolution, mon).length &&
      !this.isBlockedByCap(evolution)
    );
  }

  private missingMoves(evolution: Evolution, mon?: Entry): string[] {
    const entry = mon ?? this.selected();
    if (!entry || !evolution.moves.length) return [];
    const level = Math.max(mon ? (entry.mon.level ?? 1) : this.level(), evolution.level ?? 0);
    const known = mon ? entry.parsed.moves : [...this.moveSlots(), ...entry.parsed.moves];
    const learnable = new Set<number>(known);
    for (const species of [entry.parsed.speciesId, evolution.viaId]) {
      if (species === undefined) continue;
      for (const l of learnableMoves(
        species,
        level,
        this.session.ownedTms(),
        this.db,
        this.stage(),
        entry.parsed.randomMoves,
      )) {
        if (l.available) learnable.add(l.move.id);
      }
    }
    return evolution.moves
      .filter((id) => !learnable.has(id))
      .map((id) => this.db.moves.get(id)?.name ?? 'a move');
  }

  private missingItems(evolution: Evolution): string[] {
    const bag = this.session.holdableItems();
    const owned = new Set([...(bag?.items ?? []), ...(bag?.berries ?? [])]);
    return evolution.items
      .filter((id) => !owned.has(id))
      .map((id) => this.db.items.get(id)?.name ?? 'an item');
  }

  /** Why an evolution cannot be picked, shown next to it */
  protected blockReason(evolution: Evolution): string {
    if (evolution.kind === 'other') return '(not allowed: do it in the game)';
    const missing = this.missingItems(evolution);
    if (missing.length) return `(needs ${missing.join(' + ')} in the bag)`;
    const moves = this.missingMoves(evolution);
    if (moves.length) return `(cannot learn ${moves.join(' + ')} yet)`;
    return this.isBlockedByCap(evolution) ? '(above the level cap)' : '';
  }

  protected readonly evolvableKeys = computed(
    () =>
      new Set(
        this.entries()
          .filter((e) =>
            evolutionsOf(e.parsed.speciesId, this.db).some((x) => this.isAllowed(x, e)),
          )
          .map((e) => e.key),
      ),
  );

  protected readonly canEvolve = computed(() => this.evolutions().some((e) => this.isAllowed(e)));

  protected chooseEvolution(value: string): void {
    const evolution = this.evolutions().find((e) => e.speciesId === +value) ?? null;
    if (evolution && !this.isAllowed(evolution)) return;
    this.evolveTo.set(evolution?.speciesId ?? null);
    if (evolution?.level && this.level() < evolution.level) this.level.set(evolution.level);
  }

  protected readonly evolutionProblem = computed(() => {
    const evolution = this.evolutions().find((e) => e.speciesId === this.evolveTo());
    if (evolution?.kind === 'other') return 'This evolution is not allowed: do it in the game.';
    const missing = evolution ? this.missingItems(evolution) : [];
    if (missing.length) return `Needs ${missing.join(' + ')} in the bag.`;
    const moves = evolution ? this.missingMoves(evolution) : [];
    if (moves.length) return `Needs to know ${moves.join(' + ')}: it cannot learn it yet.`;
    if (!evolution?.level) return null;
    if (this.isBlockedByCap(evolution)) {
      return `Evolves at level ${evolution.level}: above the level cap (${this.levelCap()}).`;
    }
    if (this.level() < evolution.level) return `Evolves at level ${evolution.level}.`;
    return null;
  });

  /** The level field cannot go above the level cap */
  protected readonly maxLevel = computed(() => Math.min(100, this.levelCap()));

  private readonly stage = computed(() => progressStage(this.levelCap(), this.db));

  protected readonly levelLocked = computed(() => {
    const parsed = this.selected()?.parsed;
    if (!parsed) return false;
    return !this.session.growthRate(parsed);
  });

  /** The selected Pokémon is already above the level cap */
  protected readonly aboveCap = computed(() => (this.selected()?.mon.level ?? 0) > this.levelCap());

  protected readonly tab = signal<'details' | 'moves'>('details');

  // The save stores moves packed, so a forgotten move would shift the others up:
  // the slots as laid out on screen are kept per Pokémon instead
  private readonly slotLayouts = this.session.moveLayouts;

  private readonly savedSlots = computed(() => {
    const entry = this.selected();
    const ids = entry?.mon.moves.map((m) => m.id) ?? [];
    const layout = entry ? this.slotLayouts().get(entry.key) : undefined;
    if (layout && (sameMoves(layout, ids) || noMoves(layout))) return layout;
    return [0, 1, 2, 3].map((i) => ids[i] ?? 0);
  });

  /** Move IDs of the 4 slots (0 = empty) */
  protected readonly moveSlots = linkedSignal(() => this.savedSlots());

  private readonly rememberLayout = effect(() => {
    const entry = this.selected();
    const slots = this.moveSlots();
    const ids = entry?.mon.moves.map((m) => m.id) ?? [];
    if (!entry || !(sameMoves(slots, ids) || noMoves(slots))) return;
    untracked(() => this.keepLayout([entry.key], slots));
  });

  private keepLayout(keys: string[], slots: number[]): void {
    const layouts = this.slotLayouts();
    if (keys.every((k) => layouts.get(k)?.every((id, i) => id === slots[i]))) return;
    const next = new Map(layouts);
    for (const key of keys) next.set(key, [...slots]);
    this.slotLayouts.set(next);
  }

  // A Pokémon needs a move in the save: with every slot cleared, the save keeps
  // its moves until a new one is picked
  protected readonly keptMoves = computed(() =>
    noMoves(this.moveSlots()) ? (this.selected()?.mon.moves.map((m) => m.name) ?? []) : [],
  );

  // ---------- Recommended build ----------
  private readonly reminders = inject(MoveRemindersState);

  private readonly builds = computed(() => {
    const entry = this.selected();
    this.db.game();
    return entry ? buildChoices(this.evolveTo() ?? entry.parsed.speciesId, this.db) : [];
  });

  private readonly ownedItems = computed(() => {
    const bag = this.session.holdableItems();
    return new Set([...(bag?.items ?? []), ...(bag?.berries ?? [])]);
  });

  private canHold(itemId: number): boolean {
    return this.ownedItems().has(itemId) || this.selected()?.parsed.heldItem === itemId;
  }

  private readonly sharedBuilds = inject(BuildsState);
  private readonly loader = inject(BuildLoader);
  private readonly poster = inject(BuildPoster);
  private readonly loadShared = effect(() => {
    this.db.game();
    untracked(() => void this.sharedBuilds.load());
  });

  /** Those of the players picked, for the current level cap, then mine, the community's, and the recommended ones */
  protected readonly buildActions = computed<MassAction[]>(() => {
    const parsed = this.selected()?.parsed;
    const species = this.evolveTo() ?? parsed?.speciesId;
    const caps = levelCapsOf(this.db.game(), this.session.save(), this.db);
    const cap = capStep(this.levelCap(), caps);
    const groups = ['Players you picked', `For level cap ${cap}`, 'My builds', 'Community builds'];
    const followed = this.sharedBuilds.followed();
    const shared = this.sharedBuilds
      .all()
      .filter(({ build }) => build.species === species)
      .map(({ build, item, mine }) => ({
        rank:
          !mine && followed.includes(build.author)
            ? 0
            : capStep(build.level_cap, caps) === cap
              ? 1
              : mine
                ? 2
                : 3,
        later: capStep(build.level_cap, caps) !== cap,
        action: {
          id: `shared:${build.id}`,
          label: build.title,
          itemId: item?.id,
          note: [
            mine ? 'mine' : `by ${build.author}`,
            `cap ${build.level_cap}`,
            ...(build.unrestricted ? ['unrestricted'] : []),
          ].join(' · '),
        },
      }))
      .sort((a, b) => a.rank - b.rank || Number(a.later) - Number(b.later))
      .map(({ rank, action }) => ({ ...action, group: groups[rank] }));
    const recommended = this.builds().map(({ name, build }, place) => ({
      id: String(place),
      label: name,
      itemId: build.item.id,
      note: this.canHold(build.item.id) ? undefined : `${build.item.name} not in the bag`,
      group: 'Recommended',
    }));
    return [...shared, ...recommended];
  });

  protected runBuild(id: string): void {
    const shared = this.sharedBuilds.all().find(({ build }) => id === `shared:${build.id}`);
    const entry = this.selected();
    if (!shared || !entry) {
      this.applyBuild(Number(id));
      return;
    }
    try {
      const { key, notes } = this.loader.load(entry.parsed, shared);
      this.selectedKey.set(key);
      this.message.set({ kind: 'ok', text: ['Build applied', ...notes, ''].join('. ').trim() });
    } catch (error) {
      this.message.set({ kind: 'error', text: (error as Error).message });
    }
  }

  /**
   * Gives the Pokémon what it can have now. The moves out of reach (level, TM, tutor) are kept on
   * the side as reminders: their slots are empty in the save.
   */
  protected applyBuild(place: number): void {
    const entry = this.selected();
    const choice = this.builds()[place];
    if (!entry || !choice) return;
    const { speciesId, build, mega } = choice;
    const allowed = this.allowedMoves();
    const waiting = build.moves.filter((m) => !allowed.has(m.id));
    this.reminders.set(
      entry.key,
      waiting.map((m) => m.id),
    );
    this.moveSlots.set(build.moves.map((m) => (allowed.has(m.id) ? m.id : 0)));
    this.nature.set(build.nature.id);
    const held = this.canHold(build.item.id);
    if (held) this.heldItem.set(build.item.id);
    // The ability of a Mega needs its stone; a random one is not known
    if (
      (!mega || held) &&
      !entry.parsed.unknown?.abilities &&
      (this.unrestricted() || !entry.parsed.randomAbilities)
    ) {
      const id = this.db.species.get(speciesId)?.abilityIds?.indexOf(build.ability.id) ?? -1;
      if (id >= 0) this.chooseAbility(id === 0 ? 2 : id - 1);
    }
    const missing = [
      waiting.length
        ? `${waiting.map((m) => m.name).join(', ')}: not available yet, shown as a reminder. Not on the Pokémon in the save`
        : '',
      held ? '' : `${build.item.name}: not in the bag`,
    ].filter(Boolean);
    this.message.set({
      kind: 'ok',
      text: `Build applied.${missing.length ? ` ${missing.join('. ')}.` : ''}`,
    });
  }

  /** What each empty slot reminds of */
  protected readonly reminderSlots = computed<(LearnableMove | null)[]>(() => {
    const entry = this.selected();
    const slots = this.moveSlots();
    if (!entry) return slots.map(() => null);
    const byId = new Map(this.learnables().map((l) => [l.move.id, l]));
    const waiting = this.reminders
      .of(entry.key)
      .filter((id) => !slots.includes(id))
      .flatMap((id) => byId.get(id) ?? []);
    return slots.map((id) => (id ? null : (waiting.shift() ?? null)));
  });

  protected learnReminder(moveId: number, slot: number): void {
    if (!this.allowedMoves().has(moveId)) return;
    this.moveSlots.update((slots) => slots.map((id, i) => (i === slot ? moveId : id)));
  }

  protected dismissReminder(moveId: number): void {
    const key = this.selected()?.key;
    if (key)
      this.reminders.set(
        key,
        this.reminders.of(key).filter((id) => id !== moveId),
      );
  }

  protected clearSlot(slot: number): void {
    this.moveSlots.update((slots) => slots.map((id, i) => (i === slot ? 0 : id)));
  }

  /** Move under the pointer, tried on in the coverage */
  protected readonly hoveredMove = linkedSignal<Move | null>(() => {
    // A removed row never says the pointer left it
    this.selectedKey();
    this.tab();
    this.moveSlots();
    return null;
  });

  protected readonly slotMoves = computed(() =>
    this.moveSlots().map((id) => (id ? (this.db.moves.get(id) ?? null) : null)),
  );

  protected readonly moveTypeFilter = linkedSignal<string | null>(() => {
    this.selectedKey();
    return null;
  });
  protected readonly moveCategoryFilter = linkedSignal<MoveKind | null>(() => {
    this.selectedKey();
    return null;
  });
  protected readonly moveSearch = linkedSignal<string>(() => {
    this.selectedKey();
    return '';
  });

  protected readonly stabTypes = computed(() =>
    (this.previewSpecies()?.types ?? this.selected()?.mon.types ?? []).map((t) => t.name),
  );

  /** Types the moves of the game have */
  protected readonly moveTypeCount = computed(
    () => new Set([...this.db.moves.values()].map((m) => m.type.name)).size,
  );

  /** Known, or that can be learnt now: a filter with none of them is not offered */
  private readonly usableMoves = computed(() => [
    ...this.learnables()
      .filter((l) => l.available)
      .map((l) => l.move),
    ...this.moveSlots().flatMap((id) => this.db.moves.get(id) ?? []),
  ]);

  /** With the one selected, to be turned off */
  protected readonly learnableTypes = computed(() => {
    const stab = this.stabTypes();
    const rank = (name: string) => (stab.includes(name) ? stab.indexOf(name) : stab.length);
    return [
      ...new Set(
        this.usableMoves().map((move) => (this.moveUser()?.moveType(move) ?? move.type).name),
      ).add(this.moveTypeFilter() ?? ''),
    ]
      .filter(Boolean)
      .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  });

  /** The categories and effects with at least one of these moves */
  protected readonly learnableKinds = computed(() => {
    const [mon, moves] = [this.moveUser(), this.usableMoves()];
    return new Set(MOVE_KINDS.filter((kind) => moves.some((move) => isOfKindFor(mon, move, kind))));
  });

  protected readonly learnables = computed<LearnableMove[]>(() => {
    const entry = this.selected();
    if (!entry) return [];
    const species = this.evolveTo() ?? entry.parsed.speciesId;
    const learnset = learnableMoves(
      species,
      this.level(),
      this.session.ownedTms(),
      this.db,
      this.stage(),
      entry.parsed.randomMoves,
    );
    const moves = this.unrestricted()
      ? unrestrictedMoves(learnset, this.db, this.db.game())
      : learnset;
    // Sorted again: some powers depend on the Pokémon
    const user = this.moveUser();
    const power = (l: LearnableMove) =>
      (user ? moveInsight(l.move, user).total : l.move.power) ?? 0;
    return moves.sort((a, b) => Number(b.available) - Number(a.available) || power(b) - power(a));
  });

  /** Moves brought by the last levels gained, here or in the game */
  protected readonly newMoves = computed<ReadonlySet<number>>(() => {
    const selected = this.selected();
    if (!selected) return new Set();
    const before = this.session.levelBefore(selected.key) ?? selected.mon.level ?? 100;
    return new Set(
      this.learnables()
        .filter((l) => l.level !== null && l.level > before && l.level <= this.level())
        .map((l) => l.move.id),
    );
  });

  protected readonly allowedMoves = computed(
    () =>
      new Set([
        ...(this.selected()?.mon.moves.map((m) => m.id) ?? []),
        ...this.learnables()
          .filter((l) => l.available)
          .map((l) => l.move.id),
      ]),
  );

  /** Changes of the form compared with the selected Pokémon */
  protected readonly formChanges = computed(() => {
    const entry = this.selected();
    if (!entry) return null;
    const mon = entry.mon;
    const moves = this.moveSlots();
    const movesChanged =
      !noMoves(moves) &&
      !sameMoves(
        moves,
        mon.moves.map((m) => m.id),
      );
    return {
      species: this.evolveTo() ?? undefined,
      level: !this.levelLocked() && this.level() !== mon.level ? this.level() : undefined,
      nature: this.nature() !== (mon.nature?.id ?? 0) ? this.nature() : undefined,
      shiny: this.shiny() !== mon.isShiny ? this.shiny() : undefined,
      shinyTier:
        this.isEliteRedux() && this.shinyTier() !== mon.shinyTier ? this.shinyTier() : undefined,
      ability: this.ability() !== this.currentAbility() ? this.ability() : undefined,
      abilityId:
        this.abilityId() !== this.storedAbility()
          ? (this.abilityId() ??
            this.slotAbility(this.evolveTo() ?? entry.parsed.speciesId, this.ability()))
          : undefined,
      item: this.heldItem() !== entry.parsed.heldItem ? this.heldItem() : undefined,
      ball: this.ball() !== null && this.ball() !== entry.parsed.ball ? this.ball()! : undefined,
      moves: movesChanged ? moves.filter((id) => id > 0) : undefined,
    };
  });

  protected readonly canApply = computed(() => {
    const changes = this.formChanges();
    if (!changes) return false;
    const level = this.level();
    if (!Number.isInteger(level) || level < 1 || level > 100) return false;
    if (changes.level !== undefined && level > this.levelCap()) return false;
    if (this.evolutionProblem()) return false;
    return Object.values(changes).some((v) => v !== undefined);
  });

  protected select(entry: Entry): void {
    this.selectedKey.set(entry.key);
    this.message.set(null);
    // One column on phones: bring the form into view
    if (matchMedia('(width <= 760px)').matches) {
      setTimeout(() =>
        document.querySelector('.form-panel')?.scrollIntoView({ behavior: 'smooth' }),
      );
    }
  }

  /** Around the selected one, in the order of the list and among those the search shows */
  private readonly position = computed(() =>
    this.visible().findIndex((e) => e.key === this.selectedKey()),
  );
  protected readonly previous = computed(() => this.visible()[this.position() - 1]);
  protected readonly next = computed(() => this.visible()[this.position() + 1]);

  /** To its neighbor: the page stays where it is, the list follows */
  protected step(entry: Entry | undefined): void {
    if (!entry) return;
    this.selectedKey.set(entry.key);
    this.message.set(null);
    setTimeout(() => {
      const list = document.querySelector('.list-panel .list');
      const row = list?.querySelector('.selected');
      if (!list || !row) return;
      const [box, line] = [list.getBoundingClientRect(), row.getBoundingClientRect()];
      list.scrollTop += line.top - box.top - (box.height - line.height) / 2;
    });
  }

  private readonly autoApply = effect(() => {
    if (this.canApply()) untracked(() => this.apply());
  });

  private apply(): void {
    const entry = this.selected();
    const changes = this.formChanges();
    if (!entry || !changes || !this.canApply()) return;
    const slots = this.moveSlots();
    try {
      this.keepLayout([entry.key], slots);
      const extended = this.session.extended();
      const locks = this.locks();
      this.session.apply(entry.parsed, changes);
      if (!extended && this.session.extended()) {
        this.message.set({
          kind: 'ok',
          text: 'Any ability is now possible in this save. Your Pokémon keep theirs, but the next ones you catch, and those that evolve in the game, get a random ability until you pick it here.',
        });
      }
      const after = this.session.changes().at(-1)?.key;
      if (after) {
        this.keepLayout([after], slots);
        this.selectedKey.set(after);
      }
      if ((changes.abilityId ?? changes.ability) !== undefined && entry.parsed.randomInnates) {
        const name = this.selected()?.mon.ability?.name;
        this.tellDrawn(entry, `Its ability is now ${name}.`, 'ability', locks);
      }
    } catch (error) {
      // The form goes back to what the save has
      this.ability.set(this.currentAbility());
      this.abilityId.set(this.storedAbility());
      this.message.set({ kind: 'error', text: (error as Error).message });
    }
  }

  protected resetForm(): void {
    const selected = this.selected();
    if (selected && this.editedKeys().has(selected.key)) {
      try {
        const key = this.session.revert(selected.parsed);
        this.selectedKey.set(key);
        this.message.set({ kind: 'ok', text: `${selected.mon.nickname}: changes undone.` });
      } catch (error) {
        this.message.set({ kind: 'error', text: (error as Error).message });
      }
    }
    const entry = this.selected();
    if (!entry) return;
    this.evolveTo.set(null);
    this.level.set(entry.mon.level ?? 1);
    this.nature.set(entry.mon.nature?.id ?? 0);
    this.shiny.set(entry.mon.isShiny);
    this.shinyTier.set(entry.mon.shinyTier);
    this.ability.set(this.currentAbility());
    this.abilityId.set(this.storedAbility());
    this.heldItem.set(entry.parsed.heldItem);
    this.ball.set(entry.parsed.ball ?? null);
    this.slotLayouts.update((layouts) => {
      const next = new Map(layouts);
      next.delete(entry.key);
      return next;
    });
    this.moveSlots.set(this.savedSlots());
  }

  protected save(): void {
    try {
      this.session.saveToSite();
      this.message.set({
        kind: 'ok',
        text: 'Saved: the site now uses the edited save. Download it to play it in the game.',
      });
    } catch (error) {
      this.message.set({ kind: 'error', text: (error as Error).message });
    }
  }

  protected download(): void {
    try {
      const builds = this.poster.teamBuilds();
      const name = this.session.download();
      const text = `${name} downloaded. It is now the site's save too. Keep your original as a backup.`;
      const done = { kind: 'ok' as const, text };
      this.message.set(done);
      if (!builds.length) return;
      void this.poster.downloaded(builds).then((posted) => {
        // Unless another one came meanwhile
        if (this.message() === done) this.message.set({ ...done, text: `${text} ${posted}` });
      });
    } catch (error) {
      this.message.set({ kind: 'error', text: (error as Error).message });
    }
  }

  protected discard(): void {
    for (const { key } of this.session.changes()) this.reminders.set(key, []);
    this.session.restart();
    this.message.set(null);
  }
}

/** Same moves in the same order, empty slots ignored */
function sameMoves(slots: number[], moves: number[]): boolean {
  const filled = slots.filter((id) => id > 0);
  return filled.length === moves.length && filled.every((id, i) => id === moves[i]);
}

function noMoves(slots: number[]): boolean {
  return slots.every((id) => id === 0);
}

function withArticle(name: string): string {
  return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
}

function isEliteReduxRandom(parsed: ParsedPokemon | undefined, exceptAbilities = false): boolean {
  const random = [
    parsed?.randomMoves,
    parsed?.randomTypes,
    exceptAbilities ? undefined : parsed?.randomAbilities,
    parsed?.randomInnates,
  ];
  return random.some((r) => !!r && 'personality' in r);
}
