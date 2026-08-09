import { inject, Injectable, signal } from '@angular/core';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { BuildsApi } from '../services/builds-api';
import { capStep, levelCapsOf } from '../shared/level-caps';
import { buildOf, defaultTitle, type NewBuild, textProblem } from '../shared/shared-builds';
import { AccountState } from './account';
import { BuildsState } from './builds';
import { DEFAULT_SAVE_NAME } from './default-save';
import { GameStateService } from './game-state';
import { LevelCapState } from './level-cap';
import { SaveEditorSession } from './save-editor-session';

const AUTHOR_KEY = 'king_shield_build_author';
const OPTION_KEYS = { saving: 'king_shield_save_builds', posting: 'king_shield_post_builds' };

function stored(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function store(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // Storage unavailable: only for this visit
  }
}

/** Who the builds of the player are by, and the options to keep and to post those of the team on each download */
@Injectable({ providedIn: 'root' })
export class BuildPoster {
  private readonly api = inject(BuildsApi);
  private readonly db = inject(PokemonDb);
  private readonly builds = inject(BuildsState);
  private readonly account = inject(AccountState).account;
  private readonly gameState = inject(GameStateService);
  private readonly session = inject(SaveEditorSession);
  private readonly levelCap = inject(LevelCapState).cap;

  /** On unless the player turns it off: it stays private */
  readonly saving = signal(stored(OPTION_KEYS.saving) !== 'off');
  /** Off until the player turns it on: it makes the builds and the name public */
  readonly posting = signal(this.api.open && stored(OPTION_KEYS.posting) === 'on');

  toggle(option: keyof typeof OPTION_KEYS): void {
    this[option].update((on) => !on);
    store(OPTION_KEYS[option], this[option]() ? 'on' : 'off');
  }

  /** The name of the account, else the nickname picked, else the trainer of the save, else one drawn for them */
  author(): string {
    const names = [this.account()?.name ?? '', stored(AUTHOR_KEY), this.trainer()];
    const known = names.find((n) => !textProblem('author', n));
    if (known) return known;
    const drawn = `Trainer${100_000 + Math.floor(Math.random() * 900_000)}`;
    store(AUTHOR_KEY, drawn);
    return drawn;
  }

  /** Kept for the next builds and the next visits */
  setAuthor(name: string): void {
    if (!this.account() && !textProblem('author', name)) store(AUTHOR_KEY, name.trim());
  }

  private isDemo(): boolean {
    return !!this.gameState.saveName()?.startsWith(DEFAULT_SAVE_NAME.replace('.sav', ''));
  }

  private trainer(): string {
    return this.isDemo() ? '' : (this.gameState.pkmnData()?.trainerName.trim() ?? '');
  }

  /** The builds of the team to keep or to post, with its changes; none when both options are off */
  teamBuilds(): NewBuild[] {
    const save = this.session.save();
    if (!(this.saving() || this.posting()) || !save || this.isDemo()) return [];
    const game = this.db.game();
    const cap = capStep(this.levelCap(), levelCapsOf(game, save, this.db));
    const author = this.author();
    const bySpecies = new Map<number, NewBuild>();
    for (const parsed of this.session.plannedTeam() ?? save.team) {
      const own = buildOf(parsed, game, this.db);
      if (!own || bySpecies.has(own.species)) continue;
      const name = this.db.species.get(own.species)?.name ?? '';
      const build = { ...own, level_cap: cap, title: defaultTitle(name, cap), note: '', author };
      // Unchanged since it was written: with its title and its note
      const same = this.builds.sameAs(build);
      const { title, note } = same ?? build;
      bySpecies.set(own.species, { ...build, title, note });
    }
    return [...bySpecies.values()];
  }

  /** Each takes the place of the one the player had for this Pokémon and level cap. Returns what to tell them */
  async downloaded(builds: readonly NewBuild[]): Promise<string> {
    if (!this.saving()) return this.post(builds);
    for (const build of builds) if (!this.builds.sameAs(build)) this.builds.replace(build);
    const saved = 'The builds of your team are in your builds.';
    return this.posting() ? `${saved} ${await this.post(builds)}` : saved;
  }

  private async post(builds: readonly NewBuild[]): Promise<string> {
    try {
      const count = await this.api.post(builds, this.account()?.key);
      if (count) void this.builds.load(true);
      return count
        ? `${count} ${count > 1 ? 'builds' : 'build'} posted as ${builds[0].author}.`
        : 'The builds of your team were already posted.';
    } catch (error) {
      return `The builds of your team were not posted: ${(error as Error).message}`;
    }
  }
}
