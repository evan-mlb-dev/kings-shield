import { RouterLink } from '@angular/router';
import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import { type Ability, type MoveKind, Pokemon } from '../../services/pokemon.models';
import { GAME_NAMES, type ParsedPokemon } from '../../services/save-file-parser';
import { randomizedAbilityIds } from '../../shared/ability-randomizer';
import { buildChoices } from '../../shared/builds';
import { type DexEntry, dexEntries, matchups } from '../../shared/dex';
import {
  ENCOUNTER_METHODS,
  encountersOf,
  giftLabel,
  inArea,
  inStoryOrder,
  STORY_ORDERS,
  levelsOf,
  type Place,
  speciesIn,
} from '../../shared/encounters';
import { comboPlacesOf, hasCombo, lastAbilityOf } from '../../shared/elite-redux-combos';
import { givableAbilities } from '../../shared/elite-redux-personality';
import { becomes, evolutionLine } from '../../shared/evolutions';
import { randomizeEliteReduxAbility } from '../../shared/elite-redux-randomizer';
import { ArchetypeIcon } from '../../shared/icons/archetype-icon';
import { ItemIcon } from '../../shared/icons/item-icon';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';
import { TypeIcon } from '../../shared/icons/type-icon';
import { TypeSymbols } from '../../shared/icons/type-symbols';
import { randomPlaces, wildDraw } from '../../shared/random-species';
import { learnersOf, type LearnsetMove, learnsetOf } from '../../shared/learnset';
import { isOfKind } from '../../shared/move-tags';
import { NatureEffect } from '../../shared/nature-effect';
import { typeColor } from '../../shared/type-colors';
import { TYPE_ORDER } from '../../shared/type-order';
import { ComboFilter } from '../../components/combo-filter/combo-filter';
import { ComboWays } from '../../components/combo-ways/combo-ways';
import { MoveFilters } from '../../components/move-filters/move-filters';
import { MoveRow } from '../../components/move-row/move-row';
import { SortMenu, type SortOption } from '../../components/sort-menu/sort-menu';
import { StatChange } from '../../components/stat-change/stat-change';
import { GameStateService, pokemonKey } from '../../states/game-state';
import { ROM_RANDOMIZED, RomEncounters } from '../../states/rom-encounters';
import { SaveEditorSession } from '../../states/save-editor-session';
import { StatChanges } from '../../states/stat-changes';
import { UnrestrictedState } from '../../states/unrestricted';

const STATS = [
  ['hp', 'HP'],
  ['atk', 'Atk'],
  ['def', 'Def'],
  ['spa', 'SpA'],
  ['spd', 'SpD'],
  ['spe', 'Spe'],
] as const;

const SORTS = [
  ['dex', 'Pokédex'],
  ['name', 'Name'],
  ['total', 'Base stat total'],
  ...STATS,
] as const;
type Sort = (typeof SORTS)[number][0];

/** A bar this long is full */
const MAX_STAT = 200;
const MAX_TYPES = 2;
/** Sprites of a line of captures */
const MAX_SPRITES = 5;
const NUZLOCKE_KEY = 'king_shield_nuzlocke';
const DONE_KEY = 'king_shield_dex_done_areas';

interface DexAbility {
  ability: Ability;
  /** Place among the abilities of the species (0: hidden) */
  slot: number;
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Pokédex of the game of the loaded save */
@Component({
  selector: 'app-dex-page',
  imports: [
    NgTemplateOutlet,
    ScrollingModule,
    ArchetypeIcon,
    ComboFilter,
    ComboWays,
    ItemIcon,
    PokemonSprite,
    TypeIcon,
    TypeSymbols,
    MoveFilters,
    MoveRow,
    NatureEffect,
    RouterLink,
    SortMenu,
    StatChange,
  ],
  templateUrl: './dex.html',
  styleUrl: './dex.scss',
})
export class DexPage {
  /** Species ID in the address (/dex?pokemon=6): the one to open */
  readonly pokemon = input<string>();
  /** Place in the address (/dex?place=Route 101): the one to open */
  readonly place = input<string>();

  protected readonly db = inject(PokemonDb);
  private readonly gameState = inject(GameStateService);

  protected readonly gameName = computed(() => GAME_NAMES[this.db.game()]);
  protected readonly sorts = SORTS.map(([key, label]): SortOption => {
    if (key === 'dex') return { key, label, order: 'By number' };
    if (key === 'name') return { key, label, order: 'A to Z' };
    return { key, label, order: 'Highest first', stat: key !== 'total' };
  });
  protected readonly types = computed(() => this.db.typeList().map(({ name }) => name));

