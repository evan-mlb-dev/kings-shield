import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import { TypeChartPage } from './type-chart';

describe('TypeChartPage', () => {
  let db: PokemonDb;
  let fixture: ComponentFixture<TypeChartPage>;
  beforeEach(() => {
    db = TestBed.inject(PokemonDb);
    fixture = TestBed.createComponent(TypeChartPage);
  });
  afterEach(() => db.useGame('radical-red'));

  const click = async (...names: string[]) => {
    for (const name of names) {
      const head = `.col-head button[title="Show ${name} match-ups"]`;
      fixture.nativeElement.querySelector(head).click();
      await fixture.whenStable();
    }
  };
  const selected = () =>
    [...fixture.nativeElement.querySelectorAll('.col-head button[aria-pressed="true"]')].length;
  const group = (label: string) => {
    const side = [...fixture.nativeElement.querySelectorAll('.group')] as HTMLElement[];
    const found = side.find((g) => g.querySelector('h3')!.textContent!.includes(label));
    return found && [...found.querySelectorAll('.type-link')].map((b) => b.getAttribute('title'));
  };

  it('keeps two types in most games', async () => {
    await fixture.whenStable();
    await click('Grass', 'Ice', 'Bug');
    expect(selected()).toBe(2);
    expect(group('Very weak to')).toEqual(['Show Fire', 'Show Rock']);
    expect(group('Extremely weak to')).toBeUndefined();
  });

  it('allows three in Elite Redux, then drops the third when the game changes', async () => {
    await db.useGame('elite-redux');
    await fixture.whenStable();
    await click('Grass', 'Ice', 'Bug');
    expect(selected()).toBe(3);
    expect(group('Extremely weak to')).toEqual(['Show Fire']);

    await db.useGame('radical-red');
    await fixture.whenStable();
    expect(selected()).toBe(2);
  });
});
