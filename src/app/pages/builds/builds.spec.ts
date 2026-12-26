import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PokemonDb } from '../../models/pokemon/pokemon-db';
import { BUILDS_DATABASE } from '../../services/builds-api';
import { type ParsedSave, SaveFileParser } from '../../services/save-file-parser';
import { recommendedBuilds } from '../../shared/recommended-builds';
import {
  abilitiesOf,
  buildOf,
  type NewBuild,
  showBuild,
  textProblem,
} from '../../shared/shared-builds';
import { AccountState } from '../../states/account';
import { BuildLoader } from '../../states/build-loader';
import { BuildPoster } from '../../states/build-poster';
import { BuildsState } from '../../states/builds';
import {
  capStep,
  ELITE_REDUX_CAP_OPTIONS,
  ELITE_REDUX_CAPS,
  levelCapsOf,
} from '../../shared/level-caps';
import { SaveBytesState } from '../../states/save-bytes';
import { SaveEditorSession } from '../../states/save-editor-session';
import { UnrestrictedState } from '../../states/unrestricted';
import { GameStateService, pokemonKey } from '../../states/game-state';
import { LevelCapState } from '../../states/level-cap';
import { BuildsPage } from './builds';

const URLS = { auth: 'https://auth.test/auth', data: 'https://data.test/rest/v1' };

