import { TestBed } from '@angular/core/testing';
import type { ParsedSave } from '../services/save-file-parser';
import { GameStateService } from './game-state';
import { LevelCapState } from './level-cap';

describe('LevelCapState', () => {
  const save = (levelCap?: number) => ({ team: [], pc: [], levelCap }) as unknown as ParsedSave;
  let game: GameStateService;
  let state: LevelCapState;

  beforeEach(() => {
    localStorage.clear();
    game = TestBed.inject(GameStateService);
    state = TestBed.inject(LevelCapState);
  });

  afterEach(() => localStorage.clear());

  it('follows the cap of the save, over one typed for another save', () => {
    game.setPkmnData(save());
    state.set(44);
    expect(state.cap()).toBe(44);
    game.setPkmnData(save(18));
    expect(state.cap()).toBe(18);
  });

  it('keeps a cap typed by the player until the next badge', () => {
    game.setPkmnData(save(18));
    state.set(20);
    expect(state.cap()).toBe(20);
    game.setPkmnData(save(18));
    expect(state.cap()).toBe(20);
    game.setPkmnData(save(25));
    expect(state.cap()).toBe(25);
  });
});
