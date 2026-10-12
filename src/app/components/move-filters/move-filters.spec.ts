import { TestBed } from '@angular/core/testing';
import type { MoveKind } from '../../services/pokemon.models';
import { MoveFilters } from './move-filters';

describe('Move filters', () => {
  it('hides the categories without any move, but not the selected one', async () => {
    const fixture = TestBed.createComponent(MoveFilters);
    const count = async () => {
      await fixture.whenStable();
      const page = fixture.nativeElement as HTMLElement;
      return page.querySelectorAll('.category-filters button').length;
    };
    fixture.componentRef.setInput('types', []);
    expect(await count()).toBe(9);
    fixture.componentRef.setInput('kinds', new Set<MoveKind>(['physical', 'stats']));
    expect(await count()).toBe(2);
    fixture.componentRef.setInput('category', 'hazard');
    expect(await count()).toBe(3);
  });
});
