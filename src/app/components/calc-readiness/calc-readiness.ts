import {
  CdkDrag,
  CdkDragDrop,
  CdkDragPreview,
  CdkDropList,
  CdkDropListGroup,
} from '@angular/cdk/drag-drop';
import { Component, computed, inject, linkedSignal, model, output, signal } from '@angular/core';
import { AbilityTip } from '../ability-tip/ability-tip';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';
import { TypeIcon } from '../../shared/icons/type-icon';
import {
  CalcState,
  hitsToKo,
  outcomeOf,
  roundUp,
  type SideId,
  SQUAD_SIZE,
  threatOf,
  toneOf,
  type Verdict,
  wholePercents,
} from '../../states/calc';

const VIEW_KEY = 'king_shield_calc_readiness_view';

const VIEWS = [
  { id: 'damage', label: '%', title: 'Damage in %: yours, then theirs' },
  { id: 'hits', label: 'HKO', title: 'Hits to a knockout, at the worst rolls: yours / theirs' },
  { id: 'left', label: 'HP', title: 'Who wins, and the HP it keeps, at the worst rolls' },
] as const;
type View = (typeof VIEWS)[number]['id'];

/** The place of a Pokémon in the grid: a row of the player, a column of the trainer */
interface Place {
  side: SideId;
  index: number;
}

/** Six Pokémon of the player against the whole team of the trainer, at a glance then move by move */
@Component({
  selector: 'app-calc-readiness',
  imports: [
    AbilityTip,
    CdkDrag,
    CdkDragPreview,
    CdkDropList,
    CdkDropListGroup,
    PokemonSprite,
    TypeIcon,
  ],
  templateUrl: './calc-readiness.html',
  styleUrl: './calc-readiness.scss',
  // The page is arranged around it: see calc.scss
  host: { '[class.folded]': 'folded()', '[class.large]': 'large() && !folded()' },
})
export class CalcReadiness {
  protected readonly state = inject(CalcState);
  /** A pair was sent to the duel */
  readonly opened = output();
  /** An empty place was clicked: a Pokémon is to be chosen */
  readonly recruiting = output();

  /** Only its title and who has no answer */
  readonly folded = model(false);
  /** Wide screens: over the whole page, one table under the other */
  readonly large = model(false);

  /** What the cells of the grid say */
  protected readonly views = VIEWS;
  protected readonly view = signal<View>(storedView());
  protected showIn(view: View): void {
    this.view.set(view);
    write(VIEW_KEY, view);
  }

  /** What came of saving the team, until the six change */
  protected readonly saved = linkedSignal<string, { ok: boolean; text: string } | null>({
    source: () => this.state.squadKeys().join(),
    computation: () => null,
  });
  protected saveTeam(): void {
    try {
      const done = this.state.saveSquad();
      this.saved.set({
        ok: true,
        text: done
          ? 'Team saved on the site. Download the save in the Save Editor.'
          : 'Team set. Your other changes are still to be saved in the Save Editor.',
      });
    } catch (error) {
      this.saved.set({ ok: false, text: (error as Error).message });
    }
  }

  protected readonly tone = toneOf;
  protected readonly whole = wholePercents;
  protected readonly hitsToKo = hitsToKo;
  protected readonly outcome = outcomeOf;
  protected ending(verdict: Verdict): string {
    if (!verdict.in.hp) return ' · You fall as you come in';
    const end = outcomeOf(verdict);
    if (!end) return '';
    return end.wins
      ? ` · You win with ${end.left}% HP left`
      : ` · You lose, it keeps ${end.left}% HP`;
  }
  protected readonly slots = Array.from({ length: SQUAD_SIZE }, (_, i) => i);

  /** How dangerous each foe is for the six */
  protected readonly threats = computed(() =>
    this.state
      .foes()
      .map((_, foe) => threatOf(this.state.matrix().flatMap((row) => row[foe] ?? []))),
  );
  protected readonly unanswered = computed(() =>
    this.state.foes().filter((_, i) => !this.threats()[i].clear),
  );

