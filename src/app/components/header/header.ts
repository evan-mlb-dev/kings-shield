import { Component, signal } from '@angular/core';
import { LoadSave } from '../load-save/load-save';
import { LogoApp } from '../logo-app/logo-app';
import { MainNav } from '../main-nav/main-nav';

@Component({
  imports: [LogoApp, MainNav, LoadSave],
  selector: 'app-header',
  styleUrl: './header.scss',
  templateUrl: './header.html',
  host: { '(window:scroll)': 'scrolled.set(isScrolled())' },
})
export class Header {
  /** The header is out of sight, on phones */
  protected readonly scrolled = signal(false);
  protected isScrolled(): boolean {
    return window.scrollY > 120;
  }

  protected toTop(): void {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: calm ? 'instant' : 'smooth' });
  }
}
