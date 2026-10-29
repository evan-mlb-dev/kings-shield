import { CdkDrag, CdkDragDrop, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { Component, computed, inject, input, linkedSignal, model, output } from '@angular/core';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import type { Move, MoveKind, Pokemon } from '../../services/pokemon.models';
import { LearnableMove } from '../../shared/learnset';
import { isOfKindFor } from '../../shared/move-insight';
import { MoveReminder } from '../move-reminder/move-reminder';
import { MoveRow } from '../move-row/move-row';

/** What is dragged: a learnable move, or a move slot */
type MoveDrag = { kind: 'learnable'; moveId: number } | { kind: 'slot'; slot: number };

const PAGE = 350;

/** "U-turn" -> "uturn" */
const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

@Component({
  selector: 'app-move-learner',
  imports: [CdkDropListGroup, CdkDropList, CdkDrag, MoveReminder, MoveRow],
  templateUrl: './move-learner.html',
  styleUrl: './move-learner.scss',
})
export class MoveLearner {
  private readonly db = inject(PokemonDb);

  /** Move IDs of the 4 slots (0 = empty) */
  readonly slots = model.required<number[]>();
  /** What the species can learn (sorted by power) */
  readonly learnables = input.required<LearnableMove[]>();
  /** Moves of a build shown in the empty slots: not known, never saved */
  readonly reminders = input<readonly (LearnableMove | null)[]>([]);
  /** Reminder to remove (move ID) */
  readonly dismissed = output<number>();
  readonly allowed = input.required<ReadonlySet<number>>();
  readonly level = input.required<number>();
  /** Those the new level brings (move IDs): on top while nothing is filtered */
  readonly fresh = input<ReadonlySet<number>>(new Set());
  /** Who learns them */
  readonly mon = input<Pokemon | null>(null);
  /** Move under the pointer (null: none) */
  readonly hovered = output<Move | null>();
  /** The TM case could be read */
  readonly tmsKnown = input(true);
  /** Every move of the game is offered */
  readonly unrestricted = input(false);

  protected readonly slotMoves = computed(() =>
    this.slots().map((id) => (id ? (this.db.moves.get(id) ?? null) : null)),
  );

  readonly typeFilter = input<string | null>(null);
  readonly categoryFilter = input<MoveKind | null>(null);
  /** Part of a move name */
  readonly search = model('');

  protected readonly visible = computed(() => {
    const query = plain(this.search());
    return this.learnables().filter(
      (l) =>
        (!this.typeFilter() ||
          (this.mon()?.moveType(l.move) ?? l.move.type).name === this.typeFilter()) &&
        isOfKindFor(this.mon(), l.move, this.categoryFilter()) &&
        plain(l.move.name).includes(query),
    );
  });

  protected readonly freshCount = computed(() => {
    const filtered = this.typeFilter() || this.categoryFilter() || this.search();
    return filtered ? 0 : this.visible().filter((l) => this.fresh().has(l.move.id)).length;
  });
  private readonly ordered = computed(() => {
    if (!this.freshCount()) return this.visible();
    const isNew = (l: LearnableMove) => Number(this.fresh().has(l.move.id));
    return [...this.visible()].sort((a, b) => isNew(b) - isNew(a));
  });

  /** A thousand rows at once would be slow: the rest on demand, longer than any learnset */
  private readonly limit = linkedSignal({
    source: () => [this.typeFilter(), this.categoryFilter(), this.search(), this.unrestricted()],
    computation: () => PAGE,
  });
  protected readonly shown = computed(() => this.ordered().slice(0, this.limit()));

  protected showMore(): void {
    this.limit.update((limit) => limit + PAGE);
  }

  protected placeMove(moveId: number, slot: number): void {
    if (!this.allowed().has(moveId)) return;
    this.slots.update((slots) => {
      const next = [...slots];
      const from = next.indexOf(moveId);
      if (from >= 0) next[from] = next[slot];
      next[slot] = moveId;
      return next;
    });
  }

  protected toggleMove(learnable: LearnableMove): void {
    const known = this.slots().indexOf(learnable.move.id);
    if (known >= 0) {
      this.clearSlot(known);
      return;
    }
    if (!learnable.available) return;
    const empty = this.slots().indexOf(0);
    if (empty >= 0) this.placeMove(learnable.move.id, empty);
  }

  protected dropOnLearnables(event: CdkDragDrop<unknown, unknown, MoveDrag>): void {
    const data = event.item.data;
    if (data.kind === 'slot') this.clearSlot(data.slot);
  }

  protected clearSlot(slot: number): void {
    this.slots.update((slots) => slots.map((id, i) => (i === slot ? 0 : id)));
  }

  protected dropOnSlot(event: CdkDragDrop<number, unknown, MoveDrag>, slot: number): void {
    const data = event.item.data;
    if (!event.isPointerOverContainer) {
      if (data.kind === 'slot') this.clearSlot(data.slot);
      return;
    }
    if (data.kind === 'learnable') {
      this.placeMove(data.moveId, slot);
    } else if (data.slot !== slot) {
      this.slots.update((slots) => {
        const next = [...slots];
        [next[data.slot], next[slot]] = [next[slot], next[data.slot]];
        return next;
      });
    }
  }
}
