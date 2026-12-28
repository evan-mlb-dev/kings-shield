import { ScrollingModule } from '@angular/cdk/scrolling';
import {
  afterNextRender,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AccountPanel } from '../../components/account-panel/account-panel';
import { BuildCard } from '../../components/build-card/build-card';
import { BuildForm } from '../../components/build-form/build-form';
import { BuildVotesComponent } from '../../components/build-votes/build-votes';
import { ComboFilter } from '../../components/combo-filter/combo-filter';
import { ComboWays } from '../../components/combo-ways/combo-ways';
import { SortMenu } from '../../components/sort-menu/sort-menu';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import { BuildsApi } from '../../services/builds-api';
import type { Ability } from '../../services/pokemon.models';
import type { GameId, ParsedPokemon } from '../../services/save-file-parser';
import { dexEntries } from '../../shared/dex';
import { comboPlacesOf, hasCombo, lastAbilityOf } from '../../shared/elite-redux-combos';
import { givableAbilities } from '../../shared/elite-redux-personality';
import { levelReached } from '../../shared/evolutions';
import { learnersOf } from '../../shared/learnset';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';
import { TypeIcon } from '../../shared/icons/type-icon';
import {
  capStep,
  ELITE_REDUX_CAP_OPTIONS,
  ELITE_REDUX_CAPS,
  levelCapsOf,
} from '../../shared/level-caps';
import { abilitiesOf } from '../../shared/shared-builds';
import { AccountState } from '../../states/account';
import { BuildLoader } from '../../states/build-loader';
import { approvalOf, BuildsState, type ListedBuild, scoreOf } from '../../states/builds';
import { GameStateService, MAX_TEAM_SIZE, pokemonKey } from '../../states/game-state';
import { LevelCapState } from '../../states/level-cap';
import { SaveEditorSession } from '../../states/save-editor-session';

const GAME_NAMES: Readonly<Record<GameId, string>> = {
  'radical-red': 'Radical Red',
  unbound: 'Unbound',
  'elite-redux': 'Elite Redux',
  'renegade-platinum': 'Renegade Platinum',
  'run-and-bun': 'Run & Bun',
  'emerald-kaizo': 'Emerald Kaizo',
  'emerald-imperium': 'Emerald Imperium',
  'emerald-seaglass': 'Emerald Seaglass',
  'soul-gold': 'SoulGold',
};
const MAX_TYPES = 2;

const plain = (text: string) =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const CAPS_KEY = 'king_shield_builds_caps';

/** The level cap filter, kept from one visit to the next */
interface PickedCaps {
  /** Elite Redux: place in ELITE_REDUX_CAP_OPTIONS */
  option: number;
  byGame: Partial<Record<GameId, number>>;
}

function storedCaps(): PickedCaps {
  const usual = { option: ELITE_REDUX_CAP_OPTIONS.indexOf('Elite'), byGame: {} };
  try {
    const { option, byGame } = JSON.parse(localStorage.getItem(CAPS_KEY) ?? '{}');
    return { option: ELITE_REDUX_CAPS[option] ? option : usual.option, byGame: byGame ?? {} };
  } catch {
    return usual;
  }
}

/** A Pokémon of the list, with its builds */
interface Mon {
  id: number;
  dex: number;
  name: string;
  types: readonly string[];
  /** Those of its Megas too; none: it is there for the combo */
  builds: readonly ListedBuild[];
  /** With a combo: has it without random abilities nor innates */
  natural: boolean;
}

type Row =
  | { id: string; kind: 'mon'; mon: Mon }
  | { id: string; kind: 'build'; mon: Mon; build: ListedBuild }
  | { id: string; kind: 'heading'; text: string };

/** Builds of the player and of the community, for the game of the loaded save */
@Component({
  selector: 'app-builds-page',
  imports: [
    ScrollingModule,
    AccountPanel,
    BuildCard,
    BuildForm,
    BuildVotesComponent,
    ComboFilter,
    ComboWays,
    PokemonSprite,
    RouterLink,
    SortMenu,
    TypeIcon,
  ],
  templateUrl: './builds.html',
  // The same list as the Dex
  styleUrls: ['../dex/dex.scss', './builds.scss'],
})
export class BuildsPage {
  protected readonly api = inject(BuildsApi);
  protected readonly builds = inject(BuildsState);
  private readonly db = inject(PokemonDb);
  private readonly session = inject(SaveEditorSession);
  private readonly loader = inject(BuildLoader);
  private readonly gameState = inject(GameStateService);
  protected readonly gameName = computed(() => GAME_NAMES[this.db.game()]);

