import { TestBed } from '@angular/core/testing';
import { SortMenu } from './sort-menu';

describe('SortMenu', () => {
  it('opens on the current one, picks another and closes', async () => {
    const fixture = TestBed.createComponent(SortMenu);
    fixture.componentRef.setInput('options', [
      { key: 'dex', label: 'Pokédex', order: 'By number' },
      { key: 'spe', label: 'Spe', order: 'Highest first', stat: true },
    ]);
    fixture.componentRef.setInput('value', 'dex');
    await fixture.whenStable();
    const host: HTMLElement = fixture.nativeElement;
    const trigger = host.querySelector<HTMLButtonElement>('.trigger')!;
    expect(trigger.textContent).toContain('Pokédex');
    trigger.click();
    await fixture.whenStable();
    const options = [...host.querySelectorAll<HTMLButtonElement>('.option')];
    expect(options.map((o) => o.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    options[1].click();
    await fixture.whenStable();
    expect(fixture.componentInstance.value()).toBe('spe');
    expect(trigger.textContent).toContain('Spe');
    expect(host.querySelector('.popup')).toBeNull();

    trigger.click();
    await fixture.whenStable();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(host.querySelector('.popup')).toBeNull();
  });
});
