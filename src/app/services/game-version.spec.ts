import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gameVersion } from './game-version';
import { SaveFileParser } from './save-file-parser';

describe('gameVersion', () => {
  const ofFile = (path: string) => {
    const bytes = new Uint8Array(readFileSync(resolve(process.cwd(), path)));
    return gameVersion(new SaveFileParser().parseSaveFile(bytes.slice().buffer)!);
  };

  it('reads the version of an Elite Redux save', () => {
    expect(ofFile('public/elite-redux-start.sav')).toMatchObject({
      game: 'Elite Redux',
      version: '2.65',
      outdated: false,
    });
  });

  it('tells the Elite Redux versions the data of the site is not made for', () => {
    const of = (saveVersion?: number) => gameVersion({ game: 'elite-redux', saveVersion });
    expect(of(1048)).toMatchObject({ version: '2.65', outdated: false });
    expect(of(1050)).toMatchObject({ version: '> 2.65', outdated: true });
    expect(of(1047)).toMatchObject({ version: '2.5', outdated: true });
    expect(of(1044)).toMatchObject({ version: '< 2.5', outdated: true });
    expect(of(undefined)).toMatchObject({ version: null, outdated: false });
  });

  it('only names the other games', () => {
    expect(gameVersion({})).toMatchObject({ game: 'Radical Red', version: null });
    expect(gameVersion({ game: 'unbound' })).toMatchObject({ game: 'Unbound', version: null });
  });

  it.each([
    ['test-data/radical-red.sav', 'Radical Red'],
    ['test-data/unbound.sav', 'Unbound'],
    ['test-data/Renegade platinum random.sav', 'Renegade Platinum'],
    ['test-data/elite-redux(2).sav', 'Elite Redux'],
  ])('recognizes %s', (path, game) => {
    if (existsSync(resolve(process.cwd(), path))) expect(ofFile(path).game).toBe(game);
  });
});
