import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import { CalcReadiness } from './calc-readiness';

describe('CalcReadiness', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.inject(PokemonDb).useGame('run-and-bun');
  });
  afterEach(async () => {
    localStorage.clear();
    await TestBed.inject(PokemonDb).useGame('radical-red');
  });

  it('folds down to its title, as the page tells it to', async () => {
    const open = async (state: 'folded' | 'large' | '' = '') => {
      const fixture = TestBed.createComponent(CalcReadiness);
      if (state) fixture.componentRef.setInput(state, true);
      await fixture.whenStable();
      return { fixture, page: fixture.nativeElement as HTMLElement };
    };
    const { fixture, page } = await open();
    const button = page.querySelector<HTMLButtonElement>('.fold')!;
    expect(page.querySelector('.grid')).not.toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('true');

    button.click();
    await fixture.whenStable();
    expect(page.querySelector('.grid')).toBeNull();
    expect(page.querySelector('.summary')).not.toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(page.classList).toContain('folded');

    const next = await open('folded');
    expect(next.page.querySelector('.grid')).toBeNull();
    next.page.querySelector<HTMLButtonElement>('.fold')!.click();
    await next.fixture.whenStable();
    expect(next.page.querySelector('.grid')).not.toBeNull();

    // The button does the same as the title
    const minimize = next.page.querySelector<HTMLButtonElement>('.minimize')!;
    expect(minimize.textContent).toContain('Minimize');
    minimize.click();
    await next.fixture.whenStable();
    expect(next.page.querySelector('.grid')).toBeNull();
    expect(minimize.textContent).toContain('Open');
    minimize.click();
    await next.fixture.whenStable();
    expect(next.page.querySelector('.grid')).not.toBeNull();

    // Another view of the grid, kept too
    const views = [
      ...next.page.querySelectorAll<HTMLButtonElement>('.unit:not(.switch-in) button'),
    ];
    expect(views.map((view) => view.textContent!.trim())).toEqual(['%', 'HKO', 'HP']);
    views[2].click();
    await next.fixture.whenStable();
    const pressed = (await open()).page.querySelector('.unit [aria-pressed="true"]');
    expect(pressed!.textContent!.trim()).toBe('HP');

    // Enlarged, unless it is folded
    const { classList } = next.page;
    next.page.querySelector<HTMLButtonElement>('.resize')!.click();
    await next.fixture.whenStable();
    expect(classList).toContain('large');
    next.page.querySelector<HTMLButtonElement>('.fold')!.click();
    await next.fixture.whenStable();
    expect(classList).not.toContain('large');
    next.page.querySelector<HTMLButtonElement>('.fold')!.click();
    await next.fixture.whenStable();
    expect(classList).toContain('large');
  });
});