  // ---------- Randomized run ----------
  /** The loaded save, once the data of its game is the one shown */
  private readonly save = computed(() => {
    const save = this.gameState.pkmnData();
    return save && (save.game ?? 'radical-red') === this.db.game() ? save : null;
  });
  private readonly randomizer = computed(() => this.save()?.randomizer);
  /** Radical Red works its random moves and abilities out from the trainer ID: they can be shown */
  private readonly run = computed(() => {
    const save = this.save();
    if (!save || this.db.game() !== 'radical-red' || !this.randomizer()) return null;
    return {
      otId: ((save.secretId << 16) | save.trainerId) >>> 0,
      restricted: !!this.randomizer()?.restricted,
    };
  });
  private readonly randomMoves = computed(() => (this.randomizer()?.learnsets ? this.run() : null));
  private readonly randomAbilities = computed(() =>
    this.randomizer()?.abilities ? this.run() : null,
  );
  private readonly randomParts = computed(() => {
    const options = this.randomizer();
    return [
      options?.abilities && 'abilities',
      options?.innates && 'innates',
      options?.types && 'types',
      options?.learnsets && 'learnsets',
    ].filter((name) => !!name);
  });
  /** Elite Redux draws them for each Pokémon: the sheet can show those of one of yours */
  protected readonly ownDraws = computed(
    () => this.db.game() === 'elite-redux' && this.randomParts().length > 0,
  );
  /** What the run changes, and whether the page takes it into account */
  protected readonly runNote = computed(() => {
    const options = this.randomizer();
    const wild = this.wildNote();
    const changed = this.randomParts();
    if (!options || !changed.length) return wild;
    const list = changed.join(', ').replace(/, (?=[^,]*$)/, ' and ');
    const note = (known: boolean, text: string) => ({
      known: known && (wild?.known ?? true),
      text: [text, wild?.text].filter(Boolean).join(' '),
    });
    if (this.run()) return note(true, `Your run has random ${list}: they are the ones shown here.`);
    if (!this.ownDraws()) {
      return note(
        false,
        `Your run has random ${list}: this page shows the usual ones, yours are different.`,
      );
    }
    const builds =
      options.abilities || options.innates
        ? ' The recommended builds are for the usual abilities.'
        : '';
    return note(
      false,
      `Your run has random ${list}, drawn for each Pokémon: the sheet shows those of yours, the list the usual ones.${builds}`,
    );
  });

  // ---------- Random wild Pokémon ----------
  private readonly rom = inject(RomEncounters);
  protected readonly romGame = computed(() => ROM_RANDOMIZED.includes(this.db.game()));
  /** The places of the player's own randomized ROM */
  protected readonly romPlaces = computed(() =>
    this.romGame() ? this.rom.placesOf(this.db.game()) : null,
  );
  protected readonly romError = linkedSignal(() => this.db.game() && '');
  /** How the run draws them, when the save tells */
  private readonly wild = computed(() => {
    const wild = this.randomizer()?.wild;
    return wild?.game === 'elite-redux'
      ? { ...wild, final: this.db.edition() === '2.65-final' }
      : wild;
  });
  /** The places, with what the run puts in them when it can be told */
  private readonly runPlaces = computed(() => {
    this.db.game();
    const wild = this.wild();
    return (
      this.romPlaces() ??
      (wild ? randomPlaces(this.db.encounters, wildDraw(wild)) : this.db.encounters)
    );
  });
  /**
   * No randomizer of its own, so its save says nothing: most of what was caught is not what the
   * places usually have
   */
  protected readonly otherRom = computed(() => {
    if (!this.romGame() || this.romPlaces()) return false;
    const met = this.metIn().filter((area) => area.places.length);
    const mons = met.flatMap((area) => area.mons.map((mon) => this.isFrom(mon, area.places)));
    return mons.length > 2 && mons.filter((usual) => !usual).length > mons.length / 2;
  });
  /** The places shown are those of the run */
  private readonly placesKnown = computed(
    () => !this.otherRom() && (!this.randomizer()?.species || !!this.wild()),
  );
  private readonly wildNote = computed(() => {
    if (!this.hasEncounters()) return null;
    const wild = this.wild();
    if (this.romPlaces())
      return { known: true, text: 'The locations show the wild Pokémon of your own ROM.' };
    if (this.otherRom()) {
      return {
        known: false,
        text: 'Your wild Pokémon are not the usual ones. Only your ROM tells them: pick it to see them here (it stays on your device).',
      };
    }
    if (!this.randomizer()?.species) return null;
    if (!wild) {
      // Kept by the browser since before they were read; else the "Scaled" mode of Elite Redux
      const old = this.db.game() !== 'elite-redux' || this.save()?.nuzlocke === undefined;
      const text = 'Wild Pokémon are random too: the locations shown are the usual ones.';
      return {
        known: false,
        text: old ? `${text} Load your save again to see those of your run.` : text,
      };
    }
    const scaled =
      wild.game === 'radical-red' && wild.scaled
        ? ' They change with your badges: these are the ones of now.'
        : '';
    return {
      known: true,
      text: `Wild Pokémon are random too: the locations show those of your run.${scaled}`,
    };
  });

