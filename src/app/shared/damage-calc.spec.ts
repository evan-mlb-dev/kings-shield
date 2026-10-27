import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import type { GameId } from '../services/save-file-parser';
import {
  attack,
  type Fighter,
  type FieldState,
  intimidated,
  type SideState,
  surestHits,
} from './damage-calc';

const FULL = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
const NONE = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
const SIDE: SideState = {
  ...{ reflect: false, lightScreen: false, auroraVeil: false, stealthRock: false },
  ...{ spikes: 0, toxicSpikes: 0, tailwind: false, helpingHand: false },
  ...{ friendGuard: false, leechSeed: false },
};
const FIELD: FieldState = {
  ...{ weather: null, terrain: null, gravity: false },
  ...{ trickRoom: false, doubles: false },
};

/** What sets each game apart from the others, on the same Pokémon */
describe.each<GameId>(['radical-red', 'unbound', 'renegade-platinum', 'run-and-bun'])(
  'Damage in %s',
  (game) => {
    let db: PokemonDb;
    beforeEach(async () => {
      db = TestBed.inject(PokemonDb);
      await db.useGame(game);
    });

    const named = <T extends { name: string }>(list: ReadonlyMap<number, T>, name: string): T => {
      const found = [...list.values()].find((one) => one.name.split(' / ').includes(name));
      if (!found) throw new Error(`${name} is not in ${game}`);
      return found;
    };
    const mon = (
      name: string,
      {
        ability = 'Run Away',
        item,
        ...change
      }: Partial<Omit<Fighter, 'ability' | 'item'>> & { ability?: string; item?: string } = {},
    ): Fighter => ({
      ...{ game, species: named(db.species, name), level: 50, nature: null, moves: [] },
      ...{ ability: named(db.abilities, ability), abilityOn: true },
      item: item ? named(db.items, item) : null,
      ...{ ivs: FULL, evs: NONE, boosts: { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } },
      ...{ status: '', hp: 100, ...change },
    });
    const hit = (user: Fighter, move: string, target: Fighter, field: Partial<FieldState> = {}) =>
      attack(
        { ...user, moves: [named(db.moves, move)] },
        target,
        { ...FIELD, ...field },
        SIDE,
        SIDE,
      ).results[0];
    /** How much stronger the second one is, to a tenth */
    const ratio = (before: { damage: readonly number[] }, after: { damage: readonly number[] }) =>
      Math.round((after.damage[1] / before.damage[1]) * 10) / 10;

    it('takes a share of the HP with the moves that ignore the stats', () => {
      const half = hit(mon('Raticate'), 'Super Fang', mon('Slowbro', { hp: 50 }));
      const whole = hit(mon('Raticate'), 'Super Fang', mon('Slowbro'));
      expect(whole.damage).toEqual([85, 85]);
      expect(half.damage).toEqual([42, 42]);
      // It never takes the last ones
      expect(whole.ko).toBe('');
      const low = hit(mon('Raticate', { hp: 10 }), 'Endeavor', mon('Slowbro'));
      expect(low.damage[0]).toBeGreaterThan(150);
      expect(hit(mon('Raticate'), 'Night Shade', mon('Slowbro')).damage).toEqual([50, 50]);
    });

    it('warns when a one-hit KO can be survived', () => {
      const strong = mon('Machamp', { level: 100 });
      const saved = (move: string, change: Parameters<typeof mon>[1], user = strong) =>
        hit(user, move, mon('Raticate', change)).saved;
      const sash = 'Focus Sash: survives with 1 HP';
      expect(saved('Cross Chop', {})).toBe('');
      expect(saved('Cross Chop', { item: 'Focus Sash' })).toBe(sash);
      expect(saved('Cross Chop', { item: 'Focus Sash', hp: 50 })).toBe('');
      expect(saved('Double Kick', { item: 'Focus Sash' })).toBe('');
      // Not a KO
      expect(saved('Cross Chop', { item: 'Focus Sash' }, mon('Machamp', { level: 2 }))).toBe('');
      // Before Gen 5, Sturdy did not do it
      const sturdy = game === 'renegade-platinum' ? '' : 'Sturdy: survives with 1 HP';
      expect(saved('Cross Chop', { ability: 'Sturdy' })).toBe(sturdy);
      const breaker = mon('Machamp', { level: 100, ability: 'Mold Breaker' });
      expect(saved('Cross Chop', { ability: 'Sturdy' }, breaker)).toBe('');
      expect(saved('Cross Chop', { item: 'Focus Sash' }, breaker)).toBe(sash);
      // Stealth Rock takes some of its HP first
      const user = { ...strong, moves: [named(db.moves, 'Cross Chop')] };
      const target = mon('Raticate', { item: 'Focus Sash' });
      const rocks = { ...SIDE, stealthRock: true };
      expect(attack(user, target, FIELD, SIDE, rocks).results[0].saved).toBe('');
    });

    it('counts on two hits at the least, four with Loaded Dice', () => {
      const move = named(db.moves, 'Rock Blast');
      expect(surestHits(move, mon('Machamp'))).toBe(2);
      // The opponent is taken at its luckiest
      expect(surestHits(move, mon('Machamp'), true)).toBe(5);
      expect(surestHits(named(db.moves, 'Rock Slide'), mon('Machamp'))).toBeUndefined();
      expect(surestHits(move, mon('Machamp', { ability: 'Skill Link' }))).toBeUndefined();
      if (![...db.items.values()].some((item) => item.name === 'Loaded Dice')) return;
      expect(surestHits(move, mon('Machamp', { item: 'Loaded Dice' }))).toBe(4);
    });

    it('says nothing of the moves whose damage it cannot tell', () => {
      for (const move of ['Counter', 'Mirror Coat', 'Psywave', 'Present', 'Spit Up']) {
        expect(hit(mon('Raticate'), move, mon('Slowbro')).damage).toEqual([0, 0]);
      }
      expect(hit(mon('Raticate'), 'Return', mon('Machamp')).damage[0]).toBeGreaterThan(50);
    });

    it('knows the items of one Pokémon', () => {
      const pikachu = (item?: string) =>
        hit(mon('Pikachu', { item }), 'Thunderbolt', mon('Slowbro'));
      expect(ratio(pikachu(), pikachu('Light Ball'))).toBe(2);
      const giratina = (item?: string) =>
        hit(mon('Giratina', { item }), 'Shadow Ball', mon('Slowbro'));
      expect(ratio(giratina(), giratina('Griseous Orb'))).toBe(1.2);
    });

    it('follows the Fairy type and the Intimidate of its generation', () => {
      expect(hit(mon('Garchomp'), 'Dragon Claw', mon('Clefable')).damage).toEqual([0, 0]);
      const after = (ability: string) =>
        intimidated(mon('Snorlax', { ability }), mon('Gyarados', { ability: 'Intimidate' }), FIELD)
          .atk;
      expect(after('Run Away')).toBe(-1);
      expect(after('Hyper Cutter')).toBe(0);
      expect(after('Inner Focus')).toBe(game === 'renegade-platinum' ? -1 : 0);
    });

    it('slows a paralysed Pokémon down as much as the game does', () => {
      const speed = (status: Fighter['status']) =>
        attack(mon('Dragonite', { status }), mon('Slowbro'), FIELD, SIDE, SIDE).speed;
      const quarter = game !== 'radical-red';
      expect(Math.round((speed('par') / speed('')) * 20) / 20).toBe(quarter ? 0.25 : 0.5);
    });

    // Found by comparing with the public calculators, and read in the ROM
    it('keeps the numbers and the lists of its own ROM', () => {
      const target = mon('Slowbro');
      if (game === 'unbound') {
        expect(named(db.moves, 'Flamethrower').power).toBe(95);
        expect(named(db.moves, 'Sucker Punch').power).toBe(70);
        expect(named(db.moves, 'Eeriespell').accuracy).toBe(100);
      }
      if (game === 'radical-red') {
        const zap = hit(mon('Pikachu'), 'Zippy Zap', target).damage;
        const through = { ...target, boosts: { ...target.boosts, def: 6 } };
        // Always a critical hit: the boosts of the target do not count
        expect(hit(mon('Pikachu'), 'Zippy Zap', through).damage).toEqual(zap);
      }
    });

    it('spreads its damage in doubles', () => {
      const move = game === 'renegade-platinum' ? 'Rock Slide' : 'Earthquake';
      const alone = hit(mon('Machamp'), move, mon('Slowbro'));
      const both = hit(mon('Machamp'), move, mon('Slowbro'), { doubles: true });
      expect(ratio(alone, both)).toBeCloseTo(0.8, 5); // x 0.75, to a tenth
    });
  },
);
