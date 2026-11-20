import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import type { Stats } from '../../services/save-file-parser';
import {
  type Boosts,
  hitChoices,
  hpOf,
  scares,
  statsOf,
  type StatusId,
  zMove,
} from '../../shared/damage-calc';
import { ER_COUNTS_FAINTED } from '../../shared/elite-redux-calc';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';
import { TypeIcon } from '../../shared/icons/type-icon';
import { statusesOf } from '../../shared/statuses';
import { typeColor } from '../../shared/type-colors';
import { AbilityTip } from '../ability-tip/ability-tip';
import type { Item } from '../../services/pokemon.models';
import { ItemPicker } from '../item-picker/item-picker';
import { NaturePicker } from '../nature-picker/nature-picker';
import { CalcState, type Entrant, NO_BOOSTS, type SideId } from '../../states/calc';

const STATS = [
  { id: 'atk', label: 'Atk' },
  { id: 'def', label: 'Def' },
  { id: 'spa', label: 'SpA' },
  { id: 'spd', label: 'SpD' },
  { id: 'spe', label: 'Spe' },
] as const;

/** One side of the calc: its moves with their damage, and everything that can be changed on it */
@Component({
  selector: 'app-calc-fighter',
  imports: [AbilityTip, ItemPicker, NaturePicker, PokemonSprite, RouterLink, TypeIcon],
  templateUrl: './calc-fighter.html',
  styleUrl: './calc-fighter.scss',
  host: {
    '(document:click)': 'closePicker($event)',
    '(document:keydown.escape)': 'picking.set(null); saved.set(null)',
  },
})
export class CalcFighter {
  protected readonly state = inject(CalcState);
  protected readonly db = inject(PokemonDb);

  readonly side = input.required<SideId>();
  readonly mon = input.required<Entrant>();
  /** Stays the same when the save is read again, unlike the Pokémon */
  private readonly key = computed(() => this.mon().key);

  protected readonly stats = STATS;
  protected readonly allStats = [{ id: 'hp', label: 'HP' }, ...STATS] as const;
  protected readonly spreads = [
    { id: 'ivs', label: 'IV', max: 31 },
    { id: 'evs', label: 'EV', max: 252 },
  ] as const;
  protected readonly redux = computed(() => this.state.game() === 'elite-redux');
  protected readonly statuses = computed(() => statusesOf(this.state.game()));
  /** How the calc starts the text of a KO that cannot fail: shown in green instead */
  protected readonly sure = 'guaranteed ';
  /** "79.5% chance to 3HKO" → "79.5% 3HKO"; the whole text is in its tooltip */
  protected readonly brief = (ko: string) =>
    ko.replace(/^(guaranteed|possible) |^approx\. | chance to(?= )| after .*$/g, '');
  protected readonly typeColor = typeColor;
  protected readonly hitChoices = hitChoices;

  protected readonly editing = signal(false);

  // ---------- Another move in place of one ----------
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly search = viewChild<ElementRef<HTMLElement>>('search');
  /** The place whose move is being changed */
  protected readonly picking = linkedSignal<string, number | null>({
    source: this.key,
    computation: () => null,
  });
  protected readonly query = signal('');
  private readonly choices = computed(() => {
    const target = this.side() === 'mine' ? this.state.foe() : this.state.mine();
    return this.picking() === null || !target ? [] : this.state.choices(this.mon(), target);
  });
  protected readonly choiceGroups = computed(() => {
    const query = this.query().trim().toLowerCase();
    const found = this.choices().filter(
      ({ move }) =>
        move.name.toLowerCase().includes(query) || move.type.name.toLowerCase() === query,
    );
    return [
      { title: 'Can learn now', choices: found.filter((choice) => choice.available) },
      { title: 'Later', choices: found.filter((choice) => !choice.available) },
    ].filter(({ choices }) => choices.length);
  });

