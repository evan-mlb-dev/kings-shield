import { TestBed } from '@angular/core/testing';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { Pokemon } from '../services/pokemon.models';
import { type ParsedPokemon, type ParsedSave, SaveFileParser } from '../services/save-file-parser';
import { experienceForLevel } from '../shared/experience';
import { comboOf, speciesWithCombo } from '../shared/elite-redux-combos';
import { givableAbilities, solve } from '../shared/elite-redux-personality';
import { SaveFileWriter } from '../services/save-file-writer';
import { type EliteReduxEdition, withEdition } from '../shared/elite-redux-edition';
import { randomizeEliteReduxAbility } from '../shared/elite-redux-randomizer';
import { GameStateService, pokemonKey } from './game-state';
import { SaveBytesState } from './save-bytes';
import { SaveEditorSession } from './save-editor-session';
import { UnrestrictedState } from './unrestricted';

const DEMO = 'public/DEMO-REDUX.sav';
const PRIVATE = 'test-data';
const SAVES = [
  DEMO,
  ...(existsSync(`${PRIVATE}/elite-redux`) ? readdirSync(`${PRIVATE}/elite-redux`) : [])
    .filter((name) => name.endsWith('.sav') && !name.startsWith('demo'))
    .map((name) => `${PRIVATE}/elite-redux/${name}`),
];

const OPTIONS = 0xc88;

