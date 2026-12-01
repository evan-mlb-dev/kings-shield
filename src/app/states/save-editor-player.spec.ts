import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { createRadicalRedSave } from '../services/radical-red-starter';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { SaveFileParser } from '../services/save-file-parser';
import { PLAYER_LOOKS } from '../shared/player-looks';
import { GameStateService } from './game-state';
import { SaveBytesState } from './save-bytes';
import { SaveEditorSession } from './save-editor-session';

describe('Player of a Radical Red save', () => {
  const lookOf = (name: string) => PLAYER_LOOKS.find((l) => l.name === name)!;
  let session: SaveEditorSession;
  let bytes: Uint8Array;

  beforeEach(() => {
    localStorage.clear();
    const parser = TestBed.inject(SaveFileParser);
    bytes = createRadicalRedSave(
      new Uint8Array(readFileSync(resolve(process.cwd(), 'public/radical-red-start.sav'))),
      { trainerName: 'Ash', species: [6, 9, 130], look: lookOf('N'), randomAbilities: false },
      TestBed.inject(PokemonDb),
      parser,
    );
    session = TestBed.inject(SaveEditorSession);
    TestBed.inject(GameStateService).setPkmnData(parser.parseSaveFile(bytes.slice().buffer)!);
    TestBed.inject(SaveBytesState).set(bytes);
    TestBed.tick();
  });

  it('changes name, gender and sprite, and their Pokémon follow', () => {
    expect(session.hasChanges()).toBe(false);
    session.setPlayer('Misty', lookOf('Serena'));
    expect(session.save()).toMatchObject({
      trainerName: 'Misty',
      character: { gender: 'Girl', look: lookOf('Serena') },
    });
    expect(session.save()!.team.map((p) => p.otName)).toEqual(['Misty', 'Misty', 'Misty']);
    expect(session.hasChanges()).toBe(true);

    // A Pokémon put back as it was still belongs to the player
    session.revert(session.save()!.team[0]);
    expect(session.save()!.team[0].otName).toBe('Misty');

    // The same choices as before: nothing left to save
    session.setPlayer('Ash', lookOf('N'));
    expect(session.hasChanges()).toBe(false);
  });

  it('keeps the sprite when only the name changes, and refuses a name the game cannot write', () => {
    session.setPlayer('Red', null);
    expect(session.save()!.character).toEqual({ gender: 'Boy', look: lookOf('N') });
    expect(() => session.setPlayer('日本', null)).toThrow();
    expect(() => session.setPlayer('', null)).toThrow();
    expect(session.save()!.trainerName).toBe('Red');
  });
});
