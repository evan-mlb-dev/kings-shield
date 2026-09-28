import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { Component, computed, ElementRef, inject, input, OnDestroy, signal } from '@angular/core';
import type { Move, MoveSpread, Pokemon } from '../../services/pokemon.models';
import { MoveCategoryIcon } from '../../shared/icons/move-category-icon';
import { TypeIcon } from '../../shared/icons/type-icon';
import { hitsLabel } from '../../shared/move-hits';
import { moveInsight } from '../../shared/move-insight';
import { typeColor } from '../../shared/type-colors';

@Component({
  selector: 'app-move-row',
  imports: [MoveCategoryIcon, TypeIcon, OverlayModule],
  template: `
    @if (move(); as move) {
      <app-move-category-icon [category]="move.category" />
      <app-type-icon class="type" [name]="type()" variant="square" />
      <span class="name">{{ move.name }}</span>
      @if (compact() ? null : boost(); as boost) {
        <span
          class="boost"
          [class.conditional]="boost.conditional"
          [attr.aria-label]="boost.label"
          >{{ boost.text }}</span
        >
      }
      @if (!compact()) {
        <span class="reach-slot">
          @if (priority() > 0) {
            <span class="priority-badge" [title]="'Priority +' + priority()"
              >+{{ priority() }}</span
            >
          } @else if (move.spread; as spread) {
            <svg
              class="spread"
              [class.all]="spread === 'all'"
              viewBox="0 0 18 14"
              role="img"
              [attr.aria-label]="spreadLabel(spread)"
            >
              <title>{{ spreadLabel(spread) }}</title>
              @if (spread === 'all') {
                <circle cx="4.5" cy="4" r="3" />
                <circle cx="13.5" cy="4" r="3" />
                <circle cx="9" cy="10.5" r="3" />
              } @else {
                <circle cx="4.5" cy="7" r="3.2" />
                <circle cx="13.5" cy="7" r="3.2" />
              }
            </svg>
          }
        </span>
      }
      <ng-content />
      @if (!compact()) {
        <span class="accuracy">{{ move.accuracy === null ? '—' : move.accuracy + '%' }}</span>
        <span
          class="power"
          [class.excellent]="excellent()"
          [class.blazing]="heat() > 0"
          [style.--heat]="heat()"
          [style.color]="powerColor()"
          [attr.data-power]="powerText()"
          >{{ powerText() }}</span
        >
        <span class="hits">{{ hits() }}</span>
      }
      <ng-content select="[rowEnd]" />
    } @else {
      <span class="placeholder">{{ placeholder() }}</span>
    }

    <ng-template
      cdkConnectedOverlay
      [cdkConnectedOverlayOrigin]="host"
      [cdkConnectedOverlayOpen]="showTooltip() && !!move()"
      [cdkConnectedOverlayPositions]="positions"
    >
      @if (move(); as move) {
        <div
          class="move-tooltip"
          role="tooltip"
          [class.with-priority]="!!priority()"
          [style.--move-color]="color()"
        >
          <div class="tooltip-head">
            <app-move-category-icon [category]="move.category" />
            <b>{{ move.name }}</b>
            <span class="tooltip-type">{{ type() }}</span>
          </div>
          <dl class="tooltip-stats">
            <div>
              <dt>Power</dt>
              <dd>{{ powerText() }} {{ hits() }}</dd>
            </div>
            <div>
              <dt>Accuracy</dt>
              <dd>{{ move.accuracy === null ? '—' : move.accuracy + '%' }}</dd>
            </div>
            <div>
              <dt>PP</dt>
              <dd>{{ move.basePp }}</dd>
            </div>
            <div>
              <dt>Category</dt>
              <dd>{{ move.category }}</dd>
            </div>
            @if (priority(); as priority) {
              <div class="priority" [class.negative]="priority < 0">
                <dt>Priority</dt>
                <dd>{{ priority > 0 ? '+' : '' }}{{ priority }}</dd>
              </div>
            }
          </dl>
          @if (move.description) {
            <p class="tooltip-text">{{ move.description }}</p>
          }
          @for (boost of insight()?.boosts; track $index) {
            <p class="tooltip-boost">
              <span aria-hidden="true">▲</span> <b>{{ boost.source }}</b> {{ boost.text }}
            </p>
          }
          @for (note of insight()?.notes; track note) {
            <p class="tooltip-note">{{ note }}</p>
          }
          @if (move.spread; as spread) {
            <p class="tooltip-spread" [class.all]="spread === 'all'">{{ spreadLabel(spread) }}</p>
          }
          @if (hint(); as hint) {
            <p class="tooltip-hint">{{ hint }}</p>
          }
        </div>
      }
    </ng-template>
  `,
  host: {
    '[class.empty]': '!move()',
    '[style.--move-color]': 'color()',
    '(mouseenter)': 'openSoon()',
    '(mouseleave)': 'close()',
    '(mousedown)': 'close()',
  },
  styles: `
    :host {
      --move-color: #555;

      display: flex;
      gap: 8px;
      align-items: center;
      min-height: 32px;
      padding: 2px 10px 2px 8px;
      font-size: 0.78rem;
      background: linear-gradient(
        90deg,
        color-mix(in srgb, var(--move-color) 45%, rgb(0 0 0 / 30%)),
        color-mix(in srgb, var(--move-color) 15%, rgb(0 0 0 / 30%))
      );
      border-left: 3px solid var(--move-color);
      border-radius: 6px;
    }

    :host(.empty) {
      justify-content: center;
      font-size: 0.7rem;
      background: rgb(0 0 0 / 20%);
      border-left-color: rgb(255 255 255 / 10%);
      opacity: 0.5;
    }

    app-move-category-icon {
      flex-shrink: 0;
      width: 32px;
    }

    /* Priority or targets: no move has both. Always there, so that the rows line up */
    .reach-slot {
      display: flex;
      flex-shrink: 0;
      justify-content: center;
      width: 18px;
    }

    .priority-badge {
      box-sizing: border-box;
      /* Wider than its column: the gaps around take it, not the name */
      flex-shrink: 0;
      width: 24px;
      padding: 1px 0;
      font-size: 0.64rem;
      font-weight: 700;
      color: white;
      text-align: center;
      background: #12808f;
      border-radius: 3px;
    }

    .spread {
      width: 18px;
      height: 14px;
      fill: #ff8a82;
    }

    .spread.all,
    .tooltip-spread.all {
      fill: #f0c060;
      color: #f0c060;
    }

    .priority dd {
      font-weight: 700;
      color: #7ee08a;
    }

    .priority.negative dd {
      color: #ff8a82;
    }

    .tooltip-spread {
      margin: 0;
      font-size: 0.72rem;
      font-weight: 700;
      color: #ff8a82;
    }

    .type {
      --type-icon-size: 18px;

      margin-left: -2px;
    }

    .name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* Boosted by an ability or the item of the Pokémon */
    .boost {
      box-sizing: border-box;
      flex-shrink: 0;
      /* Same width whatever the multiplier: the badges line up from row to row */
      width: 38px;
      padding: 1px 0;
      font-size: 0.64rem;
      font-weight: 700;
      color: #0d2b14;
      text-align: center;
      white-space: nowrap;
      background: #7ee08a;
      border-radius: 999px;
    }

    /* Not always, or not more damage */
    .boost.conditional {
      color: #7ee08a;
      background: rgb(126 224 138 / 14%);
      box-shadow: inset 0 0 0 1px rgb(126 224 138 / 55%);
    }

    .accuracy,
    .power {
      flex-shrink: 0;
      min-width: 28px;
      font-size: 0.76rem;
      font-weight: 700;
      text-align: right;
    }

    /* Always there, so that the powers line up whether the move hits once or several times */
    .hits {
      flex-shrink: 0;
      width: 30px;
      margin-left: -5px;
      font-size: 0.64rem;
      font-weight: 700;
      color: #ffc93c;
    }

    /* Narrow Save Editor (phones): tighter row, more room for the name */
    @container form-panel (width < 520px) {
      :host {
        gap: 5px;
        padding: 2px 8px 2px 6px;
      }

      app-move-category-icon {
        width: 24px;
      }

      .hits:empty,
      .reach-slot:not(:has(*)) {
        display: none;
      }
    }

    .move-tooltip {
      --move-color: #555;

      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 280px;
      padding: 12px 14px;
      font-size: 0.72rem;
      line-height: 1.45;
      color: #e8e8f0;
      pointer-events: none;
      background: var(--bg-dark, #121212);
      border: 1px solid color-mix(in srgb, var(--move-color) 70%, transparent);
      border-top: 3px solid var(--move-color);
      border-radius: 10px;
      box-shadow: 0 10px 30px rgb(0 0 0 / 60%);
    }

    .tooltip-head {
      display: flex;
      gap: 8px;
      align-items: center;
      font-size: 0.85rem;
    }

    .tooltip-type {
      padding: 1px 8px;
      margin-left: auto;
      font-size: 0.65rem;
      text-transform: uppercase;
      background: color-mix(in srgb, var(--move-color) 45%, transparent);
      border-radius: 999px;
    }

    .move-tooltip.with-priority {
      width: 340px;
    }

    .tooltip-stats {
      display: grid;
      grid-auto-columns: 1fr;
      grid-auto-flow: column;
      gap: 4px;
      margin: 0;

      div {
        padding: 4px;
        text-align: center;
        background: rgb(255 255 255 / 5%);
        border-radius: 6px;
      }

      dt {
        font-size: 0.58rem;
        text-transform: uppercase;
        opacity: 0.55;
      }

      dd {
        margin: 0;
        font-weight: 700;
        text-transform: capitalize;
      }
    }

    .tooltip-text {
      margin: 0;
      opacity: 0.85;
    }

    .tooltip-boost {
      margin: 0;
      color: #7ee08a;
    }

    .tooltip-note {
      margin: 0;
      font-weight: 600;
      color: #a8d8ff;
    }

    .tooltip-hint {
      padding-top: 6px;
      margin: 0;
      color: var(--accent);
      border-top: 1px solid rgb(255 255 255 / 10%);
    }

    .power {
      min-width: 34px;
    }

    .accuracy {
      min-width: 40px;
      color: #cfe3ff;
    }

    .power {
      position: relative;
      color: #fff;
    }

    .power.excellent {
      text-shadow: 0 0 6px rgb(255 200 60 / 55%);
      animation: power-glow 2.4s ease-in-out infinite;
    }

    .power.excellent::after {
      position: absolute;
      inset: 0;
      color: transparent;
      content: attr(data-power);
      background: linear-gradient(
          100deg,
          transparent 35%,
          rgb(255 255 255 / 95%) 50%,
          transparent 65%
        )
        no-repeat;
      background-clip: text;
      background-size: 250% 100%;
      animation: power-shine 2.4s ease-in-out infinite;
    }

    @keyframes power-shine {
      from {
        background-position: 100% 0;
      }
      60%,
      to {
        background-position: -150% 0;
      }
    }

    @keyframes power-glow {
      50% {
        text-shadow: 0 0 10px rgb(255 200 60 / 90%);
      }
    }

    /* Beyond gold: --heat goes from 0 (power 120) to 1 (200). The glow takes the color of the power */
    .power.blazing {
      --glow: calc(2px + 9px * var(--heat));
      --flame: color-mix(in srgb, currentColor 85%, transparent);

      text-shadow:
        0 0 var(--glow) var(--flame),
        0 calc(-3px * var(--heat)) var(--glow) var(--flame);
      animation: power-flicker calc(1.8s - 0.9s * var(--heat)) ease-in-out infinite;
    }

    /* Flames going up the digits: thin, not to hide the color */
    .power.blazing::after {
      background: linear-gradient(
        0deg,
        transparent 30%,
        rgb(255 215 110 / 85%) 50%,
        transparent 62%
      );
      background-clip: text;
      background-size: 100% 300%;
      animation: power-flames calc(2.2s - 1s * var(--heat)) linear infinite;
    }

    @keyframes power-flames {
      from {
        background-position: 0 0;
      }
      to {
        background-position: 0 150%;
      }
    }

    @keyframes power-flicker {
      30% {
        text-shadow:
          0 0 calc(var(--glow) * 1.5) var(--flame),
          1px calc(-6px * var(--heat)) calc(var(--glow) * 1.2) var(--flame);
      }
      60% {
        text-shadow:
          0 0 calc(var(--glow) * 0.7) var(--flame),
          -1px calc(-2px * var(--heat)) var(--glow) var(--flame);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .power.excellent,
      .power.excellent::after {
        animation: none;
      }
    }
  `,
})
export class MoveRow implements OnDestroy {
  readonly move = input<Move | null>(null);
  /** Who uses it: changes the type and power of some moves */
  readonly mon = input<Pokemon | null>(null);
  /** Shown when there is no move */
  readonly placeholder = input('—');
  readonly hint = input<string | null>(null);
  /** Only its name and type: the figures stay in the tooltip */
  readonly compact = input(false);

