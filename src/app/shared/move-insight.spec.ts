import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { Pokemon } from '../services/pokemon.models';
import type { GameId, ParsedPokemon, Stats } from '../services/save-file-parser';
import { moveInsight } from './move-insight';

const MAX: Stats = { hp: 31, atk: 31, def: 31, spe: 31, spa: 31, spd: 31 };

describe('moveInsight', () => {
  let db: PokemonDb;
  beforeEach(() => (db = TestBed.inject(PokemonDb)));
  afterEach(() => db.useGame('radical-red'));

  const named = (list: ReadonlyMap<number, { name: string }>, name: string) =>
    [...list].find(([, x]) => x.name === name)![0];

  /** A Pokémon of the species, with its first ability unless told otherwise */
  async function user(game: GameId, species: string, more: Partial<ParsedPokemon> = {}) {
    await db.useGame(game);
    const parsed = {
      speciesId: named(db.species, species),
      moves: [],
      ivs: MAX,
      evs: MAX,
      level: 50,
      abilitySlot: 0,
      heldItem: 0,
      personality: 0,
      ...(game === 'elite-redux' ? { innateLevels: [1, 1, 1], hiddenPower: 15 } : {}),
      ...more,
    } as unknown as ParsedPokemon;
    const mon = Pokemon.fromParsed(parsed, db);
    return (move: string) => moveInsight(db.moves.get(named(db.moves, move))!, mon);
  }

  describe('Hidden Power', () => {
    it('has the type stored in an Elite Redux save', async () => {
      const use = await user('elite-redux', 'Tauros', { hiddenPower: 16 });
      expect(use('Hidden Power').type.name).toBe('Dragon');
      expect(use('Secret Power').type.name).toBe('Dragon');
      expect(use('Hidden Power').notes).toHaveLength(1);
      expect(use('Return').type.name).toBe('Normal');
    });

    it('is worked out from the IVs in the other games', async () => {
      expect((await user('radical-red', 'Tauros'))('Hidden Power').type.name).toBe('Dark');
      const ivs = { ...MAX, atk: 30, def: 30 };
      expect((await user('radical-red', 'Tauros', { ivs }))('Hidden Power')).toMatchObject({
        type: { name: 'Ice' },
        power: 60,
      });
      // Secret Power is a plain Normal move there
      expect((await user('radical-red', 'Tauros'))('Secret Power').type.name).toBe('Normal');
    });

    it('has a power that depends on the IVs in Renegade Platinum', async () => {
      expect((await user('renegade-platinum', 'Tauros'))('Hidden Power').power).toBe(70);
    });
  });
});
