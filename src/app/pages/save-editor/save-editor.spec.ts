import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import type { GameId, ParsedPokemon } from '../../services/save-file-parser';
import { SaveFileParser } from '../../services/save-file-parser';
import { buildChoices } from '../../shared/builds';
import { GameStateService, pokemonKey } from '../../states/game-state';
import { BuildsState } from '../../states/builds';
import { MoveRemindersState } from '../../states/move-reminders';
import { SaveBytesState } from '../../states/save-bytes';
import { SaveEditorSession } from '../../states/save-editor-session';
import { SaveEditorPage } from './save-editor';

const PLATINUM = 'test-data/renegade-platinum/random.sav';
const RADICAL_RED = 'test-data/radical-red/team-level-34.sav';
const SAVE_PATH = resolve(process.cwd(), 'test-data/elite-redux/team-level-16.sav');

describe.skipIf(!existsSync(SAVE_PATH))('Save Editor, recommended builds (real save)', () => {
  let db: PokemonDb;
  let session: SaveEditorSession;
  let fixture: ComponentFixture<SaveEditorPage>;
  /** Protected members of the page, as its template uses them */
  let page: any;

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    db = TestBed.inject(PokemonDb);
    await db.useGame('elite-redux');
    const bytes = new Uint8Array(readFileSync(SAVE_PATH));
    const gameState = TestBed.inject(GameStateService);
    gameState.setSaveName('elite-redux.sav');
    gameState.setPkmnData(TestBed.inject(SaveFileParser).parseSaveFile(bytes.slice().buffer)!);
    TestBed.inject(SaveBytesState).set(bytes);
    session = TestBed.inject(SaveEditorSession);
    fixture = TestBed.createComponent(SaveEditorPage);
    page = fixture.componentInstance;
    await fixture.whenStable();
  });
  afterEach(() => db.useGame('radical-red'));

  const all = () => [...session.save()!.team, ...session.save()!.pc];
  const selected = (): ParsedPokemon => page.selected().parsed;

  async function select(species: number, level: number): Promise<void> {
    const mon = all().find((p) => !p.isEgg && session.growthRate(p))!;
    session.apply(mon, { species, level, moves: [mon.moves[0]] });
    page.selectedKey.set(session.changes().at(-1)!.key);
    await fixture.whenStable();
  }

  it('shows the abilities and innates of the Mega its stone gives', async () => {
    await select(6, 50);
    const names = () => ({
      abilities: page.abilityChoices().map((c: { name: string }) => c.name),
      innates: page.innates().map((i: { ability: { name: string } }) => i.ability.name),
    });
    const of = (id: number) => {
      const { abilityIds, innateIds } = db.species.get(id)!;
      const name = (ability: number) => db.abilities.get(ability)!.name;
      return {
        abilities: [
          ...new Set(
            [1, 2, 0]
              .map((i) => abilityIds[i])
              .filter(Boolean)
              .map(name),
          ),
        ],
        innates: innateIds!.filter(Boolean).map(name),
      };
    };
    const charizard = names();
    expect(charizard).toEqual(of(6));
    for (const [stone, mega] of db.megas.get(6)!) {
      page.heldItem.set(stone);
      await fixture.whenStable();
      expect(names()).toEqual(of(mega));
      expect(names()).not.toEqual(charizard);
      expect(fixture.nativeElement.querySelector('app-ability-panel .mega').textContent).toMatch(
        /^Mega [XYZ]$/,
      );
    }
    page.heldItem.set(0);
    await fixture.whenStable();
    expect(names()).toEqual(charizard);
    expect(fixture.nativeElement.querySelector('app-ability-panel .mega')).toBeNull();
  });

  it('writes what is available, and only shows the rest', async () => {
    await select(2290, 40); // Klefki Redux: Gear Up comes at level 56
    const [{ build }] = buildChoices(2290, db);
    const allowed: ReadonlySet<number> = page.allowedMoves();
    const waiting = build.moves.filter((m) => !allowed.has(m.id)).map((m) => m.id);
    expect(waiting.length).toBeGreaterThan(0);
    const before = [...selected().moves];
    const key = pokemonKey(selected());

    page.applyBuild(0);
    await fixture.whenStable();

    const ready = build.moves.filter((m) => allowed.has(m.id)).map((m) => m.id);
    const saved = (moves: number[]) => moves.filter((id) => id > 0);
    expect(saved(selected().moves)).toEqual(ready.length ? ready : before);
    expect(page.selected().mon.nature.name).toBe(build.nature.name);
    expect(page.selected().mon.ability.name).toBe(build.ability.name);
    expect(page.reminderSlots().filter(Boolean)).toHaveLength(waiting.length);
    expect(fixture.nativeElement.querySelectorAll('app-move-reminder')).toHaveLength(
      waiting.length,
    );
    // The nature is in the key: the reminders follow
    const reminders = TestBed.inject(MoveRemindersState);
    expect(reminders.of(pokemonKey(selected()))).toEqual(waiting);
    if (pokemonKey(selected()) !== key) expect(reminders.of(key)).toEqual([]);

    // The file itself
    session.saveToSite();
    const file = TestBed.inject(SaveBytesState).bytes()!;
    const parsed = TestBed.inject(SaveFileParser).parseSaveFile(file.slice().buffer)!;
    const inFile = [...parsed.team, ...parsed.pc].find(
      (p) => pokemonKey(p) === pokemonKey(selected()),
    )!;
    for (const id of waiting) expect(inFile.moves).not.toContain(id);
  });

  it('lets a reminder be learned once the level is reached, or removed', async () => {
    await select(2290, 40);
    page.applyBuild(0);
    await fixture.whenStable();
    const byLevel = page.reminderSlots().find((l: any) => l?.level && l.level <= 100);
    expect(byLevel.available).toBe(false);
    const slot = page.reminderSlots().indexOf(byLevel);
    page.learnReminder(byLevel.move.id, slot);
    expect(page.moveSlots()).not.toContain(byLevel.move.id);

    page.setLevelCap(100);
    page.level.set(100);
    await fixture.whenStable();
    page.learnReminder(byLevel.move.id, slot);
    await fixture.whenStable();
    expect(selected().moves).toContain(byLevel.move.id);

    for (const left of page.reminderSlots().filter(Boolean)) page.dismissReminder(left.move.id);
    expect(page.reminderSlots().filter(Boolean)).toEqual([]);
  });

  it('steps through the Pokémon of the list, as filtered', () => {
    const list = page.visible();
    page.selectedKey.set(list[0].key);
    expect(page.previous()).toBeUndefined();
    page.step(page.next());
    expect(page.selectedKey()).toBe(list[1].key);
    page.step(page.previous());
    expect(page.selectedKey()).toBe(list[0].key);
    // Hidden by the search: the first of those shown is next
    page.search.set(list.at(-1).mon.nickname);
    const found = page.visible();
    expect(found.some((e: any) => e.key === list[0].key)).toBe(false);
    expect(page.next().key).toBe(found[0].key);
  });

  it('forgets the reminders when the changes are undone', async () => {
    await select(2290, 40);
    page.applyBuild(0);
    await fixture.whenStable();
    page.resetForm();
    await fixture.whenStable();
    expect(page.reminderSlots().filter(Boolean)).toEqual([]);
    expect(localStorage.getItem('king_shield_move_reminders')).toBeNull();
  });

  it('offers the builds of the level cap first, then mine, then the recommended ones', async () => {
    await select(2290, 40);
    const own = db.species.get(2290)!;
    const keep = (title: string, level_cap: number, hp: number) =>
      TestBed.inject(BuildsState).keep({
        game: 'elite-redux',
        species: 2290,
        ability: own.abilityIds![1],
        innates: own.innateIds!.filter((id) => id),
        item: 0,
        nature: 3,
        moves: [33],
        evs: [hp, 0, 0, 0, 0, 0],
        unrestricted: false,
        level_cap,
        title,
        note: '',
        author: 'Red',
      });
    keep('For now', page.levelCap(), 0);
    keep('For later', 100, 4);
    const groups = page.buildActions().map((a: any) => [a.group.split(' ')[0], a.label]);
    expect(groups.slice(0, 2)).toEqual([
      ['For', 'For now'],
      ['My', 'For later'],
    ]);
    expect(groups[2][0]).toBe('Recommended');
    // Those of a player picked on the Builds page first, the ones for now before the others
    const state = TestBed.inject(BuildsState);
    const mine = state.mine()[0];
    const theirs = (id: number, level_cap: number) => ({
      ...mine,
      id,
      level_cap,
      author: 'Blue',
      title: `Blue ${id}`,
      nature: 4,
    });
    const builds = [theirs(1, 100), theirs(2, page.levelCap())];
    state['community'].set({ game: 'elite-redux', builds });
    const labels = () => page.buildActions().map((a: any) => a.label);
    expect(labels().slice(0, 2)).not.toContain('Blue 1');
    state.toggleFollowed('Blue');
    expect(labels().slice(0, 3)).toEqual(['Blue 2', 'Blue 1', 'For now']);
    expect(page.buildActions()[0].group).toBe('Players you picked');
    state.toggleFollowed('Blue');
    state['community'].set(null);
    page.runBuild(page.buildActions()[0].id);
    await fixture.whenStable();
    expect(page.selected().mon.nature.id).toBe(3);
  });

  it('offers the Megas of a species, with their stone', () => {
    expect(buildChoices(6, db).map((c) => [c.name, c.build.item.name])).toEqual([
      ['Sweeper', 'Heavy-Duty Boots'],
      ['Mega X: Sweeper', 'Charizardite X'],
      ['Mega Y: Sun Attacker', 'Charizardite Y'],
      ['Mega Z: Sweeper', 'Charizardite Z'],
    ]);
  });
});

