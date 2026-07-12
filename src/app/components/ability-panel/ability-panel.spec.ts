import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Ability } from '../../services/pokemon.models';
import { AbilityPanel } from './ability-panel';

const ability = (id: number, name: string, description: string) =>
  ({ id, name, description, archetype: null }) as unknown as Ability;
const ALL = [
  ability(1, 'Drizzle', 'Makes it rain.'),
  ability(2, 'Drought', 'Makes it sunny.'),
  ability(3, 'Rain Dish', 'Heals.'),
];

describe('AbilityPanel, unrestricted mode', () => {
  let fixture: ComponentFixture<AbilityPanel>;
  const all = (selector: string) => [...fixture.nativeElement.querySelectorAll(selector)];
  const names = (selector: string) => all(selector).map((e) => e.textContent.trim());

  beforeEach(async () => {
    // Not in the test environment
    Element.prototype.scrollTo ??= () => {};
    fixture = TestBed.createComponent(AbilityPanel);
    fixture.componentRef.setInput('options', [{ choice: 0, name: 'Own', description: 'Mine' }]);
    fixture.componentRef.setInput('value', 0);
    fixture.componentRef.setInput('innates', []);
    fixture.componentRef.setInput('abilities', ALL);
    await fixture.whenStable();
  });

  it('only searches in this mode, above the abilities', async () => {
    expect(all('app-ability-search')).toHaveLength(0);
    fixture.componentRef.setInput('unrestricted', true);
    await fixture.whenStable();
    expect(all('.list')[0].firstElementChild.localName).toBe('app-ability-search');
  });

  it('finds by name first, then by effect, and gives the one chosen with the keyboard', async () => {
    fixture.componentRef.setInput('unrestricted', true);
    await fixture.whenStable();
    const picked: string[] = [];
    fixture.componentInstance.otherChange.subscribe((a) => picked.push(a.name));
    const field = all('app-ability-search input')[0] as HTMLInputElement;
    const press = async (key: string) => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key }));
      await fixture.whenStable();
    };
    field.value = 'rain';
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    await press('ArrowDown');
    await press('Enter');
    expect(picked).toEqual(['Drizzle']); // After Rain Dish
    expect(all('.popup')).toHaveLength(0);
    expect(field.value).toBe('');
  });

  it('lists the ability given first, as the others', async () => {
    fixture.componentRef.setInput('other', ALL[1]);
    fixture.componentRef.setInput('value', -1);
    await fixture.whenStable();
    expect(names('[role=radio] b')).toEqual(['Drought', 'Own']);
    expect(all('[role=radio]').map((e) => e.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
    ]);
  });

  it('goes back to the ability given before', async () => {
    const [others, owns]: [string[], number[]] = [[], []];
    fixture.componentInstance.otherChange.subscribe((a) => others.push(a.name));
    fixture.componentInstance.valueChange.subscribe((choice) => owns.push(choice));
    fixture.componentRef.setInput('other', ALL[1]);
    await fixture.whenStable();
    const [other, own] = all('[role=radio]');
    expect([other, own].map((e) => e.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    own.click();
    other.click();
    expect(others).toEqual(['Drought']);
    expect(owns).toEqual([]);
  });

  it('offers the innates, and asks before', async () => {
    let accepted = 0;
    fixture.componentInstance.innatesAccept.subscribe(() => accepted++);
    expect(all('.offer')).toHaveLength(0);
    fixture.componentRef.setInput('innatesOffered', true);
    await fixture.whenStable();
    for (const [answer, count] of [
      ['Cancel', 0],
      ['Turn on', 1],
    ] as const) {
      all('.offer button')[0].click();
      await fixture.whenStable();
      all('app-random-innates button')
        .find((e) => e.textContent.trim() === answer)
        .click();
      await fixture.whenStable();
      expect(accepted).toBe(count);
      expect(all('app-random-innates')).toHaveLength(0);
    }
  });

  it('searches the innates only when the run allows it', async () => {
    fixture.componentRef.setInput('unrestricted', true);
    await fixture.whenStable();
    expect(all('app-ability-search')).toHaveLength(1);
    fixture.componentRef.setInput('choosable', [0, 1, 2]);
    await fixture.whenStable();
    expect(all('app-ability-search input').map((e) => e.getAttribute('aria-label'))).toEqual([
      'Search any ability',
      'Innate 1: any name',
    ]);
  });
});
