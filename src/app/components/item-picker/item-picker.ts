import { type ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { Component, computed, ElementRef, inject, input, output, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import type { Item } from '../../services/pokemon.models';
import type { BestItem } from '../../shared/best-items';
import { ItemIcon } from '../../shared/icons/item-icon';
import { AbilityTip } from '../ability-tip/ability-tip';
import { TipCard } from '../tip-card/tip-card';

const POPULAR_ITEMS = [
  'Leftovers',
  'Heavy-Duty Boots',
  'Choice Scarf',
  'Choice Band',
  'Choice Specs',
  'Life Orb',
  'Focus Sash',
  'Assault Vest',
  'Rocky Helmet',
  'Eviolite',
  'Booster Energy',
  'Sitrus Berry',
  'Lum Berry',
  'Black Sludge',
  'Expert Belt',
  'Light Clay',
  'Weakness Policy',
  'Air Balloon',
  'Covert Cloak',
  'Loaded Dice',
  'Clear Amulet',
  'Safety Goggles',
  'Protective Pads',
  'Utility Umbrella',
  'Punching Glove',
  'Mental Herb',
  'White Herb',
  'Power Herb',
  'Mirror Herb',
  'Red Card',
  'Eject Button',
  'Eject Pack',
  'Throat Spray',
  'Blunder Policy',
  'Room Service',
  'Flame Orb',
  'Toxic Orb',
  'Wide Lens',
  'Scope Lens',
  'Razor Claw',
  'Muscle Band',
  'Wise Glasses',
  'Shell Bell',
  'Quick Claw',
  "King's Rock",
  'Metronome',
  'Big Root',
  'Terrain Extender',
  'Heat Rock',
  'Damp Rock',
  'Smooth Rock',
  'Icy Rock',
  'Adrenaline Orb',
  'Ability Shield',
];

let nextId = 0;

/** Lowercase, no accents ("Poké Doll" -> "poke doll") */
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

interface ItemOption {
  id: number;
  name: string;
  /** What the game knows of it: none for "None" */
  item: Item | null;
  /** Best items: why it suits the Pokémon */
  why?: string;
  /** Cannot be given: not in the bag */
  missing?: boolean;
}

@Component({
  selector: 'app-item-picker',
  imports: [AbilityTip, ItemIcon, NgTemplateOutlet, OverlayModule, TipCard],
  templateUrl: './item-picker.html',
  styleUrl: './item-picker.scss',
  host: {
    '(document:mousedown)': 'onDocumentClick($event)',
    '[class.compact]': 'compact()',
  },
})
export class ItemPicker {
  private readonly db = inject(PokemonDb);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Item IDs of the Items pocket, and of the Berries pocket */
  readonly items = input<readonly number[]>([]);
  readonly berries = input<readonly number[]>([]);
  /** The items that suit the Pokémon the most, listed first even when they are not in the bag */
  readonly best = input<readonly BestItem[]>([]);
  readonly held = input(0);
  readonly value = input.required<number>();
  readonly disabled = input(false);
  /** Without its label, as large as the room it is given */
  readonly compact = input(false);
  readonly valueChange = output<number>();

  protected readonly labelId = `item-label-${nextId++}`;
  protected readonly open = signal(false);
  /** Option under the keyboard cursor while open */
  protected readonly activeId = signal<number | null>(null);
  protected readonly query = signal('');
  /** The row the tooltip stands by: that of the active option */
  protected readonly tipOrigin = signal<HTMLElement | null>(null);
  protected readonly tip = computed(() => {
    const id = this.activeId();
    const option = id && this.groups().flatMap((g) => g.options.filter((o) => o.id === id))[0];
    return option && option.item ? { ...option, item: option.item } : null;
  });

  protected point(option: ItemOption, row: EventTarget | null): void {
    this.activeId.set(option.id);
    // On a phone it would hide the list
    this.tipOrigin.set(innerWidth < 700 ? null : (row as HTMLElement));
  }

  /** Beside the option, or under it when there is no room */
  protected readonly tooltipPositions: ConnectedPosition[] = [
    { originX: 'end', originY: 'center', overlayX: 'start', overlayY: 'center', offsetX: 12 },
    { originX: 'start', originY: 'center', overlayX: 'end', overlayY: 'center', offsetX: -12 },
    { originX: 'center', originY: 'bottom', overlayX: 'center', overlayY: 'top', offsetY: 4 },
    { originX: 'center', originY: 'top', overlayX: 'center', overlayY: 'bottom', offsetY: -4 },
  ];

  private option(id: number): ItemOption {
    const item = this.db.items.get(id);
    return {
      id,
      name: id ? (item?.name ?? `#${id}`) : 'None',
      item: item ?? null,
    };
  }

  private byName(ids: Iterable<number>): ItemOption[] {
    return [...new Set(ids)]
      .map((id) => this.option(id))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  protected readonly groups = computed(() => {
    const inBag = [...this.items(), ...this.berries()];
    const held = this.held();
    const best = this.best().map(({ item, why }) => ({
      ...this.option(item.id),
      why,
      missing: item.id !== held && !inBag.includes(item.id),
    }));
    const first = new Set(best.map((o) => o.id));
    const popular = [...new Set(inBag)]
      .map((id) => this.option(id))
      .filter((o) => !first.has(o.id) && POPULAR_ITEMS.includes(o.name))
      .sort((a, b) => POPULAR_ITEMS.indexOf(a.name) - POPULAR_ITEMS.indexOf(b.name));
    const taken = new Set([...first, ...popular.map((o) => o.id)]);
    const query = normalize(this.query());
    const matches = (o: ItemOption) => normalize(o.name).includes(query);
    return [
      { label: '', options: [this.option(0)] },
      { label: 'Best for this Pokémon', options: best },
      {
        label: 'Held now',
        options: held && !inBag.includes(held) && !first.has(held) ? [this.option(held)] : [],
      },
      { label: 'Popular', options: popular },
      { label: 'Items', options: this.byName(this.items().filter((id) => !taken.has(id))) },
      { label: 'Berries', options: this.byName(this.berries().filter((id) => !taken.has(id))) },
    ]
      .map((g) => ({ ...g, options: query ? g.options.filter(matches) : g.options }))
      .filter((g) => g.options.length);
  });

  /** Every option in display order, for keyboard moves */
  private readonly ordered = computed(() =>
    this.groups().flatMap((g) => g.options.filter((o) => !o.missing)),
  );

  protected readonly selected = computed(() => this.option(this.value()));

  protected toggle(): void {
    if (this.disabled()) return;
    if (this.open()) this.close();
    else this.show();
  }

  protected pick(option: ItemOption): void {
    if (option.missing) return;
    if (option.id !== this.value()) this.valueChange.emit(option.id);
    this.close();
  }

  protected search(text: string): void {
    this.query.set(text);
    const first = this.ordered()[0];
    this.activeId.set(first?.id ?? null);
    if (first) this.scrollTo(first.id);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (
      !this.open() &&
      event.key.length === 1 &&
      /\S/.test(event.key) &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      event.preventDefault();
      this.show(event.key);
      return;
    }
    if (event.key === 'Escape') {
      if (this.open()) event.stopPropagation();
      this.close();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!this.open()) {
        this.show();
        return;
      }
      const ordered = this.ordered();
      const index = ordered.findIndex((o) => o.id === this.activeId());
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = ordered[(index + step + ordered.length) % ordered.length];
      this.activeId.set(next.id);
      this.scrollTo(next.id);
      return;
    }
    const inSearch = event.target instanceof HTMLInputElement;
    if ((event.key === 'Enter' || (event.key === ' ' && !inSearch)) && this.open()) {
      event.preventDefault();
      const option = this.ordered().find((o) => o.id === this.activeId());
      if (option) this.pick(option);
    }
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close();
  }

  private show(query = ''): void {
    this.open.set(true);
    this.query.set('');
    this.activeId.set(this.value());
    if (query) this.search(query);
    // Focus the search box, so typing filters right away
    setTimeout(() => {
      this.host.nativeElement.querySelector<HTMLInputElement>('.search')?.focus();
      this.scrollTo(this.activeId() ?? this.value());
    });
  }

  private close(): void {
    if (!this.open()) return;
    const hadFocus = this.host.nativeElement.contains(document.activeElement);
    this.open.set(false);
    this.tipOrigin.set(null);
    this.query.set('');
    if (hadFocus) this.host.nativeElement.querySelector<HTMLButtonElement>('.trigger')?.focus();
  }

  private scrollTo(id: number): void {
    // Once the rows of the search are there
    setTimeout(() => {
      const row = this.host.nativeElement.querySelector<HTMLElement>(`[data-item="${id}"]`);
      row?.scrollIntoView({ block: 'nearest' });
      this.tipOrigin.set(row);
    });
  }
}
