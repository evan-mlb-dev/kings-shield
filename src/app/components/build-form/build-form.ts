import { Component, computed, inject, linkedSignal, output, signal } from '@angular/core';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import { BuildsApi } from '../../services/builds-api';
import {
  buildOf,
  defaultTitle,
  LIMITS,
  type NewBuild,
  showBuild,
  textProblem,
} from '../../shared/shared-builds';
import { ELITE_REDUX_CAPS, levelCapsOf } from '../../shared/level-caps';
import { PokemonSprite } from '../../shared/icons/pokemon-sprite';
import { AccountState } from '../../states/account';
import { BuildPoster } from '../../states/build-poster';
import { BuildsState } from '../../states/builds';
import { GameStateService, pokemonKey } from '../../states/game-state';
import { LevelCapState } from '../../states/level-cap';
import { SaveEditorSession } from '../../states/save-editor-session';
import { BuildCard } from '../build-card/build-card';

/** Posts the build of a Pokémon of the save, under the name of the account or any free nickname */
@Component({
  selector: 'app-build-form',
  imports: [BuildCard, PokemonSprite],
  template: `
    <div class="fields">
      <h2 class="accent-title">Post a build</h2>
      @if (choices().length) {
        <p class="hint" id="pick-label">
          Pick one of your Pokémon: its ability, moves, item, nature and EVs are the build. Change
          them in the Save Editor first if you need to.
        </p>
        <div class="mons" role="radiogroup" aria-labelledby="pick-label">
          @for (choice of choices(); track choice.key) {
            <button
              type="button"
              role="radio"
              [attr.aria-checked]="choice.key === picked()?.key"
              [title]="choice.name"
              (click)="pickedKey.set(choice.key)"
            >
              <app-pokemon-sprite [speciesId]="choice.build.species" [name]="choice.name" />
            </button>
          }
        </div>
        <label>
          Title (optional)
          <input
            class="text-input"
            [maxLength]="limits.title[1]"
            [placeholder]="titleIfNone()"
            [value]="title()"
            (input)="title.set($any($event.target).value)"
          />
        </label>
        <label>
          Made for level cap
          <select class="text-input" (change)="cap.set(+$any($event.target).value)">
            @for (option of caps(); track option) {
              <option [value]="option" [selected]="option === cap()">{{ option }}</option>
            }
          </select>
        </label>
        @if (!account()) {
          <label>
            Your nickname
            <input
              class="text-input"
              [maxLength]="limits.author[1]"
              autocomplete="nickname"
              [value]="author()"
              (input)="setAuthor($any($event.target).value)"
            />
          </label>
        }
        <label>
          How to play it (optional)
          <textarea
            class="text-input"
            rows="4"
            [maxLength]="limits.note[1]"
            [value]="note()"
            (input)="note.set($any($event.target).value)"
          ></textarea>
        </label>
        <p class="hint">
          "Save for me" keeps it in this browser{{ account() ? ' and in your account' : ' only' }}.
          @if (account(); as mine) {
            Posted, it is public at once, signed {{ mine.name }}.
          } @else {
            Posted, your build and nickname are public at once, so do not use your real name.
          }
          It replaces the one you posted for this Pokémon at the same level cap.
          @if (!account()) {
            Your nickname is remembered; create an account to keep it yours.
          }
        </p>
        <p class="status" role="status" [class.error]="error()">{{ error() || problem() }}</p>
      } @else {
        <p class="hint">
          Load a save with the Pokémon you want to share: its ability, moves, item, nature and EVs
          are the build.
        </p>
      }
      <div class="answers">
        <button type="button" (click)="closed.emit(null)">Cancel</button>
        <button type="button" [disabled]="!picked() || !!problem() || sending()" (click)="keep()">
          Save for me
        </button>
        <button
          type="button"
          class="post"
          [disabled]="!api.open || !picked() || !!problem() || sending()"
          (click)="post()"
        >
          {{ sending() ? 'Posting…' : 'Post it' }}
        </button>
      </div>
    </div>
    @if (preview(); as shown) {
      <app-build-card [shown]="shown" [preview]="true" />
    }
  `,
  styleUrl: './build-form.scss',
  host: { class: 'card', '(keydown.escape)': 'closed.emit(null)' },
})
export class BuildForm {
  private readonly db = inject(PokemonDb);
  protected readonly api = inject(BuildsApi);
  private readonly builds = inject(BuildsState);
  private readonly poster = inject(BuildPoster);
  private readonly gameState = inject(GameStateService);
  private readonly session = inject(SaveEditorSession);
  /** The build kept, and whether it was also posted; null: none */
  readonly closed = output<{ id: number; posted: boolean } | null>();
  protected readonly limits = LIMITS;

