import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SaveHelp } from './save-help';

describe('SaveHelp', () => {
  let fixture: ComponentFixture<SaveHelp>;
  let el: HTMLElement;

  beforeEach(() => {
    // jsdom has no modal dialogs
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
    };
    fixture = TestBed.createComponent(SaveHelp);
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  it('opens and closes the help', () => {
    const dialog = el.querySelector('dialog')!;
    expect(dialog.open).toBe(false);
    el.querySelector<HTMLButtonElement>('.help-button')!.click();
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('Export Save File');
    el.querySelector<HTMLButtonElement>('.close')!.click();
    expect(dialog.open).toBe(false);
  });

  it('can be a text link', () => {
    fixture.componentRef.setInput('variant', 'link');
    fixture.detectChanges();
    expect(el.querySelector('.help-link')?.textContent).toContain('Where is my .sav?');
    expect(el.querySelector('.help-button')).toBeNull();
  });
});