  protected readonly unansweredNames = computed(() =>
    this.unanswered()
      .map((foe) => foe.name)
      .join(', '),
  );
  /** "3/5" */
  protected readonly covered = computed(() => {
    const foes = this.state.foes().length;
    return `${foes - this.unanswered().length}/${foes}`;
  });

  /** Whose moves are detailed under the grid */
  protected readonly picked = linkedSignal<unknown, Place>({
    source: () => this.state.trainer(),
    computation: () => ({ side: 'mine', index: 0 }),
  });

  protected readonly detail = computed(() => {
    const { side, index } = this.picked();
    const [squad, foes] = [this.state.squad(), this.state.foes()];
    const [users, targets] = side === 'mine' ? [squad, foes] : [foes, squad];
    const user = users[index] ?? users[0];
    if (!user) return null;
    const columns = targets.map((target) => ({
      target,
      hp: this.state.hp(target),
      results: this.state.blows(user, target).results,
    }));
    const moves = this.state.moves(user);
    // As in the other grid: never to the advantage of the player
    const round = side === 'mine' ? Math.floor : roundUp;
    return {
      user,
      side,
      targets,
      rows: this.slots.slice(0, 4).map((slot) => ({
        move: moves[slot] ?? null,
        cells: columns.map(({ target, hp, results }) => {
          const { damage, percent, saved } = results[slot] ?? { damage: [0, 0], percent: [0, 0] };
          const left = (lost: number) => (Math.max(0, hp.left - lost) / hp.max) * 100;
          return {
            target,
            damage,
            saved,
            percent: percent.map(round),
            // What is left of its HP at the best and at the worst roll
            bar: [left(damage[1]), left(damage[0])],
            ko: damage[0] >= hp.left ? 'sure' : damage[1] >= hp.left ? 'maybe' : '',
          };
        }),
      })),
    };
  });

  /** A row only goes among the rows, a column among the columns */
  protected readonly sameSide = (drag: CdkDrag<Place>, list: CdkDropList<Place>) =>
    drag.data.side === list.data.side;

  protected drop({
    item,
    container,
  }: CdkDragDrop<{ side: string; index: number }, unknown, Place>): void {
    this.move(item.data, container.data.index);
  }

  /** Shift and an arrow, for those who do not drag */
  protected step(event: Event, place: Place, by: 1 | -1): void {
    event.preventDefault();
    const { squad, foes } = this.state;
    const last = (place.side === 'mine' ? squad() : foes()).length - 1;
    this.move(place, Math.max(0, Math.min(last, place.index + by)));
  }

  private move({ side, index }: Place, to: number): void {
    if (index === to) return;
    const mons = side === 'mine' ? this.state.squad : this.state.foes;
    // The moves detailed stay those of the same Pokémon
    const { side: shownSide, index: shown } = this.picked();
    const key = mons()[shown]?.key;
    this.state.move(side, index, to);
    if (shownSide === side) {
      this.picked.set({
        side,
        index: Math.max(
          0,
          mons().findIndex((mon) => mon.key === key),
        ),
      });
    }
  }

  /** A cell of the grid: the duel, and what the foe does to the team */
  protected face(mineKey: string, foe: number): void {
    this.open(mineKey, foe);
    this.picked.set({ side: 'foe', index: foe });
  }

  /** The moves of the other one of the duel */
  protected show(side: SideId): void {
    const mine = this.state.squad().findIndex((mon) => mon.key === this.state.mine()?.key);
    const index = side === 'mine' ? Math.max(0, mine) : this.state.foeIndex();
    this.picked.set({ side, index });
  }

  protected open(mineKey: string, foe: number): void {
    this.state.pickMine(mineKey);
    this.state.foeIndex.set(foe);
    this.opened.emit();
  }

  protected openCell(user: string, target: string): void {
    const foe = this.state.foes().findIndex((mon) => mon.key === user || mon.key === target);
    this.open(this.picked().side === 'mine' ? user : target, foe);
  }
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
const storedView = () => VIEWS.find(({ id }) => id === read(VIEW_KEY))?.id ?? 'damage';

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: only lasts for this visit
  }
}