describe('Builds', () => {
  let db: PokemonDb;
  let fixture: ComponentFixture<BuildsPage>;
  let calls: { url: string; init?: RequestInit }[];
  let answer: (url: string, init?: RequestInit) => Response;
  const page = () => fixture.nativeElement as HTMLElement;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  async function setUp(urls = URLS) {
    localStorage.clear();
    Element.prototype.scrollTo ??= () => undefined; // Not in jsdom
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: BUILDS_DATABASE, useValue: urls }],
    });
    db = TestBed.inject(PokemonDb);
    const bytes = readFileSync(resolve(process.cwd(), 'public/DEMO-REDUX.sav'));
    const save = TestBed.inject(SaveFileParser).parseSaveFile(new Uint8Array(bytes).buffer)!;
    await db.useGame('elite-redux', save.edition);
    TestBed.inject(SaveBytesState).set(new Uint8Array(bytes));
    TestBed.inject(GameStateService).setPkmnData(save);
    calls = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith('/token/anonymous')) {
        return json({ token: 'visitor', expires_at: Math.floor(Date.now() / 1000) + 900 });
      }
      return answer(String(url), init);
    });
    return save;
  }
  async function open() {
    fixture = TestBed.createComponent(BuildsPage);
    await settle();
  }
  async function settle() {
    await fixture.whenStable();
    await new Promise((done) => setTimeout(done));
    await fixture.whenStable();
  }
  const button = (text: string) =>
    [...page().querySelectorAll('button')].find((b) => b.textContent!.includes(text))!;
  async function type(selector: string, value: string) {
    const field = page().querySelector<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }
  /** Of the builds listed, but for the recommended ones */
  const titles = () =>
    fixture.componentInstance['mons']()
      .flatMap((mon) => mon.builds)
      .filter((b) => !b.recommended)
      .map((b) => b.build.title);
  const anyBuild = (save: ParsedSave) =>
    [...save.team, ...save.pc].map((p) => buildOf(p, 'elite-redux', db)).find((b) => !!b)!;
  /** The session opens the save in an effect */
  async function settleState() {
    TestBed.tick();
    await new Promise((done) => setTimeout(done));
    expect(TestBed.inject(SaveEditorSession).save()).not.toBeNull();
  }
  afterEach(async () => {
    vi.unstubAllGlobals();
    await db.useGame('radical-red');
    localStorage.clear();
  });

  it('keeps the builds of the player without a database', async () => {
    await setUp({ auth: '', data: '' });
    await open();
    button('New build').click();
    await fixture.whenStable();
    await type('app-build-form input', 'Only mine');
    expect(button('Post it').disabled).toBe(true);
    button('Save for me').click();
    await settle();
    expect(titles()).toEqual(['Only mine']);
    expect(calls).toEqual([]);
    expect(JSON.parse(localStorage.getItem('king_shield_my_builds')!)).toHaveLength(1);
    button('Remove from my builds').click();
    await settle();
    expect(titles()).toEqual([]);
  });

  it('knows the level caps of each game', async () => {
    const save = await setUp();
    expect(levelCapsOf('elite-redux', save, db)).toContain(save.levelCap);
    expect(capStep(21, [20, 28, 44])).toBe(28);
    expect(capStep(99, [20, 28, 44])).toBe(100);
    await db.useGame('radical-red');
    expect(levelCapsOf('radical-red', null, db).slice(0, 3)).toEqual([15, 22, 27]);
  });

  it('tells a restricted build from an unrestricted one', async () => {
    const save = await setUp();
    const mons = [...save.team, ...save.pc];
    const builds = mons.map((p) => buildOf(p, 'elite-redux', db)).filter((b) => !!b);
    expect(builds.length).toBeGreaterThan(0);
    for (const build of builds) {
      const species = db.species.get(build.species)!;
      if (!build.unrestricted) expect(species.abilityIds).toContain(build.ability);
      const shown = showBuild(
        { ...build, title: 'a', level_cap: 20, note: '', author: 'b', id: 1, created_at: '' },
        db,
      )!;
      expect(shown.innates.map((a) => a.id)).toEqual(build.innates);
      const { ability, innates } = shown.mon;
      expect([ability!, ...innates.map((i) => i.ability)]).toEqual(abilitiesOf(shown));
    }
    // Any ability the species does not have
    const parsed = mons.find((p) => buildOf(p, 'elite-redux', db))!;
    const own = db.species.get(parsed.speciesId)!.abilityIds!;
    const other = [...db.abilities.keys()].find((id) => id && !own.includes(id))!;
    expect(buildOf({ ...parsed, abilityId: other }, 'elite-redux', db)!.unrestricted).toBe(true);
  });

  it('refuses what the database would refuse', () => {
    expect(textProblem('title', '  ab ')).toContain('3');
    expect(textProblem('author', 'x'.repeat(21))).toContain('20');
    expect(textProblem('note', 'see https://example.com')).toContain('links');
    expect(textProblem('note', '')).toBeNull();
  });

  it('lists the builds and filters them, as a visitor', async () => {
    const save = await setUp();
    const build = anyBuild(save);
    const row = (id: number, title: string, unrestricted: boolean, level_cap: number) => ({
      ...build,
      evs: [id, 0, 0, 0, 0, 0],
      id,
      title,
      unrestricted,
      level_cap,
      note: '<b>note</b>',
      author: 'Red',
      created_at: `2026-12-20T10:00:0${9 - id}Z`,
    });
    const caps = levelCapsOf('elite-redux', save, db);
    answer = () =>
      json([
        row(1, 'First one', false, caps[0]),
        row(2, 'Second one', true, caps[2]),
        { ...row(3, 'Gone', false, 20), species: 9998 },
      ]);
    await open();
    const list = calls.find((c) => c.url.includes('/builds?'))!;
    expect(list.url).toContain('game=eq.elite-redux');
    expect(new Headers(list.init!.headers).get('Authorization')).toBe('Bearer visitor');
    expect(titles()).toEqual(['First one', 'Second one']);
    expect(page().querySelector('.note b')).toBeNull(); // Text, never HTML
    const category = (at: number) => page().querySelectorAll<HTMLElement>('.tab')[at];
    category(1).click();
    await fixture.whenStable();
    expect(titles()).toEqual(['Second one']);
    category(1).click(); // Both again
    await type('input[type=search]', 'first');
    expect(titles()).toEqual(['First one']);
    await type('input[type=search]', '');
    const shownCaps = () =>
      [...page().querySelectorAll('.caps .tab')].map((b) => Number(b.textContent));
    const option = (name: string) =>
      [...page().querySelectorAll<HTMLElement>('.categories .tab')]
        .find((b) => b.textContent!.trim() === name)!
        .click();
    const shownOption = () =>
      page()
        .querySelector('[aria-label="Level cap option of the run"] .active')!
        .textContent!.trim();
    expect(shownOption()).toBe('Elite');
    expect(shownCaps()).toEqual([16, 23, 36, 45, 50, 55, 60, 70, 80, 100]);
    const own = ELITE_REDUX_CAPS.findIndex((all) => [...new Set(all)].join() === caps.join());
    option(ELITE_REDUX_CAP_OPTIONS[own]);
    await settle();
    expect(shownCaps()).toEqual(caps);
    page().querySelectorAll<HTMLElement>('.caps .tab')[2].click();
    await fixture.whenStable();
    expect(titles()).toEqual(['Second one']);

    // Still there when the page is opened again
    fixture.destroy();
    await open();
    expect(shownOption()).toBe(ELITE_REDUX_CAP_OPTIONS[own]);
    expect(page().querySelector('.caps .active')!.textContent!.trim()).toBe(String(caps[2]));
    expect(titles()).toEqual(['Second one']);
  });

  it('shows the builds that have a combo, then every Pokémon that can have it', async () => {
    await setUp({ auth: '', data: '' });
    await open();
    const wanted = recommendedBuilds(db).find((b) => b.species === 'Bulbasaur')!;
    const names = [wanted.ability.name, wanted.innates[0].name];
    button('Find a combo').click();
    await fixture.whenStable();
    for (const name of names) {
      await type('app-combo-filter input', name);
      page()
        .querySelector('app-combo-filter input')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await fixture.whenStable();
    }
    const rows = () => fixture.componentInstance['rows']();
    const others = () => fixture.componentInstance['comboMons']();
    const heading = rows().findIndex((row) => row.id === 'heading');
    expect(heading).toBeGreaterThan(0);
    expect(
      rows()
        .slice(0, heading)
        .every((row) => row.kind === 'build'),
    ).toBe(true);
    expect(rows()[0]).toMatchObject({ mon: { name: 'Bulbasaur' } });
    expect(page().querySelector('.list')!.textContent).not.toContain("King's Shield");
    expect(others().length).toBeGreaterThan(0);
    expect(new Set(rows().map((row) => row.id)).size).toBe(rows().length); // Each once
    expect(page().querySelector('app-build-card')!.textContent).toContain(
      wanted.innates[0].fullDescription,
    );

    vi.stubGlobal('matchMedia', () => ({ matches: false })); // Not in jsdom
    const sheet = page().querySelector<HTMLElement>('.sheet')!;
    const last = others().at(-1)!;
    fixture.componentInstance['select'](rows().at(-1)!, sheet);
    await fixture.whenStable();
    expect(sheet.querySelector('h2')!.textContent).toContain(last.name);
    expect(sheet.querySelectorAll('app-combo-ways li:first-child .wanted')).toHaveLength(2);

    // Legal: only those that have it by themselves
    page().querySelector<HTMLElement>('.categories .tab')!.click();
    await fixture.whenStable();
    expect(others().every((m) => m.natural)).toBe(true);
    button('Clear').click();
    await fixture.whenStable();
    expect(new Set(rows().map((row) => row.kind))).toEqual(new Set(['mon']));
    // The builds of a Pokémon are on the page, those of its Megas too
    await type('input[type=search]', 'charizard');
    expect(rows()).toHaveLength(1);
    const cards = [...sheet.querySelectorAll('app-build-card .species')].map((e) => e.textContent);
    expect(cards.length).toBeGreaterThan(1);
    expect(cards.some((text) => text!.includes('Mega'))).toBe(true);
    // Looking for an ability lists the builds; the one picked comes first
    await type('input[type=search]', '');
    await type('[aria-label="Filter by ability"]', 'Blaze');
    expect(rows().every((row) => row.kind === 'build')).toBe(true);
    const row = rows()
      .filter((r) => r.kind === 'build' && r.mon.builds.length > 1)
      .at(-1)!;
    fixture.componentInstance['select'](row, sheet);
    await fixture.whenStable();
    expect(fixture.componentInstance['isSelected'](row)).toBe(true);
    expect(rows().filter((r) => fixture.componentInstance['isSelected'](r))).toHaveLength(1);
  }, 30_000); // Every seed is looked at

  it('posts the build of a Pokémon of the save under a nickname, and keeps it', async () => {
    await setUp();
    let posted = 0;
    answer = (_, init) => json(init?.method === 'POST' ? posted : []);
    await open();
    button('New build').click();
    await fixture.whenStable();
    const nickname = () => page().querySelector<HTMLInputElement>('[autocomplete=nickname]')!;
    expect(textProblem('author', nickname().value)).toBeNull();
    // Every level cap of the game, the one of the player picked
    const select = page().querySelector<HTMLSelectElement>('app-build-form select')!;
    const options = [...select.options].map((o) => Number(o.value));
    expect(options).toEqual([...options].sort((a, b) => a - b));
    expect(options).toEqual(expect.arrayContaining(ELITE_REDUX_CAPS.flat()));
    expect(Number(select.value)).toBe(TestBed.inject(LevelCapState).cap());
    // Without a title: its name and its level cap. A title too short is still refused
    const title = () => page().querySelector('app-build-form app-build-card h2')!.textContent;
    const name = page().querySelector<HTMLElement>('app-build-form [aria-checked=true]')!.title;
    expect(title()).toBe(`${name} - Lvl ${select.value}`);
    expect(button('Post it').disabled).toBe(false);
    await type('app-build-form input', 'My');
    expect(button('Post it').disabled).toBe(true);
    await type('app-build-form input', 'My build');
    await type('[autocomplete=nickname]', ' Red ');
    button('Post it').click();
    await settle();
    expect(page().querySelector('.status.error')!.textContent).toContain('already posted');

    posted = 1;
    button('Post it').click();
    await settle();
    expect(page().textContent).toContain('everyone can see it');
    expect(titles()).toEqual(['My build']);
    const sentCall = calls.filter((c) => c.url.endsWith('/rpc/post_builds')).at(-1)!;
    const body = JSON.parse(sentCall.init!.body as string);
    expect(body.new_key).toBe(localStorage.getItem('king_shield_builds_key'));
    const [sent] = body.new_builds as NewBuild[];
    expect(sent).toMatchObject({ game: 'elite-redux', title: 'My build', author: 'Red', note: '' });
    expect(sent.evs).toHaveLength(6);
    // Nothing of the save but the build: neither its names nor its trainer
    expect(Object.keys(sent).sort()).toEqual(
      'ability author evs game innates item level_cap moves nature note species title unrestricted'.split(
        ' ',
      ),
    );
    expect(calls.filter((c) => c.url.endsWith('/token/anonymous'))).toHaveLength(1);
    button('New build').click();
    await fixture.whenStable();
    expect(nickname().value).toBe('Red');
  });

  it('posts the builds of the team when asked to, in the place of those of the same Pokémon', async () => {
    const save = await setUp();
    let answered = json(6);
    answer = () => answered;
    const poster = TestBed.inject(BuildPoster);
    await settleState();
    const state = TestBed.inject(BuildsState);
    // Saving is on at first, posting is not
    expect([poster.saving(), poster.posting()]).toEqual([true, false]);
    poster.toggle('saving');
    expect(localStorage.getItem('king_shield_save_builds')).toBe('off');
    expect(poster.teamBuilds()).toEqual([]);
    poster.toggle('posting');
    expect(localStorage.getItem('king_shield_post_builds')).toBe('on');
    for (const demo of ['TEST-SAVE.sav', 'DEMO-REDUX-edited.sav', 'DEMO SAVE R&B.sav']) {
      TestBed.inject(GameStateService).saveName.set(demo);
      expect(poster.teamBuilds()).toEqual([]);
    }
    TestBed.inject(GameStateService).saveName.set('mine.sav');

    const builds = poster.teamBuilds();
    expect(builds.length).toBeGreaterThan(0);
    expect(new Set(builds.map((b) => b.species)).size).toBe(builds.length);
    expect(builds[0].author).toBe(save.trainerName);
    for (const b of builds) {
      for (const field of ['title', 'author', 'note'] as const) {
        expect(textProblem(field, b[field])).toBeNull();
      }
    }
    const [first] = builds;
    const posts = () => calls.filter((c) => c.url.endsWith('/rpc/post_builds')).length;
    state.keep({ ...first, nature: (first.nature + 1) % 25, title: 'Older' });
    // Posted only: mine do not change
    expect(await poster.downloaded(builds)).toContain(`posted as ${save.trainerName}`);
    expect(state.mine().map((b) => b.title)).toEqual(['Older']);
    // Saved only: nothing leaves the browser
    poster.toggle('saving');
    poster.toggle('posting');
    const before = posts();
    expect(await poster.downloaded(builds)).toContain('in your builds');
    expect(posts()).toBe(before);
    poster.toggle('posting');
    const mine = state.all().filter((b) => b.mine && b.build.species === first.species);
    expect(mine.map((b) => b.build.title).sort()).toEqual([first.title, 'Older'].sort());
    // Without a title of the player, only the last one is kept
    const other = { ...first, nature: (first.nature + 2) % 25 };
    await poster.downloaded([other]);
    const natures = state.mine().filter((b) => b.title === first.title);
    expect(natures.map((b) => b.nature)).toEqual([other.nature]);
    // Another level cap: one more, even with nothing else changed
    const later = { ...other, level_cap: other.level_cap + 1, title: 'Later' };
    await poster.downloaded([later]);
    const caps = state
      .mine()
      .filter((b) => b.species === other.species && b.nature === other.nature);
    expect(caps.map((b) => b.level_cap)).toEqual([later.level_cap, other.level_cap]);
    await poster.downloaded(builds);

    // Unchanged: its texts stay. A failure is told
    state.keep({ ...first, title: 'My title', note: 'My note' });
    expect(poster.teamBuilds()[0]).toMatchObject({ title: 'My title', note: 'My note' });
    answered = json({}, 500);
    expect(await poster.downloaded(builds)).toContain('were not posted');
    for (const name of [
      "King's  Shield",
      'K1ng $h13ld',
      'Kingz Sheild',
      'KlNGS SHlELD',
      'Kíngs Shíeld',
      'Кings Shіeld',
      'ᴋɪɴɢ ꜱʜɪᴇʟᴅ',
      'xKings_Shieldx',
    ]) {
      expect(textProblem('author', name), name).not.toBeNull();
    }
    for (const name of ['Kings Hide', 'Kingdra', 'Shieldon', 'サトシ']) {
      expect(textProblem('author', name), name).toBeNull();
    }
  });

  it('lists every recommended build, the Megas with the species that holds the stone', async () => {
    await setUp({ auth: '', data: '' });
    const all = recommendedBuilds(db);
    expect(all).toHaveLength(Object.values(db.builds).flat().length);
    expect(new Set(all.map((b) => b.build.id)).size).toBe(all.length);
    expect(all.every((b) => b.build.level_cap >= 1 && b.build.level_cap <= 100)).toBe(true);
    const mega = all.find((b) => b.species === 'Charizard Mega X')!;
    expect(mega.base).toBe(6);
    expect(mega.build.level_cap).toBeGreaterThanOrEqual(36);

    const session = TestBed.inject(SaveEditorSession);
    await settleState();
    const { key, notes } = TestBed.inject(BuildLoader).add(mega);
    const added = [...session.save()!.team, ...session.save()!.pc].find(
      (p) => pokemonKey(p) === key,
    )!;
    expect(added.speciesId).toBe(6);
    expect(added.nature ?? added.personality % 25).toBe(mega.build.nature);
    const inBag = session.holdableItems()!.items.includes(mega.build.item);
    expect(notes.some((note) => note.includes('not in the bag'))).toBe(!inBag);

    await open();
    expect(page().querySelector('app-build-card app-official-badge')).not.toBeNull();
    await type('input[type=search]', 'charizard mega x');
    expect(page().querySelector('.action')!.textContent).toMatch(/new Charizard to/);
  });

  it('loads a build on a Pokémon of the save, and adds one with it', async () => {
    const save = await setUp({ auth: '', data: '' });
    const session = TestBed.inject(SaveEditorSession);
    const loader = TestBed.inject(BuildLoader);
    await settleState();
    const { species, abilityIds, innateIds } = {
      species: anyBuild(save).species,
      ...db.species.get(anyBuild(save).species)!,
    };
    const shown = showBuild(
      {
        ...anyBuild(save),
        ability: abilityIds!.filter((id) => id).at(-1)!,
        innates: innateIds!.filter((id) => id),
        nature: 3,
        unrestricted: false,
        title: 'Test',
        author: 'Red',
        note: '',
        level_cap: 20,
        id: -1,
        created_at: '',
      },
      db,
    )!;
    const find = (key: string) =>
      [...session.save()!.team, ...session.save()!.pc].find((p) => pokemonKey(p) === key)!;
    const mon = [...session.save()!.team, ...session.save()!.pc].find(
      (p) => p.speciesId === species && !p.isEgg,
    )!;
    const loaded = find(loader.load(mon, shown).key);
    expect(buildOf(loaded, 'elite-redux', db)).toMatchObject({
      nature: 3,
      ability: shown.ability.id,
    });
    const count = session.save()!.team.length + session.save()!.pc.length;
    const added = find(loader.add(shown).key);
    expect(session.save()!.team.length + session.save()!.pc.length).toBe(count + 1);
    expect(buildOf(added, 'elite-redux', db)).toMatchObject({
      species,
      nature: 3,
      ability: shown.ability.id,
    });
  });

  it('gives any ability and innates once they are random', { timeout: 30_000 }, async () => {
    const save = await setUp({ auth: '', data: '' });
    const session = TestBed.inject(SaveEditorSession);
    const loader = TestBed.inject(BuildLoader);
    await settleState();
    // What the game can give to this species, taken from one of its own combos
    const wanted = [207, 1075];
    const mons = () => [...session.save()!.team, ...session.save()!.pc];
    const species = anyBuild(save).species;
    const mon = () => mons().find((p) => p.speciesId === species && !p.isEgg)!;
    TestBed.inject(UnrestrictedState).on.set(true);
    session.setRun({ innates: true });
    const [combo] = session.combos(mon(), wanted);
    const picks = [...combo.picks];
    const shown = showBuild(
      {
        ...anyBuild(save),
        ability: combo.picks.get('ability')!,
        innates: picks.filter(([t]) => t !== 'ability').map(([, id]) => id),
        unrestricted: true,
        title: 'Test',
        author: 'Red',
        note: '',
        level_cap: 20,
        id: -1,
        created_at: '',
      },
      db,
    )!;
    const { key, notes } = loader.load(mon(), shown);
    expect(notes).toEqual([]);
    expect(
      buildOf(
        mons().find((p) => pokemonKey(p) === key)!,
        'elite-redux',
        db,
      ),
    ).toMatchObject({
      ability: shown.build.ability,
      innates: shown.build.innates,
    });
  });

  describe('account', () => {
    const KEY = '99999999-9999-4999-8999-999999999999';
    let kept: object[];
    const bodyOf = (rpc: string) => {
      const call = calls.filter((c) => c.url.endsWith(`/rpc/${rpc}`)).at(-1)!;
      return JSON.parse(call.init!.body as string);
    };
    const account = (google = false) => ({ name: 'Red', key: KEY, google, kept });
    const until = (done: () => boolean) =>
      vi.waitFor(
        async () => {
          await settle();
          if (!done()) throw new Error('not yet');
        },
        { timeout: 4000 },
      );

    beforeEach(() => {
      kept = [];
      answer = (url, init) => {
        if (url.includes('/builds?')) return json([]);
        const body = JSON.parse((init?.body as string) ?? '{}');
        if (body.new_kept) kept = body.new_kept;
        if (url.endsWith('/sign_in') && body.known_name !== 'Red') return json(null);
        if (url.endsWith('/post_builds')) return json(1);
        return json(account());
      };
    });

    it('claims a nickname, keeps the builds in the account and posts with it', async () => {
      const save = await setUp();
      const builds = TestBed.inject(BuildsState);
      const build = { ...anyBuild(save), level_cap: 20, title: 'Mine', note: '', author: 'Red' };
      builds.keep(build);
      await open();
      button('Account').click();
      await settle();
      await type('[name=username]', 'Red');
      await type('[name=password]', 'short');
      button('Create my account').click();
      await settle();
      expect(page().textContent).toContain('at least 8 characters');
      await type('[name=password]', 'long enough');
      button('Create my account').click();
      await until(() => kept.length === 1);
      // The password never leaves the browser
      expect(calls.some((c) => String(c.init?.body).includes('long enough'))).toBe(false);
      expect(bodyOf('sign_up').new_password).toMatch(/^[0-9a-f]{32}$/);
      expect(JSON.stringify(localStorage)).not.toContain('long enough');
      // Its builds are listed, and open on their Pokémon whatever the filters
      fixture.componentInstance['name'].set('nothing like it');
      await settle();
      const listed = page().querySelectorAll<HTMLElement>('.my-builds .row');
      expect([...listed].map((row) => row.querySelector('.row-name')!.textContent)).toEqual([
        'Mine',
      ]);
      const votes = () => page().querySelector('.my-builds .row-votes')!.textContent!;
      expect(votes().trim()).toBe('Not posted');
      const state = TestBed.inject(BuildsState);
      const posted = { ...state.mine()[0], id: 7, upvotes: 5, downvotes: 1 };
      state['community'].set({ game: posted.game, builds: [posted] });
      await settle();
      expect(votes().replace(/\s+/g, '')).toBe('Score4▲5▼183%upvoted');
      state['community'].set({ game: posted.game, builds: [] });
      await settle();
      page().querySelector<HTMLElement>('.my-builds .row')!.click();
      await settle();
      expect(page().querySelector('app-account-panel')).toBeNull();
      expect(page().querySelector('app-build-card h2')!.textContent).toBe('Mine');

      // No nickname to pick any more
      button('New build').click();
      await settle();
      expect(page().querySelector('app-build-form [autocomplete=nickname]')).toBeNull();
      expect(page().querySelector('app-build-form')!.textContent).toContain('signed Red');

      const poster = TestBed.inject(BuildPoster);
      expect(poster.author()).toBe('Red');
      poster.toggle('posting');
      await poster.downloaded([build]);
      expect(bodyOf('post_builds').new_key).toBe(KEY);

      builds.remove(builds.mine()[0].id);
      await until(() => kept.length === 0);
      await until(() => JSON.parse(localStorage.getItem('king_shield_account')!).synced);
    });

    it('signs in with the builds of the account added to those of the browser', async () => {
      const save = await setUp();
      const own = { ...anyBuild(save), level_cap: 20, note: '', author: 'Red' };
      kept = [{ ...own, nature: (own.nature + 1) % 25, title: 'There', id: -1, created_at: '' }];
      const builds = TestBed.inject(BuildsState);
      builds.keep({ ...own, title: 'Here' });
      const state = TestBed.inject(AccountState);
      await expect(state.signIn('Blue', 'long enough')).rejects.toThrow('Wrong nickname');
      await state.signIn('Red', 'long enough');
      expect(builds.mine().map((b) => b.title)).toEqual(['Here', 'There']);
      expect(new Set(builds.mine().map((b) => b.id)).size).toBe(2);
    });

    it('never loses a build added while the database was out of reach', async () => {
      localStorage.clear();
      const save = await setUp();
      const own = { ...anyBuild(save), level_cap: 20, note: '', author: 'Red' };
      const known = { name: 'Red', key: KEY, google: false, synced: true };
      localStorage.setItem('king_shield_account', JSON.stringify(known));
      const usual = answer;
      answer = () => json({}, 500);
      const builds = TestBed.inject(BuildsState);
      const state = TestBed.inject(AccountState);
      await vi.waitFor(() => expect(state.error()).not.toBe(''));
      builds.keep({ ...own, title: 'Offline' });
      TestBed.tick();
      expect(JSON.parse(localStorage.getItem('king_shield_account')!).synced).toBe(false);
      answer = usual;
    });

    it('comes back from Google: links the account made next', async () => {
      await setUp();
      let linked = false;
      const usual = answer;
      answer = (url, init) => {
        if (url.includes('/get-session?')) return json({ user: {} });
        if (url.endsWith('/auth/token')) return json({ token: 'google' });
        if (url.endsWith('/sign-out')) return json({});
        if (!url.endsWith('/google_account')) return usual(url, init);
        expect((init!.headers as Record<string, string>)['Authorization']).toBe('Bearer google');
        linked = !!JSON.parse(init!.body as string).known_key;
        return json(linked ? account(true) : null);
      };
      const state = TestBed.inject(AccountState);
      expect(await state.fromGoogle('abc')).toBe(false);
      await state.signUp('Red', 'long enough');
      expect(linked).toBe(true);
      expect(state.account()).toMatchObject({ name: 'Red', google: true });
    });

    it('makes an account for Google, with a nickname and no password', async () => {
      await setUp();
      let sent: Record<string, unknown> = {};
      const usual = answer;
      answer = (url, init) => {
        if (url.includes('/get-session?')) return json({ user: {} });
        if (url.endsWith('/auth/token')) return json({ token: 'google' });
        if (url.endsWith('/sign-out')) return json({});
        if (url.endsWith('/google_account')) return json(null);
        if (!url.endsWith('/sign_up')) return usual(url, init);
        expect((init!.headers as Record<string, string>)['Authorization']).toBe('Bearer google');
        sent = JSON.parse(init!.body as string);
        return json(account(true));
      };
      const state = TestBed.inject(AccountState);
      expect(await state.fromGoogle('abc')).toBe(false);
      await state.googleSignUp('Red');
      expect(sent).toMatchObject({ new_name: 'Red', new_password: null });
      expect(state.googleWaiting()).toBeNull();
      expect(state.account()).toMatchObject({ name: 'Red', google: true });
    });

    it('signs in when the Google account already has one', async () => {
      await setUp();
      const usual = answer;
      answer = (url, init) => {
        if (url.includes('/get-session?')) return json({ user: {} });
        if (url.endsWith('/auth/token')) return json({ token: 'google' });
        if (url.endsWith('/sign-out')) return json({});
        if (url.endsWith('/google_account')) return json(null);
        // The database gives back the account already linked, whatever the nickname asked
        if (url.endsWith('/sign_up')) return json(account(true));
        return usual(url, init);
      };
      const state = TestBed.inject(AccountState);
      await state.fromGoogle('abc');
      await state.googleSignUp('Blue');
      expect(state.account()).toMatchObject({ name: 'Red', google: true });
    });
  });

  it('votes for the builds of the others, the best rated first', async () => {
    const save = await setUp();
    const build = { ...anyBuild(save), level_cap: 100, note: '', author: 'Blue', created_at: '' };
    const row = (id: number, upvotes: number, downvotes: number) => ({
      ...build,
      evs: [id, 0, 0, 0, 0, 0],
      id,
      title: `Build ${id}`,
      upvotes,
      downvotes,
    });
    let refused = false;
    answer = (url) => {
      if (url.includes('/builds?')) return json([row(1, 0, 2), row(2, 5, 1), row(3, 1, 0)]);
      if (url.endsWith('/rpc/my_votes')) return json({ 3: 1 });
      if (refused) return json({ message: 'own_build' }, 400);
      return json({ upvotes: 5, downvotes: 2 });
    };
    // One of them is mine: its votes are shown, without voting
    TestBed.inject(BuildsState).keep(row(3, 0, 0));
    await open();
    fixture.componentInstance['sort'].set('top');
    await settle();
    expect(
      fixture.componentInstance['mons']()[0].builds.some((b) => b.build.title === 'Build 2'),
    ).toBe(true);
    expect(titles()).toEqual(['Build 3', 'Build 2', 'Build 1']);
    const votes = (at: number) =>
      [...page().querySelectorAll('app-build-votes')][at].querySelectorAll('button');
    const scores = () =>
      [...page().querySelectorAll('app-build-votes output')].map((o) => o.textContent!.trim());
    expect([...votes(0)].map((b) => b.disabled)).toEqual([true, true]);
    expect(scores()).toEqual(['1', '4', '-2']); // Ups minus downs
    const approvals = () =>
      [...page().querySelectorAll('app-build-votes p')].map((p) => p.textContent);
    expect(approvals()).toEqual(['100% upvoted', '83% upvoted', '0% upvoted']);
    const [, down] = votes(1);
    down.click();
    await settle();
    const sent = () => {
      const all = calls.filter((c) => c.url.endsWith('/rpc/vote'));
      return JSON.parse(all.at(-1)!.init!.body as string);
    };
    expect(sent()).toMatchObject({ build_id: 2, new_value: -1 });
    expect(down.getAttribute('aria-pressed')).toBe('true');
    expect(scores()[1]).toBe('3');
    expect(approvals()[1]).toBe('71% upvoted');
    // Again: taken back
    down.click();
    await settle();
    expect(sent()).toMatchObject({ build_id: 2, new_value: 0 });
    refused = true;
    votes(1)[0].click();
    await settle();
    expect(page().textContent).toContain('cannot vote for your own');
    expect(votes(1)[0].getAttribute('aria-pressed')).toBe('false');
  });

  it('lists the builds of a player, and puts them in the Save Editor when asked to', async () => {
    const save = await setUp();
    const row = (id: number, author: string) => ({
      ...anyBuild(save),
      evs: [id, 0, 0, 0, 0, 0],
      id,
      title: `Build ${id}`,
      level_cap: 20,
      note: '',
      author,
      created_at: '',
    });
    answer = (url) =>
      json(url.includes('/builds?') ? [row(1, 'Blue'), row(2, 'Green'), row(3, 'Blue')] : {});
    await open();
    fixture.componentInstance['name'].set('Build');
    await settle();
    const names = () =>
      [...page().querySelectorAll('.my-builds .row-name')].map((n) => n.textContent);
    const pick = async (name: string) => {
      const all = [...page().querySelectorAll<HTMLElement>('app-build-card .author button')];
      all.find((b) => b.textContent!.trim() === name)!.click();
      await settle();
    };
    await pick('Blue');
    expect(page().querySelector('.my-builds h2')!.textContent).toContain('Builds of Blue');
    expect(names()).toEqual(['Build 1', 'Build 3']);
    expect(page().querySelector('app-build-card, app-build-form, app-account-panel')).toBeNull();
    const state = TestBed.inject(BuildsState);
    const option = () => page().querySelector<HTMLElement>('.player [role=switch]')!;
    option().click();
    await settle();
    expect(option().getAttribute('aria-checked')).toBe('true');
    expect(JSON.parse(localStorage.getItem('king_shield_followed_players')!)).toEqual(['Blue']);
    option().click();
    expect(state.followed()).toEqual([]);
    // Back to its Pokémon from one of them
    page().querySelectorAll<HTMLElement>('.my-builds .row')[1].click();
    await settle();
    expect(page().querySelector('app-build-card h2')!.textContent).toBe('Build 3');
  });

  it('shows the abilities of the Mega when the build holds its stone', async () => {
    const save = await setUp();
    const own = db.species.get(6)!;
    const [[stone, mega]] = db.megas.get(6)!;
    const form = db.species.get(mega)!;
    const build = {
      ...anyBuild(save),
      species: 6,
      ability: own.abilityIds![1],
      innates: own.innateIds!.filter((id) => id),
      item: stone,
      id: 1,
      title: 'a',
      level_cap: 50,
      note: '',
      author: 'Blue',
      created_at: '',
    };
    const ids = (b: typeof build) => abilitiesOf(showBuild(b, db)!).map((a) => a.id);
    expect(ids(build)).toEqual([form.abilityIds![1], ...form.innateIds!.filter((id) => id)]);
    expect(ids({ ...build, item: 0 })).toEqual([build.ability, ...build.innates]);
    // Its moves are worth what they are for the Mega
    expect(showBuild(build, db)!.mon.ability!.id).toBe(form.abilityIds![1]);
    // What is loaded into the save is still the ability of the species
    expect(showBuild(build, db)!.ability.id).toBe(build.ability);
    // An ability it does not have by itself: that of the Mega is not known
    const other = [...db.abilities.keys()].find((id) => id && !own.abilityIds!.includes(id))!;
    expect(ids({ ...build, ability: other })[0]).toBe(other);
  });

  it('remembers the nickname typed', async () => {
    await setUp();
    answer = () => json([]);
    const poster = TestBed.inject(BuildPoster);
    poster.setAuthor('Ash K');
    poster.setAuthor('x'); // Too short
    expect(poster.author()).toBe('Ash K');
  });
});
