import { DOCUMENT } from '@angular/common';
import { effect, inject, Injectable, signal } from '@angular/core';

/** Read in index.html too */
const KEY = 'king_shield_theme';

export interface Theme {
  id: string;
  name: string;
  sprite: string;
  /** The others are shown but cannot be picked: their colours are not settled */
  active?: boolean;
}

/** The colours are in _themes.scss, under the same ids; the first one is the usual look, then the active ones */
export const THEMES: readonly Theme[] = [
  { id: 'aegislash', name: 'Aegislash', sprite: '789', active: true },
  { id: 'blastoise', name: 'Blastoise', sprite: '9', active: true },
  { id: 'gengar', name: 'Gengar', sprite: '94', active: true },
  { id: 'umbreon', name: 'Umbreon', sprite: '197', active: true },
  { id: 'rayquaza', name: 'Rayquaza', sprite: '406', active: true },
  { id: 'pikachu', name: 'Pikachu', sprite: '25' },
  { id: 'charizard', name: 'Charizard', sprite: '6' },
  { id: 'venusaur', name: 'Venusaur', sprite: '3' },
  { id: 'gyarados', name: 'Red Gyarados', sprite: 'shiny/130' },
  { id: 'mewtwo', name: 'Mewtwo', sprite: '150' },
  { id: 'sylveon', name: 'Sylveon', sprite: '808' },
];

/** The colours of the site, kept for the next visits */
@Injectable({ providedIn: 'root' })
export class ThemeState {
  private readonly document = inject(DOCUMENT);
  readonly theme = signal<Theme>(stored());

  private readonly paint = effect(() => {
    const root = this.document.documentElement;
    root.dataset['theme'] = this.theme().id;
    // The bar of the browser, on phones
    const bar = getComputedStyle(root).getPropertyValue('--bg-header').trim();
    if (bar) this.document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bar);
  });

  pick(theme: Theme): void {
    this.theme.set(theme);
    try {
      localStorage.setItem(KEY, theme.id);
    } catch {
      // Storage unavailable: only lasts for this visit
    }
  }
}

function stored(): Theme {
  try {
    const id = localStorage.getItem(KEY);
    return THEMES.find((theme) => theme.active && theme.id === id) ?? THEMES[0];
  } catch {
    return THEMES[0];
  }
}
