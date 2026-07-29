import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { Pokemon } from '../services/pokemon.models';
import { SaveFileParser } from '../services/save-file-parser';
import { dexEntries } from '../shared/dex';
import { GameStateService, MAX_TEAM_SIZE, pokemonKey } from './game-state';
import { SaveBytesState } from './save-bytes';
import { SaveEditorSession } from './save-editor-session';

const SAVES = [
  ['radical-red', 'radical-red/team-level-34.sav'],
  ['unbound', 'unbound/team-level-100.sav'],
  ['elite-redux', 'elite-redux/before-flora.sav'],
  ['renegade-platinum', 'renegade-platinum/random.sav'],
] as const;
const pathOf = (file: string) => resolve(process.cwd(), 'test-data', file);

for (const [game, file] of SAVES) {
  describe.skipIf(!existsSync(pathOf(file)))(`Added Pokémon (${game})`, () => {
    let session: SaveEditorSession;
    let gameState: GameStateService;
    let db: PokemonDb;

    beforeEach(async () => {
      localStorage.clear();
      URL.createObjectURL = () => 'blob:test';
      URL.revokeObjectURL = () => undefined;
      db = TestBed.inject(PokemonDb);
      await db.useGame(game);
      gameState = TestBed.inject(GameStateService);
      session = TestBed.inject(SaveEditorSession);
      const bytes = new Uint8Array(readFileSync(pathOf(file)));
      gameState.setSaveName(file);
      gameState.setPkmnData(TestBed.inject(SaveFileParser).parseSaveFile(bytes.slice().buffer)!);
      TestBed.inject(SaveBytesState).set(bytes);
      TestBed.tick();
    });
    afterEach(() => db.useGame('radical-red'));

    it('joins the team, then the party of the saved file', () => {
      if (gameState.isTeamFull()) gameState.removeFromTeam(gameState.team().at(-1)!);
      const size = gameState.team().length;
      const { mon, inTeam } = session.add(25, 30);
      expect(inTeam).toBe(true);
      const key = pokemonKey(mon);
      expect(session.editable().team.map(pokemonKey)).toContain(key);

      session.saveToSite();
      TestBed.tick();
      expect(gameState.team()).toHaveLength(size + 1);
      const saved = session.save()!.team.at(-1)!;
      expect(pokemonKey(saved)).toBe(key);
      expect(saved).toMatchObject({
        speciesId: 25,
        nickname: 'Pikachu',
        level: 30,
        isEgg: false,
        isShiny: false,
        heldItem: 0,
        ball: 0,
        ivs: { hp: 31, atk: 31, def: 31, spe: 31, spa: 31, spd: 31 },
        trainerId: session.save()!.trainerId,
        secretId: session.save()!.secretId,
      });
      expect(saved.moves.length).toBeGreaterThan(0);
      expect(saved.currentHp).toBe(saved.stats!.maxHp);
      expect(session.hasChanges()).toBe(false);
    });

    it('goes to the PC when the team is full, and leaves with its changes', () => {
      while (session.editable().team.length < MAX_TEAM_SIZE) session.add(1, 5);
      const before = session.save()!.pc.length;
      const { mon, inTeam } = session.add(6, 50);
      expect(inTeam).toBe(false);
      expect(session.save()!.pc).toHaveLength(before + 1);
      session.revert(session.save()!.pc.find((p) => pokemonKey(p) === pokemonKey(mon))!);
      expect(session.save()!.pc).toHaveLength(before);
      expect(session.changes().some((c) => c.key === pokemonKey(mon))).toBe(false);
    });

    it('can be any Pokémon of the game', () => {
      while (session.editable().team.length < MAX_TEAM_SIZE) session.add(1, 5);
      const failed: string[] = [];
      for (const entry of dexEntries(db).filter((e) => e.species.growthRate)) {
        try {
          const { mon } = session.add(entry.id, 40);
          const saved = session.save()!.pc.find((p) => pokemonKey(p) === pokemonKey(mon))!;
          const level = Pokemon.fromParsed(saved, db).level;
          if (saved.speciesId !== entry.id || level !== 40 || !saved.moves.length) {
            failed.push(`${entry.id} ${entry.name}: ${saved.speciesId} lv ${level}`);
          }
          session.revert(saved);
        } catch (error) {
          failed.push(`${entry.id} ${entry.name}: ${(error as Error).message}`);
        }
      }
      expect(failed).toEqual([]);
    }, 120_000);
  });
}