  protected async readRom(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const game = this.db.game();
    this.romError.set('');
    const ok = await this.rom.load(file, game).catch(() => false);
    if (!ok) this.romError.set(`This file is not a ROM of ${GAME_NAMES[game]}.`);
  }
  protected forgetRom(): void {
    this.rom.forget(this.db.game());
  }

  // ---------- List ----------
  private readonly all = computed<DexEntry[]>(() => {
    this.db.game(); // The maps are filled again in place
    return dexEntries(this.db);
  });
  /** Any species ID -> the entry that lists it */
  private readonly byId = computed(
    () => new Map(this.all().flatMap((e) => [e.id, ...e.lookalikes].map((id) => [id, e] as const))),
  );

  protected readonly name = signal('');
  protected readonly abilityName = linkedSignal(() => this.db.game() && '');
  protected readonly moveName = linkedSignal(() => this.db.game() && '');
  protected readonly pickedTypes = signal<readonly string[]>([]);
  protected readonly sort = signal<Sort>('dex');

  protected readonly abilityNames = computed(() => {
    this.db.game();
    const used = new Set(this.all().flatMap((e) => this.abilityIdsOf(e)));
    // Every name of an ability that has several
    const names = [...used].flatMap((id) => this.db.abilities.get(id)?.name.split(' / ') ?? []);
    return [...new Set(names)].filter((name) => name).sort((a, b) => a.localeCompare(b));
  });
  protected readonly moveNames = computed(() => {
    this.db.game();
    return [...new Set([...this.db.moves.values()].map((m) => m.name))].sort((a, b) =>
      a.localeCompare(b),
    );
  });

  private readonly withAbility = computed<ReadonlySet<number> | null>(() => {
    this.db.game();
    return matching(this.db.abilities, this.abilityName());
  });
  private readonly withMove = computed<ReadonlySet<number> | null>(() => {
    this.db.game();
    const moves = matching(this.db.moves, this.moveName());
    return moves && learnersOf(moves, this.db, this.randomMoves());
  });

  // ---------- Combo (Elite Redux) ----------
  /** Abilities and innates wanted on the same Pokémon */
  protected readonly combo = linkedSignal<readonly Ability[]>(() => {
    this.db.game();
    this.db.edition(); // Its abilities are read again
    return [];
  });
  /** With random abilities and innates, or those of the species */
  private readonly unrestricted = inject(UnrestrictedState).on;
  protected readonly comboUnrestricted = signal<boolean | null>(this.unrestricted());
  protected readonly comboAbilities = computed<readonly Ability[]>(() => {
    this.db.edition();
    const ids = this.comboUnrestricted()
      ? givableAbilities([...this.db.abilities.keys()], lastAbilityOf(this.db))
      : [...new Set(this.all().flatMap((e) => this.abilityIdsOf(e)))];
    return ids
      .flatMap((id) => this.db.abilities.get(id) ?? [])
      .sort((a, b) => a.name.localeCompare(b.name));
  });
  /** Unrestricted: where they go, by species */
  protected readonly comboPlaces = computed(() => {
    const wanted = this.combo().map((a) => a.id);
    return wanted.length && this.comboUnrestricted() ? comboPlacesOf(this.db, wanted) : null;
  });
  private readonly withCombo = computed<((speciesId: number) => boolean) | null>(() => {
    const wanted = this.combo().map((a) => a.id);
    if (!wanted.length) return null;
    const places = this.comboPlaces();
    return (id) => {
      const species = this.db.species.get(id);
      return places ? places.has(id) : !!species && hasCombo(species, wanted);
    };
  });
  protected readonly message = signal<{ ok: boolean; text: string } | null>(null);
  private readonly hideMessage = effect((onCleanup) => {
    if (!this.message()) return;
    const timer = setTimeout(() => this.message.set(null), 8000);
    onCleanup(() => clearTimeout(timer));
  });

