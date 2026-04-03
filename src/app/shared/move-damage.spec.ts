import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { Pokemon } from '../services/pokemon.models';
import type { GameId, ParsedPokemon, Stats } from '../services/save-file-parser';
import { moveDamage } from './move-damage';

const ALL = (n: number): Stats => ({ hp: n, atk: n, def: n, spe: n, spa: n, spd: n });

describe('moveDamage', () => {
  let db: PokemonDb;
  beforeEach(() => (db = TestBed.inject(PokemonDb)));
  afterEach(() => db.useGame('radical-red'));

  const named = (list: ReadonlyMap<number, { name: string }>, name: string) =>
    [...list].find(([, x]) => x.name === name)![0];

  async function user(
    game: GameId,
    species: string,
    more: Partial<ParsedPokemon> & { ability?: string; item?: string } = {},
  ) {
    await db.useGame(game);
    const speciesId = named(db.species, species);
    const { ability, item, ...rest } = more;
    const ids = db.species.get(speciesId)!.abilityIds!;
    // The hidden ability comes first
    const slot = ability ? ids.findIndex((id) => db.abilities.get(id)?.name === ability) : 1;
    expect(slot).toBeGreaterThanOrEqual(0);
    const parsed = {
      speciesId,
      moves: [],
      ivs: ALL(31),
      evs: ALL(0),
      level: 50,
      abilitySlot: Math.max(0, slot - 1),
      hiddenAbility: slot === 0,
      heldItem: item ? named(db.items, item) : 0,
      personality: 0,
      nature: 0,
      ...(game === 'elite-redux' ? { innateLevels: [101, 101, 101], hiddenPower: 15 } : {}),
      ...rest,
    } as unknown as ParsedPokemon;
    const mon = Pokemon.fromParsed(parsed, db);
    return (move: string, defense = 100) =>
      moveDamage(db.moves.get(named(db.moves, move))!, mon, defense);
  }

  it('follows the formula of the game', async () => {
    const use = await user('elite-redux', 'Toxtricity', {
      ability: 'Intoxicate',
      innateLevels: [1, 1, 1],
      nature: 15, // Modest
      evs: { ...ALL(0), spa: 252 },
    });
    // Normal made Poison: STAB, and ×1.3 from Punk Rock
    expect(use('Boomburst', 110)).toMatchObject({ stat: 'SpA 182', max: 201 });
  });

  it('counts the held item', async () => {
    const plain = await user('elite-redux', 'Cubone');
    const club = await user('elite-redux', 'Cubone', { item: 'Thick Club' });
    const max = (d: ReturnType<typeof plain>) => ('max' in d ? d.max : 0);
    expect(max(club('Earthquake')) / max(plain('Earthquake'))).toBeCloseTo(2, 1);
    expect(club('Flamethrower')).toEqual(plain('Flamethrower'));
  });

  it('goes from the fewest to the most hits', async () => {
    const use = await user('radical-red', 'Tauros');
    const [one, five] = [use('Double Kick'), use('Bullet Seed')];
    if (!('max' in one) || !('max' in five)) throw new Error('no damage');
    expect(one.max % 2).toBe(0);
    expect(five.max % 5).toBe(0);
    expect(five.min % 2).toBe(0);
  });

  it('attacks with the right stat', async () => {
    const use = await user('radical-red', 'Steelix');
    expect(use('Body Press')).toMatchObject({ stat: expect.stringMatching(/^Def 2/) });
    expect(use('Foul Play')).toEqual({ reason: "Uses the target's Atk" });
    // Tri Attack takes the best one in Elite Redux
    const redux = await user('elite-redux', 'Steelix');
    expect(redux('Tri Attack')).toMatchObject({ stat: expect.stringMatching(/^Atk/) });
  });

  it('knows the moves with a set damage', async () => {
    const use = await user('radical-red', 'Tauros', { level: 37 });
    expect(use('Seismic Toss')).toMatchObject({ min: 37, max: 37 });
    expect(use('Dragon Rage')).toMatchObject({ min: 40, max: 40 });
    expect(use('Super Fang')).toEqual({ reason: 'Depends on the battle' });
    expect(use('Growl')).toEqual({ reason: 'No damage' });
    // A plain 80-power move in Elite Redux
    const redux = await user('elite-redux', 'Tauros', { level: 37 });
    expect(redux('Dragon Rage')).toMatchObject({ stat: expect.stringMatching(/^SpA/) });
  });
});
