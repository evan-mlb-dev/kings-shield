import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

/** Phones: the bar takes several lines there, with all its texts */
const PHONE = '(width <= 760px)';
const LEVELS = ['tight-1', 'tight-2', 'tight-3', 'tight-4'];

/**
 * Keeps a wrapping bar on one line: gives it the classes tight-1, then tight-2 too and so on, only
 * as long as it does not fit. What each one shortens is up to the styles of the bar.
 */
@Directive({ selector: '[appFitOneLine]' })
export class FitOneLine {
  private readonly bar = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      if (typeof ResizeObserver === 'undefined') return; // Tests
      let width = 0;
      const resized = new ResizeObserver(() => {
        // Its height changes with the classes: only its width counts, and out of the observer
        if (this.bar.offsetWidth === width) return;
        width = this.bar.offsetWidth;
        requestAnimationFrame(() => this.fit());
      });
      resized.observe(this.bar);
      const changed = new MutationObserver(() => this.fit());
      changed.observe(this.bar, { childList: true, characterData: true, subtree: true });
      void document.fonts?.ready.then(() => this.fit());
      destroyRef.onDestroy(() => {
        resized.disconnect();
        changed.disconnect();
      });
    });
  }

  private fit(): void {
    this.bar.classList.remove(...LEVELS);
    if (matchMedia(PHONE).matches) return;
    for (const level of LEVELS) {
      if (this.fits()) return;
      this.bar.classList.add(level);
    }
  }

  /** Centered on the same line */
  private fits(): boolean {
    const middles = [...this.bar.children]
      .filter((child): child is HTMLElement => child instanceof HTMLElement && !!child.offsetWidth)
      .map((child) => child.offsetTop + child.offsetHeight / 2);
    return Math.max(...middles) - Math.min(...middles) < 10;
  }
}
