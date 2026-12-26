import { inject } from '@angular/core';
import { SaveFileParser } from '../services/save-file-parser';
import { GameEditionState } from './game-edition';
import { GameStateService } from './game-state';
import { SaveBytesState } from './save-bytes';

const DEFAULT_SAVE_NAME = 'DEMO SAVE R&B.sav';
/** Every one there has been: visitors still have them */
const DEMO_NAMES = [DEFAULT_SAVE_NAME, 'DEMO-REDUX.sav', 'TEST-SAVE.sav'];
/** One of them, edited or not */
export const isDemoSave = (name: string | null | undefined): boolean =>
  !!name && DEMO_NAMES.includes(name.replace(/-edited\.sav$/, '.sav'));

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

export async function loadDefaultSave(): Promise<void> {
  const gameState = inject(GameStateService);
  const saveBytes = inject(SaveBytesState);
  const parser = inject(SaveFileParser);
  const editions = inject(GameEditionState);

  /** False when what is there stays: this demo already, or the file cannot be read */
  const loadDemo = async (): Promise<boolean> => {
    const before = gameState.pkmnData();
    try {
      const response = await fetch(encodeURIComponent(DEFAULT_SAVE_NAME));
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const kept = saveBytes.bytes();
      if (gameState.saveName() === DEFAULT_SAVE_NAME && (!kept || sameBytes(kept, bytes)))
        return false;
      const parsed = parser.parseSaveFile(buffer);
      if (!parsed) throw new Error('unreadable save');
      // The player may have loaded a save meanwhile
      if (gameState.pkmnData() !== before) return true;
      const save = await editions.prepare(parsed);
      gameState.clear();
      gameState.setSaveName(DEFAULT_SAVE_NAME);
      gameState.setPkmnData(save);
      saveBytes.set(bytes);
      return true;
    } catch (error) {
      console.warn('Demo save not loaded:', error);
      return false;
    }
  };

  // The demo of an earlier visit gives way to the one of today, unless the player edited it
  const demo = DEMO_NAMES.includes(gameState.saveName() ?? '') && !saveBytes.edited();
  if (demo && (await loadDemo())) return;

  // A save from an earlier visit: its game's data must be there before anything is shown
  const cached = gameState.pkmnData();
  if (cached?.game === 'elite-redux' && !cached.edition) {
    // Kept before the site read the version of the game: 2.65 final was not supported then
    const bytes = saveBytes.bytes();
    const read = bytes && parser.parseSaveFile(bytes.slice().buffer);
    const saveVersion = read?.saveVersion ?? cached.saveVersion;
    const edition = read?.edition ?? '2.65.5';
    gameState.replaceSaveData(
      await editions.prepare({ ...cached, saveVersion, edition }),
      new Map(),
    );
  } else if (cached?.game === 'renegade-platinum') {
    // Its version may have been worked out just now
    gameState.replaceSaveData(await editions.prepare(cached), new Map());
  } else if (cached) await editions.prepare(cached);
  if (!cached && !saveBytes.bytes()) await loadDemo();
}