  private readonly load = effect(() => {
    this.db.game();
    untracked(() => void this.builds.load());
  });

  // ---------- List ----------
  protected readonly categories = [
    { label: 'Legal', value: false, title: 'Only what the Pokémon gets by itself' },
    { label: 'Unrestricted', value: true, title: 'With any ability, innate or move' },
  ];
  /** null: both */
  protected readonly category = signal<boolean | null>(null);
  protected readonly types = computed(() => this.db.typeList().map(({ name }) => name));
  protected readonly name = signal('');
  protected readonly abilityName = linkedSignal(() => this.db.game() && '');
  protected readonly moveName = linkedSignal(() => this.db.game() && '');
  protected readonly pickedTypes = signal<readonly string[]>([]);
  protected readonly combo = linkedSignal<readonly Ability[]>(() => {
    this.db.game();
    return [];
  });
  private readonly runCaps = computed(() =>
    levelCapsOf(this.db.game(), this.gameState.pkmnData(), this.db),
  );
  /** Elite Redux: its level caps depend on an option of the run */
  protected readonly capOptions = computed(() =>
    this.db.game() === 'elite-redux' ? ELITE_REDUX_CAP_OPTIONS : [],
  );
  private readonly pickedCaps = signal(storedCaps());
  /** Place of the option shown */
  protected readonly capOption = computed(() => this.pickedCaps().option);
  protected readonly caps = computed(() =>
    this.capOptions().length ? [...new Set(ELITE_REDUX_CAPS[this.capOption()])] : this.runCaps(),
  );
  /** null: any */
  protected readonly cap = computed(() => {
    const cap = this.pickedCaps().byGame[this.db.game()];
    return cap !== undefined && this.caps().includes(cap) ? cap : null;
  });

  protected pickCapOption(option: number): void {
    this.pickCap(null);
    this.keepCaps({ ...this.pickedCaps(), option });
  }

  protected pickCap(cap: number | null): void {
    const { option, byGame } = this.pickedCaps();
    this.keepCaps({ option, byGame: { ...byGame, [this.db.game()]: cap ?? undefined } });
  }

  private keepCaps(picked: PickedCaps): void {
    this.pickedCaps.set(picked);
    try {
      localStorage.setItem(CAPS_KEY, JSON.stringify(picked));
    } catch {
      // Storage unavailable: only until the page is left
    }
  }

  private readonly levelCap = inject(LevelCapState).cap;
  protected readonly currentCap = computed(() =>
    // Not with the option of another run
    this.caps().join() === this.runCaps().join() ? capStep(this.levelCap(), this.caps()) : null,
  );

