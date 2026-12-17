import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import type { MoveTag } from '../services/pokemon.models';
import type { GameId } from '../services/save-file-parser';

describe('move tags', () => {
  let db: PokemonDb;
  beforeEach(() => (db = TestBed.inject(PokemonDb)));
  afterEach(() => db.useGame('radical-red'));

  async function tagged(game: GameId, tag: MoveTag): Promise<string[]> {
    await db.useGame(game);
    return [...db.moves.values()].filter((m) => m.traits.tags?.includes(tag)).map((m) => m.name);
  }

  it('finds the hazards and terrains of each game', async () => {
    expect((await tagged('radical-red', 'hazard')).sort()).toEqual([
      'Ceaseless Edge',
      'Spikes',
      'Stealth Rock',
      'Sticky Web',
      'Stone Axe',
      'Toxic Spikes',
    ]);
    expect((await tagged('renegade-platinum', 'hazard')).sort()).toEqual([
      'Spikes',
      'Stealth Rock',
      'Toxic Spikes',
    ]);
    const hazards = await tagged('elite-redux', 'hazard');
    expect(hazards).toEqual(expect.arrayContaining(['Caltrops', 'Creeping Thorns', 'Needle Arm']));
    // Removes them
    expect(hazards).not.toContain('Mortal Spin');

    expect(await tagged('unbound', 'terrain')).toHaveLength(4);
    expect(await tagged('renegade-platinum', 'terrain')).toEqual([]);
    const terrains = await tagged('elite-redux', 'terrain');
    expect(terrains).toEqual(expect.arrayContaining(['Toxic Terrain', 'Smashing Pumpkins']));
    // Uses one, sets none
    expect(terrains).not.toContain('Rising Voltage');
  });

  it('finds the moves sure to raise stats or lower those of the foe', async () => {
    for (const game of ['radical-red', 'unbound', 'elite-redux', 'renegade-platinum'] as const) {
      const stats = await tagged(game, 'stats');
      expect(stats).toEqual(expect.arrayContaining(['Swords Dance', 'Growl', 'Icy Wind']));
      // A chance, a drawback, no stat change
      for (const name of ['Psychic', 'Close Combat', 'Overheat', 'Haze', 'Tackle'])
        expect(stats).not.toContain(name);
    }
    expect(await tagged('radical-red', 'stats')).toContain('Rapid Spin');
    expect(await tagged('renegade-platinum', 'stats')).not.toContain('Rapid Spin');
  });

  it('agrees with what the descriptions of Radical Red and Unbound say', async () => {
    for (const game of ['radical-red', 'unbound'] as const) {
      const stats = await tagged(game, 'stats');
      const said = [...db.moves.values()]
        .filter((m) =>
          /^(100% chance to )?(raises? (the |an )?(user|ally|target)|lowers? (the )?(target|foe))/i.test(
            m.description,
          ),
        )
        .filter((m) => !/^Raises the user's critical|^Lowers the target's HP/.test(m.description))
        .map((m) => m.name);
      expect(said.filter((name) => !stats.includes(name))).toEqual(['Rage']);
    }
  });
});
