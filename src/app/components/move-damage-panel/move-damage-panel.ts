import { Component, computed, input } from '@angular/core';
import type { Move, Pokemon } from '../../services/pokemon.models';
import { TypeIcon } from '../../shared/icons/type-icon';
import { moveDamage } from '../../shared/move-damage';
import { typeColor } from '../../shared/type-colors';

/** HP each move of a Pokémon takes from a target */
@Component({
  selector: 'app-move-damage-panel',
  imports: [TypeIcon],
  template: `
    @if (rows().length) {
      <h3 class="accent-title">Estimated Damage</h3>
      <ul>
        @for (row of rows(); track $index) {
          <li [title]="row.detail" [style.--type-color]="row.color">
            <app-type-icon [name]="row.type" variant="square" />
            <span class="name">{{ row.name }}</span>
            <span class="stat">{{ row.stat }}</span>
            @if (row.range) {
              <span class="range">{{ row.range }} <small>HP</small></span>
            } @else {
              <span class="reason">{{ row.reason }}</span>
            }
            <span class="bar" aria-hidden="true"><span [style.width.%]="row.percent"></span></span>
          </li>
        }
      </ul>
      <p>Against an average Pokémon at level {{ levelCap() }}, neutral hit.</p>
    }
  `,
  styles: `
    :host {
      display: block;
      margin-top: 32px;
    }

    h3 {
      margin-bottom: 8px;
      font-size: 0.8rem;
      opacity: 0.8;
    }

    .stat,
    .reason,
    small,
    p {
      font-size: 0.68rem;
      color: rgb(255 255 255 / 60%);
    }

    ul {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 0;
      margin: 0;
      list-style: none;
    }

    li {
      display: grid;
      grid-template-columns: 18px minmax(0, 1fr) auto minmax(84px, auto);
      gap: 4px 8px;
      align-items: center;
      padding: 6px 10px;
      background: var(--tile);
      border-radius: 8px;
      box-shadow: var(--tile-shadow);
    }

    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      font-size: 0.78rem;
      white-space: nowrap;
    }

    .range,
    .reason {
      text-align: right;
    }

    .range {
      font-size: 0.82rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }

    .bar {
      grid-column: 1 / -1;
      height: 3px;
      overflow: hidden;
      background: rgb(0 0 0 / 45%);
      border-radius: 2px;

      span {
        display: block;
        height: 100%;
        background: var(--type-color);
        border-radius: inherit;
        transition: width 0.2s ease;
      }
    }

    p {
      margin-top: 8px;
      line-height: 1.4;
    }

    @media (prefers-reduced-motion: reduce) {
      .bar span {
        transition: none;
      }
    }
  `,
})
export class MoveDamagePanel {
  readonly moves = input.required<readonly (Move | null)[]>();
  readonly mon = input.required<Pokemon>();

  readonly levelCap = input.required<number>();
  /** Average Def / Sp. Def at the level cap */
  readonly averageDefense = input.required<number>();

  protected readonly rows = computed(() => {
    const mon = this.mon();
    const results = this.moves()
      .filter((m): m is Move => !!m)
      .map((move) => ({ move, damage: moveDamage(move, mon, this.averageDefense()) }));
    const best = Math.max(1, ...results.map((r) => ('max' in r.damage ? r.damage.max : 0)));
    return results.map(({ move, damage }) => {
      const type = mon.moveType(move).name;
      const row = { name: move.name, type, color: typeColor(type) };
      if ('reason' in damage)
        return {
          ...row,
          stat: '',
          range: '',
          reason: move.category === 'status' ? '_' : damage.reason,
          detail: damage.reason,
          percent: 0,
        };
      const { min, max, stat, detail } = damage;
      const range = min === max ? `${max}` : `${min}–${max}`;
      return { ...row, stat, range, reason: '', detail, percent: (max / best) * 100 };
    });
  });
}
