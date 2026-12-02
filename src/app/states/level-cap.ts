import { computed, inject, Injectable, signal } from '@angular/core';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { levelFromExperience } from '../shared/experience';
import { GameStateService } from './game-state';

const STORAGE_KEY = 'king_shield_level_cap';
/** Cap of the save when the player typed theirs: a new badge or another save brings it back */
const DETECTED_KEY = 'king_shield_level_cap_detected';
/** Without a save, nor a value set by the player */
const FALLBACK_CAP = 50;

function clamp(cap: number): number {
  return Math.max(1, Math.min(100, Math.round(cap) || 1));
}

function read(key: string): number | null {
  try {
    const value = Number(localStorage.getItem(key));
    return value >= 1 && value <= 100 ? value : null;
  } catch {
    return null;
  }
}

@Injectable({
  providedIn: 'root',
})
export class LevelCapState {
  private readonly gameState = inject(GameStateService);
  private readonly db = inject(PokemonDb);

  private readonly _explicit = signal(read(STORAGE_KEY));
  readonly explicit = this._explicit.asReadonly();

  /** Read from the save, for the games that tell */
  readonly detected = computed(() => this.gameState.pkmnData()?.levelCap ?? null);
  private readonly explicitOver = signal(read(DETECTED_KEY));

  readonly highestLevel = computed(() => {
    let highest: number | null = null;
    for (const p of [...this.gameState.team(), ...this.gameState.pc()]) {
      if (p.isEgg) continue;
      const rate = this.db.species.get(p.speciesId)?.growthRate;
      const level = p.level ?? (rate ? levelFromExperience(rate, p.experience) : null);
      if (level !== null && (highest === null || level > highest)) highest = level;
    }
    return highest;
  });

  readonly cap = computed(() => {
    const detected = this.detected();
    if (detected !== null && this.explicitOver() !== detected) return detected;
    return this._explicit() ?? this.highestLevel() ?? FALLBACK_CAP;
  });

  set(cap: number): void {
    const value = clamp(cap);
    const detected = this.detected();
    this._explicit.set(value);
    this.explicitOver.set(detected);
    try {
      localStorage.setItem(STORAGE_KEY, String(value));
      if (detected !== null) localStorage.setItem(DETECTED_KEY, String(detected));
      else localStorage.removeItem(DETECTED_KEY);
    } catch {
      // Storage unavailable: only for this visit
    }
  }
}
