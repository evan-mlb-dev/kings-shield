import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import type { ParsedPokemon } from '../../services/save-file-parser';
import { SaveFileParser } from '../../services/save-file-parser';
import { buildChoices } from '../../shared/builds';
import { GameStateService, pokemonKey } from '../../states/game-state';
import { MoveRemindersState } from '../../states/move-reminders';
import { SaveBytesState } from '../../states/save-bytes';
import { SaveEditorSession } from '../../states/save-editor-session';
import { SaveEditorPage } from './save-editor';

const SAVE_PATH = resolve(process.cwd(), 'test-data/elite-redux.sav');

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

  it('forgets the reminders when the changes are undone', async () => {
    await select(2290, 40);
    page.applyBuild(0);
    await fixture.whenStable();
    page.resetForm();
    await fixture.whenStable();
    expect(page.reminderSlots().filter(Boolean)).toEqual([]);
    expect(localStorage.getItem('king_shield_move_reminders')).toBeNull();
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