  protected readonly visible = computed<DexEntry[]>(() => {
    const query = plain(this.name());
    const number = /^#?(\d+)$/.exec(this.name().trim())?.[1];
    const types = this.pickedTypes();
    const abilities = this.withAbility();
    const learners = this.withMove();
    const combo = this.withCombo();
    const found = this.all().filter(
      (e) =>
        (number ? e.dex === Number(number) : plain(e.name).includes(query)) &&
        types.every((t) => e.types.includes(t)) &&
        (!abilities || this.abilityIdsOf(e).some((id) => abilities.has(id))) &&
        (!learners || learners.has(e.id)) &&
        (!combo || combo(e.id)),
    );
    const sort = this.sort();
    if (sort === 'dex') return found;
    if (sort === 'name') return found.sort((a, b) => a.name.localeCompare(b.name));
    return found.sort((a, b) => this.value(b, sort) - this.value(a, sort));
  });

  protected readonly filtered = computed(
    () =>
      !!(
        this.name() ||
        this.abilityName() ||
        this.moveName() ||
        this.pickedTypes().length ||
        this.combo().length
      ),
  );

  private value(entry: DexEntry, sort: Exclude<Sort, 'dex' | 'name'>): number {
    return sort === 'total' ? entry.total : entry.stats[sort];
  }

  /** The number at the end of a row: what the list is sorted by */
  protected figure(entry: DexEntry): { label: string; value: number } {
    const sort = this.sort();
    if (sort === 'dex' || sort === 'name' || sort === 'total')
      return { label: 'BST', value: entry.total };
    return { label: STATS.find(([key]) => key === sort)![1], value: entry.stats[sort] };
  }

  private abilityIdsOf(entry: DexEntry): number[] {
    const ids = randomizedAbilityIds(entry.species.abilityIds, entry.id, this.randomAbilities());
    return [...ids, ...(entry.species.innateIds ?? [])].filter((id) => id);
  }

  /** From the first one again */
  protected sortBy(sort: Sort): void {
    this.sort.set(sort);
    this.viewport()?.scrollToIndex(0);
  }

  protected isPicked(type: string): boolean {
    return this.pickedTypes().includes(type);
  }

  protected toggleType(type: string): void {
    this.pickedTypes.update((types) =>
      types.includes(type) ? types.filter((t) => t !== type) : [...types, type].slice(-MAX_TYPES),
    );
  }

  protected clearFilters(): void {
    this.name.set('');
    this.abilityName.set('');
    this.moveName.set('');
    this.combo.set([]);
    this.pickedTypes.set([]);
  }

  protected readonly rowId = (_: number, entry: DexEntry) => entry.id;

  // ---------- Sheet ----------
  protected readonly typeColor = typeColor;
  private readonly selectedId = linkedSignal<number | null>(() => {
    this.db.game();
    return Number(this.pokemon()) || null;
  });
  protected readonly selected = computed<DexEntry | null>(
    () => this.byId().get(this.selectedId() ?? -1) ?? this.all()[0] ?? null,
  );

  private readonly sheet = viewChild<ElementRef<HTMLElement>>('sheet');
  private readonly formStrip = viewChild<ElementRef<HTMLElement>>('formStrip');
  private readonly injector = inject(Injector);
  private readonly viewport = viewChild(CdkVirtualScrollViewport);

  constructor() {
    // Opened from a link: shows it in the list too, which needs a moment to measure itself
    // Once per address: coming back to the list (from the locations) keeps the Pokémon picked since
    let opened: number | null = null;
    effect(() => {
      const id = Number(this.pokemon());
      const known = this.byId().has(id);
      if (!id || !known || !this.viewport() || opened === id) return;
      opened = id;
      untracked(() => setTimeout(() => this.select(id, true)));
    });
  }

  protected select(speciesId: number, fromSheet = false): void {
    this.selectedId.set(speciesId);
    if (fromSheet) {
      // Shows it in the list too, when the filters let it through
      const index = this.visible().findIndex((e) => e.id === this.selected()?.id);
      if (index >= 0) this.viewport()?.scrollToIndex(Math.max(0, index - 2));
    }
    // The page only moves when the top of the sheet is out of sight: scrolled past, or under the
    // list on narrow screens
    const sheet = this.sheet()?.nativeElement;
    if (sheet) {
      const top = sheet.getBoundingClientRect().top;
      const margin = parseFloat(getComputedStyle(sheet).scrollMarginTop) || 0;
      if (stacked() || top < margin - 1 || top > window.innerHeight / 2) {
        sheet.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      }
    }
    afterNextRender(() => this.showCurrentForm(), { injector: this.injector });
  }

