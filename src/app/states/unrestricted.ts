import { effect, Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'king_shield_unrestricted';

function read(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Save Editor: any move and, where the save can hold it, any ability. Off until asked for */
@Injectable({ providedIn: 'root' })
export class UnrestrictedState {
  readonly on = signal(read());

  constructor() {
    effect(() => {
      const on = this.on();
      try {
        if (on) localStorage.setItem(STORAGE_KEY, '1');
        else localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Storage unavailable: only lasts for this visit
      }
    });
  }
}