describe('Save Editor, unrestricted mode', () => {
  let page: any;
  let db: PokemonDb;
  let session: SaveEditorSession;
  let fixture: ComponentFixture<SaveEditorPage>;

  async function open(path: string, game: GameId): Promise<void> {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    db = TestBed.inject(PokemonDb);
    await db.useGame(game);
    const bytes = new Uint8Array(readFileSync(resolve(process.cwd(), path)));
    const gameState = TestBed.inject(GameStateService);
    gameState.setSaveName('game.sav');
    gameState.setPkmnData(TestBed.inject(SaveFileParser).parseSaveFile(bytes.slice().buffer)!);
    TestBed.inject(SaveBytesState).set(bytes);
    session = TestBed.inject(SaveEditorSession);
    fixture = TestBed.createComponent(SaveEditorPage);
    page = fixture.componentInstance;
    await fixture.whenStable();
    page.selectedKey.set(pokemonKey(session.save()!.team[0]));
    await fixture.whenStable();
  }
  afterEach(async () => {
    localStorage.clear();
    await db.useGame('radical-red');
  });

  it('offers every move, writes it and keeps it once off', async () => {
    await open('public/DEMO-REDUX.sav', 'elite-redux');
    const before = page.learnables().length;
    const illegal = [...db.moves.values()].find(
      (m) => m.id > 1 && m.name !== 'Struggle' && !page.learnables().some((l: any) => l.move === m),
    )!;
    expect(page.allowedMoves().has(illegal.id)).toBe(false);
    page.toggleUnrestricted();
    await fixture.whenStable();
    expect(page.learnables().length).toBeGreaterThan(1000);
    expect(page.learnables().length).toBeGreaterThan(before);
    expect(page.learnables().every((l: any) => l.available)).toBe(true);
    const names = page.learnables().map((l: any) => l.move.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).not.toContain('Struggle');

    page.moveSlots.set([illegal.id, 0, 0, 0]);
    await fixture.whenStable();
    page.toggleUnrestricted();
    await fixture.whenStable();
    expect(page.learnables()).toHaveLength(before);
    expect(page.allowedMoves().has(illegal.id)).toBe(true);
    expect(session.save()!.team[0].moves.filter((id) => id > 0)).toEqual([illegal.id]);
  });

  it('shows the long list in parts', async () => {
    await open('public/DEMO-REDUX.sav', 'elite-redux');
    page.tab.set('moves');
    page.toggleUnrestricted();
    await fixture.whenStable();
    const rows = () => fixture.nativeElement.querySelectorAll('.learnables app-move-row').length;
    expect(rows()).toBe(350);
    fixture.nativeElement.querySelector('.show-more').click();
    await fixture.whenStable();
    expect(rows()).toBe(700);
  });

  it.skipIf(!existsSync(resolve(process.cwd(), PLATINUM)))(
    'gives any ability where the save holds it',
    async () => {
      await open(PLATINUM, 'renegade-platinum');
      const wonderGuard = [...db.abilities.values()].find((a) => a.name === 'Wonder Guard')!;
      const own = page.pickedAbility();
      page.chooseAbility(wonderGuard.id);
      expect(page.pickedAbility()).toBe(own);
      page.toggleUnrestricted();
      await fixture.whenStable();
      expect(page.abilityOptions()).toHaveLength(db.abilities.size);
      page.chooseAbility(wonderGuard.id);
      await fixture.whenStable();
      expect(page.selected().mon.ability.name).toBe('Wonder Guard');
      expect(session.changes()[0].ability).toBe('Wonder Guard');
      page.toggleUnrestricted();
      await fixture.whenStable();
      expect(page.pickedAbility()).toBe(wonderGuard.id);
    },
  );

  it.skipIf(!existsSync(resolve(process.cwd(), RADICAL_RED)))(
    'leaves out Z-Moves and Max Moves, and frees the abilities of the species',
    async () => {
      await open(RADICAL_RED, 'radical-red');
      page.toggleUnrestricted();
      await fixture.whenStable();
      const names = page.learnables().map((l: any) => l.move.name);
      expect(names).toContain('Malignant Chain');
      expect(names.filter((n: string) => /^(Z-Move|Placeholder|Strike$|Guard$)/.test(n))).toEqual(
        [],
      );
      expect(page.abilityOptions().every((o: any) => o.allowed)).toBe(true);
    },
  );
});