  /** Scrolls the row of forms, and nothing else, to the one shown */
  private showCurrentForm(): void {
    const strip = this.formStrip()?.nativeElement;
    const current = strip?.querySelector<HTMLElement>('.current');
    if (!strip || !current) return;
    const left = current.getBoundingClientRect().left - strip.getBoundingClientRect().left;
    const hidden = left < 0 || left + current.offsetWidth > strip.clientWidth;
    if (hidden) strip.scrollLeft += left - (strip.clientWidth - current.offsetWidth) / 2;
  }

  private readonly statChanges = inject(StatChanges);
  protected readonly statRows = computed(() => {
    const entry = this.selected();
    if (!entry) return [];
    const changes = this.statChanges.bySpecies().get(entry.id);
    return STATS.map(([key, label]) => {
      const value = entry.stats[key];
      return {
        label,
        value,
        change: changes?.[key] ?? 0,
        percent: Math.min(100, (value / MAX_STAT) * 100),
        hue: Math.round(Math.min(1, value / 150) * 170),
      };
    });
  });

  /** The column of the changes is only there for the species that have some */
  protected readonly statsChanged = computed(() => this.statRows().some((row) => row.change));
  protected readonly totalChange = computed(() =>
    this.statRows().reduce((sum, { change }) => sum + change, 0),
  );

  protected readonly smogonUrl = computed(() => {
    const path = this.selected()?.species.smogonPath;
    return path ? `https://www.smogon.com/dex/${path}` : null;
  });

  // ---------- One of yours, in Elite Redux runs ----------
  private readonly session = inject(SaveEditorSession);
  /** Yours that are this Pokémon, or that can evolve or turn into it */
  protected readonly mine = computed(() => {
    const entry = this.selected();
    if (!entry || !this.ownDraws()) return [];
    // A Mega is the Pokémon that holds the stone
    const base = [...this.db.megas].find(([, forms]) =>
      [...forms.values()].includes(entry.id),
    )?.[0];
    const { team, pc } = this.session.editable();
    return [
      ...team.map((mon) => ({ mon, where: 'Team' })),
      ...pc.map((mon) => ({ mon, where: 'PC' })),
    ]
      .filter(
        ({ mon }) =>
          !mon.unknown &&
          (entry.lookalikes.includes(mon.speciesId) ||
            becomes(mon.speciesId, base ?? entry.id, this.db)),
      )
      .map(({ mon, where }) => {
        const shown = Pokemon.fromParsed(mon, this.db);
        return { key: pokemonKey(mon), mon, where, name: shown.nickname, level: shown.level };
      });
  });
  /** The key of the one shown, or 'usual'. Stays on it from one of its evolutions to another */
  protected readonly picked = linkedSignal<ReturnType<typeof this.mine>, string>({
    source: this.mine,
    computation: (mine, previous) =>
      previous?.value === 'usual'
        ? 'usual'
        : ((mine.find((m) => m.key === previous?.value) ?? mine[0])?.key ?? 'usual'),
  });
  protected readonly draw = computed(
    () => this.mine().find((m) => m.key === this.picked())?.mon ?? null,
  );
  /** Its own, or those the run gave to the one of yours shown */
  protected readonly sheetTypes = computed(() => {
    const entry = this.selected();
    const draw = this.draw();
    if (!entry) return [];
    return draw ? Pokemon.typesOf(draw, entry.id, this.db) : entry.species.types;
  });
  protected readonly typeNames = computed(() => this.sheetTypes().map((t) => t.name));

  protected readonly abilities = computed<DexAbility[]>(() => {
    const entry = this.selected();
    if (!entry) return [];
    const random = this.draw()?.randomAbilities ?? this.randomAbilities();
    const ids = randomizedAbilityIds(entry.species.abilityIds, entry.id, random);
    const seen = new Set<number>();
    return [1, 2, 0].flatMap((slot) => {
      const ability = this.db.abilityOf(entry.id, ids[slot]);
      if (!ability || seen.has(ability.id)) return [];
      seen.add(ability.id);
      return [{ ability, slot }];
    });
  });
  protected readonly innates = computed<Ability[]>(() => {
    const entry = this.selected();
    const random = this.draw()?.randomInnates;
    return (entry?.species.innateIds ?? [])
      .map((id) =>
        this.db.abilities.get(random ? randomizeEliteReduxAbility(id, entry!.id, random) : id),
      )
      .filter((a): a is Ability => !!a);
  });

  /** Elite Redux: its abilities change what hurts it, so one is picked */
  protected readonly abilitiesCount = computed(() => this.db.game() === 'elite-redux');
  private readonly pickedAbility = linkedSignal<number | null>(() => {
    this.selected();
    return null;
  });
  protected readonly ability = computed(
    () => this.abilities().find((a) => a.slot === this.pickedAbility()) ?? null,
  );

