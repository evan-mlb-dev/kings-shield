import { Component, computed, input } from '@angular/core';
import { Item, type Ability } from '../../services/pokemon.models';
import { ItemIcon } from '../../shared/icons/item-icon';
import type { StatusInfo } from '../../shared/statuses';

export type Tip = Ability | Item | StatusInfo;

/** The card that tells what an ability, an item or a status does, shown over the page by who uses it */
@Component({
  selector: 'app-tip-card',
  imports: [ItemIcon],
  template: `
    <div class="head">
      @if (item(); as item) {
        <span class="icon"><app-item-icon [id]="item.id" [titled]="false" /></span>
      }
      @if (status(); as status) {
        <span class="icon">
          <svg viewBox="0 0 24 24" aria-hidden="true" [class.line]="status.line">
            <path [attr.d]="status.path" fill-rule="evenodd" />
          </svg>
        </span>
      }
      <b>{{ name() }}</b>
      @if (label()) {
        <span class="state">{{ label() }}</span>
      }
    </div>
    @if (about().description; as description) {
      <p>{{ description }}</p>
    }
    @for (part of parts(); track part.name) {
      <p class="part">
        <b>{{ part.name }}</b> {{ part.description }}
      </p>
    }
    @if (hint(); as hint) {
      <p class="hint">{{ hint }}</p>
    }
  `,
  host: {
    role: 'tooltip',
    '[style.--tip-color]': 'status()?.color',
    '[class.on]': 'on() === true',
    '[class.off]': 'on() === false',
  },
  styles: `
    :host {
      --tip-color: var(--primary-color);

      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 300px;
      padding: 12px 14px;
      font-size: 0.72rem;
      line-height: 1.45;
      color: #e8e8f0;
      /* Never between the pointer and what it is about */
      pointer-events: none;
      background: var(--bg-dark);
      border: 1px solid color-mix(in srgb, var(--tip-color) 70%, transparent);
      border-top: 3px solid var(--tip-color);
      border-radius: 10px;
      box-shadow: 0 10px 30px rgb(0 0 0 / 60%);
    }

    :host(.on) {
      --tip-color: var(--accent);
    }

    :host(.off) {
      --tip-color: #77778a;
    }

    .head {
      display: flex;
      gap: 8px;
      align-items: center;
      font-size: 0.85rem;
    }

    .icon {
      display: grid;
      flex-shrink: 0;
      place-items: center;
      width: 38px;
      height: 38px;
      background: rgb(0 0 0 / 30%);
      border-radius: 9px;
      box-shadow:
        inset 3px 3px 6px rgb(0 0 0 / 55%),
        inset -2px -2px 5px rgb(255 255 255 / 10%);
    }

    svg {
      width: 22px;
      height: 22px;
      fill: var(--tip-color);
    }

    .line {
      fill: none;
      stroke: var(--tip-color);
      stroke-linecap: round;
      stroke-width: 2;
    }

    .state {
      flex-shrink: 0;
      padding: 1px 8px;
      margin-left: auto;
      font-size: 0.65rem;
      text-transform: uppercase;
      background: color-mix(in srgb, var(--tip-color) 45%, transparent);
      border-radius: 999px;
    }

    p {
      margin: 0;
      white-space: pre-line;
    }

    .part {
      padding-left: 8px;
      color: rgb(255 255 255 / 70%);
      border-left: 2px solid rgb(var(--accent-rgb) / 45%);

      b {
        color: var(--accent);
      }
    }

    .hint {
      padding-top: 6px;
      color: var(--accent);
      border-top: 1px solid rgb(255 255 255 / 10%);
    }
  `,
})
export class TipCard {
  readonly about = input.required<Tip>();
  protected readonly name = computed(() => {
    const about = this.about();
    return 'label' in about ? about.label : about.name;
  });
  readonly label = input('');
  readonly hint = input<string | null>();
  /** For those the player switches on and off */
  readonly on = input<boolean>();

  protected readonly item = computed(() => {
    const about = this.about();
    return about instanceof Item ? about : null;
  });
  protected readonly status = computed(() => {
    const about = this.about();
    return 'path' in about ? about : null;
  });
  protected readonly parts = computed(() => {
    const about = this.about();
    return 'parts' in about ? (about.parts ?? []) : [];
  });
}
