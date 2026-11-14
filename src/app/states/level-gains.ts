import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import type { ParsedPokemon } from '../services/save-file-parser';
import { levelFromExperience } from '../shared/experience';
import { GameStateService, pokemonKey } from './game-state';

const STORAGE_KEY = 'king_shield_level_gains';
/** Several runs; the Pokémon not seen for the longest time are forgotten first */
const MAX_KEPT = 2000;

/** The level before the last gain, then the one last seen */
type Gain = readonly [from: number, at: number];

function read(): Map<string, Gain> {
  try {
    return new Map(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as [string, Gain][]);
  } catch {
    return new Map();
  }
}

/**
 * The levels each Pokémon gained last, by Pokémon key: in the Save Editor or in the game, between
 * two saves loaded. Kept for the next visits, until it gains others
 */
@Injectable({ providedIn: 'root' })
export class LevelGains {
  private readonly db = inject(PokemonDb);
  private readonly gameState = inject(GameStateService);
  private readonly all = signal<ReadonlyMap<string, Gain>>(read());

  constructor() {
    effect(() => {
      const save = this.gameState.pkmnData();
      if (!save || this.db.game() !== (save.game ?? 'radical-red')) return;
      untracked(() =>
        this.see([...save.team, ...save.pc].map((mon) => [pokemonKey(mon), this.levelOf(mon)])),
      );
    });
  }

  /** Its level before the last gain; undefined when it was never seen */
  before(key: string): number | undefined {
    return this.all().get(key)?.[0];
  }

  /** The key of a Pokémon changes with its nature, its shininess or its trainer */
  rename(oldKey: string, newKey: string): void {
    const gain = this.all().get(oldKey);
    // The old one stays: the change may be discarded
    if (gain) this.all.update((all) => new Map(all).set(newKey, gain));
  }

  /** The boxes only keep the experience */
  private levelOf(mon: ParsedPokemon): number | null {
    const growth = this.db.species.get(mon.speciesId)?.growthRate;
    return mon.level ?? (growth ? levelFromExperience(growth, mon.experience) : null);
  }

  private see(mons: readonly (readonly [string, number | null | undefined])[]): void {
    const all = new Map(this.all());
    for (const [key, level] of mons) {
      if (!level) continue;
      const [from, at] = all.get(key) ?? [level, level];
      all.delete(key);
      // Lower: an older save
      all.set(key, level === at ? [from, at] : [Math.min(at, level), level]);
    }
    const kept = [...all].slice(-MAX_KEPT);
    this.all.set(new Map(kept));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
    } catch {
      // Storage unavailable: only for this visit
    }
  }
}
