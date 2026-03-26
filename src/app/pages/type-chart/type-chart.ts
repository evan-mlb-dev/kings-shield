import { Component, computed, inject, signal } from '@angular/core';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import { PokemonType } from '../../services/pokemon.models';
import { TypeIcon } from '../../shared/icons/type-icon';
import { TYPE_ORDER } from '../../shared/type-order';

interface Cell {
  defender: string;
  multiplier: number;
  label: string;
  kind: 'super' | 'resisted' | 'immune' | 'neutral';
}

interface TypeDetails {
  /** The selected types (empty when nothing is selected) */
  names: string[];
  offense: MatchupGroup[];
  defense: MatchupGroup[];
}

interface MatchupGroup {
  label: string;
  hint: string;
  types: string[];
  tone: 'good' | 'bad' | 'none';
}

interface Row {
  attacker: PokemonType;
  cells: Cell[];
}

@Component({
  selector: 'app-type-chart-page',
  imports: [TypeIcon],
  templateUrl: './type-chart.html',
  styleUrl: './type-chart.scss',
})
export class TypeChartPage {
  private db = inject(PokemonDb);

  /** Types in the official order ("???" left out) */
  protected readonly types = computed<PokemonType[]>(() => {
    this.db.game(); // Each game has its own chart
    return TYPE_ORDER.map((name) => this.db.types.get(name)).filter((t): t is PokemonType => !!t);
  });

  protected readonly rows = computed<Row[]>(() =>
    this.types().map((attacker) => ({
      attacker,
      cells: this.types().map((defender) => toCell(attacker, defender.name)),
    })),
  );

  /** Elite Redux: an ability can add a third type */
  protected readonly maxTypes = computed(() => (this.db.game() === 'elite-redux' ? 3 : 2));

  protected readonly hoveredRow = signal<number | null>(null);
  protected readonly hoveredCol = signal<number | null>(null);

  protected readonly hoverLabel = computed(() => {
    const r = this.hoveredRow();
    const c = this.hoveredCol();
    if (r === null || c === null) return null;
    const row = this.rows()[r];
    const cell = row.cells[c];
    return `${row.attacker.name} → ${cell.defender}: ×${formatMultiplier(cell.multiplier)}`;
  });

  private readonly picked = signal<string[]>([]);
  /** The last types clicked, as many as the game allows */
  protected readonly selected = computed(() => this.picked().slice(-this.maxTypes()));

  protected isSelected(name: string): boolean {
    return this.selected().includes(name);
  }

  protected select(name: string): void {
    const current = this.selected();
    this.picked.set(
      current.includes(name) ? current.filter((t) => t !== name) : [...current, name],
    );
  }

  protected clearSelection(): void {
    this.picked.set([]);
  }

  private readonly scoreRange = computed(() => computeScoreRange(this.types(), this.maxTypes()));

  protected readonly tierLists = computed(() => {
    const all = this.types();
    return [
      { title: 'Offensive', tiers: buildTiers(all, (t) => rawOffense([t], all)) },
      { title: 'Defensive', tiers: buildTiers(all, (t) => rawDefense([t], all)) },
    ];
  });

  protected readonly typeScores = computed(() => {
    const types = this.selected()
      .map((n) => this.db.types.get(n))
      .filter((t): t is PokemonType => !!t);
    if (types.length === 0) return null;
    const { def, off } = this.scoreRange();
    const combos = this.maxTypes() === 3 ? 'set of 1 to 3 types' : 'single and dual type';
    const scale = (raw: number, r: { min: number; max: number }) =>
      Math.round(((raw - r.min) / (r.max - r.min)) * 100);
    const defense = scale(rawDefense(types, this.types()), def);
    const offense = scale(rawOffense(types, this.types()), off);
    return [
      {
        label: 'Defense',
        value: defense,
        help: `Immunities and resistances minus weaknesses, compared with every ${combos} (100 = best)`,
      },
      {
        label: 'Offense',
        value: offense,
        help: `Types hit super effectively (best of the selected types) minus resisted / immune ones, compared with every ${combos} (100 = best)`,
      },
    ];
  });

  protected scoreHue(value: number): number {
    return Math.round(Math.min(1, Math.max(0, (value - 20) / 75)) * 180);
  }

  protected readonly details = computed<TypeDetails | null>(() => {
    const names = this.selected();
    const types = names.map((n) => this.db.types.get(n)).filter((t): t is PokemonType => !!t);
    if (types.length === 0) return null;

    const list = (m: (t: PokemonType) => number, wanted: (x: number) => boolean) =>
      this.types()
        .filter((t) => wanted(m(t)))
        .map((t) => t.name);
    const attacking = (t: PokemonType) =>
      Math.max(...types.map((a) => a.effectivenessAgainst(t.name)));
    const defending = (t: PokemonType) =>
      types.reduce((m, d) => m * t.effectivenessAgainst(d.name), 1);
    const triple = types.length === 3;
    const group = (
      label: string,
      hint: string,
      wanted: (x: number) => boolean,
      tone: MatchupGroup['tone'],
    ): MatchupGroup => ({ label, hint, types: list(defending, wanted), tone });

    return {
      names: types.map((t) => t.name),
      offense: [
        {
          label: 'Super effective against',
          hint: '×2',
          types: list(attacking, (x) => x > 1),
          tone: 'good',
        },
        {
          label: 'Not very effective against',
          hint: '×½',
          types: list(attacking, (x) => x > 0 && x < 1),
          tone: 'bad',
        },
        { label: 'No effect on', hint: '×0', types: list(attacking, (x) => x === 0), tone: 'none' },
      ],
      defense: [
        ...(triple ? [group('Extremely weak to', '×8', (x) => x >= 8, 'bad')] : []),
        group('Very weak to', '×4', (x) => x >= 4 && x < 8, 'bad'),
        {
          label: 'Weak to',
          hint: '×2',
          types: list(defending, (x) => x > 1 && x < 4),
          tone: 'bad',
        },
        {
          label: 'Resists',
          hint: '×½',
          types: list(defending, (x) => x > 0.25 && x < 1),
          tone: 'good',
        },
        group('Strongly resists', '×¼', (x) => x > 0.125 && x <= 0.25, 'good'),
        ...(triple ? [group('Barely hurt by', '×⅛', (x) => x > 0 && x <= 0.125, 'good')] : []),
        { label: 'Immune to', hint: '×0', types: list(defending, (x) => x === 0), tone: 'good' },
      ],
    };
  });

