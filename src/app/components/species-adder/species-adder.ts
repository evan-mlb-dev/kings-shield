import { ScrollingModule } from '@angular/cdk/scrolling';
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
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import { type DexEntry, dexEntries } from '../../shared/dex';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';
import { SaveEditorSession } from '../../states/save-editor-session';
import { UnrestrictedState } from '../../states/unrestricted';

/** Typed on the page, it adds without the Unrestricted mode (and no longer does, the next time) */
const CODE = 'masterball!!';

const plain = (text: string) =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Adds any Pokémon of the game to the save */
@Component({
  selector: 'app-species-adder',
  imports: [ScrollingModule, PokemonSprite],
  template: `
    <button
      type="button"
      class="trigger"
      aria-label="Add a Pokémon"
      aria-haspopup="dialog"
      [attr.aria-expanded]="open()"
      [title]="
        teamFull()
          ? 'Your team is full: the Pokémon goes to the PC'
          : 'Any Pokémon of the game, at the level cap'
      "
      (click)="toggle()"
    >
      +<span class="label"> Add a Pokémon</span>
    </button>
    @if (open() && !allowed()) {
      <div
        class="popup ask"
        role="alertdialog"
        aria-labelledby="add-title"
        aria-describedby="add-text"
      >
        <b id="add-title">Turn on Unrestricted mode?</b>
        <p id="add-text">
          It is needed to add a Pokémon. It also lets you give any move, and more abilities in some
          games. You can turn it off at any time.
        </p>
        <div class="answers">
          <button #cancel type="button" class="chip" (click)="open.set(false)">Cancel</button>
          <button type="button" class="chip yes" (click)="turnOn()">Turn on</button>
        </div>
      </div>
    } @else if (open()) {
      <div class="popup" role="dialog" aria-label="Add a Pokémon">
        <input
          #searchInput
          class="text-input"
          type="search"
          placeholder="Search a name or a number…"
          aria-label="Search the Pokémon to add"
          autocomplete="off"
          [value]="query()"
          (input)="query.set($any($event.target).value)"
          (keydown.enter)="choose(visible()[0])"
        />
        @if (visible().length) {
          <cdk-virtual-scroll-viewport class="list" itemSize="44">
            <button
              *cdkVirtualFor="let entry of visible(); trackBy: rowId"
              type="button"
              class="row"
              (click)="choose(entry)"
            >
              <app-pokemon-sprite [speciesId]="entry.id" [name]="entry.name" />
              <span class="name">{{ entry.name }}</span>
              <small>BST {{ entry.total }}</small>
            </button>
          </cdk-virtual-scroll-viewport>
        } @else {
          <p class="no-match">No Pokémon found.</p>
        }
      </div>
    }
  `,
  styleUrl: './species-adder.scss',
  host: {
    '(document:keydown)': 'listen($event)',
    '(document:mousedown)': 'onDocumentClick($event)',
    '(keydown.escape)': 'open.set(false)',
  },
})
export class SpeciesAdder {
  protected readonly session = inject(SaveEditorSession);
  private readonly unrestricted = inject(UnrestrictedState).on;
  protected readonly allowed = computed(() => this.unrestricted() || this.session.canAdd());
  private readonly db = inject(PokemonDb);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly cancel = viewChild<ElementRef<HTMLButtonElement>>('cancel');
  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');

  readonly teamFull = input(false);
  /** Species ID */
  readonly pick = output<number>();
  /** The code was typed, maybe in the search field of the page */
  readonly unlocked = output<void>();

  protected readonly open = signal(false);
  protected readonly query = signal('');
  private typed = '';

  private readonly all = computed<DexEntry[]>(() => {
    this.db.game(); // The maps are filled again in place
    // Without its experience curve, its level cannot be written
    return dexEntries(this.db).filter((e) => e.species.growthRate);
  });
  protected readonly visible = computed(() => {
    const query = plain(this.query());
    return this.all().filter((e) => plain(e.name).includes(query) || String(e.dex) === query);
  });
  protected readonly rowId = (_: number, entry: DexEntry) => entry.id;

  protected listen(event: KeyboardEvent): void {
    // Shift, Alt Gr... come as keys of their own
    if (event.key?.length !== 1) return;
    const field = event.target instanceof HTMLInputElement && event.target.type !== 'search';
    this.typed = field ? '' : (this.typed + event.key.toLowerCase()).slice(-CODE.length);
    if (this.typed !== CODE) return;
    event.preventDefault();
    if (event.target instanceof HTMLInputElement) event.target.value = '';
    this.typed = '';
    this.open.set(false);
    this.session.canAdd.update((on) => !on);
    this.unlocked.emit();
  }

  protected toggle(): void {
    this.open.update((open) => !open);
    this.query.set('');
    if (this.open()) this.focusInside();
  }

  /** Then straight on to the list */
  protected turnOn(): void {
    this.unrestricted.set(true);
    this.focusInside();
  }

  private focusInside(): void {
    setTimeout(() => (this.searchInput() ?? this.cancel())?.nativeElement.focus());
  }

  protected choose(entry: DexEntry | undefined): void {
    if (!entry) return;
    this.open.set(false);
    this.pick.emit(entry.id);
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (!this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
}
