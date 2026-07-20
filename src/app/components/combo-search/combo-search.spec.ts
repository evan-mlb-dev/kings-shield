import { TestBed } from '@angular/core/testing';
import type { Ability } from '../../services/pokemon.models';
import { ComboSearch } from './combo-search';

const ability = (id: number, name: string) =>
  ({ id, name, description: '', archetype: null }) as unknown as Ability;

describe('ComboSearch', () => {
  const create = async (innatesOff: boolean) => {
    Element.prototype.scrollTo ??= () => {}; // Not in the test environment
    const fixture = TestBed.createComponent(ComboSearch);
    fixture.componentRef.setInput('abilities', [ability(1, 'Drizzle'), ability(2, 'Drought')]);
    fixture.componentRef.setInput('find', () => []);
    fixture.componentRef.setInput('innatesOff', innatesOff);
    const find = (selector: string) => fixture.nativeElement.querySelector(selector);
    const click = async (selector: string) => {
      find(selector).click();
      await fixture.whenStable();
    };
    await fixture.whenStable();
    return { fixture, find, click };
  };

  it('asks for the random innates first, then goes on to the search', async () => {
    const { fixture, find, click } = await create(true);
    let accepted = 0;
    fixture.componentInstance.innatesAccept.subscribe(() => accepted++);
    await click('.open');
    expect(find('input')).toBeNull();
    await click('.chip'); // Cancel
    expect(find('app-random-innates')).toBeNull();
    expect(accepted).toBe(0);

    await click('.open');
    await click('.yes');
    expect(accepted).toBe(1);
    fixture.componentRef.setInput('innatesOff', false);
    await fixture.whenStable();
    expect(find('app-random-innates')).toBeNull();
    expect(find('input')).not.toBeNull();
  });

  it('only searches from two abilities, and says when nothing fits', async () => {
    const { fixture, find, click } = await create(false);
    const asked: (readonly number[])[] = [];
    fixture.componentRef.setInput('find', (ids: readonly number[]) => {
      asked.push(ids);
      return [];
    });
    await click('.open');
    for (const name of ['Drizzle', 'Drought']) {
      const field = find('input') as HTMLInputElement;
      field.value = name;
      field.dispatchEvent(new Event('input'));
      await fixture.whenStable();
      expect(asked).toEqual([]);
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await fixture.whenStable();
    }
    expect(asked).toEqual([[1, 2]]);
    expect(find('.none')).not.toBeNull();
  });
});