  protected readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly showTooltip = signal(false);
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** Below the row, or above it when there is no room */
  protected readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 6 },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -6 },
  ];

  protected openSoon(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.showTooltip.set(true), 350);
  }

  protected close(): void {
    clearTimeout(this.timer);
    this.showTooltip.set(false);
  }

  ngOnDestroy(): void {
    clearTimeout(this.timer);
  }

  protected readonly insight = computed(() => {
    const move = this.move();
    const mon = this.mon();
    return move && mon ? moveInsight(move, mon) : null;
  });
  protected readonly type = computed(() => (this.insight()?.type ?? this.move()?.type)?.name ?? '');
  protected readonly power = computed(() => {
    const insight = this.insight();
    return insight ? insight.power : (this.move()?.power ?? null);
  });
  /** "~80": the power against a typical target */
  protected readonly powerText = computed(() => {
    const power = this.power();
    return power === null ? '—' : `${this.insight()?.approximate ? '~' : ''}${power}`;
  });

  /** "×2": several hits */
  protected readonly hits = computed(() => {
    const insight = this.insight();
    if (insight) return insight.hits;
    return hitsOf(this.move());
  });
  /** Above 0: goes first */
  protected readonly priority = computed(
    () => this.insight()?.priority ?? this.move()?.priority ?? 0,
  );
  /** Badge of the moves an ability or the item boosts */
  protected readonly boost = computed(() => {
    const insight = this.insight();
    if (!insight?.boosts.length) return null;
    const always = insight.multiplier > 1 || insight.hits !== hitsOf(this.move());
    return {
      text: insight.multiplier > 1 ? `×${insight.multiplier}` : '▲',
      conditional: !always,
      label: `Boosted by ${insight.boosts.map((b) => `${b.source} (${b.text})`).join(', ')}`,
    };
  });

  protected readonly powerColor = computed(() => {
    const power = this.power();
    if (!power) return null;
    if (this.heat()) return fireColor(this.heat());
    const strength = Math.round(Math.max(0, Math.min(1, (power - 40) / 80)) * 100);
    return `color-mix(in srgb, #ffc93c ${strength}%, #ffffff)`;
  });

  protected spreadLabel(spread: MoveSpread): string {
    return spread === 'all' ? 'Hits everyone around, ally included' : 'Hits both foes';
  }

  /** How far the power is beyond gold: 0 up to 120, 1 from 200 */
  protected readonly heat = computed(() =>
    Math.max(0, Math.min(1, ((this.power() ?? 0) - 120) / 80)),
  );

  /** Excellent move (power 100+): animated */
  protected readonly excellent = computed(() => (this.power() ?? 0) >= 100);

  protected readonly color = computed(() => {
    return this.move() ? typeColor(this.type()) : null;
  });
}

/** Gold, orange, red-orange then deep red: steps far enough apart to tell 130 from 195 */
const FIRE = ['#ffc93c', '#ff8f1f', '#ff4f1a', '#ff1a1a'];

function fireColor(heat: number): string {
  const at = heat * (FIRE.length - 1);
  const step = Math.min(Math.floor(at), FIRE.length - 2);
  return `color-mix(in srgb, ${FIRE[step + 1]} ${Math.round((at - step) * 100)}%, ${FIRE[step]})`;
}

/** Hits of the move on its own */
function hitsOf(move: Move | null): string {
  return move?.traits.hits ? hitsLabel(move.traits.hits) : '';
}
