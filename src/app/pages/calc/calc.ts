import {
  afterNextRender,
  afterRenderEffect,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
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
  SQUAD_SIZE,
  toneOf,
  type Verdict,
  wholePercents,
} from '../../states/calc';
import { GAME_NAMES } from '../../services/save-file-parser';

/** What everything needs to be seen at once, in px */
const WIDE = { width: 1480, height: 704 };
/** The same with the sections one under the other, for a window higher than wide */
const TALL = { width: 1000, height: 1180 };

@Component({
  selector: 'app-calc-page',
  imports: [CalcField, CalcFighter, CalcReadiness, ItemIcon, PokemonSprite, TrainerIcon, TypeIcon],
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
      return words.every((word) => text.includes(word)) && (this.state.showRandom() || !random)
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
    const ui =
      Number(getComputedStyle(document.documentElement).getPropertyValue('--ui-zoom')) || 1;
    const header = document.querySelector('app-header')?.getBoundingClientRect().height ?? 0;
    const [width, height] = [innerWidth / ui, (innerHeight - header) / ui];
    const zoomOf = (design: typeof WIDE) => Math.min(width / design.width, height / design.height);
    // The arrangement that shows everything the largest
    const tall = zoomOf(TALL) > zoomOf(WIDE);
    const design = tall ? TALL : WIDE;
    // Under that the text is too small: the page scrolls
    const clamped = Math.max(0.7, Math.min(1.3, zoomOf(design)));
    this.fit.set({ zoom: clamped, height: Math.max(design.height, height / clamped), tall });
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

  protected scrollTo(duel: HTMLElement): void {
    duel.scrollIntoView({ block: 'center', behavior: 'smooth' });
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
    if (!this.bestFirst()) return rows;
    const score = (verdict: Verdict | null) => (verdict ? scoreOf(verdict) : 0);
    return rows.sort((a, b) => score(b.verdict) - score(a.verdict));
  });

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
  protected readonly itemNames = computed(() => [...this.db.items.values()].map((i) => i.name));
  protected readonly moveNames = computed(() => [...this.db.moves.values()].map((m) => m.name));

  protected add(field: HTMLInputElement): void {
    const wanted = field.value.trim().toLowerCase();
    const found = [...this.speciesNames()].find(([name]) => name.toLowerCase() === wanted);
    if (!found) return;
    this.state.add(found[1]);
    field.value = '';
  }

  protected readonly tone = toneOf;
  protected readonly whole = wholePercents;

  protected itemOf(mon: Entrant): number {
    return this.state.build(mon).item;
  }

  protected itemName(id: number): string {
    return this.db.items.get(id)?.name ?? '';
  }
}
