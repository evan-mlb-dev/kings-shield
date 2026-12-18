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

  it('finds the hazards of each game', async () => {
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
  });

  it('finds the weather and terrains of each game', async () => {
    const fields = async (game: GameId) => (await tagged(game, 'field')).sort();
    const terrains = ['Electric Terrain', 'Grassy Terrain', 'Misty Terrain', 'Psychic Terrain'];
    const weather = ['Rain Dance', 'Sandstorm', 'Sunny Day'];
    expect(await fields('radical-red')).toEqual(
      [...terrains, ...weather, 'Chilly Reception', 'Snowscape'].sort(),
    );
    expect(await fields('unbound')).toEqual([...terrains, ...weather, 'Hail'].sort());
    expect(await fields('renegade-platinum')).toEqual([...weather, 'Hail'].sort());
    const redux = await fields('elite-redux');
    expect(redux).toEqual(
      expect.arrayContaining([...terrains, ...weather, 'Eerie Fog', 'Smashing Pumpkins']),
    );
    // Use one, set none
    for (const name of ['Rising Voltage', 'Weather Ball', 'Aurora Veil'])
      expect(redux).not.toContain(name);
  });

  it('finds the moves sure to give a status condition', async () => {
    for (const game of ['radical-red', 'unbound', 'elite-redux', 'renegade-platinum'] as const) {
      const ailments = await tagged(game, 'ailment');
      expect(ailments).toEqual(
        expect.arrayContaining(['Will-O-Wisp', 'Thunder Wave', 'Toxic', 'Spore', 'Yawn']),
      );
      // A chance, on itself, on a switch, not a lasting condition
      for (const name of ['Flamethrower', 'Rest', 'Toxic Spikes', 'Confuse Ray'])
        expect(ailments).not.toContain(name);
    }
    expect(await tagged('elite-redux', 'ailment')).toEqual(
      expect.arrayContaining(['Ember', 'Flash Freeze', 'Blood Shot', 'Bad Egg', 'Mortal Spin']),
    );
  });

  it('finds the moves that heal or protect', async () => {
    for (const game of ['radical-red', 'unbound', 'elite-redux', 'renegade-platinum'] as const) {
      const stall = await tagged(game, 'stall');
      expect(stall).toEqual(
        expect.arrayContaining([
          'Recover',
          'Wish',
          'Protect',
          'Reflect',
          'Leech Seed',
          'Substitute',
        ]),
      );
      // Attacks that drain, speed, defense and status have their own filter or none
      for (const name of ['Giga Drain', 'Tailwind', 'Iron Defense', 'Toxic'])
        expect(stall).not.toContain(name);
    }
    expect(await tagged('radical-red', 'stall')).toEqual(
      expect.arrayContaining(["King's Shield", 'Aurora Veil', 'Roost', 'Shore Up']),
    );
    // Elite Redux gives them another effect
    const changed = ['Barrier', 'Smokescreen', 'Mind Reader', 'Camouflage'];
    const redux = await tagged('elite-redux', 'stall');
    expect(redux).toHaveLength(55);
    expect(redux).toEqual(expect.arrayContaining(changed));
    const platinum = await tagged('renegade-platinum', 'stall');
    for (const name of changed) expect(platinum).not.toContain(name);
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
