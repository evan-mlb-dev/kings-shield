import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gameVersion } from './game-version';
import { SaveFileParser } from './save-file-parser';

const FINAL_SAVE = resolve(process.cwd(), 'test-data/elite-redux/2.65-final.sav');

describe('gameVersion', () => {
  const ofFile = (path: string) => {
    const bytes = new Uint8Array(readFileSync(resolve(process.cwd(), path)));
    return gameVersion(new SaveFileParser().parseSaveFile(bytes.slice().buffer)!);
  };

  it('reads the version of an Elite Redux save', () => {
    expect(ofFile('public/elite-redux-start.sav')).toMatchObject({
      game: 'Elite Redux',
      version: '2.65.5.2b',
      outdated: false,
    });
    expect(ofFile('public/DEMO-REDUX.sav').version).toBe('2.65.5.2b');
  });

  it('tells 2.65 final from 2.65.5, though both write the same number', () => {
    // The start save, its characters moved as far as in 2.65 final
    const path = resolve(process.cwd(), 'public/elite-redux-start.sav');
    const bytes = new Uint8Array(readFileSync(path));
    const view = new DataView(bytes.buffer);
    for (let sector = 0; sector < 28; sector++) {
      if (view.getUint16(sector * 0x1000 + 0xff4, true) !== 3) continue;
      const at = sector * 0x1000 + 0x384 + 16;
      view.setUint32(at, view.getUint32(at, true) + 0x10900, true);
    }
    const save = new SaveFileParser().parseSaveFile(bytes.buffer)!;
    expect(save.edition).toBe('2.65-final');
    expect(gameVersion(save)).toMatchObject({ version: '2.65 final', outdated: false });
  });

  it.skipIf(!existsSync(FINAL_SAVE))('recognizes a save of 2.65 final', () => {
    expect(ofFile(FINAL_SAVE).version).toBe('2.65 final');
  });

  it('does not name a version the save does not tell', () => {
    const save = { game: 'elite-redux', saveVersion: 1049, edition: '2.65-final' } as const;
    expect(gameVersion({ ...save, editionGuessed: true }).version).toBe('2.65');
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
    ['test-data/radical-red/team-level-34.sav', 'Radical Red'],
    ['test-data/unbound/team-level-100.sav', 'Unbound'],
    ['test-data/renegade-platinum/random.sav', 'Renegade Platinum'],
    ['test-data/elite-redux/team-level-18.sav', 'Elite Redux'],
  ])('recognizes %s', (path, game) => {
    if (existsSync(resolve(process.cwd(), path))) expect(ofFile(path).game).toBe(game);
  });
});
