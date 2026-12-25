import {
  CdkDrag,
  CdkDragDrop,
  CdkDragHandle,
  CdkDragPlaceholder,
  CdkDragPreview,
  CdkDropList,
  CdkDropListGroup,
} from '@angular/cdk/drag-drop';
import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  linkedSignal,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { AbilityTip } from '../../components/ability-tip/ability-tip';
import { CalcField } from '../../components/calc-field/calc-field';
import { CalcFighter } from '../../components/calc-fighter/calc-fighter';
import { CalcReadiness } from '../../components/calc-readiness/calc-readiness';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import { ItemIcon } from '../../shared/icons/item-icon';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';
import { TypeIcon } from '../../shared/icons/type-icon';
import { TrainerIcon } from '../../shared/icons/trainer-icon';
import {
  CalcState,
  type Entrant,
  scoreOf,
  siteKey,
  SQUAD_SIZE,
  toneOf,
  type Verdict,
  wholePercents,
} from '../../states/calc';
import { MovableSections } from '../../states/movable-sections';
import { ClearPriorities } from '../../components/priority-menu/clear-priorities';
import { PriorityBadge } from '../../components/priority-menu/priority-badge';
import { PriorityMenu } from '../../components/priority-menu/priority-menu';
import { CheckIcon } from '../../shared/icons/check-icon';
import type { Item } from '../../services/pokemon.models';
import { GAME_NAMES } from '../../services/save-file-parser';
import {
  canEnter,
  type ColumnId,
  DEFAULT_LAYOUT,
  moveSection,
  parseLayout,
  type SectionId,
  SECTIONS,
  shownLayout,
  storeLayout,
} from './calc-layout';

const FOLDED_KEY = 'king_shield_calc_readiness_folded';
const LARGE_KEY = 'king_shield_calc_readiness_large';
const LAYOUT_KEY = 'king_shield_calc_layout';

const PHONE = '(width <= 700px)';
/** Where two columns fit: the same as in calc.scss */
const DESKTOP = '(width >= 1200px), ((width >= 900px) and (height >= 1000px))';

/** Battle Readiness alone over the whole width, when maximized */
interface Column {
  id: ColumnId | 'top';
  ids: readonly SectionId[];
}

/** What everything needs to be seen at once, in px */
const WIDE = { width: 1480, height: 704 };
/** The same with the sections one under the other, for a window higher than wide */
const TALL = { width: 1000, height: 1200 };

@Component({
  selector: 'app-calc-page',
  imports: [
    PriorityBadge,
    PriorityMenu,
    ClearPriorities,
    CheckIcon,
    CdkDrag,
    CdkDragHandle,
    CdkDragPlaceholder,
    CdkDragPreview,
    CdkDropList,
    CdkDropListGroup,
    NgTemplateOutlet,
    AbilityTip,
    CalcField,
    CalcFighter,
    CalcReadiness,
    ItemIcon,
    PokemonSprite,
    TrainerIcon,
    TypeIcon,
  ],
  templateUrl: './calc.html',
  styleUrl: './calc.scss',
  host: {
    '(document:click)': 'closeList($event)',
    '(document:keydown.escape)': 'listOpen.set(false)',
  },
})
export class CalcPage {
  protected readonly state = inject(CalcState);
  protected readonly gameName = computed(() => GAME_NAMES[this.state.game()]);
  private readonly db = inject(PokemonDb);

  // ---------- Trainers ----------
  protected readonly trainerSearch = signal('');
  /** The list of the trainers, under the name of the one shown */
  protected readonly listOpen = signal(false);

