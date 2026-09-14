import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { type ParsedSave, SaveFileParser } from '../services/save-file-parser';
import { GameEditionState } from './game-edition';
import { GameStateService } from './game-state';
import { ShownGame } from './shown-game';

describe('Elite Redux version of a save', () => {
  const start = () => {
    const bytes = readFileSync(resolve(process.cwd(), 'public/elite-redux-start.sav'));
    return new SaveFileParser().parseSaveFile(new Uint8Array(bytes).buffer)!;
  };
  let db: PokemonDb;
  let editions: GameEditionState;
  beforeEach(() => {
    localStorage.clear();
    db = TestBed.inject(PokemonDb);
    editions = TestBed.inject(GameEditionState);
  });
  afterEach(() => db.useGame('radical-red'));

  it('loads the data of this version', async () => {
    expect((await editions.prepare({ ...start(), edition: '2.65-final' })).edition).toBe(
      '2.65-final',
    );
    expect(db.species.get(2352)?.name).toBe('Kliftoff');
    expect(db.abilities.get(1048)?.name).toBe('Insectivore');
    await editions.prepare(start());
    expect(db.species.has(2352)).toBe(false);
    expect(db.abilities.get(1048)?.name).toBe('Insect Eater');
  });

  it('keeps the last version known when the save does not tell', async () => {
    const silent = { ...start(), edition: undefined };
    expect(await editions.prepare(silent)).toMatchObject({
      edition: '2.65-final',
      editionGuessed: true,
    });
    await editions.prepare(start());
    expect(await editions.prepare(silent)).toMatchObject({
      edition: '2.65.5',
      editionGuessed: false,
    });
  });

  it('draws random moves and abilities from those of the version', async () => {
    const save = start();
    save.team[0].randomMoves = { personality: save.team[0].personality };
    const read = await editions.prepare({ ...save, edition: '2.65-final' });
    expect(read.team[0].randomMoves).toEqual({
      personality: save.team[0].personality,
      final: true,
    });
  });
});

describe('Renegade Platinum version of a save', () => {
  const CHARIZARD = 6;
  const start = (abilityId?: number) =>
    ({
      game: 'renegade-platinum',
      trainerId: 1,
      secretId: 2,
      team: abilityId ? [{ speciesId: CHARIZARD, abilityId }] : [],
      pc: [],
    }) as unknown as ParsedSave;
  const typesOf = (id: number) =>
    TestBed.inject(PokemonDb)
      .species.get(id)
      ?.types.map(({ name }) => name);
  beforeEach(() => localStorage.clear());
  afterEach(() => TestBed.inject(PokemonDb).useGame('radical-red'));

  it('is worked out from its Pokémon, or the usual one', async () => {
    const editions = TestBed.inject(GameEditionState);
    const guessed = { edition: 'complete', editionGuessed: true };
    expect(await editions.prepare(start())).toMatchObject(guessed);
    expect(typesOf(CHARIZARD)).toEqual(['Fire', 'Dragon']);
    const told = { edition: 'classic', editionGuessed: false };
    expect(await editions.prepare(start(94))).toMatchObject(told);
    expect(typesOf(CHARIZARD)).toEqual(['Fire', 'Flying']);
  });

  it('is the one the player picks, also the next time', async () => {
    const shown = TestBed.inject(ShownGame);
    const editions = TestBed.inject(GameEditionState);
    const gameState = TestBed.inject(GameStateService);
    gameState.setPkmnData(await editions.prepare(start(94)));
    await shown.show('renegade-platinum complete');
    const picked = { edition: 'complete', editionGuessed: false };
    expect(gameState.pkmnData()).toMatchObject(picked);
    expect(shown.saveGame()).toBeNull();
    expect(await editions.prepare(start(94))).toMatchObject(picked);
  });
});
