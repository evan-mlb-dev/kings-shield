import { comboOf, hasCombo, speciesWithCombo } from './elite-redux-combos';
import { drawAbility } from './elite-redux-randomizer';

const LAST = 1119;
/** Every seed is looked at: slow when all the tests run together */
const SLOW = 30_000;

describe('Elite Redux combos', () => {
  const JOLTEON = 135;
  const [HADRON_ENGINE, SURGE_SURFER, STATIC_BLOOM] = [587, 207, 1075];

  it(
    'finds where three abilities go, as trying every personality does',
    async () => {
      // Every personality tried one by one for each version, outside of these tests
      const wanted = [HADRON_ENGINE, SURGE_SURFER, STATIC_BLOOM];
      const cases = [
        [
          'game-data-final',
          LAST,
          ['2,ability,0', '1,ability,0', '2,ability,1', 'ability,0,1', '1,0,ability'],
        ],
        ['game-data', 1083, ['1,2,ability', '0,1,ability', '1,ability,2']],
      ] as const;
      for (const [file, last, expected] of cases) {
        const data =
          file === 'game-data'
            ? await import('../data/elite-redux/game-data.json')
            : await import('../data/elite-redux/game-data-final.json');
        const { species } = (data.default ?? data) as unknown as {
          species: Record<number, { abilityIds: number[]; innateIds: number[] }>;
        };
        const found = speciesWithCombo([[JOLTEON, species[JOLTEON]]], wanted, last);
        const ways = found.get(JOLTEON)!;
        expect(ways.map((p) => p.targets.join()).sort()).toEqual([...expected].sort());
        // The personality told does give them there
        for (const way of ways) {
          const { picks } = comboOf(JOLTEON, species[JOLTEON], way, last);
          expect(way.targets.map((target) => picks.get(target))).toEqual(wanted);
        }
      }
    },
    SLOW,
  );

  it(
    'finds the four that a Pokémon has',
    () => {
      const species = { abilityIds: [358, 899, 9], innateIds: [477, 31, 349] };
      for (const personality of [1, 0x12345678]) {
        const drawn = [899, ...species.innateIds].map((id) =>
          drawAbility(id, 26, personality, LAST),
        );
        expect(new Set(drawn).size).toBe(4);
        const found = speciesWithCombo([[26, species]], drawn, LAST);
        const way = found.get(26)!.find((p) => p.targets.join() === 'ability,0,1,2')!;
        expect([...comboOf(26, species, way, LAST).picks.values()]).toEqual(drawn);
      }
    },
    SLOW,
  );

  it('keeps the abilities that are never replaced where they are', () => {
    const ZEN_MODE = 161;
    const species = { abilityIds: [10, 0, 0], innateIds: [ZEN_MODE, 20, 30] };
    const found = speciesWithCombo([[1, species]], [ZEN_MODE, 40], LAST);
    expect(found.get(1)!.map((p) => p.targets)).toEqual([
      [0, 'ability'],
      [0, 1],
      [0, 2],
    ]);
    const without = { ...species, innateIds: [15, 20, 30] };
    expect(speciesWithCombo([[1, without]], [ZEN_MODE, 40], LAST).size).toBe(0);
  });

  it('without random abilities, only takes one ability along with the innates', () => {
    const species = { abilityIds: [1, 2, 3], innateIds: [4, 5, 6] };
    expect(hasCombo(species, [4, 6])).toBe(true);
    expect(hasCombo(species, [2, 4, 5, 6])).toBe(true);
    expect(hasCombo(species, [1, 2])).toBe(false);
    expect(hasCombo(species, [4, 7])).toBe(false);
  });
});
