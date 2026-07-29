import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { Pokemon } from '../services/pokemon.models';
import { type ParsedPokemon, SaveFileParser } from '../services/save-file-parser';
import { randomizeEliteReduxAbility, randomizeEliteReduxMove } from './elite-redux-randomizer';
import { learnableMoves } from './learnset';

const SAVE_PATH = resolve(process.cwd(), 'test-data/elite-redux/all-random.sav');

describe('Elite Redux randomizer', () => {
  it('give the moves the game gave a Polartic', async () => {
    // Level 2 in a 2.65 save with random learnsets: Dragon Rush, Avalanche, Bleakwind Storm, Lava Plume
    const db = TestBed.inject(PokemonDb);
    await db.useGame('elite-redux');
    try {
      const learned = learnableMoves(1031, 2, null, db, null, { personality: 1415490846 })
        .filter((l) => l.available)
        .map((l) => l.move.id);
      expect(learned.sort()).toEqual([407, 419, 436, 920]);
    } finally {
      await db.useGame('radical-red');
    }
  });

  it('give the types, ability and innates the game shows for a Polartic', async () => {
    const db = TestBed.inject(PokemonDb);
    await db.useGame('elite-redux');
    try {
      const random = { personality: 1415490846 };
      const mon = Pokemon.fromParsed(
        {
          speciesId: 1031,
          personality: random.personality,
          abilitySlot: 0,
          moves: [],
          ivs: {},
          evs: {},
          level: 2,
          experience: 0,
          location: 'party',
          slot: 1,
          innateLevels: [1, 1, 1],
          randomTypes: random,
          randomAbilities: random,
          randomInnates: random,
        } as unknown as ParsedPokemon,
        db,
      );
      expect(mon.types.map((t) => t.name)).toEqual(['Bug', 'Water']);
      expect(mon.ability?.name).toBe('Rejection');
      expect(mon.innates.map((i) => i.ability.name)).toEqual([
        'Primal Armor',
        'Shields Down',
        'Bad Dreams',
      ]);
    } finally {
      await db.useGame('radical-red');
    }
  });

  it.skipIf(!existsSync(SAVE_PATH))('give the moves the game gave', async () => {
    const db = TestBed.inject(PokemonDb);
    const file = readFileSync(SAVE_PATH);
    const save = TestBed.inject(SaveFileParser).parseSaveFile(
      file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer,
    )!;
    await db.useGame('elite-redux');
    try {
      expect(save.randomizer?.learnsets).toBe(true);
      const mons = [...save.team, ...save.pc];
      expect(mons.length).toBeGreaterThan(0);
      for (const mon of mons) {
        expect(mon.randomMoves).toEqual({ personality: mon.personality });
        // Caught or received: moves learned by level, up to its own
        const learned = learnableMoves(mon.speciesId, mon.level!, null, db, null, mon.randomMoves)
          .filter((l) => l.available)
          .map((l) => l.move.id);
        expect(learned).toEqual(expect.arrayContaining(known(mon.moves)));
        // Without the randomizer, these moves would not be there
        const usual = learnableMoves(mon.speciesId, mon.level!, null, db).map((l) => l.move.id);
        expect(usual).not.toEqual(expect.arrayContaining(known(mon.moves)));
      }
    } finally {
      await db.useGame('radical-red');
    }
  });

  it('never give Dark Void nor the placeholder move', () => {
    for (let personality = 0; personality < 3000; personality++) {
      const move = randomizeEliteReduxMove(33, 25, { personality });
      expect(move).toBeGreaterThan(0);
      expect(move).toBeLessThan(1041);
      expect([464, 931]).not.toContain(move);
    }
  });

  it('never give Two-Faced nor Versatile, kept by the Pokémon that have them', () => {
    for (const id of [785, 1079]) {
      expect(randomizeEliteReduxAbility(id, 25, { personality: 7 })).toBe(id);
    }
    for (let personality = 0; personality < 20000; personality++) {
      expect([785, 1079]).not.toContain(randomizeEliteReduxAbility(65, 25, { personality }));
    }
  });
});

const known = (moves: readonly number[]) => moves.filter((id) => id);
