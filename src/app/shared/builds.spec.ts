import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { buildsOf } from './builds';
import { dexEntries } from './dex';
import { learnsetOf } from './learnset';

const WISPYWASPY = 1093;
const HIVEMIND = 2262;

describe.each(['2.65.5', '2.65-final'] as const)('Recommended builds of %s', (edition) => {
  let db: PokemonDb;
  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('elite-redux', edition);
  });
  afterEach(() => db.useGame('radical-red'));

  it('only use what the Pokémon can have', () => {
    for (const id of Object.keys(db.builds).map(Number)) {
      const name = db.species.get(id)?.name;
      const builds = buildsOf(id, db);
      expect(builds, name).toHaveLength(db.builds[id].length);
      expect(new Set(builds.map((b) => b.name).filter(Boolean)).size, name).toBe(builds.length);
      const base = db.builds[id].find((raw) => raw.base)?.base;
      // A form that only exists in battle keeps the moves of its species
      const known = new Set(
        [id, ...(base ? [base] : []), ...(id === HIVEMIND ? [WISPYWASPY] : [])].flatMap((from) => {
          const { levelUp, tms, tutors } = learnsetOf(from, db);
          return [...levelUp, ...tms, ...tutors].map((l) => l.move.id);
        }),
      );
      for (const build of builds) {
        expect(
          build.moves.filter((m) => !known.has(m.id)).map((m) => m.name),
          name,
        ).toEqual([]);
        expect(new Set(build.moves).size, name).toBe(build.moves.length);
        expect(build.mon.ability?.name, name).toBe(build.ability.name);
        // The data has no pocket for some of the stones
        if (!base) expect(['hold', 'berry'], name).toContain(build.item.pocket);
        expect(build.why, name).not.toBe('');
      }
    }
  });

  it('cover every Pokémon of the Dex', () => {
    const missing = dexEntries(db).filter((s) => !buildsOf(s.id, db).length);
    expect(missing.map((s) => s.name)).toEqual([]);
  });

  it('are only for Elite Redux', async () => {
    await db.useGame('radical-red');
    expect(buildsOf(1, db)).toEqual([]);
  });
});
