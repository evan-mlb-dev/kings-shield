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
import type { Ability, MoveKind } from '../../services/pokemon.models';
import { GAME_NAMES } from '../../services/save-file-parser';
import { randomizedAbilityIds } from '../../shared/ability-randomizer';
import { buildsOf } from '../../shared/builds';
import { type DexEntry, dexEntries, matchups } from '../../shared/dex';
import {
  ENCOUNTER_METHODS,
  encountersOf,
  giftLabel,
  inStoryOrder,
  levelsOf,
  speciesIn,
} from '../../shared/encounters';
import { comboOf, hasCombo, speciesWithCombo } from '../../shared/elite-redux-combos';
import { type Combo, givableAbilities } from '../../shared/elite-redux-personality';
import { evolutionLine } from '../../shared/evolutions';
import { ArchetypeIcon } from '../../shared/icons/archetype-icon';
import { ItemIcon } from '../../shared/icons/item-icon';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';
import { TypeIcon } from '../../shared/icons/type-icon';
import { TypeSymbols } from '../../shared/icons/type-symbols';
import { learnersOf, type LearnsetMove, learnsetOf } from '../../shared/learnset';
import { isOfKind } from '../../shared/move-tags';
import { STAT_LABELS } from '../../shared/training';
import { typeColor } from '../../shared/type-colors';
import { TYPE_ORDER } from '../../shared/type-order';
import { ComboFilter } from '../../components/combo-filter/combo-filter';
import { MoveFilters } from '../../components/move-filters/move-filters';
import { MoveRow } from '../../components/move-row/move-row';
import { SortMenu, type SortOption } from '../../components/sort-menu/sort-menu';
import { RandomInnates } from '../../components/random-innates/random-innates';
import { GameStateService, MAX_TEAM_SIZE } from '../../states/game-state';
import { LevelCapState } from '../../states/level-cap';
import { SaveEditorSession } from '../../states/save-editor-session';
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
    ItemIcon,
    PokemonSprite,
    TypeIcon,
    TypeSymbols,
    MoveFilters,
    MoveRow,
    RandomInnates,
    RouterLink,
    SortMenu,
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
  protected readonly types = TYPE_ORDER;

  // ---------- Randomized run ----------
  /** Options of the run, once the data of its game is the one shown */
  private readonly randomizer = computed(() => {
    const save = this.gameState.pkmnData();
    return save && (save.game ?? 'radical-red') === this.db.game() ? save.randomizer : undefined;
  });
  /** Radical Red works its random moves and abilities out from the trainer ID: they can be shown */
  private readonly run = computed(() => {
    const save = this.gameState.pkmnData();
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
  /** What the run changes, and whether the sheet takes it into account */
  protected readonly runNote = computed(() => {
    const options = this.randomizer();
    if (!options) return null;
    const changed = [
      options.abilities && 'abilities',
      options.innates && 'innates',
      options.types && 'types',
      options.learnsets && 'learnsets',
    ].filter((name) => !!name);
    if (!changed.length) return null;
    const list = changed.join(', ').replace(/, (?=[^,]*$)/, ' and ');
    return this.run()
      ? { known: true, text: `Your run has random ${list}: they are the ones shown here.` }
      : {
          known: false,
          text: `Your run has random ${list}: this page shows the usual ones, yours are different.`,
        };
  });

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
    return [...new Set([...used].map((id) => this.db.abilities.get(id)?.name ?? ''))]
      .filter((name) => name)
      .sort((a, b) => a.localeCompare(b));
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
  protected readonly comboUnrestricted = signal(this.unrestricted());
  protected readonly comboAbilities = computed<readonly Ability[]>(() => {
    this.db.edition();
    const ids = this.comboUnrestricted()
      ? givableAbilities([...this.db.abilities.keys()], this.lastAbility())
      : [...new Set(this.all().flatMap((e) => this.abilityIdsOf(e)))];
    return ids
      .flatMap((id) => this.db.abilities.get(id) ?? [])
      .sort((a, b) => a.name.localeCompare(b.name));
  });
  private lastAbility(): number {
    return Math.max(...this.db.abilities.keys());
  }
  /** Unrestricted: where they go, by species */
  private readonly comboPlaces = computed(() => {
    const wanted = this.combo().map((a) => a.id);
    if (!wanted.length || !this.comboUnrestricted()) return null;
    // A Mega only lasts for the battle: it is the Pokémon itself that is edited
    const megas = new Set([...this.db.megas.values()].flatMap((forms) => [...forms.values()]));
    const species = [...this.db.species].filter(([id, s]) => s.dex && !megas.has(id));
    return speciesWithCombo(species, wanted, this.lastAbility());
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
  /** The ways the Pokémon shown can have them, with what comes along */
  protected readonly comboWays = computed(() => {
    const entry = this.selected();
    const places = this.comboPlaces();
    if (!entry || !places) return null;
    const last = this.lastAbility();
    return (places.get(entry.id) ?? []).map((placement) => {
      const combo = comboOf(entry.id, entry.species, placement, last);
      const parts = [...combo.picks].map(([target, id]) => ({
        place: target === 'ability' ? 'Ability' : `Innate ${target + 1}`,
        ability: this.db.abilities.get(id),
        wanted: placement.targets.includes(target),
      }));
      return { combo, parts };
    });
  });

  // ---------- Adding one to the save ----------
  protected readonly session = inject(SaveEditorSession);
  private readonly levelCap = inject(LevelCapState).cap;
  protected readonly teamFull = computed(
    () => (this.session.plannedTeam() ?? this.session.save()?.team ?? []).length >= MAX_TEAM_SIZE,
  );
  /** Waits for the innates of the run to be made random */
  protected readonly asking = linkedSignal<Combo | null>(() => {
    this.comboWays();
    return null;
  });
  protected readonly message = signal<{ ok: boolean; text: string } | null>(null);
  private readonly hideMessage = effect((onCleanup) => {
    if (!this.message()) return;
    const timer = setTimeout(() => this.message.set(null), 8000);
    onCleanup(() => clearTimeout(timer));
  });

  protected addWith(combo: Combo): void {
    if (this.session.save()?.run?.innates === false) this.asking.set(combo);
    else this.addNow(combo);
  }

  protected answer(yes: boolean): void {
    const combo = this.asking();
    this.asking.set(null);
    if (!yes || !combo) return;
    try {
      this.session.setRun({ innates: true });
    } catch (error) {
      this.message.set({ ok: false, text: (error as Error).message });
      return;
    }
    this.addNow(combo);
  }

  private addNow(combo: Combo): void {
    const entry = this.selected();
    if (!entry) return;
    try {
      const wanted = this.combo().map((a) => a.id);
      const { inTeam } = this.session.addWithCombo(entry.id, this.levelCap(), combo, wanted);
      // Its innates can then be seen and changed in the editor
      this.unrestricted.set(true);
      const where = inTeam ? 'joined your team' : 'went to the PC: your team is full';
      this.message.set({ ok: true, text: `${entry.name} ${where}.` });
    } catch (error) {
      this.message.set({ ok: false, text: (error as Error).message });
    }
  }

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

  protected readonly statRows = computed(() => {
    const entry = this.selected();
    if (!entry) return [];
    return STATS.map(([key, label]) => {
      const value = entry.stats[key];
      return {
        label,
        value,
        percent: Math.min(100, (value / MAX_STAT) * 100),
        hue: Math.round(Math.min(1, value / 150) * 170),
      };
    });
  });

  protected readonly smogonUrl = computed(() => {
    const path = this.selected()?.species.smogonPath;
    return path ? `https://www.smogon.com/dex/${path}` : null;
  });

  protected readonly abilities = computed<DexAbility[]>(() => {
    const entry = this.selected();
    if (!entry) return [];
    const ids = randomizedAbilityIds(entry.species.abilityIds, entry.id, this.randomAbilities());
    const seen = new Set<number>();
    return [1, 2, 0].flatMap((slot) => {
      const ability = this.db.abilities.get(ids[slot]);
      if (!ability || seen.has(ability.id)) return [];
      seen.add(ability.id);
      return [{ ability, slot }];
    });
  });
  protected readonly innates = computed<Ability[]>(() =>
    (this.selected()?.species.innateIds ?? [])
      .map((id) => this.db.abilities.get(id))
      .filter((a): a is Ability => !!a),
  );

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
    return matchups(entry.species.types, effects, this.db.types);
  });

  protected readonly builds = computed(() => {
    const entry = this.selected();
    return entry ? buildsOf(entry.id, this.db) : [];
  });
  /** Place of the build shown */
  protected readonly buildIndex = linkedSignal(() => this.builds() && 0);
  protected readonly build = computed(() => this.builds()[this.buildIndex()] ?? null);
  /** "+SpA −Atk" */
  protected readonly natureEffect = computed(() => {
    const nature = this.build()?.nature;
    const label = (stat?: string | null) => STAT_LABELS.find(([key]) => key === stat)?.[1];
    const up = label(nature?.increasedStat);
    const down = label(nature?.decreasedStat);
    return up && down ? `+${up} −${down}` : '';
  });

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
    return entry ? learnsetOf(entry.id, this.db, this.randomMoves()) : null;
  });

  /** Types of the moves it learns, its own first */
  protected readonly moveTypes = computed(() => {
    const learnset = this.learnset();
    if (!learnset) return [];
    const own = this.selected()?.types ?? [];
    const { levelUp, tms, tutors } = learnset;
    const found = new Set([...levelUp, ...tms, ...tutors].map((l) => l.move.type.name));
    return [
      ...own.filter((t) => found.has(t)),
      ...TYPE_ORDER.filter((t) => found.has(t) && !own.includes(t)),
    ];
  });

  // ---------- Locations ----------
  /** Browsing by Pokémon, or route by route */
  protected readonly mode = linkedSignal<'pokemon' | 'places'>(() =>
    this.place() && this.hasEncounters() ? 'places' : 'pokemon',
  );
  protected readonly hasEncounters = computed(
    () => this.db.game() && this.db.encounters.length > 0,
  );
  protected readonly placeSearch = signal('');

  private readonly allPlaces = computed(() => {
    this.db.game();
    return inStoryOrder(this.db.encounters).map((place) => {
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
    for (const battle of [0, 1]) {
      const slots = (place.gifts ?? [])
        .filter(
          ([id, b], i, all) =>
            b === battle &&
            typed(id) &&
            all.findIndex(([other, ob]) => other === id && ob === b) === i,
        )
        .map(([id]) => ({ id, name: name(id), levels: '', chance: null }));
      if (slots.length) groups.push({ how: giftLabel(battle), slots });
    }
    return groups;
  });

  /** Where the Pokémon shown is found */
  protected readonly locations = computed(() => {
    const entry = this.selected();
    if (!entry) return [];
    return encountersOf(new Set([entry.id, ...entry.lookalikes]), inStoryOrder(this.db.encounters));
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