  constructor() {
    // Ready to type, except on touch screens where the keyboard would cover the list
    afterRenderEffect(() => {
      if (matchMedia('(hover: hover)').matches) {
        this.search()?.nativeElement.focus({ preventScroll: true });
      }
    });
  }

  // ---------- Into the save ----------
  protected readonly movesChanged = computed(() => this.state.movesChanged(this.mon()));
  /** What came of it, until a click elsewhere */
  protected readonly saved = linkedSignal<string, { ok: boolean; text: string } | null>({
    source: this.key,
    computation: () => null,
  });

  protected saveMoves(): void {
    try {
      const done = this.state.saveMoves(this.mon());
      this.saved.set({
        ok: true,
        text: done
          ? `Moves of ${this.mon().name} saved on the site.`
          : `Moves of ${this.mon().name} added to your unsaved changes.`,
      });
    } catch (error) {
      this.saved.set({ ok: false, text: (error as Error).message });
    }
  }

  protected openPicker(slot: number): void {
    this.query.set('');
    this.editing.set(false);
    this.picking.update((open) => (open === slot ? null : slot));
  }

  protected closePicker({ target }: Event): void {
    if (!(target as Element).closest('.save, .saved')) this.saved.set(null);
    const inside = (target as Element).closest('.picker, .swap');
    if (!inside || !this.host.nativeElement.contains(inside)) this.picking.set(null);
  }

  protected pickMove(move: number): void {
    this.state.setMove(this.mon(), this.picking()!, move);
    this.picking.set(null);
  }

  protected readonly build = computed(() => this.state.build(this.mon()));
  protected readonly edit = computed(() => this.state.editOf(this.mon().key));
  protected readonly changed = computed(
    () => Object.keys(this.edit()).length > 0 || this.state.intimidate()[this.side()],
  );
  /** With what the Intimidate of the other one takes away */
  protected readonly boosts = computed(() => this.fighter()?.boosts ?? NO_BOOSTS);
  protected readonly fighter = computed(() => this.state.fighters()[this.side()]);
  protected readonly attack = computed(() => this.state.attacks()?.[this.side()] ?? null);

  protected readonly summary = computed(() => {
    const fighter = this.fighter();
    return fighter && statsOf(fighter);
  });

  protected readonly life = computed(() => {
    const fighter = this.fighter();
    if (!fighter) return null;
    const { max, left } = hpOf(fighter);
    return { max, left, percent: Math.round((left / max) * 1000) / 10 };
  });
  /** HP the target has left: what a move needs to knock it out */
  protected readonly targetHp = computed(() => {
    const target = this.state.fighters()[this.side() === 'mine' ? 'foe' : 'mine'];
    return target ? hpOf(target).left : Infinity;
  });

  /** -1, 0, 1: slower, as fast, faster than the other side */
  protected readonly pace = computed(() => {
    const attacks = this.state.attacks();
    if (!attacks) return null;
    const other = this.side() === 'mine' ? 'foe' : 'mine';
    const first = attacks[this.side()].speed - attacks[other].speed;
    return Math.sign(first) * (this.state.field().trickRoom ? -1 : 1);
  });

  /** The strongest move, until another is chosen */
  protected readonly shown = linkedSignal(() => {
    const results = this.attack()?.results ?? [];
    return results.reduce((top, r, i) => (r.percent[1] > results[top].percent[1] ? i : top), 0);
  });

  protected readonly rolls = computed(() =>
    this.grouped(this.attack()?.results[this.shown()]?.rolls ?? []),
  );

  /** The rolls, each value once with how often it comes out: wide when likely, gold when it kills */
  private grouped(rolls: readonly number[]) {
    const target = this.targetHp();
    return [...new Set(rolls)].map((damage) => {
      const count = rolls.filter((roll) => roll === damage).length;
      const chance = Math.round((count / rolls.length) * 1000) / 10;
      return { damage, count, chance, kills: damage >= target };
    });
  }

