import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { MovableSections } from '../../states/movable-sections';
import { THEMES } from '../../states/theme';
import { Settings } from './settings';

describe('Settings', () => {
  const clear = () => {
    localStorage.removeItem('king_shield_theme');
    delete document.documentElement.dataset['theme'];
  };
  beforeEach(clear);
  afterEach(clear);

  const start = async () => {
    TestBed.resetTestingModule();
    const fixture = TestBed.createComponent(Settings);
    await fixture.whenStable();
    return { fixture, page: fixture.nativeElement as HTMLElement };
  };
  const shown = () => document.documentElement.dataset['theme'];

  it('paints the site at once, and again on the next visit', async () => {
    const { fixture, page } = await start();
    expect(shown()).toBe('aegislash');
    page.querySelector<HTMLButtonElement>('.badge')!.click();
    await fixture.whenStable();
    page.querySelector<HTMLButtonElement>('.theme[data-theme="gengar"]')!.click();
    await fixture.whenStable();
    expect(shown()).toBe('gengar');
    expect(page.querySelector('[aria-pressed="true"]')!.textContent).toContain('Gengar');

    delete document.documentElement.dataset['theme'];
    await start();
    expect(shown()).toBe('gengar');
  });

  it('goes back to the first theme when the stored one is unknown', async () => {
    localStorage.setItem('king_shield_theme', 'missingno');
    await start();
    expect(shown()).toBe('aegislash');
  });

  it('shows the inactive themes, but they cannot be picked nor come back from a past visit', async () => {
    localStorage.setItem('king_shield_theme', 'pikachu');
    const { fixture, page } = await start();
    expect(shown()).toBe('aegislash');
    page.querySelector<HTMLButtonElement>('.badge')!.click();
    await fixture.whenStable();
    const active = [...page.querySelectorAll<HTMLButtonElement>('.theme:enabled')];
    expect(active.map((theme) => theme.dataset['theme'])).toEqual([
      'aegislash',
      'blastoise',
      'gengar',
      'umbreon',
      'rayquaza',
      'darkrai',
    ]);
    expect(page.querySelectorAll('.theme')).toHaveLength(THEMES.length);
  });

  it('turns the handles of the calc on, and remembers it', async () => {
    localStorage.removeItem('king_shield_calc_movable');
    const { fixture, page } = await start();
    expect(TestBed.inject(MovableSections).on()).toBe(false);
    page.querySelector<HTMLButtonElement>('.badge')!.click();
    await fixture.whenStable();
    page.querySelector<HTMLInputElement>('[role="switch"]')!.click();
    expect(TestBed.inject(MovableSections).on()).toBe(true);
    await start();
    expect(TestBed.inject(MovableSections).on()).toBe(true);
    localStorage.removeItem('king_shield_calc_movable');
  });

  it('has colours for every theme', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/_themes.scss'), 'utf8');
    for (const { id } of THEMES) expect(css).toContain(`[data-theme='${id}']`);
  });
});
