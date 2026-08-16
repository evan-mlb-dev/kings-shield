import { computed, inject, Injectable, signal } from '@angular/core';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { BuildsApi, type Votes } from '../services/builds-api';
import type { GameId } from '../services/save-file-parser';
import { recommendedBuilds } from '../shared/recommended-builds';
import {
  defaultTitle,
  type NewBuild,
  type SharedBuild,
  showBuild,
  type ShownBuild,
} from '../shared/shared-builds';

const STORAGE_KEY = 'king_shield_my_builds';
const FOLLOWED_KEY = 'king_shield_followed_players';

export interface ListedBuild extends ShownBuild {
  mine: boolean;
  /** As it is in the database, with its votes */
  online?: SharedBuild;
}

export const scoreOf = (build?: SharedBuild) => (build?.upvotes ?? 0) - (build?.downvotes ?? 0);

function read<T>(key: string): T[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function approvalOf({ upvotes = 0, downvotes = 0 }: Partial<SharedBuild> = {}): string {
  const all = upvotes + downvotes;
  return all ? `${Math.round((upvotes / all) * 100)}% upvoted` : 'No votes yet';
}

/** What makes two builds the same, as in the database */
const contentOf = (b: NewBuild) =>
  JSON.stringify([b.species, b.level_cap, b.ability, b.innates, b.item, b.nature, b.moves, b.evs]);

/** Builds of the player, kept in this browser, and those of the community, for the game of the save */
@Injectable({ providedIn: 'root' })
export class BuildsState {
  private readonly api = inject(BuildsApi);
  private readonly db = inject(PokemonDb);

  private readonly own = signal<readonly SharedBuild[]>(read(STORAGE_KEY));
  readonly mine = this.own.asReadonly();
  private readonly community = signal<{ game: GameId; builds: SharedBuild[] } | null>(null);
  /** Nicknames of the players whose builds come first in the Save Editor */
  readonly followed = signal<readonly string[]>(read(FOLLOWED_KEY));
  readonly loading = signal(false);
  readonly error = signal('');

  /** Mine first */
  readonly all = computed<ListedBuild[]>(() => {
    const game = this.db.game();
    this.db.edition(); // Its data is read again
    const mine = this.mine().filter((b) => b.game === game);
    const known = new Set(mine.map(contentOf));
    const community = this.community();
    const others = community?.game === game ? community.builds : [];
    const online = new Map(others.map((b) => [contentOf(b), b]));
    return [
      ...mine.map((build) => ({ build, mine: true })),
      ...others.filter((b) => !known.has(contentOf(b))).map((build) => ({ build, mine: false })),
    ].flatMap(({ build, mine }) => {
      const shown = showBuild(build, this.db);
      return shown ? [{ ...shown, mine, online: online.get(contentOf(build)) }] : [];
    });
  });

  /** With the recommended ones */
  readonly listed = computed<ListedBuild[]>(() => [
    ...this.all(),
    ...this.recommended().map((shown) => ({ ...shown, mine: false })),
  ]);
  private readonly recommended = computed(() => {
    this.db.game();
    this.db.edition();
    return recommendedBuilds(this.db);
  });

  /** Those of the community, once per game and per visit unless it failed or one was just posted */
  async load(again = false): Promise<void> {
    const game = this.db.game();
    if (!this.api.open || (!again && this.community()?.game === game)) return;
    this.loading.set(true);
    this.error.set('');
    try {
      const builds = await this.api.list(game);
      // Another save may have been loaded meanwhile
      if (game !== this.db.game()) return;
      // The best rated first. Not sorted again on a vote: nothing moves under the cursor
      builds.sort((a, b) => scoreOf(b) - scoreOf(a));
      this.community.set({ game, builds });
    } catch (error) {
      if (game === this.db.game()) this.error.set((error as Error).message);
    } finally {
      if (game === this.db.game()) this.loading.set(false);
    }
  }

  counted(id: number, votes: Votes): void {
    this.community.update(
      (all) =>
        all && { ...all, builds: all.builds.map((b) => (b.id === id ? { ...b, ...votes } : b)) },
    );
  }

  /** Mine with the same content, whatever its texts */
  sameAs(build: NewBuild): SharedBuild | undefined {
    return this.mine().find((b) => b.game === build.game && contentOf(b) === contentOf(build));
  }

  /** In the place of mine for this Pokémon and level cap, but for those with a title or a note of the player */
  replace(build: NewBuild): void {
    const name = this.db.species.get(build.species)?.name ?? '';
    const written = (b: NewBuild) => !!b.note || b.title !== defaultTitle(name, b.level_cap);
    const other = (b: NewBuild) =>
      b.game !== build.game || b.species !== build.species || b.level_cap !== build.level_cap;
    this.store(this.mine().filter((b) => other(b) || written(b)));
    this.keep(build);
  }

  /** Returns its ID, below 0: those of the database are above */
  keep(build: NewBuild): number {
    const same = this.sameAs(build);
    const id = same?.id ?? Math.min(0, ...this.mine().map((b) => b.id)) - 1;
    const kept = { ...build, id, created_at: new Date().toISOString() };
    this.store([kept, ...this.mine().filter((b) => b.id !== id)]);
    return id;
  }

  toggleFollowed(author: string): void {
    this.followed.update((all) =>
      all.includes(author) ? all.filter((name) => name !== author) : [...all, author],
    );
    try {
      localStorage.setItem(FOLLOWED_KEY, JSON.stringify(this.followed()));
    } catch {
      // Storage unavailable: only until the page is left
    }
  }

  remove(id: number): void {
    this.store(this.mine().filter((b) => b.id !== id));
  }

  /** Those of the account, in the place of mine */
  restore(builds: readonly SharedBuild[]): void {
    this.store(builds);
  }

  /** Those of the account, after mine */
  merge(builds: readonly SharedBuild[]): void {
    const known = new Set(this.mine().map((b) => b.game + contentOf(b)));
    const all = [...this.mine(), ...builds.filter((b) => !known.has(b.game + contentOf(b)))];
    this.store(all.map((build, i) => ({ ...build, id: -1 - i })));
  }

  private store(builds: readonly SharedBuild[]): void {
    this.own.set(builds);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(builds));
    } catch {
      // Storage unavailable: only for this visit
    }
  }
}
