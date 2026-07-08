import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import {
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { Ability } from '../../services/pokemon.models';
import type { Compatible } from '../../states/save-editor-session';
import { ArchetypeIcon } from '../../shared/icons/archetype-icon';

const ROW_HEIGHT = 46;

/** An ability, or the title of a group */
interface Row {
  ability?: Ability;
  /** Among the abilities; -1 for a title */
  index: number;
  title?: string;
  note?: string;
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Unrestricted mode: finds any ability, by its name or by what it does */
@Component({
  selector: 'app-ability-search',
  imports: [ArchetypeIcon, ScrollingModule],
  template: `
    <svg class="magnifier" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5L20 20" />
    </svg>
    <input
      #field
      class="text-input"
      type="text"
      role="combobox"
      [placeholder]="(label() || 'Search any ' + kind()) + ' or effect…'"
      [attr.aria-label]="label() || 'Search any ' + kind()"
      aria-controls="any-ability"
      autocomplete="off"
      spellcheck="false"
      [attr.aria-expanded]="open()"
      [attr.aria-activedescendant]="
        open() && visible()[active()] ? 'any-ability-' + visible()[active()].id : null
      "
      [value]="query()"
      (focus)="open.set(true)"
      (click)="open.set(true)"
      (input)="search($any($event.target).value)"
      (keydown)="onKeydown($event)"
    />
    @if (open()) {
      <div class="popup" id="any-ability" role="listbox" aria-label="Abilities">
        @if (visible().length) {
          <cdk-virtual-scroll-viewport
            class="results"
            [itemSize]="rowHeight"
            [style.height.px]="listHeight()"
          >
            <div
              *cdkVirtualFor="let row of rows(); trackBy: idOf"
              class="line"
              role="presentation"
              (mousedown)="$event.preventDefault()"
            >
              @if (row.ability; as ability) {
                <div
                  class="row"
                  role="option"
                  [id]="'any-ability-' + ability.id"
                  [class.active]="row.index === active()"
                  [attr.aria-selected]="ability.id === value()"
                  [title]="ability.description"
                  (mouseenter)="active.set(row.index)"
                  (click)="choose(ability)"
                >
                  <span class="icon">
                    @if (ability.archetype; as archetype) {
                      <app-archetype-icon [archetype]="archetype" />
                    }
                  </span>
                  <b>{{ ability.name }}</b>
                  <span class="description">{{ ability.description }}</span>
                </div>
              } @else {
                <div class="group" [title]="row.note">
                  <b>{{ row.title }}</b> <span>{{ row.note }}</span>
                </div>
              }
            </div>
          </cdk-virtual-scroll-viewport>
        } @else {
          <p class="no-match">No ability matches “{{ query() }}”.</p>
        }
      </div>
    }
  `,
  styleUrl: './ability-search.scss',
  host: { '(document:mousedown)': 'onDocumentClick($event)' },
})
export class AbilitySearch {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private readonly viewport = viewChild(CdkVirtualScrollViewport);

  /** In the order of the list */
  readonly abilities = input.required<readonly Ability[]>();
  readonly kind = input<'ability' | 'innate'>('ability');
  /** Instead of "Search any ability" */
  readonly label = input('');
  /** The one the Pokémon has */
  readonly value = input<number | null>(null);
  readonly pick = output<Ability>();
  /** Listed first, apart from the others. null: one list */
  readonly compatible = input<() => Compatible | null>(() => null);

  protected readonly open = signal(false);
  protected readonly query = signal('');
  protected readonly rowHeight = ROW_HEIGHT;
  protected readonly idOf = (_: number, row: Row) => row.ability?.id ?? row.title;

  private readonly searchable = computed(() =>
    this.abilities().map((ability) => ({
      ability,
      name: plain(ability.name),
      text: plain(ability.description ?? ''),
    })),
  );
  /** The names that start with the text, then those that have it, then the descriptions */
  private readonly matching = computed(() => {
    const query = plain(this.query());
    const all = this.searchable();
    if (!query) return this.abilities();
    const starts = all.filter((a) => a.name.startsWith(query));
    const has = all.filter((a) => !a.name.startsWith(query) && a.name.includes(query));
    const does = all.filter((a) => !a.name.includes(query) && a.text.includes(query));
    return [...starts, ...has, ...does].map((a) => a.ability);
  });
  private readonly groups = computed(() => {
    const compatible = this.compatible()();
    const all = this.matching();
    if (!compatible) return { first: all, others: [], kept: [] };
    return {
      first: all.filter((a) => compatible.ids.has(a.id)),
      others: all.filter((a) => !compatible.ids.has(a.id)),
      kept: compatible.kept,
    };
  });
  protected readonly visible = computed(() => [...this.groups().first, ...this.groups().others]);
  protected readonly rows = computed<Row[]>(() => {
    const { first, others, kept } = this.groups();
    const rows = this.visible().map((ability, index): Row => ({ ability, index }));
    if (!kept.length) return rows;
    const lost = kept.length > 1 ? 'some of them are' : `${kept[0]} is`;
    const title = this.kind() === 'innate' ? 'Compatible innates' : 'Compatible abilities';
    return [
      ...(first.length ? [{ title, note: `keep ${kept.join(', ')}`, index: -1 }] : []),
      ...rows.slice(0, first.length),
      ...(others.length ? [{ title: 'Others', note: `${lost} drawn again`, index: -1 }] : []),
      ...rows.slice(first.length),
    ];
  });
  /** Ability under the keyboard cursor: the best match, even among the others */
  protected readonly active = linkedSignal(() =>
    this.query() ? Math.max(0, this.visible().indexOf(this.matching()[0])) : 0,
  );
  protected readonly listHeight = computed(() => Math.min(7, this.rows().length) * ROW_HEIGHT);

  protected search(text: string): void {
    this.query.set(text);
    this.open.set(true);
    this.viewport()?.scrollToIndex(0);
    // Once the new results are there
    setTimeout(() => this.reveal(this.active()));
  }

  protected choose(ability: Ability | undefined): void {
    if (!ability) return;
    this.close();
    this.field().nativeElement.blur();
    this.pick.emit(ability);
  }

  private close(): void {
    this.open.set(false);
    this.query.set('');
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' || event.key === 'Tab') {
      this.close();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (this.open()) this.choose(this.visible()[this.active()]);
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    this.open.set(true);
    const last = this.visible().length - 1;
    const next = Math.max(0, Math.min(last, this.active() + step));
    this.active.set(next);
    this.reveal(next);
  }

  private reveal(index: number): void {
    const viewport = this.viewport();
    if (!viewport) return;
    const top = viewport.measureScrollOffset();
    const row = this.rows().findIndex((r) => r.index === index) * ROW_HEIGHT;
    if (row <= ROW_HEIGHT) return viewport.scrollToOffset(0);
    if (row < top) viewport.scrollToOffset(row);
    else if (row + ROW_HEIGHT > top + this.listHeight()) {
      viewport.scrollToOffset(row + ROW_HEIGHT - this.listHeight());
    }
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close();
  }
}