  protected pickAbility(slot: number): void {
    this.pickedAbility.update((picked) => (picked === slot ? null : slot));
  }

  protected readonly matchups = computed(() => {
    const entry = this.selected();
    if (!entry) return [];
    const active = new Set([this.ability()?.ability, ...this.innates()]);
    const effects = [...active].map((a) => a?.effect).filter((e) => !!e);
    return matchups(this.sheetTypes(), effects, this.db.types);
  });

  /** Its own, then those of its Megas and of the forms an item gives it (Primal, Origin…) */
  protected readonly builds = computed(() => {
    const entry = this.selected();
    const choices = entry ? buildChoices(entry.id, this.db) : [];
    return choices.map(({ name, build }) => ({ ...build, name }));
  });
  /** Place of the build shown */
  protected readonly buildIndex = linkedSignal(() => this.builds() && 0);
  protected readonly build = computed(() => this.builds()[this.buildIndex()] ?? null);
  protected readonly line = computed(() => {
    const entry = this.selected();
    const stages = entry ? evolutionLine(entry.id, this.db) : [];
    return stages.length > 1 ? stages : [];
  });

  /** The species with the same Pokédex number, itself included */
  protected readonly forms = computed(() => {
    const entry = this.selected();
    return this.all().filter((e) => e.dex === entry?.dex);
  });

  protected isSelected(speciesId: number): boolean {
    return this.byId().get(speciesId)?.id === this.selected()?.id;
  }

  // ---------- Moves ----------
  protected readonly moveSearch = linkedSignal(() => {
    this.selected();
    return '';
  });
  protected readonly moveType = linkedSignal<string | null>(() => {
    this.selected();
    return null;
  });
  protected readonly moveKind = linkedSignal<MoveKind | null>(() => {
    this.selected();
    return null;
  });

  private readonly learnset = computed(() => {
    const entry = this.selected();
    return entry
      ? learnsetOf(entry.id, this.db, this.draw()?.randomMoves ?? this.randomMoves())
      : null;
  });

  /** Types of the moves it learns, its own first */
  protected readonly moveTypes = computed(() => {
    const learnset = this.learnset();
    if (!learnset) return [];
    const own = this.typeNames();
    const { levelUp, tms, tutors } = learnset;
    const found = new Set([...levelUp, ...tms, ...tutors].map((l) => l.move.type.name));
    return [
      ...own.filter((t) => found.has(t)),
      ...TYPE_ORDER.filter((t) => found.has(t) && !own.includes(t)),
    ];
  });

  // ---------- Locations ----------
  /** The list of the Pokémon, or that of the captures and of the areas */
  protected readonly mode = linkedSignal<'pokemon' | 'places'>(() =>
    this.place() && this.hasEncounters() ? 'places' : 'pokemon',
  );
  protected readonly hasEncounters = computed(
    () => this.db.game() && this.db.encounters.length > 0,
  );
  protected readonly placeSearch = signal('');

  private readonly allPlaces = computed(() => {
    this.db.game();
    return inStoryOrder(this.runPlaces(), STORY_ORDERS[this.db.game()] ?? []).map((place) => {
      const ids = speciesIn(place);
      return { ...place, ids, count: ids.size };
    });
  });

  /** Passes the filters of the list: every type picked (monotype runs), the ability, the move */
  private readonly ofPickedTypes = computed(() => {
    const picked = this.pickedTypes();
    const abilities = this.withAbility();
    const learners = this.withMove();
    const combo = this.withCombo();
    const random = this.randomAbilities();
    return (speciesId: number) => {
      const species = this.db.species.get(speciesId);
      if (!species) return false;
      const own = species.types.map((t) => t.name);
      const abilityIds = [
        ...randomizedAbilityIds(species.abilityIds, speciesId, random),
        ...(species.innateIds ?? []),
      ];
      return (
        picked.every((type) => own.includes(type)) &&
        (!abilities || abilityIds.some((id) => abilities.has(id))) &&
        (!learners || learners.has(speciesId)) &&
        (!combo || combo(speciesId))
      );
    };
  });

  /**
   * Places whose name, or one of whose Pokémon, matches the search, and which have Pokémon of the
   * picked types: only those are counted
   */
  protected readonly places = computed(() => {
    const query = plain(this.placeSearch());
    const typed = this.ofPickedTypes();
    return this.allPlaces().flatMap((place) => {
      const ids = [...place.ids].filter(typed);
      const found =
        !query ||
        plain(place.map).includes(query) ||
        ids.some((id) => plain(this.db.species.get(id)?.name ?? '').includes(query));
      return found && ids.length ? [{ ...place, count: ids.length }] : [];
    });
  });

