import { Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { Analytics } from '../../services/analytics';
import { gameVersion } from '../../services/game-version';
import { SaveFileParser } from '../../services/save-file-parser';
import { GameEditionState } from '../../states/game-edition';
import { GameStateService } from '../../states/game-state';
import { LevelGains } from '../../states/level-gains';
import { SaveBytesState } from '../../states/save-bytes';
import { GAME_CHOICES, ShownGame } from '../../states/shown-game';

@Component({
  selector: 'app-load-save',
  imports: [],
  templateUrl: './load-save.html',
  styleUrl: './load-save.scss',
})
export class LoadSave {
  // services
  private saveFileParser = inject(SaveFileParser);
  // states
  protected gameState = inject(GameStateService);
  private saveBytes = inject(SaveBytesState);
  private analytics = inject(Analytics);
  private editions = inject(GameEditionState);

  constructor() {
    // Compares the levels of every save loaded, whatever the page
    inject(LevelGains);
  }

  protected readonly shown = inject(ShownGame);
  protected readonly choices = GAME_CHOICES;
  protected readonly open = signal(false);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

  /** Game of the loaded save, with its version when the save has it, while the site shows it */
  protected readonly game = computed(() => {
    const data = this.gameState.pkmnData();
    return data && !this.shown.saveGame() ? gameVersion(data) : null;
  });
  protected readonly saveKey = computed(() =>
    this.gameState.pkmnData() ? (this.shown.saveGame()?.key ?? this.shown.key()) : null,
  );

  protected show(): void {
    this.open.set(true);
    // Once the menu is there: on the game shown
    setTimeout(() =>
      document.querySelector<HTMLButtonElement>('.game-picker [aria-checked="true"]')?.focus(),
    );
  }

  protected close(): void {
    this.open.set(false);
    this.trigger().nativeElement.focus();
  }

  protected choose(key: string): void {
    this.close();
    this.shown.show(key).catch((error: unknown) => console.error('Game not loaded:', error));
  }

  protected onFocusOut(event: FocusEvent): void {
    const picker = event.currentTarget as HTMLElement;
    if (!picker.contains(event.relatedTarget as Node)) this.open.set(false);
  }

  onFileSelected(event: any): void {
    const file: File = event.target.files[0];
    // The same file can be picked again
    event.target.value = '';
    if (file) {
      const reader = new FileReader();

      reader.onload = async (e: any) => {
        try {
          const arrayBuffer = e.target.result;
          const parseResult = this.saveFileParser.parseSaveFile(arrayBuffer);

          console.debug(parseResult);

          if (!parseResult) {
            alert(
              `${file.name} is not a Radical Red, Unbound, Elite Redux, Renegade Platinum, Run & Bun, Emerald Kaizo, Emerald Imperium, Emerald Seaglass or SoulGold save. Pick the .sav file of your emulator.`,
            );
            return;
          }
          // The game's data first: everything shown next reads it
          const save = await this.editions.prepare(parseResult);
          this.gameState.setSaveName(file.name);
          this.gameState.setPkmnData(save);
          // Kept byte for byte for the Save Editor
          this.saveBytes.set(new Uint8Array(arrayBuffer));
          this.analytics.event('save-loaded');
        } catch (error) {
          console.error('Error while processing the .sav file:', error);
          alert(`${file.name} could not be read.`);
        }
      };

      reader.readAsArrayBuffer(file);
    }
  }
}
