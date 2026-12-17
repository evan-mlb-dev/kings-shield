import { effect, Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'king_shield_move_reminders';

function read(): Map<string, readonly number[]> {
  try {
    return new Map(Object.entries(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')));
  } catch {
    return new Map();
  }
}

/**
 * Moves a build wants that a Pokémon cannot have yet, by Pokémon key. They only live on the site,
 * never in the save: the Save Editor shows them greyed out, in the empty slots.
 */
@Injectable({
  providedIn: 'root',
})
export class MoveRemindersState {
  private readonly all = signal<ReadonlyMap<string, readonly number[]>>(read());

  constructor() {
    effect(() => {
      const all = this.all();
      try {
        if (all.size) localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(all)));
        else localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Storage unavailable: the reminders only last for this visit
      }
    });
  }

  of(key: string): readonly number[] {
    return this.all().get(key) ?? [];
  }

  /** None: forgets the Pokémon */
  set(key: string, moves: readonly number[]): void {
    if (!moves.length && !this.all().has(key)) return;
    this.all.update((all) => {
      const next = new Map(all);
      if (moves.length) next.set(key, [...moves]);
      else next.delete(key);
      return next;
    });
  }

  /** The key of a Pokémon changes with its nature, its shininess or its trainer */
  rename(oldKey: string, newKey: string): void {
    const moves = this.of(oldKey);
    if (!moves.length) return;
    this.set(oldKey, []);
    this.set(newKey, moves);
  }
}
