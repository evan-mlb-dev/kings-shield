import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Ability } from '../../services/pokemon.models';
import { AbilityTip } from './ability-tip';

@Component({
  imports: [AbilityTip],
  template: `<button [app-ability-tip]="ability" [on]="on()" [blocked]="blocked()">Fear</button>`,
})
class Host {
  readonly ability = new Ability(1, 'Fear', 'Intimidate + Scare.', undefined, [
    { name: 'Intimidate', description: 'Lowers the Attack of the foe.' },
  ]);
  readonly on = signal<boolean | undefined>(undefined);
  readonly blocked = signal(false);
}

describe('AbilityTip', () => {
  it('tells what the ability does, and whether it counts right now', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    const tip = () => document.querySelector('[role=tooltip]');
    expect(tip()).toBeNull();

    button.dispatchEvent(new Event('focusin'));
    await fixture.whenStable();
    expect(tip()!.textContent).toContain('Intimidate + Scare.');
    expect(tip()!.querySelector('.part')!.textContent).toContain('Lowers the Attack of the foe.');
    expect(button.getAttribute('aria-describedby')).toBe(tip()!.id);

    const state = () => tip()!.querySelector('.state')!.textContent;
    expect(state()).toBe('Always on');
    expect(tip()!.querySelector('.hint')).toBeNull();
    fixture.componentInstance.on.set(true);
    await fixture.whenStable();
    expect(state()).toBe('On');
    fixture.componentInstance.blocked.set(true);
    await fixture.whenStable();
    expect(state()).toBe('Blocked');
    fixture.componentInstance.on.set(false);
    await fixture.whenStable();
    expect(state()).toBe('Off');
    expect(tip()!.querySelector('.hint')!.textContent).toContain('Not counted');

    button.dispatchEvent(new Event('focusout'));
    await fixture.whenStable();
    expect(tip()).toBeNull();
  });
});
