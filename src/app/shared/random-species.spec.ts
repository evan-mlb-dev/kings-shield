import { randomPlaces, wildDraw } from './random-species';

const otId = ((38142 << 16) | 50411) >>> 0;
const first = (draw: (id: number) => number) => [1, 2, 3, 4, 5, 6].map(draw);

// Expected: what the code of each game gives for the same run
describe('random wild Pokémon', () => {
  it('follows Radical Red, with every Pokémon or those of a step of the run', () => {
    const run = { game: 'radical-red', otId } as const;
    expect(first(wildDraw({ ...run, table: 'all', scaled: false }))).toEqual([
      771, 668, 607, 825, 12, 643,
    ]);
    expect(first(wildDraw({ ...run, table: 'badge4', scaled: true }))).toEqual([
      1323, 835, 1320, 1331, 1317, 1270,
    ]);
  });

  it('follows Unbound', () => {
    expect(first(wildDraw({ game: 'unbound', otId, gen8: true }))).toEqual([
      242, 243, 240, 241, 238, 239,
    ]);
    const other = ((54321 << 16) | 12345) >>> 0;
    expect(first(wildDraw({ game: 'unbound', otId: other, gen8: false }))).toEqual([
      209, 208, 211, 210, 213, 212,
    ]);
  });

  it('follows Elite Redux, legendaries or not', () => {
    const ids = [1, 6, 11, 16, 21, 26];
    const run = { game: 'elite-redux', final: false } as const;
    expect(ids.map(wildDraw({ ...run, seed: 19409, legendaries: true }))).toEqual([
      282, 209, 355, 475, 643, 303,
    ]);
    expect(ids.map(wildDraw({ ...run, seed: 777, legendaries: false }))).toEqual([
      421, 348, 1066, 192, 394, 1813,
    ]);
  });

  it('adds up the chances of two species that became the same', () => {
    const place = {
      map: 'Route 1',
      tables: {
        land: [
          [2, 3, 16, 60],
          [4, 5, 19, 40],
        ],
      },
    } as const;
    expect(randomPlaces([place], () => 25)[0].tables.land).toEqual([[2, 5, 25, 100]]);
  });
});