  /** Abilities and innates of the builds */
  protected readonly abilities = computed(() => {
    const used = this.builds.listed().flatMap(abilitiesOf);
    return [...new Map(used.map((a) => [a.id, a])).values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  });
  protected readonly moveNames = computed(() =>
    [...new Set(this.builds.listed().flatMap((b) => b.moves.map((m) => m.name)))].sort(),
  );
  protected readonly hasInnates = computed(() => this.db.game() === 'elite-redux');

  protected readonly sorts = [
    { key: 'dex', label: 'Pokédex', order: 'By number' },
    { key: 'name', label: 'Name', order: 'A to Z' },
    { key: 'top', label: 'Top rated', order: 'Best votes first' },
    { key: 'new', label: 'Latest', order: 'Newest build first' },
    { key: 'cap', label: 'Level cap', order: 'Lowest first' },
  ];
  protected readonly sort = signal('dex');
  protected readonly rowId = (_: number, row: Row) => row.id;

  protected readonly visible = computed<ListedBuild[]>(() => {
    const category = this.category();
    const [text, ability, move] = [this.name(), this.abilityName(), this.moveName()].map(plain);
    const types = this.pickedTypes();
    const combo = this.combo();
    const cap = this.cap();
    const caps = this.caps();
    return this.builds.listed().filter((b) => {
      const abilities = abilitiesOf(b);
      return (
        (category === null || b.build.unrestricted === category) &&
        [b.species, b.build.title, b.build.author].some((t) => plain(t).includes(text)) &&
        abilities.some((a) => plain(a.name).includes(ability)) &&
        b.moves.some((m) => plain(m.name).includes(move)) &&
        types.every((t) => b.types.includes(t)) &&
        combo.every((wanted) => abilities.some((a) => a.id === wanted.id)) &&
        (cap === null || capStep(b.build.level_cap, caps) === cap)
      );
    });
  });

  /** The Pokémon of these builds */
  protected readonly mons = computed<Mon[]>(() => {
    const bySpecies = new Map<number, ListedBuild[]>();
    for (const shown of this.visible()) {
      const id = shown.base ?? shown.build.species;
      const builds = bySpecies.get(id);
      if (builds) builds.push(shown);
      else bySpecies.set(id, [shown]);
    }
    const wanted = this.combo().map((a) => a.id);
    const mons = [...bySpecies].flatMap(([id, builds]): Mon[] => {
      const species = this.db.species.get(id);
      if (!species) return [];
      const { name, dex = 0 } = species;
      const types = species.types.map((t) => t.name);
      const natural = !!wanted.length && hasCombo(species, wanted);
      return [{ id, dex, name, types, builds, natural }];
    });
    const lowest = (mon: Mon) => Math.min(...mon.builds.map((b) => b.build.level_cap));
    const latest = (mon: Mon) =>
      mon.builds.reduce((date, b) => (b.build.created_at > date ? b.build.created_at : date), '');
    // Not voted for, or not posted: 0
    const best = (mon: Mon) => Math.max(...mon.builds.map((b) => scoreOf(b.online)));
    const byDex = (a: Mon, b: Mon) => a.dex - b.dex || a.id - b.id;
    const orders: Record<string, (a: Mon, b: Mon) => number> = {
      dex: byDex,
      name: (a, b) => a.name.localeCompare(b.name),
      new: (a, b) => latest(b).localeCompare(latest(a)) || byDex(a, b),
      top: (a, b) => best(b) - best(a) || byDex(a, b),
      cap: (a, b) => lowest(a) - lowest(b) || byDex(a, b),
    };
    return mons.sort(orders[this.sort()]);
  });

  // ---------- The Pokémon that can have the combo ----------
  /** Those of the Pokémon, and unless only Legal is wanted those random ones can be */
  protected readonly comboAbilities = computed<readonly Ability[]>(() => {
    this.db.game();
    this.db.edition();
    const own = [...this.db.species.values()].flatMap((s) => [
      ...s.abilityIds,
      ...(s.innateIds ?? []),
    ]);
    const given =
      this.category() === false
        ? []
        : givableAbilities([...this.db.abilities.keys()], lastAbilityOf(this.db));
    return [...new Set([...own, ...given])]
      .flatMap((id) => this.db.abilities.get(id) ?? [])
      .sort((a, b) => a.name.localeCompare(b.name));
  });
  /** With random abilities and innates: where they go, by species */
  protected readonly comboPlaces = computed(() => {
    const wanted = this.combo().map((a) => a.id);
    return wanted.length && this.category() !== false ? comboPlacesOf(this.db, wanted) : null;
  });
  private readonly learners = computed(() => {
    this.db.game();
    const move = plain(this.moveName());
    if (!move) return null;
    const ids = [...this.db.moves].filter(([, m]) => plain(m.name).includes(move));
    return learnersOf(new Set(ids.map(([id]) => id)), this.db);
  });
  /** Without a build. With the other filters too, those that have it by themselves first */
  protected readonly comboMons = computed<Mon[]>(() => {
    const wanted = this.combo().map((a) => a.id);
    if (!wanted.length) return [];
    const listed = new Set(this.mons().map((mon) => mon.id));
    const places = this.comboPlaces();
    const [text, ability] = [this.name(), this.abilityName()].map(plain);
    const types = this.pickedTypes();
    const learners = this.learners();
    const cap = this.cap();
    const found = dexEntries(this.db).flatMap((entry): Mon[] => {
      const { species, id, dex, name, types: itsTypes } = entry;
      const natural = this.category() !== true && hasCombo(species, wanted);
      const own = [...species.abilityIds, ...(species.innateIds ?? [])];
      const fits =
        !listed.has(id) &&
        (natural || !!places?.has(id)) &&
        plain(name).includes(text) &&
        types.every((t) => itsTypes.includes(t)) &&
        (!ability ||
          own.some((a) => plain(this.db.abilities.get(a)?.name ?? '').includes(ability))) &&
        (!learners || learners.has(id)) &&
        // Evolved by then
        (cap === null || levelReached(id, this.db) <= cap);
      return fits ? [{ id, dex, name, types: itsTypes, builds: [], natural }] : [];
    });
    return found.sort((a, b) => Number(b.natural) - Number(a.natural));
  });

  /** Looking for abilities: the builds that have them are listed, instead of the Pokémon */
  protected readonly byBuild = computed(() => !!plain(this.abilityName()) || !!this.combo().length);

  protected readonly rows = computed<Row[]>(() => {
    const row = (mon: Mon): Row => ({ id: `mon:${mon.id}`, kind: 'mon', mon });
    if (!this.byBuild()) return this.mons().map(row);
    const builds = this.mons().flatMap((mon) =>
      mon.builds.map((build): Row => ({
        id: `build:${build.build.id}`,
        kind: 'build',
        mon,
        build,
      })),
    );
    if (!this.combo().length) return builds;
    const others = this.comboMons();
    const text = others.length
      ? `${others.length} ${builds.length ? 'more ' : ''}Pokémon can have this combo`
      : `No ${builds.length ? 'other ' : ''}Pokémon can have this combo with these filters`;
    return [...builds, { id: 'heading', kind: 'heading', text }, ...others.map(row)];
  });

  protected readonly filtered = computed(
    () =>
      this.category() !== null ||
      this.cap() !== null ||
      !!(this.name() || this.abilityName() || this.moveName()) ||
      !!(this.pickedTypes().length || this.combo().length),
  );

  protected clearFilters(): void {
    this.category.set(null);
    this.pickCap(null);
    this.name.set('');
    this.abilityName.set('');
    this.moveName.set('');
    this.pickedTypes.set([]);
    this.combo.set([]);
  }

  protected toggleType(type: string): void {
    this.pickedTypes.update((types) =>
      types.includes(type) ? types.filter((t) => t !== type) : [...types, type].slice(-MAX_TYPES),
    );
  }

  // ---------- The Pokémon shown ----------
  private readonly pickedId = signal<number | null>(null);
  protected readonly selected = computed<Mon | null>(() => {
    const mons = [...this.mons(), ...this.comboMons()];
    return mons.find((mon) => mon.id === this.pickedId()) ?? mons[0] ?? null;
  });
  private readonly pickedBuild = signal<number | null>(null);
  /** Its builds, the one picked in the list first */
  protected readonly shownBuilds = computed(() => {
    const isPicked = (b: ListedBuild) => Number(b.build.id === this.pickedBuild());
    return [...(this.selected()?.builds ?? [])].sort((a, b) => isPicked(b) - isPicked(a));
  });
  protected isSelected(row: Row): boolean {
    if (this.writing() || row.kind === 'heading' || row.mon.id !== this.selected()?.id)
      return false;
    return row.kind === 'mon' || row.build === this.shownBuilds()[0];
  }
  /** Back from Google: works once, so it is then taken out of the address */
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;
  protected readonly fromGoogle = signal({
    verifier: this.query.get('neon_auth_session_verifier'),
    failed: this.query.has('error'),
  });
  protected readonly account = inject(AccountState).account;
  /** In the place of the builds */
  protected readonly writing = signal<'build' | 'account' | 'author' | null>(
    this.api.open && (this.fromGoogle().verifier || this.fromGoogle().failed) ? 'account' : null,
  );
  private readonly router = inject(Router);
  private readonly forgetGoogle = afterNextRender(() => {
    if (!this.writing()) return;
    this.fromGoogle.set({ verifier: null, failed: false });
    const queryParams = { neon_auth_session_verifier: null, error: null, error_description: null };
    void this.router.navigate([], {
      queryParams,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  });

  protected select(row: Row, sheet: HTMLElement): void {
    if (row.kind === 'heading') return;
    this.pickedId.set(row.mon.id);
    this.pickedBuild.set(row.kind === 'build' ? row.build.build.id : null);
    this.writing.set(null);
    // Under the list on narrow screens
    if (matchMedia('(width <= 900px)').matches) {
      sheet.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
    }
  }

  protected written(result: { id: number; posted: boolean } | null): void {
    this.writing.set(null);
    if (!result) return;
    this.open(result.id);
    this.message.set({
      ok: true,
      text: result.posted
        ? 'Thank you! Your build is posted: everyone can see it. It is saved here too.'
        : 'Build saved in this browser. It is also in the Save Editor.',
    });
  }

  /** On the page of its Pokémon, first */
  private open(id: number): void {
    if (!this.visible().some((b) => b.build.id === id)) this.clearFilters();
    const mon = this.mons().find((m) => m.builds.some((b) => b.build.id === id));
    this.pickedId.set(mon?.id ?? null);
    this.pickedBuild.set(id);
  }

  protected readonly scoreOf = scoreOf;
  protected readonly approvalOf = approvalOf;
  /** Whose builds are listed in the place of the Pokémon */
  protected readonly author = signal('');
  /** Mine under my account, or those of the author */
  protected readonly sheetBuilds = computed(() => {
    const own = this.writing() === 'account';
    return this.builds.all().filter((b) => (own ? b.mine : b.build.author === this.author()));
  });
  protected readonly followed = computed(() => this.builds.followed().includes(this.author()));
  /** Not myself: mine are in the Save Editor already */
  protected readonly canFollow = computed(
    () => this.followed() || this.sheetBuilds().some((b) => !b.mine),
  );
  protected showAuthor(author: string, sheet: HTMLElement): void {
    this.author.set(author);
    this.writing.set('author');
    sheet.scrollIntoView?.({ block: 'nearest' });
  }
  protected show({ build }: ListedBuild): void {
    this.open(build.id);
    this.writing.set(null);
  }

  protected remove({ build }: ListedBuild): void {
    this.builds.remove(build.id);
    this.message.set({ ok: true, text: `"${build.title}" removed from your builds.` });
  }

  // ---------- Into the save ----------
  protected readonly canEdit = computed(() => {
    const save = this.session.save();
    return !!save && (save.game ?? 'radical-red') === this.db.game();
  });
  protected readonly teamFull = computed(
    () => (this.session.plannedTeam() ?? this.session.save()?.team ?? []).length >= MAX_TEAM_SIZE,
  );
  /** Those that can take the builds shown */
  protected readonly owned = computed(() => {
    const species = this.selected()?.id;
    const { team, pc } = this.session.editable();
    const of = (mons: ParsedPokemon[], where: string) =>
      mons.filter((p) => p.speciesId === species).map((mon) => ({ mon, where }));
    return [...of(team, 'Team'), ...of(pc, 'PC')].map((o) => ({ ...o, key: pokemonKey(o.mon) }));
  });

  protected readonly message = signal<{ ok: boolean; text: string; edited?: boolean } | null>(null);
  private readonly hideMessage = effect((onCleanup) => {
    if (!this.message()) return;
    const timer = setTimeout(() => this.message.set(null), 12000);
    onCleanup(() => clearTimeout(timer));
  });

  /** For a Mega, one that holds the stone */
  protected addToSave(shown: ListedBuild, mon: Mon): void {
    this.edit(() => {
      const { inTeam, notes } = this.loader.add(shown);
      const where = inTeam ? 'joined your team' : 'went to the PC: your team is full';
      return [`${mon.name} ${where}`, ...notes];
    });
  }

  protected loadOn(parsed: ParsedPokemon, shown: ListedBuild, mon: Mon): void {
    this.edit(() => {
      const { key, notes } = this.loader.load(parsed, shown);
      this.session.lastAdded.set(key); // The one the Save Editor opens on
      return [`${parsed.nickname || mon.name} has this build`, ...notes];
    });
  }

  private edit(action: () => string[]): void {
    try {
      this.message.set({ ok: true, edited: true, text: `${action().join('. ')}.` });
    } catch (error) {
      this.message.set({ ok: false, text: (error as Error).message });
    }
  }
}
