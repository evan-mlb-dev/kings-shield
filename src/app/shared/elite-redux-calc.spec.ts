import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import type { Stats } from '../services/save-file-parser';
import { attack, type FieldState, type Fighter, intimidated, scares } from './damage-calc';
import { ER_STARTS_ON, ER_TERRAIN, ER_TRIGGERED, ER_WEATHER } from './elite-redux-calc';

const NONE: Stats = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
const FULL: Stats = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
const SIDE = {
  ...{ reflect: false, lightScreen: false, auroraVeil: false, stealthRock: false, spikes: 0 },
  ...{ toxicSpikes: 0, tailwind: false, helpingHand: false, friendGuard: false },
  leechSeed: false,
};
const FIELD: FieldState = {
  ...{ weather: null, terrain: null, gravity: false, trickRoom: false, doubles: false },
};

describe('Elite Redux damage', () => {
  let db: PokemonDb;
  const named = <T extends { name: string }>(list: ReadonlyMap<number, T>, name: string): T => {
    const found = [...list.values()].find((entry) => entry.name === name);
    if (!found) throw new Error(`No ${name}`);
    return found;
  };
  const mon = (
    species: string,
    [ability, ...innates]: string[],
    change: Partial<Omit<Fighter, 'moves' | 'evs'>> & {
      nature?: Fighter['nature'];
      evs?: Partial<Stats>;
      moves?: string[];
    } = {},
  ): Fighter => ({
    game: 'elite-redux',
    species: named(db.species, species),
    level: 50,
    nature: null,
    abilityOn: false,
    ability: named(db.abilities, ability),
    innates: innates.map((name) => named(db.abilities, name)),
    active: [],
    item: null,
    ivs: FULL,
    boosts: { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    status: '',
    hp: 100,
    ...change,
    evs: { ...NONE, ...change.evs },
    moves: (change.moves ?? []).map((name) => named(db.moves, name)),
  });
  const nature = (name: string) => db.natures.find((n) => n.name === name)!;
  const hit = (user: Fighter, target: Fighter, field: Partial<FieldState> = {}, crit = false) =>
    attack(user, target, { ...FIELD, ...field }, SIDE, SIDE, [{ crit }]).results[0];

  beforeAll(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('elite-redux');
  });
  afterAll(() => db.useGame('radical-red'));

  const azumarill = (change: Parameters<typeof mon>[2] = {}) =>
    mon('Azumarill', ['Rain Dish', 'Thick Fat', 'Huge Power', 'Water Veil'], change);
  const swimmer = (change: Parameters<typeof mon>[2] = {}) =>
    azumarill({ nature: nature('Adamant'), evs: { atk: 252 }, moves: ['Waterfall'], ...change });
  const diggersby = (change: Parameters<typeof mon>[2] = {}) =>
    mon('Diggersby', ['Gluttony', 'Huge Power', 'Growing Tooth', 'Pickup'], change);
  const singer = (...innates: string[]) =>
    mon('Toxtricity', ['Intoxicate', ...innates], {
      ...{ nature: nature('Modest'), evs: { spa: 252 }, moves: ['Boomburst'] },
    });

  // Expected values: worked out apart from this code, from the source of the game
  it('counts the innates on both sides', () => {
    const loud = hit(singer('Punk Rock', 'Loud Bang', 'Water Absorb'), azumarill());
    expect(loud.type).toBe('Poison');
    expect(loud.rolls).toEqual([
      341, 345, 349, 353, 357, 361, 365, 369, 373, 377, 381, 385, 389, 393, 397, 402,
    ]);
    expect(loud.ko).toBe('guaranteed OHKO');
    const quiet = hit(singer(), azumarill());
    expect([quiet.rolls[0], quiet.rolls[15]]).toEqual([262, 309]);

    const lizard = mon('Charizard', ['Egoist', 'Blaze', 'Draconize', 'Giant Wings'], {
      ...{ nature: nature('Modest'), evs: { spa: 252 }, moves: ['Flamethrower'] },
    });
    const snorlax = mon('Snorlax', ['Oblivious', 'Self Sufficient', 'Thick Fat', 'Gluttony']);
    expect(hit(lizard, snorlax).damage).toEqual([41, 49]);
    expect(hit(lizard, snorlax, {}, true).damage).toEqual([63, 75]);
  });

  it('warns when a one-hit KO can be survived', () => {
    const user = (...innates: string[]) => ({ ...singer(...innates), level: 100 });
    const saved = (innate: string, by = user(), change: Parameters<typeof mon>[2] = {}) =>
      hit(by, mon('Raticate', ['Run Away', innate], change)).saved;
    const sash = { item: named(db.items, 'Focus Sash') };
    expect(saved('Guts')).toBe('');
    expect(saved('Sturdy')).toBe('Sturdy: survives with 1 HP');
    expect(saved('Sturdy', user('Mold Breaker'))).toBe('');
    expect(saved('Immovable Object', user('Mold Breaker'))).toContain('Immovable Object');
    expect(saved('Cheating Death')).toContain('first two hits');
    expect(saved('Guts', user(), sash)).toBe('Focus Sash: survives with 1 HP');
    expect(saved('Guts', user('Unnerve'), sash)).toBe('');
  });

  it('knows the weather, the items and the levels', () => {
    expect(hit(swimmer(), diggersby()).damage).toEqual([255, 300]);
    expect(hit(swimmer(), diggersby(), { weather: 'Rain' }).damage).toEqual([382, 450]);
    const orb = swimmer({ item: named(db.items, 'Life Orb') });
    expect(hit(orb, diggersby()).damage).toEqual([331, 390]);
    expect(hit(swimmer({ level: 18, evs: {} }), diggersby({ level: 18 })).damage).toEqual([76, 90]);
  });

  it('softens the hits in Hell', () => {
    expect(hit(swimmer(), diggersby(), { hell: true }).damage).toEqual([143, 169]);
    const guarded = hit(swimmer(), diggersby({ guarded: true }), { hell: true });
    expect(guarded.damage[1]).toBeLessThan(155);
  });

  it('lowers the stats of the one opposite with any of its abilities', () => {
    const gyarados = mon('Gyarados', ['Moxie', 'Intimidate', 'Fearmonger']);
    expect([...scares(gyarados)].sort()).toEqual(['Fearmonger', 'Intimidate']);
    const after = (...abilities: string[]) =>
      intimidated(mon('Snorlax', abilities), gyarados, FIELD);
    expect(after('Thick Fat')).toMatchObject({ atk: -2, spa: -1 });
    expect(after('Gluttony', 'Own Tempo')).toMatchObject({ atk: 0, spa: 0 });
    expect(after('Contrary')).toMatchObject({ atk: 2, spa: 1 });
    // Three drops: two steps up each time
    expect(after('Defiant')).toMatchObject({ atk: 4, spa: -1 });
  });

  it('names its abilities as the game does', () => {
    const known = new Set([...db.abilities.values()].map(({ name }) => name));
    const named = [...ER_TRIGGERED, ...ER_STARTS_ON, ...ER_WEATHER.keys(), ...ER_TERRAIN.keys()];
    expect(named.filter((name) => !known.has(name))).toEqual([]);
  });

  it('raises its stats as it enters the battle, whichever ability slot does it', () => {
    const move = { moves: ['Tackle'] };
    const plain = hit(mon('Snorlax', ['Immunity'], move), mon('Snorlax', ['Immunity']));
    const raised = hit(
      mon('Snorlax', ['Immunity'], {
        ...move,
        boosts: { atk: 1, def: 0, spa: 0, spd: 0, spe: 0 },
      }),
      mon('Snorlax', ['Immunity']),
    );
    for (const names of [['Intrepid Sword'], ['Immunity', 'Intrepid Sword']]) {
      const user = mon('Snorlax', names, move);
      expect(hit(user, mon('Snorlax', ['Immunity'])).damage).toEqual(plain.damage);
      const on = { ...user, active: ['Intrepid Sword'] };
      expect(hit(on, mon('Snorlax', ['Immunity'])).damage).toEqual(raised.damage);
    }
    expect(ER_STARTS_ON.has('Intrepid Sword') && ER_TRIGGERED.has('Intrepid Sword')).toBe(true);
  });

  it('adds the attack that an ability triggers', () => {
    const target = mon('Snorlax', ['Immunity']);
    const user = (names: string[]) => mon('Blastoise', names, { moves: ['Surf', 'Ice Beam'] });
    const of = (names: string[], i: number) =>
      attack(user(names), target, FIELD, SIDE, SIDE, []).results[i].damage[1];
    const surf = of(['Torrent'], 0);
    expect(of(['Torrent', 'High Tide'], 0) / surf).toBeCloseTo(1 + 50 / 90, 1);
    expect(of(['Torrent', 'High Tide'], 1)).toBe(of(['Torrent'], 1));
  });

  it('changes types with Color Change and Mimicry, and stands with Last Stand', () => {
    const user = mon('Snorlax', ['Immunity'], { moves: ['Tackle', 'Flamethrower'] });
    const [tackle, fire] = attack(
      ...[user, mon('Kecleon', ['Color Change']), FIELD, SIDE, SIDE, [], false],
    ).results;
    expect(tackle.damage).toEqual([0, 0]);
    expect(fire.damage[1]).toBeGreaterThan(0);
    const ferro = mon('Stunfisk', ['Mimicry']);
    const electric = mon('Raichu', ['Static'], { moves: ['Thunderbolt'] });
    expect(hit(electric, ferro).damage).toEqual([0, 0]);
    expect(hit(electric, ferro, { terrain: 'Misty' }).damage[1]).toBeGreaterThan(0);
    const low = (names: string[]) => hit(user, mon('Snorlax', names, { hp: 1 })).damage[1];
    expect(low(['Last Stand'])).toBeLessThan(low(['Immunity']) * 0.7);
  });

  it('lets Mud Bomb reach a foe in the air', () => {
    const move = { moves: ['Mud Bomb'] };
    const [user, bird] = [mon('Snorlax', ['Immunity'], move), mon('Fearow', ['Keen Eye'])];
    expect(hit(user, bird).damage[1]).toBeGreaterThan(0);
  });
});
