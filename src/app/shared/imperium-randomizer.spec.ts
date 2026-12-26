import { imperiumDraw, type ImperiumRun } from './imperium-randomizer';

describe('Emerald Imperium randomizer', () => {
  const run: ImperiumRun = { game: 'emerald-imperium', otId: 0x22221111, mode: 0 };
  const slot = { map: '0.16', area: 0, slot: 0 };

  it('always draws the same one for a slot, another one elsewhere', () => {
    expect(imperiumDraw(run, 290, slot)).toBe(imperiumDraw({ ...run }, 290, { ...slot }));
    const drawn = Array.from({ length: 12 }, (_, i) =>
      imperiumDraw(run, 290, { ...slot, slot: i }),
    );
    expect(new Set(drawn).size).toBeGreaterThan(8);
  });

  it('keeps legendaries for legendaries, and the totals close in the scaled mode', async () => {
    const { default: data } = await import('../data/emerald-imperium/random-species.json');
    const legendaries = new Set<number>(data.legendaries);
    for (let i = 0; i < 12; i++) {
      const at = { ...slot, slot: i };
      expect(legendaries.has(imperiumDraw({ ...run, mode: 1 }, 290, at))).toBe(false);
      expect(legendaries.has(imperiumDraw({ ...run, mode: 1 }, 150, at))).toBe(true);
      const scaled = data.totals[imperiumDraw({ ...run, mode: 2 }, 290, at)];
      expect(scaled / data.totals[290]).toBeCloseTo(1, 0);
    }
  });
});
