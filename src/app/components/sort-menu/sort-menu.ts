import {
  Component,
  computed,
  ElementRef,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';

export interface SortOption {
  key: string;
  label: string;
  /** How it goes */
  order: string;
  /** Small, side by side at the end of the menu */
  stat?: boolean;
}

/** What a list is sorted by */
@Component({
  selector: 'app-sort-menu',
  template: `
    <button
      #trigger
      type="button"
      class="trigger"
      aria-haspopup="menu"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="'Sort: ' + current()?.label"
      [title]="current()?.order ?? ''"
      (click)="open() ? open.set(false) : show()"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 5v14M3.5 15.500L7 19l3.500-3.500M13 6h8M13 12h6M13 18h4" />
      </svg>
      <span class="text">{{ current()?.label }}</span>
      <svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
    </button>
    @if (open()) {
      <div class="popup" role="menu" aria-label="Sort by">
        <span class="heading" role="presentation">Sort by</span>
        @for (option of options(); track option.key) {
          <button
            type="button"
            role="menuitemradio"
            class="option"
            [class.stat]="option.stat"
            [attr.aria-checked]="option.key === value()"
            [title]="option.stat ? option.order : ''"
            (click)="choose(option.key)"
          >
            <span>{{ option.label }}</span>
            @if (!option.stat) {
              <small>{{ option.order }}</small>
            }
          </button>
        }
      </div>
    }
  `,
  styleUrl: './sort-menu.scss',
  host: { '(keydown)': 'onKeydown($event)', '(focusout)': 'onFocusOut($event)' },
})
export class SortMenu {
  readonly options = input.required<readonly SortOption[]>();
  readonly value = model.required<string>();

  protected readonly open = signal(false);
  protected readonly current = computed(() => this.options().find((o) => o.key === this.value()));
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

  private readonly items = () => [
    ...this.host.nativeElement.querySelectorAll<HTMLButtonElement>('.option'),
  ];

  protected show(): void {
    this.open.set(true);
    // Once the menu is there: on the current one
    setTimeout(() =>
      this.items()
        .find((item) => item.getAttribute('aria-checked') === 'true')
        ?.focus(),
    );
  }

  protected choose(key: string): void {
    this.close();
    this.value.set(key);
  }

  private close(): void {
    this.open.set(false);
    this.trigger().nativeElement.focus();
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.open()) {
      event.stopPropagation();
      this.close();
      return;
    }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    if (!this.open()) {
      this.show();
      return;
    }
    const items = this.items();
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(index + step + items.length) % items.length]?.focus();
  }

  protected onFocusOut(event: FocusEvent): void {
    if (!this.host.nativeElement.contains(event.relatedTarget as Node)) this.open.set(false);
  }
}
