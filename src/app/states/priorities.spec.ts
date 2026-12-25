import { TestBed } from '@angular/core/testing';
import { PrioritiesState } from './priorities';

describe('PrioritiesState', () => {
  beforeEach(() => localStorage.clear());

  it('puts 1 before 2 and leaves the others in their order', () => {
    const state = TestBed.inject(PrioritiesState);
    state.set('c', 2);
    state.set('d', 1);
    const sorted = () => state.sort(['a', 'b', 'c', 'd'], (key) => key).join('');
    expect(sorted()).toBe('dcab');
    state.set('d', 0);
    expect(sorted()).toBe('cabd');
  });

  it('clears those of a save only', () => {
    const state = TestBed.inject(PrioritiesState);
    state.set('a', 1);
    state.set('b', 2);
    state.set('other save', 3);
    state.clear(['a', 'b', 'c']);
    expect(state.any(['a', 'b', 'c'])).toBe(false);
    expect(state.of('other save')).toBe(3);
  });

  it('is kept for the next visit, and follows a Pokémon whose key changes', () => {
    const state = TestBed.inject(PrioritiesState);
    state.set('a', 7);
    state.rename('a', 'b');
    TestBed.resetTestingModule();
    const next = TestBed.inject(PrioritiesState);
    expect([next.of('a'), next.of('b')]).toEqual([0, 7]);
  });

  it('is off on phones, where those given on a computer are kept', () => {
    localStorage.setItem('king_shield_priorities', '{"a":7}');
    vi.stubGlobal('matchMedia', () => ({ matches: true })); // Not in jsdom
    const phone = TestBed.inject(PrioritiesState);
    vi.unstubAllGlobals();
    expect([phone.enabled(), phone.of('a'), phone.any(['a'])]).toEqual([false, 0, false]);
    phone.rename('a', 'b');
    TestBed.resetTestingModule();
    expect(TestBed.inject(PrioritiesState).of('b')).toBe(7);
  });
});
