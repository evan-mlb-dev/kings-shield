import { inject } from '@angular/core';
import { SaveFileParser } from '../services/save-file-parser';
import { GameEditionState } from './game-edition';
import { GameStateService } from './game-state';
import { SaveBytesState } from './save-bytes';

const DEFAULT_SAVE_NAME = 'DEMO SAVE R&B.sav';
/** This one, or that of an earlier visit: DEMO-REDUX */
export const isDemoSave = (name: string | null | undefined): boolean => !!name?.startsWith('DEMO');

export async function loadDefaultSave(): Promise<void> {
  const gameState = inject(GameStateService);
  const saveBytes = inject(SaveBytesState);
  const parser = inject(SaveFileParser);
  const editions = inject(GameEditionState);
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
  if (cached || saveBytes.bytes()) return;

  try {
    const response = await fetch(encodeURIComponent(DEFAULT_SAVE_NAME));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buffer = await response.arrayBuffer();
    // The player may have loaded a save meanwhile
    if (gameState.pkmnData() || saveBytes.bytes()) return;

    const parsed = parser.parseSaveFile(buffer);
    if (!parsed) throw new Error('unreadable save');
    const save = await editions.prepare(parsed);
    gameState.setSaveName(DEFAULT_SAVE_NAME);
    gameState.setPkmnData(save);
    saveBytes.set(new Uint8Array(buffer));
  } catch (error) {
    console.warn('Demo save not loaded:', error);
  }
}
