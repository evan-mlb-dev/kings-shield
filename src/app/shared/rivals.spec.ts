import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type GameId, SaveFileParser } from '../services/save-file-parser';
import soulGold from '../data/soul-gold/trainers.json';
import platinum from '../data/renegade-platinum/trainers.json';
import radicalRed from '../data/radical-red/trainers-normal.json';
import eliteRedux from '../data/elite-redux/trainers-ace.json';
import emeraldImperium from '../data/emerald-imperium/trainers.json';
import emeraldSeaglass from '../data/emerald-seaglass/trainers.json';
import emeraldKaizo from '../data/emerald-kaizo/trainers.json';
import runAndBun from '../data/run-and-bun/trainers.json';
import unboundInsane from '../data/unbound/trainers-insane.json';
import unbound from '../data/unbound/trainers-vanilla.json';
import { isOtherRival, unboundStarter } from './rivals';

interface Rival {
  ids: number[];
  name: string;
  place: string;
  party: { species: number }[];
}
const HOENN = [252, 255, 258];
const JOHTO = [152, 155, 158];
const SINNOH = [387, 390, 393];
const PSEUDO = [398, 246, 496];
/** Each game: its trainers, the first of each line of starters, the line of the rival by choice */
const GAMES: [string, GameId, Rival[], number[], number[]][] = [
  ['Radical Red', 'radical-red', radicalRed.trainers, [1, 4, 7], [4, 1, 7]],
  ['Run & Bun', 'run-and-bun', runAndBun.trainers, HOENN, [255, 258, 252]],
  ['Elite Redux', 'elite-redux', eliteRedux.trainers, HOENN, [255, 258, 252]],
  ['Emerald Kaizo', 'emerald-kaizo', emeraldKaizo.trainers, [277, 280, 283], [280, 283, 277]],
  ['Emerald Imperium', 'emerald-imperium', emeraldImperium.trainers, HOENN, [255, 258, 252]],
  ['Emerald Seaglass', 'emerald-seaglass', emeraldSeaglass.trainers, HOENN, [255, 258, 252]],
  ['SoulGold', 'soul-gold', soulGold.trainers, JOHTO, [155, 158, 152]],
  ['Renegade Platinum', 'renegade-platinum', platinum.trainers, SINNOH, [390, 393, 387]],
  ['Unbound', 'unbound', unbound.trainers, PSEUDO, [496, 398, 246]],
  ['Unbound Insane', 'unbound', unboundInsane.trainers, PSEUDO, [496, 398, 246]],
];

describe('rivals', () => {
  it.each(GAMES)('keeps one version of each battle in %s', (_, game, trainers, lines, foes) => {
    const all = new Set(trainers);
    const seen = new Set<Rival>();
    for (const starter of [0, 1, 2]) {
      const hidden = trainers.filter((t) => isOtherRival(game, t, { starter }));
      const mine = trainers.filter(
        (t) => !hidden.includes(t) && [0, 1, 2].some((s) => isOtherRival(game, t, { starter: s })),
      );
      // Two versions out of three are hidden, the third one has the starter it should
      expect(hidden).toHaveLength(mine.length * 2);
      for (const rival of mine) {
        expect(all.has(rival) && !seen.has(rival)).toBe(true);
        seen.add(rival);
        const line = lines.find((first) =>
          rival.party.some(({ species }) => species >= first && species < first + 3),
        );
        if (/^Champion/.test(rival.name)) continue;
        // Emerald Kaizo leaves Blaziken out of this one
        if (line === undefined && rival.place === 'Route 119') continue;
        const wanted = foes[starter];
        const other = SINNOH.find((first) => first !== wanted && first !== SINNOH[starter]);
        expect(line, `${rival.name} ${rival.ids}`).toBe(
          /Dawn|Lucas/.test(rival.name) ? other : wanted,
        );
      }
    }
    expect(seen.size).toBeGreaterThan(9);
    expect(trainers.some((t) => isOtherRival(game, t, {}))).toBe(false);
  });

  it('only meets the rival of the other gender', () => {
    const met = (gender: 'Boy' | 'Girl') =>
      eliteRedux.trainers
        .filter((t) => t.place === 'Route 103' && t.ids[0] >= 520 && t.ids[0] <= 535)
        .filter((t) => !isOtherRival('elite-redux', t, { starter: 1, gender }))
        .map((t) => t.name);
    expect(met('Boy')).toEqual(['Rival May (Torchic)']);
    expect(met('Girl')).toEqual(['Rival Brendan (Torchic)']);
  });

  it('tells the starter of Unbound by the rival beaten, else by the one owned', () => {
    expect(unboundStarter([1, 328, 331], [246])).toBe(0);
    expect(unboundStarter([1], [25, 247])).toBe(1);
    expect(unboundStarter([], [246, 496])).toBeUndefined();
    expect(unboundStarter([], [])).toBeUndefined();
  });

  const read = (file: string) => {
    const bytes = new Uint8Array(readFileSync(resolve(process.cwd(), 'test-data', file)));
    return new SaveFileParser().parseSaveFile(bytes.buffer)!;
  };
  const saves = [
    ['radical-red/team-level-34.sav', 'radical-red', radicalRed.trainers],
    ['elite-redux/team-level-18.sav', 'elite-redux', eliteRedux.trainers],
    ['elite-redux/team-level-16.sav', 'elite-redux', eliteRedux.trainers],
    ['run&bun/R&B.sav', 'run-and-bun', runAndBun.trainers],
    ['run&bun/R&B(1).sav', 'run-and-bun', runAndBun.trainers],
  ] as const;
  it.each(saves.filter(([file]) => existsSync(resolve(process.cwd(), 'test-data', file))))(
    'never beat the rival of another starter in %s',
    (file, game, trainers) => {
      const save = read(file);
      const beaten = new Set(save.beatenTrainers);
      expect(save.starter).toBeDefined();
      const rivals = (trainers as (Rival & { twin?: number })[]).filter(
        (t) => beaten.has(t.ids[0]) || beaten.has(t.twin ?? 0),
      );
      expect(rivals.length).toBeGreaterThan(0);
      expect(rivals.filter((t) => isOtherRival(game, t, save))).toEqual([]);
    },
  );

  it.skipIf(!existsSync(resolve(process.cwd(), 'test-data/renegade-platinum/random.sav')))(
    'reads the starter of Renegade Platinum',
    () => {
      expect(read('renegade-platinum/random.sav')).toMatchObject({ starter: 2, gender: 'Boy' });
    },
  );
});
