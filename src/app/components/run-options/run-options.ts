import {
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { RandomInnates } from '../random-innates/random-innates';
import { type RunOptions, type Season, SEASONS } from '../../shared/elite-redux-options';

/** Strokes of the icons, on a 24 x 24 grid */
const SEASON_ICONS: Readonly<Record<Season, string>> = {
  Spring:
    'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M12 9.5C9 7 9.5 3 12 3s3 4 0 6.500M14.5 12c2.5-3 6.5-2.5 6.5 0s-4 3-6.5 0M12 14.500c3 2.5 2.5 6.5 0 6.500s-3-4 0-6.500M9.5 12c-2.5 3-6.5 2.5-6.5 0s4-3 6.5 0',
  Summer:
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2.500v2.500M12 19v2.500M2.5 12H5M19 12h2.500M5.3 5.300l1.7 1.700M17 17l1.7 1.700M18.7 5.300L17 7M7 17l-1.7 1.7',
  Autumn: 'M5 19C3 10 9 4 20 4c0 11-6 17-13 14M4 21c2-5 6-9 10-11',
  Winter:
    'M12 2.500v19M3.8 7.250l16.4 9.500M20.2 7.250l-16.4 9.500M9.5 4.500L12 7l2.5-2.500M9.5 19.500L12 17l2.5 2.5',
  Automatic: 'M4 6.500h16V20H4zM4 10.500h16M8 4v4M16 4v4',
};

/** Elite Redux: what the game lets the player be and see, kept in the save */
@Component({
  selector: 'app-run-options',
  imports: [RandomInnates],
  templateUrl: './run-options.html',
  styleUrl: './run-options.scss',
})
export class RunOptionsBar {
  readonly run = input.required<RunOptions>();
  readonly runChange = output<Partial<RunOptions>>();
  /** Unrestricted mode: the innates can be made random */
  readonly unrestricted = input(false);
  protected readonly asking = signal(false);
  private readonly innates = viewChild<ElementRef<HTMLButtonElement>>('innates');

  protected readonly seasons = SEASONS;
  protected readonly girl = computed(() => this.run().gender === 'Girl');
  protected readonly icons = SEASON_ICONS;
  protected readonly open = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

  private readonly items = () => [
    ...this.host.nativeElement.querySelectorAll<HTMLButtonElement>('.option'),
  ];

  protected show(): void {
    this.open.set(true);
    // Once the menu is there: on the season of the save
    setTimeout(() =>
      this.items()
        .find((item) => item.ariaChecked === 'true')
        ?.focus(),
    );
  }

  protected setSeason(season: Season): void {
    this.close();
    if (season !== this.run().season) this.runChange.emit({ season });
  }

  protected ask(): void {
    this.asking.update((asking) => !asking);
  }

  protected answer(yes: boolean): void {
    this.asking.set(false);
    this.innates()?.nativeElement.focus();
    if (yes) this.runChange.emit({ innates: !this.run().innates });
  }

  protected onAskFocusOut(event: FocusEvent): void {
    const inside = (event.currentTarget as HTMLElement).contains(event.relatedTarget as Node);
    if (!inside) this.asking.set(false);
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
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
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
    const inside = (event.currentTarget as HTMLElement).contains(event.relatedTarget as Node);
    if (!inside) this.open.set(false);
  }
}
