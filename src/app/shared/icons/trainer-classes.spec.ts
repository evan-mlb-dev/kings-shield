import type { Trainer } from '../../states/calc';
import eliteRedux from '../../data/elite-redux/trainers-hell.json';
import emeraldKaizo from '../../data/emerald-kaizo/trainers.json';
import emeraldImperium from '../../data/emerald-imperium/trainers.json';
import emeraldSeaglass from '../../data/emerald-seaglass/trainers.json';
import radicalRed from '../../data/radical-red/trainers-normal.json';
import renegadePlatinum from '../../data/renegade-platinum/trainers.json';
import runAndBun from '../../data/run-and-bun/trainers.json';
import soulGold from '../../data/soul-gold/trainers.json';
import unbound from '../../data/unbound/trainers-insane.json';
import { trainerClass } from './trainer-classes';

const GAMES = {
  eliteRedux,
  emeraldImperium,
  emeraldKaizo,
  emeraldSeaglass,
  radicalRed,
  renegadePlatinum,
  runAndBun,
  soulGold,
  unbound,
};
/** Ace Trainers, and those the games themselves draw as one */
const ACE = /^(Ace Trainer|Cool ?[Tt]rainer|Winstrate Vito|Guy|Buffel)/;

describe('trainer classes', () => {
  // Those without a sprite of their own look like Ace Trainers
  it.each(Object.entries(GAMES))('knows the classes of %s', (_, { trainers }) => {
    const unknown = (trainers as unknown as Trainer[]).filter(({ name, woman }) => {
      const { sprite, special } = trainerClass(name, woman);
      return (
        sprite.startsWith('acetrainer') && !sprite.includes('couple') && !special && !ACE.test(name)
      );
    });
    expect([...new Set(unknown.map(({ name }) => name))]).toEqual([]);
  });

  it('sets apart the rival, the Gym Leaders and the heads of the teams', () => {
    expect(trainerClass('Leader Brawly')).toEqual({ sprite: 'brawly-gen3', special: true });
    expect(trainerClass('Rival (Treecko)')).toEqual({ sprite: 'brendan-gen3', special: true });
    expect(trainerClass('Magma Leader Maxie')).toEqual({ sprite: 'maxie-gen3', special: true });
    expect(trainerClass('Leader Tate & Liza').sprite).toBe('tateandliza-gen3');
    expect(trainerClass('Team Aqua Grunt #1').special).toBe(false);
  });

  it('draws a woman as one, and only the characters under their own face', () => {
    expect(trainerClass('Ace Trainer Dana', true).sprite).toBe('acetrainerf-gen3');
    expect(trainerClass('Lass Misty', true).sprite).toBe('lass-gen3');
  });
});
