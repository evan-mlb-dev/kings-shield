import { Component, input } from '@angular/core';
import { SHINY_TIERS } from '../../shared/shiny-tiers';
import { PendingChange } from '../../states/save-editor-session';

@Component({
  selector: 'app-changes-table',
  template: `
    <div class="change-row head" role="row">
      <span role="columnheader">Pokémon</span>
      <span role="columnheader">Species</span>
      <span role="columnheader">Level</span>
      <span role="columnheader">Nature</span>
      <span role="columnheader">Shiny</span>
      <span role="columnheader">Ability</span>
      <span role="columnheader">Item</span>
      <span role="columnheader">Ball</span>
      <span role="columnheader">Friendship</span>
      <span role="columnheader">OT ID</span>
      <span role="columnheader">IVs / EVs</span>
      <span role="columnheader">Moves</span>
    </div>
    @for (change of changes(); track change.key) {
      <div class="change-row" role="row">
        <b role="cell"
          >{{ change.name }}
          @if (change.renamedFrom) {
            <span class="evolved">(was {{ change.renamedFrom }})</span>
          }
        </b>
        <span role="cell" class="species"
          >{{ change.species }}
          @if (change.added) {
            <span class="evolved">(new)</span>
          }
          @if (change.evolvedFrom) {
            <span class="evolved">(was {{ change.evolvedFrom }})</span>
          }
          @if (change.color) {
            <span class="evolved">({{ change.color }} color)</span>
          }
        </span>
        <span role="cell">{{ change.level ?? '—' }}</span>
        <span role="cell">{{ change.nature ?? '—' }}</span>
        <span role="cell">{{
          change.shiny === undefined
            ? '—'
            : change.shiny
              ? '★ ' + tiers[change.shinyTier ?? 1].label
              : 'Not shiny'
        }}</span>
        <span role="cell"
          >{{ change.ability ?? (change.innates ? '' : '—') }}
          @for (innate of change.innates; track $index) {
            @if (innate) {
              <span class="spread">Innate {{ $index + 1 }}: {{ innate }}</span>
            }
          }
        </span>
        <span role="cell">{{ change.item ?? '—' }}</span>
        <span role="cell">{{ change.ball ?? '—' }}</span>
        <span role="cell">{{ change.friendship ?? '—' }}</span>
        <span role="cell">{{ change.trainerId ?? '—' }}</span>
        <span role="cell">
          @if (change.ivs) {
            <span class="spread">IV {{ change.ivs }}</span>
          }
          @if (change.evs) {
            <span class="spread">EV {{ change.evs }}</span>
          }
          @if (!change.ivs && !change.evs) {
            —
          }
        </span>
        <span role="cell">{{ change.moves?.join(', ') ?? '—' }}</span>
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 0.72rem;
      /* Narrow screens: the table scrolls in its own box */
      overflow-x: auto;
    }

    .change-row {
      display: grid;
      grid-template-columns: 1.2fr 1.2fr 0.6fr 1fr 0.8fr 1fr 1fr 0.9fr 0.8fr 0.7fr 1.6fr 3fr;
      min-width: 920px;
      gap: 12px;
      align-items: baseline;
      padding: 3px 0;

      &:not(.head) {
        border-top: 1px solid rgb(255 255 255 / 6%);
      }

      &.head {
        font-size: 0.62rem;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        opacity: 0.5;
      }

      b {
        color: var(--accent);
      }
    }

    .spread {
      display: block;
    }

    .species {
      opacity: 0.75;
    }

    .evolved {
      color: #b9f5c2;
    }
  `,
})
export class ChangesTable {
  protected readonly tiers = SHINY_TIERS;
  readonly changes = input.required<readonly PendingChange[]>();
}