  protected readonly abilities = computed(() => {
    const { speciesId } = this.build();
    const own = new Set(this.db.species.get(speciesId)?.abilityIds.filter((id) => id));
    this.db.game();
    const all = [...this.db.abilities.keys()].map((id) => this.db.abilityOf(speciesId, id)!);
    return {
      own: all.filter((ability) => own.has(ability.id)),
      others: all
        .filter((ability) => !own.has(ability.id))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  });
  /** The abilities the battle switches on. With Elite Redux: every ability, those included */
  protected readonly switches = computed(() => this.state.switches(this.side()));
  protected readonly scary = computed(() => {
    const fighter = this.fighter();
    return fighter ? scares(fighter) : [];
  });
  /** Whether it is on, for an ability the player switches */
  protected switched(name = ''): boolean | undefined {
    return this.switches().find((ability) => ability.name === name)?.on;
  }

  /** The other one is immune to it */
  protected stopped(name = ''): boolean {
    return this.scary().includes(name) && this.state.blocked()[this.side()];
  }

  /** What it does depends on how many allies fainted */
  protected readonly avenger = computed(() => {
    const fighter = this.fighter();
    return (
      !!fighter &&
      ([fighter.ability, ...(fighter.innates ?? [])].some(
        (ability) => ability && ER_COUNTS_FAINTED.includes(ability.name),
      ) ||
        fighter.moves.some((move) => move.name === 'Last Respects'))
    );
  });
  protected readonly zMove = zMove;

  protected set(change: Parameters<CalcState['edit']>[1]): void {
    this.state.edit(this.mon().key, change);
  }

  protected stepBoost(stat: keyof Boosts, by: 1 | -1): void {
    const own = this.edit().boosts ?? NO_BOOSTS;
    this.set({ boosts: { ...own, [stat]: Math.max(-6, Math.min(6, own[stat] + by)) } });
  }

  /** A second click heals it */
  protected toggleStatus(status: StatusId): void {
    this.set({ status: this.fighter()?.status === status ? '' : status });
  }

  protected setLevel(field: HTMLInputElement): void {
    const level = Math.max(1, Math.min(100, Math.round(Number(field.value)) || 1));
    field.value = String(level);
    this.set({ level });
  }

  protected setHp(field: HTMLInputElement, max: number): void {
    const left = Math.max(1, Math.min(max, Math.round(Number(field.value)) || 1));
    field.value = String(left);
    this.set({ hp: (left / max) * 100 });
  }

  protected setSpread(field: HTMLInputElement, kind: 'ivs' | 'evs', stat: keyof Stats): void {
    const max = kind === 'ivs' ? 31 : 252;
    const value = Math.max(0, Math.min(max, Math.round(Number(field.value)) || 0));
    field.value = String(value);
    this.set({ [kind]: { ...this.build()[kind], [stat]: value } });
  }

  /** Every item of the game that can be held */
  protected readonly held = computed(() => {
    this.db.game();
    const all = [...this.db.items.values()];
    // Two games say it; the others have the berries by their name
    const pockets = all.some((item) => item.pocket);
    const berry = (item: Item) => (pockets ? item.pocket === 'berry' : / Berry$/.test(item.name));
    const ids = (items: Item[]) => items.map((item) => item.id);
    return {
      items: ids(all.filter((item) => (pockets ? item.pocket === 'hold' : !berry(item)))),
      berries: ids(all.filter(berry)),
    };
  });

  protected moveName(slot: number): string {
    return this.db.moves.get(this.build().moves[slot] ?? 0)?.name ?? '';
  }

  protected setMove(field: HTMLInputElement, slot: number): void {
    const name = field.value.trim().toLowerCase();
    const move = [...this.db.moves.values()].find((m) => m.name.toLowerCase() === name);
    if (move || !name) {
      this.state.setMove(this.mon(), slot, move?.id ?? 0);
    }
    field.value = this.moveName(slot);
  }
}
