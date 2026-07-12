import { afterNextRender, Component, ElementRef, input, output, viewChild } from '@angular/core';

/** Elite Redux: what turning the random innates on or off does to the run, before doing it */
@Component({
  selector: 'app-random-innates',
  template: `
    <b id="ask-title">{{ on() ? 'Back to normal innates?' : 'Make innates random?' }}</b>
    <div id="ask-text">
      @if (on()) {
        <p>Every Pokémon goes back to the innates of its species. Those you picked are lost.</p>
      } @else {
        <p>Every Pokémon you have gets new innates, then you can pick them one by one.</p>
        <p>
          The next ones you meet get random innates too, and random abilities. Yours keep their
          abilities, but their individual colors can no longer be changed.
        </p>
      }
    </div>
    <div class="answers">
      <button #cancel type="button" class="chip" (click)="answer.emit(false)">Cancel</button>
      <button type="button" class="chip yes" (click)="answer.emit(true)">
        {{ on() ? 'Turn off' : 'Turn on' }}
      </button>
    </div>
  `,
  styleUrl: './random-innates.scss',
  host: {
    role: 'alertdialog',
    'aria-labelledby': 'ask-title',
    'aria-describedby': 'ask-text',
  },
})
export class RandomInnates {
  /** Whether they are random now */
  readonly on = input.required<boolean>();
  readonly answer = output<boolean>();
  private readonly cancel = viewChild.required<ElementRef<HTMLButtonElement>>('cancel');

  constructor() {
    afterNextRender(() => this.cancel().nativeElement.focus());
  }
}