  protected readonly panel = computed<TypeDetails>(() => this.details() ?? EMPTY_DETAILS);

  protected hover(row: number | null, col: number | null): void {
    this.hoveredRow.set(row);
    this.hoveredCol.set(col);
  }

  protected cellTitle(row: Row, cell: Cell): string {
    return `${row.attacker.name} → ${cell.defender}: ×${formatMultiplier(cell.multiplier)} · click: select ${row.attacker.name} (up to ${this.maxTypes()} types)`;
  }
}

const emptyGroup = (label: string, hint: string, tone: MatchupGroup['tone']): MatchupGroup => ({
  label,
  hint,
  types: [],
  tone,
});

const EMPTY_DETAILS: TypeDetails = {
  names: [],
  offense: [
    emptyGroup('Super effective against', '×2', 'good'),
    emptyGroup('Not very effective against', '×½', 'bad'),
    emptyGroup('No effect on', '×0', 'none'),
  ],
  defense: [
    emptyGroup('Very weak to', '×4', 'bad'),
    emptyGroup('Weak to', '×2', 'bad'),
    emptyGroup('Resists', '×½', 'good'),
    emptyGroup('Strongly resists', '×¼', 'good'),
    emptyGroup('Immune to', '×0', 'good'),
  ],
};

function toCell(attacker: PokemonType, defender: string): Cell {
  const multiplier = attacker.effectivenessAgainst(defender);
  if (multiplier === 0) return { defender, multiplier, label: '0', kind: 'immune' };
  if (multiplier > 1) return { defender, multiplier, label: '2', kind: 'super' };
  if (multiplier < 1) return { defender, multiplier, label: '½', kind: 'resisted' };
  return { defender, multiplier, label: '', kind: 'neutral' };
}

function rawDefense(defender: readonly PokemonType[], all: readonly PokemonType[]): number {
  return all.reduce((sum, attacker) => {
    const m = defender.reduce((acc, d) => acc * attacker.effectivenessAgainst(d.name), 1);
    if (m === 0) return sum + 3;
    if (m <= 0.25) return sum + 1.5;
    if (m < 1) return sum + 1;
    if (m >= 4) return sum - 2;
    if (m > 1) return sum - 1;
    return sum;
  }, 0);
}

function rawOffense(attacker: readonly PokemonType[], all: readonly PokemonType[]): number {
  return all.reduce((sum, defender) => {
    const m = Math.max(...attacker.map((a) => a.effectivenessAgainst(defender.name)));
    if (m > 1) return sum + 1;
    if (m === 0) return sum - 1;
    if (m < 1) return sum - 0.5;
    return sum;
  }, 0);
}

const TIERS: readonly { tier: string; from: number }[] = [
  { tier: 'S', from: 80 },
  { tier: 'A', from: 60 },
  { tier: 'B', from: 40 },
  { tier: 'C', from: 20 },
  { tier: 'D', from: 0 },
];

function buildTiers(types: readonly PokemonType[], raw: (t: PokemonType) => number) {
  const scored = types.map((t) => ({ name: t.name, raw: raw(t) })).sort((a, b) => b.raw - a.raw);
  const min = Math.min(...scored.map((t) => t.raw));
  const max = Math.max(...scored.map((t) => t.raw));
  const score = (r: number) => (max === min ? 100 : ((r - min) / (max - min)) * 100);
  return TIERS.map(({ tier, from }, i) => {
    const to = i === 0 ? Infinity : TIERS[i - 1].from;
    return {
      tier,
      types: scored.filter((t) => score(t.raw) >= from && score(t.raw) < to).map((t) => t.name),
    };
  });
}

/** Worst and best scores of every set of types, up to this many */
function computeScoreRange(all: readonly PokemonType[], maxTypes: number) {
  const def = { min: Infinity, max: -Infinity };
  const off = { min: Infinity, max: -Infinity };
  const visit = (combo: readonly PokemonType[], from: number) => {
    if (combo.length) {
      const d = rawDefense(combo, all);
      const o = rawOffense(combo, all);
      def.min = Math.min(def.min, d);
      def.max = Math.max(def.max, d);
      off.min = Math.min(off.min, o);
      off.max = Math.max(off.max, o);
    }
    if (combo.length === maxTypes) return;
    for (let i = from; i < all.length; i++) visit([...combo, all[i]], i + 1);
  };
  visit([], 0);
  return { def, off };
}

function formatMultiplier(m: number): string {
  return m === 0.5 ? '0.5' : String(m);
}