  protected readonly groups = computed(() => {
    const words = this.trainerSearch().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = this.state.trainers().flatMap((trainer, index) => {
      const team = trainer.party.map((mon) => this.db.species.get(mon.species)?.name ?? '');
      const text = [trainer.name, trainer.place, ...team].join(' ').toLowerCase();
      const random = this.state.isRandom(trainer);
      return words.every((word) => text.includes(word)) && this.state.isListed(trainer)
        ? [{ index, trainer, random, beaten: this.state.isBeaten(trainer) }]
        : [];
    });
    // The random ones apart, after the bosses of the same part of the game
    rows.sort((a, b) => +a.random - +b.random);
    return this.state.splits().flatMap(({ cap, boss }, split) => {
      const inSplit = rows.filter((row) => row.trainer.split === split);
      return inSplit.length ? [{ cap, boss, split, rows: inSplit }] : [];
    });
  });

  private readonly opponent = viewChild<ElementRef<HTMLElement>>('opponent');
  private readonly search = viewChild<ElementRef<HTMLElement>>('search');

  protected closeList({ target }: Event): void {
    const head = this.opponent()?.nativeElement.querySelector('.opponent-head');
    const list = this.opponent()?.nativeElement.querySelector('.trainers');
    // A row that was just clicked may be gone: only what is still on the page counts
    const inside = [head, list].some((part) => part?.contains(target as Node));
    if (!inside) this.listOpen.set(false);
  }

  protected pickTrainer(index: number): void {
    this.state.trainerIndex.set(index);
    this.listOpen.set(false);
  }

  /** On a wide screen the page is drawn for these sizes, then brought to those of the screen */
  protected readonly fit = signal({ zoom: 1, height: WIDE.height, tall: false });

  private measure(): void {
    this.desktop.set(matchMedia(DESKTOP).matches);
    const ui =
      Number(getComputedStyle(document.documentElement).getPropertyValue('--ui-zoom')) || 1;
    const header = document.querySelector('app-header')?.getBoundingClientRect().height ?? 0;
    // One pixel less: rounded up, the page would get a scrollbar
    const [width, height] = [innerWidth / ui, (innerHeight - header - 1) / ui];
    const zoomOf = (design: typeof WIDE) => Math.min(width / design.width, height / design.height);
    // The arrangement that shows everything the largest
    const tall = zoomOf(TALL) > zoomOf(WIDE);
    const design = tall ? TALL : WIDE;
    // Under that the text is too small: the page scrolls
    const clamped = Math.max(0.7, Math.min(1.3, zoomOf(design)));
    this.fit.set({ zoom: clamped, height: Math.max(design.height, height / clamped), tall });
  }

  // ---------- Where the sections are ----------
  private readonly injector = inject(Injector);
  private readonly page = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly movable = inject(MovableSections);
  protected readonly sections = SECTIONS;
  protected readonly folded = signal(read(FOLDED_KEY) === '1');
  protected readonly large = signal(read(LARGE_KEY) === '1');
  private readonly chosen = signal(parseLayout(read(LAYOUT_KEY)));
  protected readonly layout = computed(() => shownLayout(this.chosen(), this.folded()));
  /** A section is being dragged */
  protected readonly lifted = signal(false);
  private readonly desktop = signal(matchMedia(DESKTOP).matches);
  protected readonly single = computed(() => !this.desktop() || this.fit().tall);
  private readonly onTop = computed(() => !this.single() && this.large() && !this.folded());

  protected readonly columns = computed<Column[]>(() => {
    const { wide, side, stack, flipped } = this.layout();
    if (this.single()) return [{ id: 'stack', ids: stack }];
    const both: Column[] = [
      { id: 'wide', ids: this.onTop() ? wide.filter((id) => id !== 'ready') : wide },
      { id: 'side', ids: side },
    ];
    if (flipped) both.reverse();
    return this.onTop() ? [{ id: 'top', ids: ['ready'] }, ...both] : both;
  });

  protected fold(folded: boolean): void {
    this.folded.set(folded);
    write(FOLDED_KEY, folded ? '1' : '0');
    this.refocus('ready', '.minimize');
  }

