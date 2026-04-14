import { Component, computed, inject } from '@angular/core';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import { Analytics } from '../../services/analytics';
import { gameVersion } from '../../services/game-version';
import { SaveFileParser } from '../../services/save-file-parser';
import { GameStateService } from '../../states/game-state';
import { SaveBytesState } from '../../states/save-bytes';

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
  private db = inject(PokemonDb);

  /** Game of the loaded save, with its version when the save has it */
  protected readonly game = computed(() => {
    const data = this.gameState.pkmnData();
    return data && gameVersion(data);
  });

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
              `${file.name} is not a Radical Red, Unbound, Elite Redux or Renegade Platinum save. Pick the .sav file of your emulator.`,
            );
            return;
          }
          // The game's data first: everything shown next reads it
          await this.db.useGame(parseResult.game ?? 'radical-red');
          this.gameState.setSaveName(file.name);
          this.gameState.setPkmnData(parseResult);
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
