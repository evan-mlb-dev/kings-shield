import { TestBed } from '@angular/core/testing';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { Pokemon } from '../services/pokemon.models';
import { type ParsedPokemon, type ParsedSave, SaveFileParser } from '../services/save-file-parser';
import { givableAbilities, solve } from '../shared/elite-redux-personality';
import { SaveFileWriter } from '../services/save-file-writer';
import { withEdition } from '../shared/elite-redux-edition';
import { randomizeEliteReduxAbility } from '../shared/elite-redux-randomizer';
import { GameStateService, pokemonKey } from './game-state';
import { SaveBytesState } from './save-bytes';
import { SaveEditorSession } from './save-editor-session';
import { UnrestrictedState } from './unrestricted';

const DEMO = 'public/DEMO-REDUX.sav';
const PRIVATE = 'test-data';
const SAVES = [
  DEMO,
  ...(existsSync(PRIVATE) ? readdirSync(PRIVATE) : [])
    .filter((name) => /redux.*\.sav$/i.test(name) && name !== 'DEMO-REDUX.sav')
    .map((name) => `${PRIVATE}/${name}`),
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
    return withEdition(save, db.edition()!);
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

  const CHECKED = `${PRIVATE}/TRY-any-ability.sav`;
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
  const ALL_RANDOM = `${PRIVATE}/elite-redux-all-random.sav`;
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
        session.apply(old, { innate: idOf('Huge Power') });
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
      expect(session.changes().every((c) => c.innate === 'Huge Power')).toBe(true);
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
    session.apply(session.save()!.team[0], { innate: idOf('Levitate') });
    expect(innatesOf({ ...reread().team[0], speciesId: mega })[0]).toBe('Levitate');
  });

  const BOTH = RANDOM_INNATES | (1 << 5);
  it.each(['ability first', 'innate first', 'at once'])('gives both: %s', async (order) => {
    const before = await open(DEMO, BOTH);
    const ids = { abilityId: idOf('Levitate'), innate: idOf('Huge Power') };
    const edits =
      order === 'at once' ? [ids] : [{ abilityId: ids.abilityId }, { innate: ids.innate }].slice();
    if (order === 'innate first') edits.reverse();
    let done = 0;
    for (let i = 0; i < all(before).length; i++) {
      const others = all(session.save()!).filter((_, j) => j !== i);
      const old = all(session.save()!)[i];
      let refused = false;
      for (const edit of edits) {
        const kept = working().slice();
        const mon = all(session.save()!)[i];
        const list = 'innate' in edit ? ('innate' as const) : ('ability' as const);
        const listed = session.compatible(mon, list)!.ids;
        const last = edits.length === 2 && edit === edits[1];
        if (order !== 'at once') {
          session.apply(mon, edit);
          if (last) refused = !listed.has(list === 'innate' ? ids.innate : ids.abilityId);
          continue;
        }
        try {
          session.apply(mon, edit);
        } catch (error) {
          expect((error as Error).message).toContain('cannot give both Levitate and Huge Power');
          expect(working()).toEqual(kept);
          refused = true;
        }
      }
      const now = all(reread());
      expect(now.filter((_, j) => j !== i)).toEqual(others);
      expect(now[i].stats).toEqual(old.stats);
      expect(now[i].moves).toEqual(old.moves);
      const form = db.megas.get(old.speciesId)?.get(old.heldItem) ?? old.speciesId;
      if (refused) {
        // The last one picked is there, not the first
        if (order === 'at once') continue;
        const [change, both] = [session.changes().at(-1)!, ['Levitate', 'Huge Power']];
        expect(order === 'ability first' ? change.ability : change.innate).toBeUndefined();
        const names = [abilityOf(now[i]), innatesOf({ ...now[i], speciesId: form })[0]];
        const at = order === 'ability first' ? 1 : 0;
        expect(names[at]).toBe(both[at]);
        continue;
      }
      done++;
      expect(abilityOf(now[i])).toBe('Levitate');
      expect(innatesOf({ ...now[i], speciesId: form })).toContain('Huge Power');
      expect(session.changes().at(-1)).toMatchObject({ ability: 'Levitate', innate: 'Huge Power' });
    }
    expect(done / all(before).length).toBeGreaterThan(0.7);
    while (session.changes().length) {
      const { key } = session.changes()[0];
      session.revert(all(session.save()!).find((p) => pokemonKey(p) === key)!);
    }
    expect(working()).toEqual(bytes);
  });

  it('gives an innate even when the ability it had cannot stay', async () => {
    const before = await open(DEMO, BOTH);
    for (const [i, mon] of all(before).entries()) {
      session.apply(mon, { innate: idOf('Huge Power') });
      const form = db.megas.get(mon.speciesId)?.get(mon.heldItem) ?? mon.speciesId;
      expect(innatesOf({ ...all(reread())[i], speciesId: form })).toContain('Huge Power');
    }
  });

  it('refuses in a run without random innates, or an innate the game never gives', async () => {
    const { team } = await open(DEMO);
    expect(() => session.apply(team[0], { innate: idOf('Huge Power') })).toThrow('cannot');
    const random = await open(DEMO, RANDOM_INNATES);
    expect(() => session.apply(random.team[0], { innate: idOf('Wonder Guard') })).toThrow('cannot');
    expect(working()).toEqual(bytes);
  });
});