  protected enlarge(large: boolean): void {
    this.large.set(large);
    write(LARGE_KEY, large ? '1' : '0');
    this.refocus('ready', '.resize');
  }

  /** null: as they are at first */
  protected setLayout(layout: typeof DEFAULT_LAYOUT | null): void {
    this.chosen.set(layout ?? DEFAULT_LAYOUT);
    write(LAYOUT_KEY, storeLayout(this.chosen()));
  }

  private place(id: SectionId, column: ColumnId, index: number): void {
    // Battle Readiness is out of its column while it is maximized
    const hidden = column === 'wide' && this.onTop() ? this.layout().wide.indexOf('ready') : -1;
    const at = hidden >= 0 && index >= hidden ? index + 1 : index;
    this.setLayout(moveSection(this.layout(), id, column, at));
  }

  protected readonly mayEnter = (
    { data }: CdkDrag<SectionId>,
    { data: column }: CdkDropList<Column['id']>,
  ) => column !== 'top' && canEnter(this.layout(), data, column);

  protected drop({
    item,
    container,
    currentIndex,
  }: CdkDragDrop<Column['id'], Column['id'], SectionId>): void {
    if (container.data !== 'top') this.place(item.data, container.data, currentIndex);
  }

  /** The arrow keys, for those who do not drag */
  protected nudge(event: KeyboardEvent, id: SectionId, { id: column, ids }: Column): void {
    const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    const aside = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
    if (column === 'top' || (!by && !aside)) return;
    event.preventDefault();
    const index = ids.indexOf(id);
    if (by) {
      if (index + by in ids) this.place(id, column, index + by);
    } else {
      const other = this.columns().find((c) => c.id !== 'top' && c.id !== column);
      const toRight = this.columns().at(-1) === other;
      if (!other || toRight !== (event.key === 'ArrowRight')) return;
      this.place(id, other.id as ColumnId, Math.min(index, other.ids.length));
    }
    this.refocus(id, '.grip');
  }

  /** A section that changes column is drawn again: the focus follows it */
  private refocus(id: SectionId, button: string): void {
    afterNextRender(
      () =>
        this.page.nativeElement
          .querySelector<HTMLElement>(`[data-section="${id}"] ${button}`)
          ?.focus({ preventScroll: true }),
      { injector: this.injector },
    );
  }

  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  constructor() {
    const resized = () => this.measure();
    afterNextRender(() => {
      this.measure();
      addEventListener('resize', resized);
    });
    inject(DestroyRef).onDestroy(() => removeEventListener('resize', resized));

    // Ready to type, except on touch screens where the keyboard would cover the list
    afterRenderEffect(() => {
      if (matchMedia('(hover: hover)').matches) {
        this.search()?.nativeElement.focus({ preventScroll: true });
      }
    });
    // Keeps the chosen trainer in view, unless it already is
    afterRenderEffect(() => {
      this.state.trainerIndex();
      this.groups();
      const list = this.list()?.nativeElement;
      const row = list?.querySelector<HTMLElement>('.trainer.active');
      if (!list || !row) return;
      const top = row.offsetTop - list.scrollTop;
      if (top < 30 || top + row.offsetHeight > list.clientHeight) {
        list.scrollTop = row.offsetTop - list.clientHeight / 2;
      }
    });
  }

