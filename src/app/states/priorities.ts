import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'king_shield_priorities';
/** The last one; 1 comes first */
export const LAST_PRIORITY = 10;

function read(): Map<string, number> {
  try {
    return new Map(Object.entries(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')));
  } catch {
    return new Map();
  }
}

/** The order in which the player wants their Pokémon, by Pokémon key: 1 to 10, 0 without a priority */
@Injectable({ providedIn: 'root' })
export class PrioritiesState {
  private readonly all = signal<ReadonlyMap<string, number>>(read());

  of(key: string): number {
    return this.all().get(key) ?? 0;
  }

  /** 0: forgets the Pokémon */
  set(key: string, priority: number): void {
    const next = new Map(this.all());
    if (priority) next.set(key, priority);
    else next.delete(key);
    this.keep(next);
  }

  /** Whether one of these Pokémon has a priority */
  any(keys: readonly string[]): boolean {
    return keys.some((key) => this.all().has(key));
  }

  /** Forgets those of these Pokémon; the other saves keep theirs */
  clear(keys: readonly string[]): void {
    const gone = new Set(keys);
    this.keep(new Map([...this.all()].filter(([key]) => !gone.has(key))));
  }

  private keep(next: ReadonlyMap<string, number>): void {
    this.all.set(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(next)));
    } catch {
      // Storage unavailable: the priorities only last for this visit
    }
  }

  /** The key of a Pokémon changes with its nature, its shininess or its trainer */
  rename(oldKey: string, newKey: string): void {
    const priority = this.of(oldKey);
    if (!priority) return;
    this.set(oldKey, 0);
    this.set(newKey, priority);
  }

  /** From priority 1 to 10, then the others in their order */
  sort<T>(list: readonly T[], keyOf: (entry: T) => string): T[] {
    const rank = (entry: T) => this.of(keyOf(entry)) || LAST_PRIORITY + 1;
    return [...list].sort((a, b) => rank(a) - rank(b));
  }
}