  private readonly placeName = linkedSignal(() => this.place() ?? '');
  protected readonly selectedPlace = computed(
    () => this.places().find((p) => p.map === this.placeName()) ?? this.places()[0] ?? null,
  );

  /** The Pokémon of the place, way by way */
  protected readonly placeGroups = computed(() => {
    const place = this.selectedPlace();
    if (!place) return [];
    const name = (id: number) => this.db.species.get(id)?.name ?? `#${id}`;
    const typed = this.ofPickedTypes();
    const groups = ENCOUNTER_METHODS.flatMap(([method, how]) => {
      const slots = (place.tables[method] ?? [])
        .filter(([, , id]) => typed(id))
        .map(([min, max, id, chance]) => ({
          id,
          name: name(id),
          levels: levelsOf(min, max),
          chance: chance as number | null,
        }));
      return slots.length ? [{ how: how as string, slots }] : [];
    });
    const gifts = (place.gifts ?? []).map(([id, battle, label]) => ({
      id,
      how: giftLabel(battle, label),
    }));
    for (const how of new Set(['Gift', 'Static', ...gifts.map((gift) => gift.how)])) {
      const ids = new Set(
        gifts.filter((gift) => gift.how === how && typed(gift.id)).map((g) => g.id),
      );
      const slots = [...ids].map((id) => ({ id, name: name(id), levels: '', chance: null }));
      if (slots.length) groups.push({ how, slots });
    }
    return groups;
  });

  // ---------- Captures ----------
  private readonly caughtMons = computed(() => {
    const save = this.save();
    return save ? [...save.team, ...save.pc].filter((p) => !p.isEgg && !p.unknown) : [];
  });
  /** Entry -> whether it is in the save as it is, or evolved since */
  private readonly caught = computed(() => {
    const byId = this.byId();
    const found = new Map<number, 'own' | 'evolved'>();
    for (const speciesId of new Set(this.caughtMons().map((mon) => mon.speciesId))) {
      const own = byId.get(speciesId)?.id;
      for (const { speciesId: id } of evolutionLine(own ?? speciesId, this.db).flat()) {
        const entry = byId.get(id)?.id;
        if (entry === undefined || found.has(entry)) continue;
        if (becomes(id, own ?? speciesId, this.db)) found.set(entry, 'evolved');
      }
      if (own !== undefined) found.set(own, 'own');
    }
    return found;
  });
  protected readonly caughtCount = computed(() => this.caughtMons().length);
  protected caughtAs(speciesId: number): string | null {
    const how = this.caught().get(this.byId().get(speciesId)?.id ?? -1);
    return how ? (how === 'own' ? 'Caught' : 'Caught, evolved since') : null;
  }

  /** Yours by the location they say they come from */
  private readonly metIn = computed(() => {
    const areas = new Map<number, ParsedPokemon[]>();
    for (const mon of this.caughtMons()) {
      areas.set(mon.metLocation, [...(areas.get(mon.metLocation) ?? []), mon]);
    }
    return [...areas].map(([id, mons]) => {
      const name = this.db.locationName(id);
      return { id, name, mons, places: this.allPlaces().filter((p) => inArea(p, id, name)) };
    });
  });

  /** One of the wild Pokémon of these places, or evolved from one */
  private isFrom(
    mon: ParsedPokemon,
    places: readonly (Place & { ids: ReadonlySet<number> })[],
  ): boolean {
    return places.some(({ ids, area, map, tables, gifts }) => {
      // What is given does not use the encounter. Elite Redux: its gifts are not told apart yet
      const met =
        area === undefined
          ? ids
          : speciesIn({ map, tables, gifts: gifts?.filter(([, battle]) => battle) });
      return [...met].some((id) => becomes(id, mon.speciesId, this.db));
    });
  }

  /** The areas something was caught in, in the order of the run; gifts and trades after */
  private readonly areas = computed(() => {
    const order = new Map(this.allPlaces().map((place, i) => [place.map, i]));
    const known = this.placesKnown();
    return this.metIn()
      .map(({ id, name, mons, places }) => {
        const species = [...new Set(mons.map((mon) => mon.speciesId))];
        return {
          id,
          // The starter of Radical Red comes from a place without a name
          name: name.includes('#') ? 'Other' : name,
          count: mons.length,
          map: places[0]?.map ?? null,
          maps: places.map((place) => place.map),
          sprites: species.slice(0, MAX_SPRITES),
          more: Math.max(0, species.length - MAX_SPRITES),
          names: species.map((s) => this.db.species.get(s)?.name ?? `#${s}`).join(', '),
          // A gift does not use the encounter of the area
          done: places.length > 0 && (!known || mons.some((mon) => this.isFrom(mon, places))),
          rank: order.get(places[0]?.map ?? '') ?? Infinity,
        };
      })
      .sort((a, b) => (a.rank === b.rank ? a.name.localeCompare(b.name) : a.rank - b.rank));
  });

