import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { BuildsApi } from '../services/builds-api';
import { AccountState } from './account';
import { BuildsState } from './builds';

export type Vote = -1 | 0 | 1;

/** What the player votes for the builds of the community, with the account or else this browser */
@Injectable({ providedIn: 'root' })
export class BuildVotes {
  private readonly api = inject(BuildsApi);
  private readonly builds = inject(BuildsState);
  private readonly account = inject(AccountState).account;
  private readonly mine = signal<Readonly<Record<string, Vote>>>({});

  constructor() {
    effect(() => {
      const key = this.account()?.key;
      untracked(() => void this.load(key));
    });
  }

  of(id: number): Vote {
    return this.mine()[id] ?? 0;
  }

  async vote(id: number, value: Vote): Promise<void> {
    const count = await this.api.vote(id, value, this.account()?.key);
    this.mine.update((mine) => ({ ...mine, [id]: value }));
    this.builds.counted(id, count);
  }

  private async load(key?: string): Promise<void> {
    if (!this.api.open) return;
    try {
      const mine = await this.api.myVotes(key);
      if (key === this.account()?.key) this.mine.set(mine);
    } catch {
      // The arrows are not lit: voting again changes nothing
    }
  }
}
