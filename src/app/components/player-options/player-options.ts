import {
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { TRAINER_NAME_LENGTH } from '../../services/elite-redux-starter';
import type { PlayerCharacter } from '../../services/radical-red-player';
import { TRAINER_GENDERS, type TrainerGender } from '../../shared/elite-redux-options';
import { looksOf, type PlayerLook } from '../../shared/player-looks';

export interface PlayerChange {
  name: string;
  /** null: the character stays as it is */
  look: PlayerLook | null;
}

/** Radical Red: name, gender and costume of the player */
@Component({
  selector: 'app-player-options',
  template: `
    <button
      #trigger
      type="button"
      class="trigger"
      aria-haspopup="dialog"
      title="Your trainer: name, gender and sprite"
      [attr.aria-label]="'Trainer: ' + name()"
      [attr.aria-expanded]="open()"
      (click)="open.set(!open())"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4.5 20.500c0-4 3.500-6 7.500-6s7.500 2 7.500 6"
        />
      </svg>
      <span class="text">{{ name() }}</span>
    </button>
    @if (open()) {
      <div class="popup" role="dialog" aria-label="Your trainer">
        <label>
          Name
          <input
            class="text-input"
            type="text"
            autocomplete="off"
            spellcheck="false"
            [maxLength]="nameLength"
            [value]="name()"
            (change)="rename($any($event.target))"
            (keydown.enter)="$any($event.target).blur()"
          />
        </label>
        <label>
          Gender
          <select class="text-input" (change)="setGender($any($event.target).value)">
            @for (option of genders; track option) {
              <option [value]="option" [selected]="option === character().gender">
                {{ option }}
              </option>
            }
          </select>
        </label>
        <label>
          Sprite
          <select class="text-input" (change)="setLook($any($event.target).value)">
            @if (!character().look) {
              <option value="" disabled selected>Unknown</option>
            }
            @for (option of looks(); track option.name) {
              <option [value]="option.name" [selected]="option === character().look">
                {{ option.name }}
              </option>
            }
          </select>
        </label>
      </div>
    }
  `,
  styleUrl: './player-options.scss',
  host: {
    '(document:mousedown)': 'onDocumentClick($event)',
    '(keydown.escape)': 'close()',
  },
})
export class PlayerOptions {
  readonly name = input.required<string>();
  readonly character = input.required<PlayerCharacter>();
  readonly playerChange = output<PlayerChange>();

  protected readonly nameLength = TRAINER_NAME_LENGTH;
  protected readonly genders = TRAINER_GENDERS;
  protected readonly looks = computed(() => looksOf(this.character().gender));
  protected readonly open = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

  protected rename(field: HTMLInputElement): void {
    const name = field.value.trim();
    // Refused by the save: the field shows the name it still has
    field.value = this.name();
    if (name !== this.name()) this.playerChange.emit({ name, look: null });
  }

  /** The costumes of the game go with a gender: back to the usual one */
  protected setGender(gender: TrainerGender): void {
    this.playerChange.emit({ name: this.name(), look: looksOf(gender)[0] });
  }

  protected setLook(name: string): void {
    const look = this.looks().find((l) => l.name === name);
    if (look) this.playerChange.emit({ name: this.name(), look });
  }

  protected close(): void {
    if (!this.open()) return;
    this.open.set(false);
    this.trigger().nativeElement.focus();
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (!this.host.nativeElement.contains(event.target as Node)) this.open.set(false);
  }
}