describe('Elite Redux, any ability', () => {
  let db: PokemonDb;
  let session: SaveEditorSession;
  let bytes: Uint8Array;

  async function open(path: string, flags = 0): Promise<ParsedSave> {
    localStorage.clear();
    db = TestBed.inject(PokemonDb);
    bytes = new Uint8Array(readFileSync(resolve(process.cwd(), path)));
    if (flags) {
      const opened = SaveFileWriter.open(bytes);
      if (!opened.ok) throw new Error(opened.reason);
      const { view } = opened.editor;
      const at = opened.editor.sectionOffset(0) + OPTIONS + 2;
      view.setUint16(at, view.getUint16(at, true) | flags, true);
      bytes = opened.editor.toBytes().slice();
    }
    const parsed = TestBed.inject(SaveFileParser).parseSaveFile(bytes.slice().buffer)!;
    await db.useGame('elite-redux', parsed.edition);
    TestBed.inject(GameStateService).setPkmnData(parsed);
    TestBed.inject(SaveBytesState).set(bytes);
    TestBed.inject(UnrestrictedState).on.set(true);
    session = TestBed.inject(SaveEditorSession);
    TestBed.tick();
    return session.save()!;
  }
  afterEach(async () => {
    TestBed.inject(UnrestrictedState).on.set(false);
    await db.useGame('radical-red');
    localStorage.clear();
  });

  const all = (save: ParsedSave) => [...save.team, ...save.pc];
  const abilityOf = (p: ParsedPokemon) => Pokemon.fromParsed(p, db).ability?.name;
  const idOf = (name: string) => [...db.abilities.values()].find((a) => a.name === name)!.id;
  const working = () =>
    (
      session as unknown as { editor: { writer: { toBytes(): Uint8Array } } }
    ).editor.writer.toBytes();
  /** Read again from the bytes that would be downloaded */
  const reread = (): ParsedSave => {
    const save = TestBed.inject(SaveFileParser).parseSaveFile(working().slice().buffer)!;
    return withEdition(save, db.edition() as EliteReduxEdition);
  };
  const hasStone = (p: ParsedPokemon) => !!db.megas.get(p.speciesId)?.get(p.heldItem);
  /** Everything but what follows the personality. With a Mega to keep, its colour moves a little */
  const rest = (p: ParsedPokemon) => ({
    ...p,
    personality: hasStone(p) ? 0 : p.personality & 0xffff,
    tint: hasStone(p) ? null : p.tint,
    randomAbilities: null,
    randomInnates: null,
    randomTypes: null,
    randomMoves: null,
    abilitySlot: 0,
    hiddenAbility: false,
  });

  it.each([1083, 1119])('finds a personality, gender and colours kept (up to %i)', async (top) => {
    await open(DEMO);
    const game = { personality: 0, final: top > 1100 };
    const all = Array.from({ length: top }, (_, i) => i + 1);
    const given = givableAbilities(all, top);
    // The abilities never given are never replaced either
    expect(all.filter((id) => !given.includes(id))).toEqual(
      all.filter((id) =>
        [7, 8, 9].every((personality) => {
          return randomizeEliteReduxAbility(id, 149, { ...game, personality }) === id;
        }),
      ),
    );
    for (const species of [6, 149, 1500]) {
      for (const wanted of given) {
        const found = solve(0x12345678, [[species, 136, wanted]], top)!;
        expect(found & 0xffff).toBe(0x5678);
        const drawn = randomizeEliteReduxAbility(136, species, { ...game, personality: found });
        expect(drawn).toBe(wanted);
      }
    }
    // Never given by the game: Zen Mode
    expect(solve(1, [[149, 136, 161]], top)).toBeNull();
  });

  const CHECKED = `${PRIVATE}/elite-redux/demo-any-ability.sav`;
  it.skipIf(!existsSync(CHECKED))('writes the save that was checked in the game', async () => {
    await open(DEMO);
    ['Drought', 'Intimidate', 'Huge Power'].forEach((name, i) =>
      session.apply(session.save()!.team[i], { abilityId: idOf(name) }),
    );
    expect(working()).toEqual(new Uint8Array(readFileSync(CHECKED)));
  });

  it.each(SAVES)('gives one, the others keep theirs: %s', async (path) => {
    const before = await open(path);
    const mon = before.team[0];
    const levitate = idOf('Levitate');
    const { innates, types, learnsets, abilities } = before.randomizer!;
    if (!abilities && (innates || types || learnsets)) {
      expect(() => session.apply(mon, { abilityId: levitate })).toThrow('random innates');
      expect(working()).toEqual(bytes);
      return;
    }
    session.apply(mon, { abilityId: levitate });
    const after = reread();
    expect(after.randomizer!.abilities).toBe(true);
    expect(abilityOf(after.team[0])).toBe('Levitate');
    expect(all(after).slice(1).map(abilityOf)).toEqual(all(before).slice(1).map(abilityOf));
    expect(all(after).slice(1).map(rest)).toEqual(all(before).slice(1).map(rest));
    // Its first innate kept along: the colours move a little
    const moved = (p: ParsedPokemon) =>
      abilities && innates ? { ...rest(p), personality: 0, tint: null } : rest(p);
    expect(moved(after.team[0])).toEqual(moved(mon));
    expect({ ...after.randomizer, abilities }).toEqual(before.randomizer);
    expect(session.changes()).toHaveLength(1);
    // The planned team follows the new keys
    expect(new Set(all(after).map(pokemonKey)).size).toBe(
      new Set(all(before).map(pokemonKey)).size,
    );
  });

  it('keeps the ability through the other edits', async () => {
    const { team } = await open(DEMO);
    const levitate = idOf('Levitate');
    session.apply(team[0], { abilityId: levitate });
    session.apply(session.save()!.team[0], { color: { name: 'Blue', personality: 0x7c00 } });
    expect(abilityOf(reread().team[0])).toBe('Levitate');
    expect(reread().team[0].personality & 0x7fff).toBe(0x7c00);
    // Another species: the one with no ability of its own chosen follows its slot
    const [, palkia] = session.save()!.team;
    session.apply(palkia, { species: 149 });
    const slot = reread().team[1];
    expect(abilityOf(slot)).toBe(abilityOf({ ...slot, randomAbilities: undefined }));
    session.apply(session.save()!.team[0], { species: 6 });
    expect(abilityOf(reread().team[0])).toBe('Levitate');
  });

  it.each([0, (1 << 3) | (1 << 5)])('remembers the last one out of its own (%i)', async (flags) => {
    await open(DEMO, flags);
    const mon = () => session.save()!.team[0];
    const own = db.species.get(mon().speciesId)!.abilityIds!.filter(Boolean);
    for (const name of ['Levitate', 'Drought']) {
      session.apply(mon(), { abilityId: idOf(name) });
      for (const abilityId of own) {
        session.apply(mon(), { abilityId });
        expect(Pokemon.fromParsed(mon(), db).ability!.id).toBe(abilityId);
        expect(session.otherAbilityOf(mon())).toBe(idOf(name));
      }
      // By slot, as the list of the page does from one of its own to another
      const { abilityIds } = db.species.get(mon().speciesId)!;
      for (const ability of [0, 1, 2, 0] as const) {
        const id = abilityIds![ability === 2 ? 0 : 1 + ability];
        if (!id) continue;
        session.apply(mon(), { ability });
        expect(Pokemon.fromParsed(mon(), db).ability!.id).toBe(id);
        expect(session.otherAbilityOf(mon())).toBe(idOf(name));
      }
    }
    session.revert(mon());
    expect(session.otherAbilityOf(mon())).toBeUndefined();
  });

  it('keeps the own ability of the Mega', async () => {
    const { team } = await open(DEMO);
    const [base, stones] = [...db.megas].find(([id]) => id === 6)!;
    const [stone, mega] = [...stones][0];
    session.apply(team[0], { species: base, item: stone, abilityId: idOf('Levitate') });
    const mon = reread().team[0];
    expect(abilityOf(mon)).toBe('Levitate');
    const form = { ...mon, speciesId: mega };
    expect(abilityOf(form)).toBe(abilityOf({ ...form, randomAbilities: undefined }));
  });

  it('undoes it: the option goes with the last change', async () => {
    const { team } = await open(DEMO);
    session.apply(team[0], { abilityId: idOf('Levitate') });
    session.apply(session.save()!.team[1], { abilityId: idOf('Huge Power') });
    session.revert(session.save()!.team[0]);
    expect(abilityOf(reread().team[0])).toBe(abilityOf(team[0]));
    expect(abilityOf(reread().team[1])).toBe('Huge Power');
    session.revert(session.save()!.team[1]);
    expect(session.hasChanges()).toBe(false);
    expect(working()).toEqual(bytes);
  });

  it('adds Pokémon with an ability of their species', async () => {
    const { team } = await open(DEMO);
    session.apply(team[0], { abilityId: idOf('Levitate') });
    const { mon } = session.add(6, 30);
    const added = all(reread()).find((p) => pokemonKey(p) === pokemonKey(mon))!;
    expect(added.speciesId).toBe(6);
    expect(abilityOf(added)).toBe(abilityOf({ ...added, randomAbilities: undefined }));
  });

  it('only turns the option on for an ability out of its own', async () => {
    const { team } = await open(DEMO);
    session.apply(team[0], { ability: 1, level: 20 });
    expect(reread().randomizer!.abilities).toBe(false);
  });

  const innatesOf = (p: ParsedPokemon) =>
    Pokemon.fromParsed(p, db).innates.map((i) => i.ability.name);
  const formOf = (p: ParsedPokemon) => db.megas.get(p.speciesId)?.get(p.heldItem) ?? p.speciesId;
  /** In the first slot that can change */
  const first = (p: ParsedPokemon, name: string) => ({
    slot: session.choosableInnates(formOf(p))[0],
    id: idOf(name),
  });
  const ALL_RANDOM = `${PRIVATE}/elite-redux/all-random.sav`;
  const RANDOM_INNATES = 1 << 3;

  it.each([
    ['innates', DEMO, RANDOM_INNATES],
    ['innates and abilities', DEMO, RANDOM_INNATES | (1 << 5)],
    ...(existsSync(ALL_RANDOM) ? [['everything', ALL_RANDOM, 0] as const] : []),
  ] as const)(
    'random %s: gives an innate to each, the others untouched',
    async (_, path, flags) => {
      const before = await open(path, flags);
      expect(before.randomizer!.innates).toBe(true);
      const count = all(before).length;
      for (let i = 0; i < count; i++) {
        const old = all(session.save()!)[i];
        const others = all(session.save()!).filter((_, j) => j !== i);
        session.apply(old, { innate: first(old, 'Huge Power') });
        const now = all(reread());
        const form = db.megas.get(old.speciesId)?.get(old.heldItem) ?? old.speciesId;
        expect(innatesOf({ ...now[i], speciesId: form })).toContain('Huge Power');
        expect(now.filter((_, j) => j !== i)).toEqual(others);
        // Same gender, and same colours unless the ability is kept along; nothing else written
        if (before.randomizer!.abilities) {
          for (const limit of [31, 63, 127, 191, 223]) {
            const female = (p: ParsedPokemon) => (p.personality & 255) < limit;
            expect(female(now[i])).toBe(female(old));
          }
        } else expect(now[i].personality & 0xffff).toBe(old.personality & 0xffff);
        expect(now[i].stats).toEqual(old.stats);
        expect(now[i].moves).toEqual(old.moves);
      }
      expect(reread().randomizer).toEqual(before.randomizer);
      expect(session.changes().every((c) => c.innates?.includes('Huge Power'))).toBe(true);
      while (session.changes().length) {
        const { key } = session.changes()[0];
        session.revert(all(session.save()!).find((p) => pokemonKey(p) === key)!);
      }
      expect(working()).toEqual(bytes);
    },
  );

  it('gives the innate to the Mega when it holds its stone', async () => {
    const { team } = await open(DEMO, RANDOM_INNATES);
    const [stone, mega] = [...db.megas.get(6)!][0];
    session.apply(team[0], { species: 6, item: stone });
    const charizard = session.save()!.team[0];
    session.apply(charizard, { innate: first(charizard, 'Levitate') });
    expect(innatesOf({ ...reread().team[0], speciesId: mega })[0]).toBe('Levitate');
  });

  const BOTH = RANDOM_INNATES | (1 << 5);
  type Target = 'ability' | number;
  const idsOf = (p: ParsedPokemon) => {
    const { ability } = Pokemon.fromParsed(p, db);
    const { innates } = Pokemon.fromParsed({ ...p, speciesId: formOf(p) }, db);
    return new Map<Target, number>([
      ['ability', ability!.id],
      ...innates.map((i) => [i.slot, i.ability.id] as const),
    ]);
  };
  const edit = (target: Target, id: number) =>
    target === 'ability' ? { abilityId: id } : { innate: { slot: target, id } };

  it.each([[['ability', 0, 1, 2]], [[2, 1, 'ability', 0]], [[1, 'ability', 2, 0]]] as [Target[]][])(
    'picks them all among the listed ones: %s',
    async (order) => {
      const before = await open(DEMO, BOTH);
      let seed = 5;
      for (let i = 0; i < all(before).length; i++) {
        const others = all(session.save()!).filter((_, j) => j !== i);
        const start = all(session.save()!)[i];
        const choosable: Target[] = ['ability', ...session.choosableInnates(formOf(start))];
        const picked = new Map<Target, number>();
        if (order[0] !== 'ability') session.toggleLock(start, 'ability');
        for (const target of order.filter((t) => choosable.includes(t))) {
          const mon = all(session.save()!)[i];
          const listed = session.compatible(mon, target);
          // The one it has always fits
          if (listed) expect(listed.ids.has(idsOf(mon).get(target)!)).toBe(true);
          const ids = listed ? [...listed.ids] : [idOf('Levitate')];
          seed = (seed * 48271) % 2147483647;
          const id = ids[seed % ids.length];
          session.apply(mon, edit(target, id));
          picked.set(target, id);
          const now = all(reread())[i];
          for (const [t, wanted] of picked) expect(idsOf(now).get(t)).toBe(wanted);
          expect([...session.locksOf(now)].sort()).toEqual([...picked.keys()].sort());
        }
        const now = all(reread());
        expect(now.filter((_, j) => j !== i)).toEqual(others);
        expect(now[i].stats).toEqual(start.stats);
        expect(now[i].moves).toEqual(start.moves);
        for (const limit of [31, 63, 127, 191, 223]) {
          const female = (p: ParsedPokemon) => (p.personality & 255) < limit;
          expect(female(now[i])).toBe(female(start));
        }
      }
      while (session.changes().length) {
        const { key } = session.changes()[0];
        session.revert(all(session.save()!).find((p) => pokemonKey(p) === key)!);
      }
      expect(working()).toEqual(bytes);
    },
  );

  it.each([RANDOM_INNATES, BOTH])(
    'finds every placement of a combo (options %i)',
    async (flags) => {
      const before = await open(DEMO, flags);
      const wanted = ['Levitate', 'Huge Power'].map(idOf);
      let checked = 0;
      for (let i = 0; i < all(before).length; i++) {
        const start = all(session.save()!)[i];
        if (session.choosableInnates(formOf(start)).length < 3) continue;
        if (checked++ === 2) break; // Slow: one after the other, for every placement
        const others = all(session.save()!).filter((_, j) => j !== i);
        const combos = session.combos(start, wanted);
        const placed = combos.map((c) =>
          c.parts
            .filter((p) => p.wanted)
            .map((p) => `${p.target} ${p.name}`)
            .join(),
        );
        expect(new Set(placed).size).toBe(combos.length);
        // The same ones as by picking one, then the other among those that fit
        const targets: Target[] = [...(flags === BOTH ? ['ability' as const] : []), 0, 1, 2];
        const oneByOne: string[] = [];
        for (const target of targets) {
          session.apply(all(session.save()!)[i], edit(target, wanted[0]));
          const mon = all(session.save()!)[i];
          for (const other of session.locksOf(mon)) {
            if (other !== target) session.toggleLock(mon, other);
          }
          for (const second of targets.filter((t) => t !== target)) {
            if (!session.compatible(mon, second)!.ids.has(wanted[1])) continue;
            const pair = [`${target} Levitate`, `${second} Huge Power`];
            // In the order of the parts: the ability, then the innates
            oneByOne.push(
              (targets.indexOf(target) < targets.indexOf(second) ? pair : pair.reverse()).join(),
            );
          }
        }
        expect([...placed].sort()).toEqual(oneByOne.sort());
        for (const combo of [combos[0], combos.at(-1)!]) {
          session.apply(all(session.save()!)[i], { combo });
          const now = all(reread());
          expect(idsOf(now[i])).toEqual(combo.picks);
          expect(now.filter((_, j) => j !== i)).toEqual(others);
          expect(now[i].stats).toEqual(start.stats);
          for (const limit of [31, 63, 127, 191, 223]) {
            expect((now[i].personality & 255) < limit).toBe((start.personality & 255) < limit);
          }
          expect([...session.locksOf(now[i])].sort()).toEqual(
            combo.parts
              .filter((p) => p.wanted)
              .map((p) => p.target)
              .sort(),
          );
        }
        // What it has is told apart
        const current = session.combos(all(session.save()!)[i], wanted).filter((c) => c.current);
        expect(current).toHaveLength(1);
      }
      while (session.changes().length) {
        const { key } = session.changes()[0];
        session.revert(all(session.save()!).find((p) => pokemonKey(p) === key)!);
      }
      expect(working()).toEqual(bytes);
    },
    30_000,
  );

  it('adds a Pokémon that already has a combo', async () => {
    const before = await open(DEMO);
    const wanted = ['Hadron Engine', 'Surge Surfer'].map(idOf);
    const JOLTEON = 135;
    const species = db.species.get(JOLTEON)!;
    const last = Math.max(...db.abilities.keys());
    const ways = speciesWithCombo([[JOLTEON, species]], wanted, last).get(JOLTEON)!;
    expect(ways.length).toBeGreaterThan(1);
    const [combo, other] = ways.map((way) => comboOf(JOLTEON, species, way, last));
    // Only once the innates are random
    expect(() => session.addWithCombo(JOLTEON, 20, combo, wanted)).toThrow('Random innates');
    session.setRun({ innates: true });
    const others = all(session.save()!);
    const { mon } = session.addWithCombo(JOLTEON, 20, combo, wanted);
    expect(session.lastAdded()).toBe(pokemonKey(mon));
    expect(() => session.addWithCombo(JOLTEON, 20, combo, wanted)).toThrow('already');
    session.addWithCombo(JOLTEON, 20, other, wanted);

    const now = all(reread());
    expect(now).toHaveLength(all(before).length + 2);
    for (const { personality, picks } of [combo, other]) {
      const added = now.find((p) => p.personality >>> 0 === personality)!;
      expect(added.speciesId).toBe(JOLTEON);
      expect(added.experience).toBe(experienceForLevel('slow', 20));
      expect(idsOf(added)).toEqual(picks);
    }
    const key = (p: ParsedPokemon) => pokemonKey(p);
    expect(now.filter((p) => others.some((o) => key(o) === key(p)))).toEqual(others);
    expect(session.changes().filter((c) => c.added)).toHaveLength(2);
  }, 30_000);

  it('finds a combo of three only where the game has it', async () => {
    const before = await open(DEMO, BOTH);
    const mon = all(before).find((p) => session.choosableInnates(formOf(p)).length === 3)!;
    const own = [...idsOf(mon).values()];
    const combos = session.combos(mon, own.slice(0, 3));
    expect(combos[0].current).toBe(true);
    for (const combo of combos) {
      const has = [...combo.picks.values()];
      expect(own.slice(0, 3).every((id) => has.includes(id))).toBe(true);
    }
    // The four it has: no other Pokémon of the list is needed
    expect(session.combos(mon, own)[0].parts.every((p) => p.wanted)).toBe(true);
  });

  it('gives one that is not listed, and lets go of as few as possible', async () => {
    const before = await open(DEMO, BOTH);
    let tried = 0;
    for (let i = 0; i < all(before).length; i++) {
      const targets = () => session.choosableInnates(formOf(all(session.save()!)[i]));
      if (targets().length < 3) continue;
      const apply = (target: Target, name: string) =>
        session.apply(all(session.save()!)[i], edit(target, idOf(name)));
      apply('ability', 'Levitate');
      const { ids } = session.compatible(all(session.save()!)[i], 0)!;
      if (!ids.has(idOf('Huge Power'))) continue;
      apply(0, 'Huge Power');
      const fit = session.compatible(all(session.save()!)[i], 1)!;
      expect(fit.kept).toEqual(expect.arrayContaining(['Levitate', 'Huge Power']));
      if (fit.ids.has(idOf('Drought'))) continue;
      apply(1, 'Drought');
      tried++;
      const now = all(reread())[i];
      const has = idsOf(now);
      expect(has.get(1)).toBe(idOf('Drought'));
      const kept = [has.get('ability') === idOf('Levitate'), has.get(0) === idOf('Huge Power')];
      expect(kept.filter(Boolean)).toHaveLength(1);
      const change = session.changes().at(-1)!;
      expect(change.innates?.[1]).toBe('Drought');
      expect(change.ability).toBe(kept[0] ? 'Levitate' : undefined);
      expect(change.innates?.[0]).toBe(kept[1] ? 'Huge Power' : undefined);
      expect(session.locksOf(now).size).toBe(2);
    }
    expect(tried).toBeGreaterThan(0);
  });

  it('gives an innate even when the ability it had cannot stay', async () => {
    const before = await open(DEMO, BOTH);
    for (const [i, mon] of all(before).entries()) {
      session.apply(mon, { innate: first(mon, 'Huge Power') });
      const form = db.megas.get(mon.speciesId)?.get(mon.heldItem) ?? mon.speciesId;
      expect(innatesOf({ ...all(reread())[i], speciesId: form })).toContain('Huge Power');
    }
  });

  it('refuses in a run without random innates, or an innate the game never gives', async () => {
    const { team } = await open(DEMO);
    expect(() => session.apply(team[0], { innate: { slot: 0, id: idOf('Huge Power') } })).toThrow(
      'cannot',
    );
    const random = await open(DEMO, RANDOM_INNATES);
    expect(() =>
      session.apply(random.team[0], { innate: first(random.team[0], 'Wonder Guard') }),
    ).toThrow('cannot');
    expect(working()).toEqual(bytes);
  });
});