  protected scrollTo(id: SectionId): void {
    this.page.nativeElement
      .querySelector(`[data-section="${id}"]`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // ---------- Phones: one section at a time ----------
  protected readonly panels = [
    { id: 'duel', label: 'Duel' },
    { id: 'mine', label: 'Picks' },
    { id: 'ready', label: 'Readiness' },
    { id: 'field', label: 'Field' },
  ] as const;
  protected readonly panel = signal<SectionId>('duel');
  protected readonly phone = (): boolean => matchMedia(PHONE).matches;

  protected show(id: SectionId): void {
    this.panel.set(id);
    if (!this.phone()) return this.scrollTo(id);
    afterNextRender(
      () => {
        const section = this.page.nativeElement.querySelector(`[data-section="${id}"]`);
        // From its top, when it was scrolled past
        if (section && section.getBoundingClientRect().top < 0) section.scrollIntoView();
      },
      { injector: this.injector },
    );
  }

  protected pick(key: string): void {
    this.state.pickMine(key);
    if (this.phone()) this.show('duel');
  }

  // ---------- Roster ----------
  protected readonly rosterSearch = signal('');
  protected readonly bestFirst = signal(true);
  protected readonly shown = signal<'all' | 'team' | 'pc'>('all');
  protected readonly filters = [
    { id: 'all', label: 'All' },
    { id: 'team', label: 'Team' },
    { id: 'pc', label: 'PC' },
  ] as const;
  protected readonly teamFull = computed(() => this.state.squad().length >= SQUAD_SIZE);

  protected readonly roster = computed(() => {
    const search = this.rosterSearch().trim().toLowerCase();
    const verdicts = this.state.verdicts();
    const [shown, team] = [this.shown(), this.state.squadKeys()];
    const rows = this.state
      .roster()
      .filter((mon) => shown === 'all' || team.includes(mon.key) === (shown === 'team'))
      .map((mon) => ({ mon, verdict: verdicts.get(mon.key) ?? null }))
      .filter(({ mon }) =>
        `${mon.name} ${this.db.species.get(mon.speciesId)?.name}`.toLowerCase().includes(search),
      );
    if (this.bestFirst()) {
      const score = (verdict: Verdict | null) => (verdict ? scoreOf(verdict) : 0);
      rows.sort((a, b) => score(b.verdict) - score(a.verdict));
    }
    return rows;
  });

  // ---------- Priorities ----------
  protected readonly siteKey = siteKey;
  private readonly priorityMenu = viewChild.required(PriorityMenu);

  /** A right-click on one of the player's Pokémon, wherever it is on the page */
  protected prioritize(event: MouseEvent): void {
    const target = event.target as Element;
    if (target.closest('input, select')) return;
    const key = target.closest('[data-mon]')?.getAttribute('data-mon');
    const mon = this.state.roster().find((mon) => mon.key === key);
    const site = mon && siteKey(mon);
    if (site) this.priorityMenu().open(event, site, mon.name);
  }

  /** Species that can be added by hand; the forms share the name of their species: numbered */
  protected readonly speciesNames = computed(() => {
    this.db.game();
    const seen = new Map<string, number>();
    return new Map(
      [...this.db.species.entries()].map(([id, { name }]) => {
        const count = (seen.get(name) ?? 0) + 1;
        seen.set(name, count);
        return [count > 1 ? `${name} (form ${count})` : name, id];
      }),
    );
  });
  protected readonly moveNames = computed(() => [...this.db.moves.values()].map((m) => m.name));

  protected add(field: HTMLInputElement): void {
    const wanted = field.value.trim().toLowerCase();
    const found = [...this.speciesNames()].find(([name]) => name.toLowerCase() === wanted);
    if (!found) return;
    this.state.add(found[1]);
    field.value = '';
  }

  /** Why the levels are not up yet, until another trainer is chosen */
  protected readonly levelNote = linkedSignal<unknown, { text: string; why: string } | null>({
    source: this.state.trainer,
    computation: () => null,
  });
  protected levelUp(): void {
    try {
      if (this.state.levelUpAll()) return;
      this.levelNote.set({
        text: 'See Save Editor',
        why: 'Added to your unsaved changes: save them in the Save Editor.',
      });
    } catch (error) {
      this.levelNote.set({ text: 'Not possible', why: (error as Error).message });
    }
  }

  protected readonly tone = toneOf;
  protected readonly whole = wholePercents;

  protected itemOf(mon: Entrant): Item | undefined {
    return this.db.items.get(this.state.build(mon).item);
  }
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: only for this visit
  }
}
