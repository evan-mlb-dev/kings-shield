import { computed, inject, Injectable, signal } from '@angular/core';
import { PokemonDb } from '../models/pokemon/pokemon-db';

/** What the loaded game changes in the base stats of the official games */
@Injectable({ providedIn: 'root' })
export class StatChanges {
  private readonly db = inject(PokemonDb);
  private readonly official = signal<typeof import('../shared/official-stats') | null>(null);

  /** By species ID; empty until the official stats are there */
  readonly bySpecies = computed(
    () => this.official()?.statChanges(this.db.species, this.db.game()) ?? new Map<number, never>(),
  );

  constructor() {
    // Without them, only the changes are missing
    import('../shared/official-stats').then(
      (module) => this.official.set(module),
      () => undefined,
    );
  }
}
