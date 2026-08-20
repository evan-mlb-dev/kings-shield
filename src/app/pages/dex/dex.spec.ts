import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import type { GameId, ParsedSave } from '../../services/save-file-parser';
import { dexEntries, matchups } from '../../shared/dex';
import { evolutionLine } from '../../shared/evolutions';
import { learnersOf, learnsetOf } from '../../shared/learnset';
import { GameStateService } from '../../states/game-state';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Pokemon } from '../../services/pokemon.models';
import { SaveFileParser } from '../../services/save-file-parser';
import { randomizeEliteReduxAbility } from '../../shared/elite-redux-randomizer';
import { becomes } from '../../shared/evolutions';
import { SaveEditorSession } from '../../states/save-editor-session';
import { DexPage } from './dex';

const GAMES = ['radical-red', 'unbound', 'elite-redux', 'renegade-platinum'] as const;

describe('Dex', () => {
  let db: PokemonDb;
  beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollTo ??= () => undefined; // Not in jsdom
    db = TestBed.inject(PokemonDb);
  });
  afterEach(() => db.useGame('radical-red'));

  const id = (name: string) => [...db.species].find(([, s]) => s.name === name)![0];
  const moveId = (name: string) => [...db.moves].find(([, m]) => m.name === name)![0];

  it('lists every real species once, in Pokédex order', async () => {
    for (const game of GAMES) {
      await db.useGame(game);
      const entries = dexEntries(db);
      expect(entries[0].name).toBe('Bulbasaur');
      expect(entries.every((e) => e.dex > 0 && e.total > 0)).toBe(true);
      expect(entries.some((e) => /Egg|MISSINGNO/.test(e.name))).toBe(false);
      const listed = entries.flatMap((e) => [e.id, ...e.lookalikes]);
      expect(new Set(listed).size).toBe(listed.length);
      expect(entries.length).toBeGreaterThan(490);
    }
    await db.useGame('radical-red');
    const entries = dexEntries(db);
    expect(entries.filter((e) => e.name === 'Unown')).toHaveLength(1);
    expect(entries.filter((e) => e.name === 'Charizard')).toHaveLength(3);
  });

  it('gives the whole evolution line from any of its members', () => {
    for (const name of ['Bulbasaur', 'Ivysaur', 'Venusaur']) {
      const line = evolutionLine(id(name), db);
      expect(line.map((stage) => stage.map((m) => m.name))).toEqual([
        ['Bulbasaur'],
        ['Ivysaur'],
        ['Venusaur'],
      ]);
      expect(line[1][0].how).toBe('Level 16');
    }
    expect(evolutionLine(id('Vaporeon'), db)[1].length).toBeGreaterThanOrEqual(8);
  });

  it('finds no endless evolution line in any game', async () => {
    for (const game of GAMES) {
      await db.useGame(game);
      for (const { id } of dexEntries(db)) {
        const members = evolutionLine(id, db).flat();
        expect(members.length).toBeGreaterThan(0);
        expect(members.some((m) => m.name === db.species.get(id)!.name)).toBe(true);
      }
    }
  });

  it('counts types and abilities in what hurts a Pokémon', async () => {
    const types = ['Grass', 'Poison'].map((t) => db.types.get(t)!);
    const of = (groups: ReturnType<typeof matchups>, type: string) =>
      groups.find((g) => g.types.includes(type))?.label;
    const usual = matchups(types, [], db.types);
    expect(of(usual, 'Fire')).toBe('×2');
    expect(of(usual, 'Grass')).toBe('×¼');
    expect(of(usual, 'Normal')).toBeUndefined();
    const changed = matchups(types, [{ takes: { Fire: 0 } }, { adds: 'Steel' }], db.types);
    expect(of(changed, 'Fire')).toBe('×0');
    expect(of(changed, 'Normal')).toBe('×½');
  });

  it('gives the moves by source, and who learns one', async () => {
    const learnset = learnsetOf(id('Pikachu'), db);
    expect(learnset.levelUp.length).toBeGreaterThan(5);
    expect(learnset.tms[0].label).toMatch(/^TM\d\d$/);
    expect(learnset.tutors.length).toBeGreaterThan(0);
    const learners = learnersOf(new Set([moveId('Spore')]), db);
    expect(learners.has(id('Shroomish'))).toBe(true);
    expect(learners.has(id('Pikachu'))).toBe(false);
  });

  describe('page', () => {
    let fixture: ComponentFixture<DexPage>;
    const page = () => fixture.nativeElement as HTMLElement;
    const text = (selector: string) =>
      page().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();

    async function open(game: GameId, save: Partial<ParsedSave> = {}) {
      await db.useGame(game);
      TestBed.inject(GameStateService).pkmnData.set({
        game,
        team: [],
        pc: [],
        boxNames: [],
        trainerName: 'A',
        trainerId: 1234,
        secretId: 4321,
        ...save,
      } as unknown as ParsedSave);
      fixture = TestBed.createComponent(DexPage);
      await fixture.whenStable();
    }
    async function type(label: string, value: string) {
      const input = page().querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    }

    it('shows the game of the save, and follows it', async () => {
      await open('radical-red');
      expect(text('.subtitle')).toContain('Radical Red');
      expect(text('h2')).toBe('Bulbasaur');
      expect(text('.facts span')).toBe('#1');
      expect(page().querySelector('.run-note')).toBeNull();
      await db.useGame('elite-redux');
      await fixture.whenStable();
      expect(text('.subtitle')).toContain('Elite Redux');
      expect(page().textContent).toContain('Innates');
    });

    it('shows the builds of the Megas and item forms with those of the base Pokémon', async () => {
      await open('elite-redux');
      const names = () =>
        [...page().querySelectorAll('.build-name')].map((b) => b.textContent!.trim());
      await type('Search a Pokémon by name or number', 'Palkia');
      page().querySelector<HTMLElement>('.list .row')!.click();
      await fixture.whenStable();
      expect(text('h2')).toBe('Palkia');
      expect(names()).toEqual(['Sweeper', 'Origin: Rain Sweeper']);
      page().querySelectorAll<HTMLElement>('.build-name')[1].click();
      await fixture.whenStable();
      expect(text('.build-parts')).toContain('Lustrous Orb');
    });

    it('filters by name, number, ability, move and type', async () => {
      await open('renegade-platinum');
      const count = () => Number(text('.list-head .count')!.split(' ')[0]);
      const all = count();
      await type('Search a Pokémon by name or number', '25');
      expect(count()).toBe(1);
      await type('Search a Pokémon by name or number', 'chu');
      expect(count()).toBe(4); // Smoochum too
      await type('Search a Pokémon by name or number', '');
      await type('Filter by ability', 'Levitate');
      const levitate = count();
      expect(levitate).toBeLessThan(all);
      page().querySelector<HTMLButtonElement>('.type-chip[title="Ghost"]')!.click();
      await fixture.whenStable();
      expect(count()).toBeLessThan(levitate);
      await type('Filter by move', 'no such move');
      expect(count()).toBe(0);
      page().querySelector<HTMLButtonElement>('.link-button')!.click();
      await fixture.whenStable();
      expect(count()).toBe(all);
    });

    it('finds the Pokémon that can have a combo, with or without random innates', async () => {
      await open('radical-red');
      expect(page().querySelector('app-combo-filter')).toBeNull();
      await open('elite-redux');
      const count = () => Number(text('.list-head .count')!.split(' ')[0]);
      const click = async (selector: string) => {
        page().querySelector<HTMLButtonElement>(selector)!.click();
        await fixture.whenStable();
      };
      const all = count();
      await click('app-combo-filter .open');
      const add = async (name: string) => {
        await type('Add one: any name', name);
        const field = page().querySelector('app-combo-filter input')!;
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await fixture.whenStable();
      };
      // Those of Bulbasaur: an ability and an innate
      const bulbasaur = db.species.get(1)!;
      for (const id of [bulbasaur.abilityIds[1], bulbasaur.innateIds![0]]) {
        await add(db.abilities.get(id)!.name);
      }
      const restricted = count();
      expect(restricted).toBeGreaterThan(0);
      expect(restricted).toBeLessThan(all);
      expect(text('.row.selected .row-name')).toBe('Bulbasaur');
      expect(page().querySelector('.combo-ways')).toBeNull();

      await click('.modes button:last-child');
      expect(count()).toBeGreaterThan(restricted);
      expect(page().querySelectorAll('.combo-ways li').length).toBeGreaterThan(1);
      // All four are told, the two wanted apart ; without a save, none can be added
      expect(page().querySelectorAll('.combo-ways li:first-child .part')).toHaveLength(4);
      expect(page().querySelectorAll('.combo-ways li:first-child .wanted')).toHaveLength(2);
      expect(page().querySelector<HTMLButtonElement>('.add')!.disabled).toBe(true);
      await click('.link-button'); // Clear
      expect(count()).toBe(all);
      expect(page().querySelector('.combo-ways')).toBeNull();
    }, 30_000); // Every seed is looked at

    it('searches the moves of the sheet, until another Pokémon is opened', async () => {
      await open('radical-red');
      const moves = () => page().querySelectorAll('.moves app-move-row').length;
      const all = moves();
      await type('Search a move', 'powder');
      expect(moves()).toBeGreaterThan(0);
      expect(moves()).toBeLessThan(all);
      await type('Search a move', 'no such move');
      expect(moves()).toBe(0);
      page().querySelector<HTMLButtonElement>('.line .member:not(.current)')!.click();
      await fixture.whenStable();
      expect(moves()).toBeGreaterThan(0);
    });

    it('counts an ability in the match-ups only once it is picked', async () => {
      await open('elite-redux');
      const ability = () => page().querySelector<HTMLButtonElement>('button.ability-name')!;
      expect(page().querySelector('.abilities .picked')).toBeNull();
      ability().click();
      await fixture.whenStable();
      expect(page().querySelectorAll('.abilities .picked')).toHaveLength(1);
      ability().click();
      await fixture.whenStable();
      expect(page().querySelector('.abilities .picked')).toBeNull();
    });

    it('opens the evolutions', async () => {
      await open('radical-red');
      const last = [...page().querySelectorAll<HTMLButtonElement>('.line .member')].at(-1)!;
      last.click();
      await fixture.whenStable();
      expect(text('h2')).toBe('Venusaur');
      expect(text('.facts span')).toBe('#3');
    });

    it('tells when the run is randomized', async () => {
      const random = { species: true, learnsets: true, abilities: false, restricted: false };
      await open('radical-red', { randomizer: random });
      expect(text('.run-note')).toContain('random learnsets: they are the ones shown here');
      await open('elite-redux', { randomizer: { ...random, abilities: true, types: true } });
      expect(text('.run-note.unknown')).toContain('random abilities, types and learnsets');
    });

    it('shows what an Elite Redux run gave to one of yours, on it and its evolutions', async () => {
      await db.useGame('elite-redux');
      const bytes = readFileSync(resolve(process.cwd(), 'public/DEMO-REDUX.sav'));
      const save = TestBed.inject(SaveFileParser).parseSaveFile(new Uint8Array(bytes).buffer)!;
      const mon = save.team[0];
      const draw = { personality: mon.personality };
      Object.assign(mon, { randomTypes: draw, randomAbilities: draw, randomInnates: draw });
      await open('elite-redux', {
        ...save,
        randomizer: {
          species: false,
          learnsets: false,
          abilities: true,
          types: true,
          restricted: false,
        },
      });
      TestBed.inject(SaveEditorSession).save.set(save);
      await fixture.whenStable();
      const sheet = fixture.componentInstance as unknown as Record<string, () => unknown>;
      const names = (list: unknown) => (list as { name: string }[]).map((a) => a.name);
      for (const speciesId of [
        mon.speciesId,
        ...evolutionLine(mon.speciesId, db)
          .flat()
          .map((m) => m.speciesId),
      ]) {
        if (!becomes(mon.speciesId, speciesId, db)) continue;
        fixture.componentInstance['selectedId'].set(speciesId);
        await fixture.whenStable();
        expect(text('.yours .build-name[aria-pressed=true]')).toContain(
          mon.nickname || db.species.get(mon.speciesId)!.name,
        );
        const shown = Pokemon.typesOf(mon, speciesId, db).map((t) => t.name);
        expect(sheet['typeNames']()).toEqual(shown);
        expect(names(sheet['innates']())).toEqual(
          db.species
            .get(speciesId)!
            .innateIds!.map(
              (id) => db.abilities.get(randomizeEliteReduxAbility(id, speciesId, draw))!.name,
            ),
        );
        page().querySelector<HTMLElement>('.yours .build-name')!.click();
        await fixture.whenStable();
        expect(sheet['typeNames']()).toEqual(db.species.get(speciesId)!.types.map((t) => t.name));
        expect(text('.yours .hint')).toContain('Pick one of yours');
        page().querySelectorAll<HTMLElement>('.yours .build-name')[1].click();
        await fixture.whenStable();
      }
      // Not one of its line
      fixture.componentInstance['selectedId'].set(db.species.get(1) ? 1 : 2);
      await fixture.whenStable();
      expect(text('.yours .hint')).toContain('None of yours');
    });
  });
});
