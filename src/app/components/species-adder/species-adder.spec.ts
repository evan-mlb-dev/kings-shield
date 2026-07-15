import { TestBed } from '@angular/core/testing';
import { SaveEditorSession } from '../../states/save-editor-session';
import { UnrestrictedState } from '../../states/unrestricted';
import { SpeciesAdder } from './species-adder';

describe('SpeciesAdder', () => {
  const type = (text: string, target: EventTarget = document) => {
    for (const key of text)
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  };

  const create = async () => {
    const fixture = TestBed.createComponent(SpeciesAdder);
    const find = (selector: string) => fixture.nativeElement.querySelector(selector);
    const click = async (selector: string) => {
      find(selector).click();
      await fixture.whenStable();
    };
    await fixture.whenStable();
    return { fixture, find, click };
  };
  afterEach(() => TestBed.inject(UnrestrictedState).on.set(false));

  it('lists the Pokémon once the code is typed, and asks again the next time', async () => {
    const { fixture, find, click } = await create();
    const session = TestBed.inject(SaveEditorSession);
    type('masterball');
    expect(session.canAdd()).toBe(false);
    type('!!');
    await click('.trigger');
    expect(find('input')).not.toBeNull();
    expect(TestBed.inject(UnrestrictedState).on()).toBe(false);

    type('xMasterBall!!');
    await fixture.whenStable();
    await click('.trigger');
    expect(find('input')).toBeNull();
    expect(find('[role=alertdialog]')).not.toBeNull();
  });

  it('asks to turn on the unrestricted mode, then lists the Pokémon', async () => {
    const { find, click } = await create();
    const { on } = TestBed.inject(UnrestrictedState);
    await click('.trigger');
    expect(find('input')).toBeNull();
    await click('.chip');
    expect(find('.popup')).toBeNull();
    expect(on()).toBe(false);

    await click('.trigger');
    await click('.yes');
    expect(on()).toBe(true);
    expect(find('[role=alertdialog]')).toBeNull();
    expect(find('input')).not.toBeNull();
  });

  it('lists the Pokémon at once in the unrestricted mode', async () => {
    TestBed.inject(UnrestrictedState).on.set(true);
    const { find, click } = await create();
    await click('.trigger');
    expect(find('input')).not.toBeNull();
  });

  it('ignores the fields of the form', () => {
    TestBed.createComponent(SpeciesAdder);
    const input = document.body.appendChild(document.createElement('input'));
    type('masterball!!', input);
    input.remove();
    expect(TestBed.inject(SaveEditorSession).canAdd()).toBe(false);
  });
});