  protected readonly captures = computed(() => {
    const query = plain(this.placeSearch());
    return this.areas().filter(
      ({ name, names }) => !query || plain(name).includes(query) || plain(names).includes(query),
    );
  });

  /** Picked here, else the Nuzlocke mode of the game (Elite Redux) */
  private readonly nuzlockePick = signal(storedFlag(NUZLOCKE_KEY));
  protected readonly nuzlocke = computed(() => this.nuzlockePick() ?? !!this.save()?.nuzlocke);
  protected setNuzlocke(on: boolean): void {
    this.nuzlockePick.set(on);
    storeFlag(NUZLOCKE_KEY, on);
  }
  /** Nuzlocke: the areas done fold away, apart from the gifts and trades */
  protected readonly doneCaptures = computed(() =>
    this.nuzlocke() ? this.captures().filter((area) => area.done) : [],
  );
  protected readonly otherCaptures = computed(() =>
    this.nuzlocke() ? this.captures().filter((area) => !area.done) : this.captures(),
  );
  protected readonly doneShown = signal(storedFlag(DONE_KEY) ?? true);
  protected showDone(shown: boolean): void {
    this.doneShown.set(shown);
    storeFlag(DONE_KEY, shown);
  }
  /** Nuzlocke: the places whose encounter was used */
  protected readonly donePlaces = computed<ReadonlySet<string>>(
    () =>
      new Set(this.nuzlocke() ? this.areas().flatMap((area) => (area.done ? area.maps : [])) : []),
  );
  /** Yours that come from the place shown */
  protected readonly fromPlace = computed(() => {
    const map = this.selectedPlace()?.map;
    const area = this.metIn().find(({ places }) => places.some((place) => place.map === map));
    return (area?.mons ?? []).map((mon) => ({
      key: pokemonKey(mon),
      speciesId: mon.speciesId,
      name: this.db.species.get(mon.speciesId)?.name ?? `#${mon.speciesId}`,
    }));
  });

  /** Where the Pokémon shown is found */
  protected readonly locations = computed(() => {
    const entry = this.selected();
    if (!entry) return [];
    return encountersOf(new Set([entry.id, ...entry.lookalikes]), this.allPlaces());
  });

  protected openPlace(map: string): void {
    this.placeName.set(map);
    this.mode.set('places');
    this.scrollToSheet();
  }

  protected openPokemon(speciesId: number): void {
    this.selectedId.set(speciesId);
    this.mode.set('pokemon');
    afterNextRender(() => this.select(speciesId, true), { injector: this.injector });
  }

  private scrollToSheet(): void {
    const sheet = this.sheet()?.nativeElement;
    if (sheet && (stacked() || sheet.getBoundingClientRect().top < 0)) {
      sheet.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    }
  }

  protected readonly moveGroups = computed(() => {
    const learnset = this.learnset();
    if (!learnset) return [];
    const query = plain(this.moveSearch());
    const shown = (moves: LearnsetMove[]) =>
      moves.filter(
        ({ move }) =>
          plain(move.name).includes(query) &&
          (!this.moveType() || move.type.name === this.moveType()) &&
          isOfKind(move, this.moveKind()),
      );
    return [
      { title: 'Level up', moves: shown(learnset.levelUp) },
      { title: 'TMs and HMs', moves: shown(learnset.tms) },
      { title: 'Move tutors', moves: shown(learnset.tutors) },
    ].filter((group) => group.moves.length);
  });
}

function storeFlag(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    // Storage unavailable: only lasts for this visit
  }
}

function storedFlag(key: string): boolean | null {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? null : stored === '1';
  } catch {
    return null;
  }
}

/** Phones and narrow windows: the sheet is under the list, out of sight (see dex.scss) */
const stacked = () => window.matchMedia?.('(width <= 900px)').matches ?? false;

/** IDs of what has this name, or else of all that contain it (null: nothing asked) */
function matching(
  list: ReadonlyMap<number, { name: string }>,
  text: string,
): ReadonlySet<number> | null {
  const query = plain(text);
  if (!query) return null;
  const named = [...list].map(([id, { name }]) => [id, plain(name)] as const);
  const exact = named.filter(([, name]) => name === query);
  const found = exact.length ? exact : named.filter(([, name]) => name.includes(query));
  return new Set(found.map(([id]) => id));
}
