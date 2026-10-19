import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'king_shield_calc_movable';

function read(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Calc: the handles that move its sections. Off until asked for; what was moved stays there */
@Injectable({ providedIn: 'root' })
export class MovableSections {
  private readonly _on = signal(read());
  readonly on = this._on.asReadonly();

  set(on: boolean): void {
    this._on.set(on);
    try {
      localStorage.setItem(STORAGE_KEY, on ? '1' : '0');
    } catch {
      // Storage unavailable: only lasts for this visit
    }
  }
}