  /** With the changes of the Save Editor, downloaded or not */
  protected readonly choices = computed(() => {
    const game = this.db.game();
    const saved = this.gameState.pkmnData();
    const save = this.session.save() ?? saved;
    if (!save) return [];
    const team = this.session.plannedTeam() ?? save.team;
    const keys = new Set(team.map(pokemonKey));
    const others = [...save.team, ...save.pc].filter((p) => !keys.has(pokemonKey(p)));
    return [...team, ...others].flatMap((parsed) => {
      const build = buildOf(parsed, game, this.db);
      const name = this.db.species.get(parsed.speciesId)?.name ?? '';
      return build ? [{ key: pokemonKey(parsed), name, build }] : [];
    });
  });
  protected readonly pickedKey = signal<string | null>(null);
  protected readonly picked = computed(
    () => this.choices().find((c) => c.key === this.pickedKey()) ?? this.choices()[0] ?? null,
  );

  private readonly levelCap = inject(LevelCapState).cap;
  /** Those of every option of the game, and the one of the player whatever it is */
  protected readonly caps = computed(() => {
    const game = this.db.game();
    const all =
      game === 'elite-redux'
        ? ELITE_REDUX_CAPS.flat()
        : levelCapsOf(game, this.gameState.pkmnData(), this.db);
    return [...new Set([...all, this.levelCap()])].sort((a, b) => a - b);
  });
  protected readonly cap = linkedSignal(() => this.levelCap());
  protected readonly title = signal('');
  protected readonly note = signal('');
  protected readonly account = inject(AccountState).account;
  protected readonly author = signal(this.poster.author());
  protected setAuthor(name: string): void {
    this.author.set(name);
    this.poster.setAuthor(name);
  }

  protected readonly titleIfNone = computed(() =>
    defaultTitle(this.picked()?.name ?? '', this.cap()),
  );

  protected readonly build = computed<NewBuild | null>(() => {
    const picked = this.picked();
    if (!picked) return null;
    const [title, note, author] = [this.title, this.note, this.author].map((s) => s().trim());
    return {
      ...picked.build,
      level_cap: this.cap(),
      title: title || this.titleIfNone(),
      note,
      author,
    };
  });
  protected readonly preview = computed(() => {
    const build = this.build();
    return build && showBuild({ ...build, id: 0, created_at: '' }, this.db);
  });

  protected readonly problem = computed(() => {
    const title = this.title().trim() && textProblem('title', this.title());
    if (title) return `Title: ${title}`;
    const author = textProblem('author', this.author());
    if (author) return `Nickname: ${author}`;
    const note = textProblem('note', this.note());
    return note ? `How to play it: ${note}` : '';
  });
  protected readonly sending = signal(false);
  protected readonly error = signal('');

  protected keep(): void {
    const build = this.build();
    if (build && !this.problem()) this.finish(build, false);
  }

  private finish(build: NewBuild, posted: boolean): void {
    this.poster.setAuthor(build.author);
    this.closed.emit({ id: this.builds.keep(build), posted });
  }

  protected async post(): Promise<void> {
    const build = this.build();
    if (!build || this.problem() || this.sending()) return;
    this.sending.set(true);
    this.error.set('');
    try {
      if (!(await this.api.post([build], this.account()?.key)))
        throw new Error('This build was already posted.');
      void this.builds.load(true);
      this.finish(build, true);
    } catch (error) {
      this.error.set((error as Error).message);
    } finally {
      this.sending.set(false);
    }
  }
}
