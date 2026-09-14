import classicJson from '../data/renegade-platinum/game-data.json';
import completeJson from '../data/renegade-platinum/complete.json';
import trainersJson from '../data/renegade-platinum/trainers-complete.json';
import type { ParsedPokemon } from '../models/pokemon/pokemon';
import { computeStats } from './battle-stats';
import { platinumEditionOf } from './platinum-edition';

const classic = classicJson.species as Record<string, (typeof classicJson.species)['1']>;
const complete = completeJson.species as unknown as typeof classic;
const CHARIZARD = 6;

describe('Version of a Renegade Platinum save', () => {
  const even = { hp: 20, atk: 20, def: 20, spa: 20, spd: 20, spe: 20 };
  const of = (...mons: Partial<ParsedPokemon>[]) =>
    platinumEditionOf(mons as ParsedPokemon[], classic, complete);
  /** Kyogre and the like: the same in both */
  const same = Object.keys(classic)
    .map(Number)
    .find((id) => !complete[id])!;

  it('comes from the abilities only one of them gives', () => {
    const [, before] = classic[CHARIZARD].abilityIds;
    const [, now] = complete[CHARIZARD].abilityIds;
    expect(of({ speciesId: CHARIZARD, abilityId: now })).toBe('complete');
    expect(of({ speciesId: CHARIZARD, abilityId: before })).toBe('classic');
  });

  it('comes from the stats of the party', () => {
    const [id] = Object.keys(complete)
      .map(Number)
      .filter((i) => complete[i].baseStats.atk > classic[i].baseStats.atk + 3);
    const mon = { speciesId: id, level: 50, personality: 0, ivs: even, evs: even };
    const played = (base: typeof even) => {
      const { hp, ...others } = computeStats(base, even, even, 50, null);
      return { ...mon, stats: { maxHp: hp, ...others } };
    };
    expect(of(played(complete[id].baseStats))).toBe('complete');
    expect(of(played(classic[id].baseStats))).toBe('classic');
  });

  it('is not told by Pokémon that are the same in both', () => {
    expect(of({ speciesId: same, abilityId: classic[same].abilityIds[1] })).toBeUndefined();
    expect(of()).toBeUndefined();
  });
});

describe('Trainers of Renegade Platinum Complete', () => {
  it('have the first ability of their species in this version', () => {
    for (const { name, party } of trainersJson.trainers)
      for (const { species, ability } of party)
        expect(ability, name).toBe((complete[species] ?? classic[species]).abilityIds[1]);
  });
});
