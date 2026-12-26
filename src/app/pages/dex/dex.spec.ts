import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import type { GameId, ParsedPokemon, ParsedSave } from '../../services/save-file-parser';
import { dexEntries, matchups } from '../../shared/dex';
import { wildDraw } from '../../shared/random-species';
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

    describe('captures', () => {
      const mon = (species: number, metLocation: number) =>
        ({
          speciesId: species,
          metLocation,
          personality: species,
          trainerId: 1,
          secretId: 2,
        }) as unknown as ParsedPokemon;
      const nuzlocke = () => page().querySelector<HTMLInputElement>('.nuzlocke input')!;
      const areas = () =>
        [...page().querySelectorAll('.places .place-row:not(.all-areas *)')].map((row) => ({
          name: row.querySelector('.row-name')!.textContent!.trim(),
          done: !!row.querySelector('.tick.on'),
        }));
      afterEach(() => localStorage.clear());

      it('marks what was caught, and what it evolved from', async () => {
        await open('radical-red', { pc: [mon(id('Ivysaur'), 101)] });
        const as = (name: string) => fixture.componentInstance['caughtAs'](id(name));
        expect(as('Ivysaur')).toBe('Caught');
        expect(as('Bulbasaur')).toBe('Caught, evolved since');
        expect(as('Venusaur')).toBeNull();
        expect(text('.captures-toggle .count')).toBe('1');
      });

      it('lists the captures by area, and ticks those a Nuzlocke is done with', async () => {
        const place = db.encounters.find((p) => p.map === 'Route 1')!;
        const wild = Object.values(place.tables)[0]![0][2];
        const gift = db.encounters.find((p) => p.map === 'Route 22')!.area!;
        await open('radical-red', { pc: [mon(id('Mewtwo'), gift), mon(wild, place.area!)] });
        page().querySelector<HTMLButtonElement>('.captures-toggle')!.click();
        await fixture.whenStable();
        expect(page().querySelector('.places .tick')).toBeNull();
        nuzlocke().click();
        await fixture.whenStable();
        expect(areas()).toEqual([
          { name: 'Route 1', done: true },
          { name: 'Route 22', done: false },
        ]);
        // The areas done fold away, the gift stays; a search still finds them
        const done = () => page().querySelector<HTMLDetailsElement>('.done-areas')!;
        expect(done().querySelectorAll('.place-row').length).toBe(1);
        expect(done().open).toBe(true);
        done().querySelector('summary')!.click();
        await fixture.whenStable();
        expect(done().open).toBe(false);
        expect(localStorage.getItem('king_shield_dex_done_areas')).toBe('0');
        fixture.componentInstance['placeSearch'].set('route 1');
        await fixture.whenStable();
        expect(done().open).toBe(true);
        nuzlocke().click();
        await fixture.whenStable();
        expect(done()).toBeNull();
      });

      it('asks for the ROM when an outside program changed the wild Pokémon', async () => {
        const area = (await db.useGame('renegade-platinum'), db.encounters[0].area!);
        const usual = Object.values(db.encounters[0].tables)[0]!.map((slot) => slot[2]);
        await open('renegade-platinum', { pc: usual.slice(0, 3).map((wild) => mon(wild, area)) });
        expect(page().querySelector('.run-note')).toBeNull();
        await open('renegade-platinum', { pc: [150, 249, 250].map((odd) => mon(odd, area)) });
        expect(text('.run-note')).toContain('are not the usual ones');
        expect(page().querySelector('.run-note input[type=file]')).not.toBeNull();
      });

      it('takes the wild Pokémon of the demo save for the usual ones', async () => {
        const bytes = new Uint8Array(readFileSync('public/DEMO SAVE R&B.sav'));
        await open('run-and-bun', new SaveFileParser().parseSaveFile(bytes.buffer)!);
        expect(page().querySelector('.run-note')).toBeNull();
      });

      it('starts with the Nuzlocke mode of the game', async () => {
        await open('elite-redux', { nuzlocke: true });
        expect(nuzlocke().checked).toBe(true);
      });

      it('shows the wild Pokémon of a randomized run', async () => {
        const wild = { game: 'radical-red', otId: 99, table: 'all', scaled: false } as const;
        const random = { species: true, learnsets: false, abilities: false, restricted: false };
        await open('radical-red', { randomizer: { ...random, wild } });
        fixture.componentRef.setInput('place', 'Route 1');
        await fixture.whenStable();
        expect(text('.run-note')).toContain('the locations show those of your run');
        const usual = db.encounters.find((p) => p.map === 'Route 1')!;
        const slots = Object.values(usual.tables)[0]!;
        const drawn = new Set(slots.map((slot) => db.species.get(wildDraw(wild)(slot[2]))!.name));
        const shown = [...page().querySelectorAll('.encounter-list')][0];
        expect(
          new Set([...shown.querySelectorAll('.row-name')].map((name) => name.textContent!.trim())),
        ).toEqual(drawn);
      });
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
