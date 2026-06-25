import { TestBed } from '@angular/core/testing';
import { SaveEditorSession } from '../../states/save-editor-session';
import { UnrestrictedState } from '../../states/unrestricted';
import { SpeciesAdder } from './species-adder';

describe('SpeciesAdder', () => {
  const type = (text: string, target: EventTarget = document) => {
    for (const key of text)
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  };

  it('shows its button once the code is typed, and hides it the next time', async () => {
    const fixture = TestBed.createComponent(SpeciesAdder);
    const session = TestBed.inject(SaveEditorSession);
    const button = () => fixture.nativeElement.querySelector('.trigger');
    await fixture.whenStable();
    expect(button()).toBeNull();

    type('masterball');
    expect(session.canAdd()).toBe(false);
    type('!!');
    await fixture.whenStable();
    expect(button()).not.toBeNull();

    type('xMasterBall!!');
    await fixture.whenStable();
    expect(button()).toBeNull();
  });

  it('shows its button in the unrestricted mode', async () => {
    const fixture = TestBed.createComponent(SpeciesAdder);
    const { on } = TestBed.inject(UnrestrictedState);
    const button = () => fixture.nativeElement.querySelector('.trigger');
    for (const shown of [true, false]) {
      on.set(shown);
      await fixture.whenStable();
      expect(!!button()).toBe(shown);
    }
  });

  it('ignores the fields of the form', () => {
    TestBed.createComponent(SpeciesAdder);
    const input = document.body.appendChild(document.createElement('input'));
    type('masterball!!', input);
    input.remove();
    expect(TestBed.inject(SaveEditorSession).canAdd()).toBe(false);
  });
});
