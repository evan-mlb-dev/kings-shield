import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { SaveFileParser } from '../services/save-file-parser';
import {
  CalcState,
  hitsToKo,
  outcomeOf,
  scoreOf,
  toneOf,
  switchedIn,
  threatOf,
  wholePercents,
} from './calc';
import { GameStateService } from './game-state';
import { SaveBytesState } from './save-bytes';
import { SaveEditorSession } from './save-editor-session';

describe('Run & Bun damage calc', () => {
  let db: PokemonDb;
  let state: CalcState;

  const idOf = (list: ReadonlyMap<number, { name: string }>, name: string) =>
    [...list].find(([, entry]) => entry.name === name)![0];
  const damage = (side: 'mine' | 'foe') =>
    Object.fromEntries(state.attacks()![side].results.map((r) => [r.move.name, r.damage]));

  beforeEach(async () => {
    db = TestBed.inject(PokemonDb);
    await db.useGame('run-and-bun');
    state = TestBed.inject(CalcState);
    await vi.waitFor(() => expect(state.trainers().length).toBeGreaterThan(300));
    // The Kubfu of Brawly against his own Combusken
    state.trainerIndex.set(state.trainers().findIndex((t) => t.name === 'Leader Brawly'));
    state.add(idOf(db.species, 'Combusken'));
    state.edit(state.mine()!.key, {
      level: 20,
      nature: db.natures.findIndex((n) => n.name === 'Naughty'),
      ability: idOf(db.abilities, 'Speed Boost'),
      item: idOf(db.items, 'Lum Berry'),
      moves: ['Incinerate', 'Thunder Punch', 'Work Up'].map((name) => idOf(db.moves, name)),
    });
  });

  afterEach(() => db.useGame('radical-red'));

  it('knows the trainers in the order of the game, with the level cap they are met at', () => {
    expect(state.trainers()[0]).toMatchObject({ name: 'Rival (Treecko)', place: 'Route 103' });
    expect(state.trainers()[3]).toMatchObject({ name: 'Youngster Calvin', place: 'Route 102' });
    // May instead of Brendan: the same team under another number
    expect(state.trainers()[0]).toMatchObject({ ids: [520], twin: 529 });
    expect(state.trainers().at(-1)!.name).toBe('Champion Wallace');
    expect(state.trainer()).toMatchObject({ place: 'Dewford Town', boss: true });
    expect(state.cap()).toBe(21);
    expect(state.foe()!.name).toBe('Kubfu');
    for (const trainer of state.trainers()) {
      expect(trainer.place, trainer.name).not.toBe('');
      for (const mon of trainer.party) {
        expect(db.species.get(mon.species), trainer.name).toBeDefined();
        expect(db.abilities.get(mon.ability), trainer.name).toBeDefined();
        expect(
          mon.moves.every((move) => db.moves.has(move)),
          trainer.name,
        ).toBe(true);
      }
    }
  });

  // Expected values: dekzeh's calc of Run & Bun
  it('gives the damage both ways', () => {
    expect(damage('mine')).toEqual({
      Incinerate: [24, 28],
      'Thunder Punch': [19, 23],
      'Work Up': [0, 0],
    });
    expect(damage('foe')).toMatchObject({ 'Brick Break': [27, 33], 'Zen Headbutt': [38, 46] });
    expect(state.attacks()!.mine.results[0].ko).toBe('guaranteed 3HKO');
    expect(state.attacks()!.foe.results[2].percent[1]).toBe(state.againstFoes()[0]!.in.percent[1]);
  });

  it('counts the knock-outs from the HP that are left, the roster once the bar is released', () => {
    const { key } = state.mine()!;
    const before = state.verdicts();
    state.sliding.set(true);
    state.edit(state.foe()!.key, { hp: (24 / 60) * 100 });
    expect(state.attacks()!.mine.results[0].ko).toBe('guaranteed OHKO');
    expect(state.verdicts()).toBe(before);
    state.sliding.set(false);
    expect(state.verdicts().get(key)!.out).toMatchObject({ hp: 24, damage: [24, 28] });
  });

  it('keeps the terrains at 50% and the paralysis at a quarter of the Speed', () => {
    state.terrain.set('Electric');
    expect(damage('mine')['Thunder Punch']).toEqual([28, 33]);
    const { speed } = state.attacks()!.mine;
    state.edit(state.mine()!.key, { status: 'par' });
    expect(Math.abs(state.attacks()!.mine.speed - speed / 4)).toBeLessThanOrEqual(1);
  });

  it('brings the weather of the abilities until the player chooses', () => {
    expect(state.field().weather).toBeNull();
    state.edit(state.foe()!.key, { ability: idOf(db.abilities, 'Drizzle') });
    expect(state.field().weather).toBe('Rain');
    state.weather.set(null);
    expect(state.field().weather).toBeNull();
  });

  it('turns the foes that hold a Mega Stone or an orb, unless told not to', () => {
    state.trainerIndex.set(state.trainers().length - 1);
    const kyogre = state.foe()!;
    expect(kyogre.name).toBe('Kyogre');
    expect(state.fighters().foe!.ability!.name).toBe('Primordial Sea');
    expect(state.field().weather).toBe('Rain');
    // Its rain puts the Fire moves out
    expect(damage('mine')['Incinerate']).toEqual([0, 0]);
    state.edit(kyogre.key, { mega: false });
    expect(damage('mine')['Incinerate'][0]).toBeGreaterThan(0);
    expect(state.fighters().foe!.ability!.name).toBe('Drizzle');
  });

  it('compares the six with the team of the trainer, and tells who has an answer', () => {
    const { key } = state.mine()!;
    expect(state.squad()).toEqual([]);
    state.enlist(key);
    state.enlist(key);
    expect(state.squad().map((mon) => mon.name)).toEqual(['Combusken']);
    expect(state.matrix()).toEqual([state.againstFoes()]);
    expect(toneOf(state.matrix()[0][0])).toBe('lose');
    // Kubfu almost out: Incinerate finishes it, but it strikes first
    state.edit(state.foe()!.key, { hp: 10 });
    expect(toneOf(state.matrix()[0][0])).toBe('win');
    const [mine, foe] = [state.mine()!, state.foe()!];
    expect(state.blows(mine, foe).results[0].damage).toEqual([24, 28]);
    expect(state.blows(foe, mine).results[0].damage).toEqual([27, 33]);
    state.dismiss(key);
    expect(state.matrix()).toEqual([]);
  });

  it('offers the other moves, the hardest hitting first, and swaps one in', () => {
    const [mine, foe] = [state.mine()!, state.foe()!];
    const before = state.build(mine).moves;
    const now = state.choices(mine, foe).filter((choice) => choice.available);
    const damage = now.map(({ result }) => result.damage[1]);
    expect(damage[0]).toBeGreaterThan(0);
    expect(damage).toEqual([...damage].sort((a, b) => b - a));
    expect(now.some(({ move }) => before.includes(move.id))).toBe(false);
    expect(now.every(({ level, tm, tutorPlace }) => tm || tutorPlace || level! <= 21)).toBe(true);
    state.setOption(mine.key, 0, { crit: true });
    state.setOption(mine.key, 1, { crit: true });
    state.setMove(mine, 1, now[0].move.id);
    expect(state.build(mine).moves).toEqual([before[0], now[0].move.id, ...before.slice(2)]);
    // The critical hit of the move that left does not stay
    expect(state.editOf(mine.key).options!.map((o) => !!o.crit)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect(state.blows(mine, foe).results[1].move.id).toBe(now[0].move.id);
  });

  it('poisons with Toxic Spikes those that are not safe from them', () => {
    const { key } = state.mine()!;
    const ko = (side: 'mine' | 'foe') => state.attacks()![side].results[0].ko;
    state.setSide('foe', { toxicSpikes: 1 });
    expect(ko('mine')).toContain('poison damage');
    state.setSide('foe', { toxicSpikes: 2 });
    expect(ko('mine')).toContain('toxic damage');

    // Its Lum Berry cures it; without it, only a Flying type is out of reach
    state.edit(key, { hp: 100 });
    state.setSide('mine', { toxicSpikes: 2 });
    expect(ko('foe')).not.toContain('toxic');
    state.edit(key, { item: 0 });
    expect(ko('foe')).toContain('toxic damage');
    state.add(idOf(db.species, 'Gyarados'));
    expect(state.mine()!.name).toBe('Gyarados');
    expect(ko('foe')).not.toContain('toxic');
  });

  it('takes the Attack of the one opposite with Intimidate, until one of them leaves', () => {
    const { key } = state.mine()!;
    state.edit(key, { ability: idOf(db.abilities, 'Intimidate') });
    const stages = () => state.fighters().foe!.boosts;
    const foe = (ability: string) =>
      state.edit(state.foe()!.key, { ability: idOf(db.abilities, ability) });
    foe('Pressure');
    const plain = damage('foe')['Brick Break'][1];
    state.intimidate.set({ mine: true, foe: false });
    expect(stages().atk).toBe(-1);
    expect(damage('foe')['Brick Break'][1]).toBeLessThan(plain);
    foe('Inner Focus');
    expect(stages().atk).toBe(0);
    foe('Defiant');
    expect(stages().atk).toBe(1);
    foe('Pressure');

    const first = state.foeIndex();
    state.foeIndex.set(first + 1);
    expect(stages().atk).toBe(0);
    state.foeIndex.set(first);
    expect(stages().atk).toBe(0);
    expect(damage('foe')['Brick Break'][1]).toBe(plain);
  });

  it('moves the six and the foes, and keeps the same duel', () => {
    state.add(idOf(db.species, 'Gyarados'));
    state.add(idOf(db.species, 'Abra'));
    for (const { key } of state.roster()) state.enlist(key);
    const names = () => state.squad().map((mon) => mon.name);
    expect(names()).toEqual(['Combusken', 'Gyarados', 'Abra']);
    state.move('mine', 0, 2);
    expect(names()).toEqual(['Gyarados', 'Abra', 'Combusken']);
    state.move('mine', 2, 1);
    expect(names()).toEqual(['Gyarados', 'Combusken', 'Abra']);

    const [first, second, third] = state.foes().map((foe) => foe.name);
    const column = state.matrix()[0][0];
    state.move('foe', 0, 2);
    expect(
      state
        .foes()
        .map((foe) => foe.name)
        .slice(0, 3),
    ).toEqual([second, third, first]);
    expect(state.foe()!.name).toBe(first);
    expect(state.matrix()[0][2]).toBe(column);
  });

  it('works out again only what changed', () => {
    state.add(idOf(db.species, 'Gyarados'));
    const [combusken, gyarados] = state.roster().map((mon) => mon.key);
    const before = state.verdicts();
    state.edit(gyarados, { boosts: { atk: 1, def: 0, spa: 0, spd: 0, spe: 0 } });
    const after = state.verdicts();
    expect(after.get(combusken)).toBe(before.get(combusken));
    expect(after.get(gyarados)).not.toBe(before.get(gyarados));

    const damage = () => state.verdicts().get(combusken)!.out.damage[1];
    const plain = damage();
    state.weather.set('Rain');
    expect(damage()).toBeLessThan(plain);
    state.weather.set(undefined);
    state.setSide('foe', { lightScreen: true });
    expect(damage()).toBeLessThan(plain);
    state.setSide('foe', { lightScreen: false });
    state.edit(state.foe()!.key, { boosts: { atk: 0, def: 0, spa: 0, spd: 6, spe: 0 } });
    expect(damage()).toBeLessThan(plain);
    state.reset(state.foe()!.key);
    expect(damage()).toBe(plain);
  });

  it('rounds its own damage down, and the damage it takes up', () => {
    const blow = { damage: [1, 2] as const, percent: [26.7, 99.9] as const, hp: 9 };
    const verdict = { out: blow, in: blow, first: 1 } as unknown as Parameters<typeof toneOf>[0];
    expect(wholePercents(verdict)).toEqual({ out: '26–99%', in: '27–99%' });
  });

  it('counts the hits to a knockout, at the worst rolls', () => {
    const blow = (min: number, max: number) => ({
      ...{ damage: [min, max] as const, percent: [min, max] as const, hp: 100 },
    });
    const hits = (out: ReturnType<typeof blow>, back: ReturnType<typeof blow>) =>
      hitsToKo({ out, in: back, first: 1 });
    expect(hits(blow(100, 120), blow(40, 50))).toEqual({ out: '1', in: '2' });
    // It may knock out in one hit: not counted on for the player, feared from the opponent
    expect(hits(blow(90, 110), blow(90, 110))).toEqual({ out: '2', in: '1' });
    expect(hits(blow(1, 2), blow(0, 0))).toEqual({ out: '5+', in: '—' });
  });

  it('tells who wins and with how many HP, at the worst rolls', () => {
    const blow = (damage: number, hp = 100, max = 100) => ({
      ...{ damage: [damage, damage] as const, percent: [damage, damage] as const, hp, max },
    });
    const end = (out: number, back: number, first: number) =>
      outcomeOf({ out: blow(out), in: blow(back), first });
    // Two hits to win: one answer when faster, two when slower or tied
    expect(end(50, 30, 1)).toEqual({ wins: true, left: 70 });
    expect(end(50, 30, -1)).toEqual({ wins: true, left: 40 });
    expect(end(50, 30, 0)).toEqual({ wins: true, left: 40 });
    expect(end(100, 100, 1)).toEqual({ wins: true, left: 100 });
    expect(end(30, 50, 1)).toEqual({ wins: false, left: 40 });
    expect(end(30, 50, -1)).toEqual({ wins: false, left: 70 });
    expect(end(0, 0, 1)).toBeNull();
    // Already hurt: a share of all its HP
    expect(outcomeOf({ out: blow(100), in: blow(10, 50), first: -1 })!.left).toBe(40);
  });

  it('tells the excellent and the hopeless matchups from the others', () => {
    // Damage in % of 100 HP, first: 1 when faster
    const tone = (out: number, back: number, first: number) =>
      toneOf({
        out: { damage: [out, out], percent: [out, out], hp: 100 },
        in: { damage: [back, back], percent: [back, back], hp: 100 },
        first,
      });
    expect(tone(100, 60, 1)).toBe('great');
    // It would do the same if it moved first
    expect(tone(100, 100, 1)).toBe('win');
    expect(tone(100, 100, -1)).toBe('awful');
    expect(tone(100, 60, -1)).toBe('win');
    expect(tone(60, 100, 1)).toBe('lose');
    // Slower, but it needs three hits
    expect(tone(100, 40, -1)).toBe('great');
    // Two hits, however little it does back
    expect(tone(50, 17, -1)).toBe('win');
    expect(tone(99, 1, 1)).toBe('win');
    expect(tone(17, 50, 1)).toBe('awful');
    // Two hits each, or one more for the slower one: one more hit would turn it around
    for (const first of [1, 0, -1]) expect(tone(50, 50, first)).toBe('close');
    expect(tone(50, 34, -1)).toBe('close');
    expect(tone(34, 50, 1)).toBe('close');
    expect(tone(50, 34, 1)).toBe('win');
    expect(tone(34, 50, -1)).toBe('lose');
    // A speed tie is not a win
    expect(tone(100, 100, 0)).toBe('lose');
  });

  it('tells how dangerous a foe is for the team', () => {
    const duel = (out: number, back: number) => ({
      out: { damage: [out, out] as const, percent: [out, out] as const, hp: 100 },
      in: { damage: [back, back] as const, percent: [back, back] as const, hp: 100 },
      first: 1,
    });
    const [win, close, loss] = [duel(50, 20), duel(50, 50), duel(20, 50)];
    expect(threatOf([win, win, loss])).toEqual({ level: 'Low', clear: 2, close: 0 });
    expect(threatOf([win, close]).level).toBe('Mid');
    expect(threatOf([close, loss]).level).toBe('High');
    expect(threatOf([loss, loss]).level).toBe('Deadly');
  });

  it('counts the hit taken on the way in', () => {
    const verdict = (out: number, back: number, first: number) => ({
      out: { damage: [out, out] as const, percent: [out, out] as const, hp: 100 },
      in: { damage: [back, back] as const, percent: [back, back] as const, hp: 100 },
      first,
    });
    expect(toneOf(verdict(50, 34, 1))).toBe('win');
    const entered = switchedIn(verdict(50, 34, 1));
    expect(toneOf(entered)).toBe('close');
    expect(hitsToKo(entered)).toEqual({ out: '2', in: '2' });
    // 34 on the way in, 34 before its second hit
    expect(outcomeOf(entered)).toEqual({ wins: true, left: 32 });
    // Out before it could do anything, even with a knockout of its own
    const fallen = switchedIn(verdict(100, 100, 1));
    expect(toneOf(fallen)).toBe('awful');
    expect(outcomeOf(switchedIn(verdict(100, 100, -1)))).toEqual({ wins: false, left: 100 });
    expect(scoreOf(fallen)).toBeLessThan(scoreOf(switchedIn(verdict(20, 34, 1))));
    // Nothing to fear from one that does no damage
    expect(toneOf(switchedIn(verdict(50, 0, -1)))).toBe('win');
  });

  it('puts first those that knock out in one hit before the foe can strike', () => {
    const score = (out: number, back: number, first: number, saved?: string) =>
      scoreOf({
        out: { damage: [out, out], percent: [out, out], hp: 100, saved },
        in: { damage: [back, back], percent: [back, back], hp: 100 },
        first,
      });
    const fast = score(100, 100, 1);
    // A wall, or a slower one that nothing threatens
    expect(fast).toBeGreaterThan(score(50, 1, 1));
    expect(fast).toBeGreaterThan(score(100, 1, -1));
    expect(score(100, 30, 1)).toBeGreaterThan(fast);
    // Not when a Focus Sash lets it strike back
    expect(score(100, 100, 1, 'Focus Sash')).toBeLessThan(score(100, 1, -1));
  });

  it('puts the whole roster at the level cap, and forgets the changes', () => {
    const key = state.mine()!.key;
    state.reset(key);
    expect(state.belowCap()).toBe(false);
    state.edit(key, { level: 10 });
    expect(state.belowCap()).toBe(true);
    expect(state.levelUpAll()).toBe(true);
    expect(state.belowCap()).toBe(false);
    expect(state.build(state.mine()!)).toMatchObject({ level: 21 });
    // The last moves it learnt by then
    expect(state.build(state.mine()!).moves).toHaveLength(4);
    state.remove(key);
    expect(state.mine()).toBeNull();
    expect(state.attacks()).toBeNull();
  });
});

const SAVE = resolve(process.cwd(), 'test-data/run&bun/R&B.sav');

describe.skipIf(!existsSync(SAVE))('Moves of the calc into the save', () => {
  let db: PokemonDb;
  let state: CalcState;
  let session: SaveEditorSession;
  const parse = (bytes: Uint8Array) => new SaveFileParser().parseSaveFile(bytes.slice().buffer)!;
  const idOf = (name: string) => [...db.moves.values()].find((move) => move.name === name)!.id;

  beforeEach(async () => {
    localStorage.clear();
    db = TestBed.inject(PokemonDb);
    await db.useGame('run-and-bun');
    const bytes = new Uint8Array(readFileSync(SAVE));
    TestBed.inject(GameStateService).setPkmnData(parse(bytes));
    TestBed.inject(SaveBytesState).set(bytes);
    session = TestBed.inject(SaveEditorSession);
    state = TestBed.inject(CalcState);
    TestBed.tick();
    await vi.waitFor(() => expect(state.trainers().length).toBeGreaterThan(300));
  });

  afterEach(async () => {
    localStorage.clear();
    await db.useGame('radical-red');
  });

  it('writes them, and leaves the trainer and the six as they are', () => {
    const mon = state.mine()!;
    for (let i = 0; i < 5; i++) state.step(1);
    state.dismiss(state.squad()[5].key);
    const [trainer, squad] = [state.trainerIndex(), state.squadKeys()];
    expect(state.movesChanged(mon)).toBe(false);

    state.setMove(mon, 1, idOf('Rock Blast'));
    expect(state.movesChanged(mon)).toBe(true);
    expect(state.saveMoves(mon)).toBe(true);
    TestBed.tick();
    const written = parse(TestBed.inject(SaveBytesState).bytes()!).team[0].moves;
    expect(written.map((id) => db.moves.get(id)!.name)).toEqual([
      ...['Icy Wind', 'Rock Blast', 'Thunder Wave', 'Rock Throw'],
    ]);
    expect(state.mine()!.moves).toEqual(written);
    expect(state.movesChanged(state.mine()!)).toBe(false);
    expect(session.canDownload()).toBe(true);
    expect([state.trainerIndex(), state.squadKeys()]).toEqual([trainer, squad]);
  });

  it('keeps the trainer when the team goes to the PC, until another save is loaded', () => {
    const start = state.trainerIndex();
    for (let i = 0; i < 5; i++) state.step(1);
    const shown = state.trainerIndex();
    expect(shown).not.toBe(start);
    const gameState = TestBed.inject(GameStateService);
    gameState.clearTeam();
    expect(gameState.team()).toEqual([]);
    expect(state.trainerIndex()).toBe(shown);
    gameState.setPkmnData(parse(TestBed.inject(SaveBytesState).bytes()!));
    expect(state.trainerIndex()).toBe(start);
  });

  it('levels up those under the cap of the save, whoever the trainer is, never down', () => {
    const cap = state.playerCap();
    expect(cap).toBe(session.save()!.levelCap);
    state.trainerIndex.set(state.trainers().length - 1);
    expect(state.cap()).not.toBe(cap);
    expect(state.playerCap()).toBe(cap);
    const before = state.roster().map((mon) => mon.level);
    expect(state.belowCap()).toBe(before.some((level) => level < cap));
    session.apply(session.save()!.team[0], { level: 2 });
    session.saveToSite();
    TestBed.tick();
    expect(state.belowCap()).toBe(true);
    expect(state.levelUpAll()).toBe(true);
    TestBed.tick();
    expect(state.belowCap()).toBe(false);
    const save = parse(TestBed.inject(SaveBytesState).bytes()!);
    expect(save.team.map((mon) => mon.level)).toEqual(
      before.slice(0, save.team.length).map((level, i) => (i ? Math.max(level, cap) : cap)),
    );
  });

  it('makes the six the team of the save, in their order', () => {
    const bytes = () => parse(TestBed.inject(SaveBytesState).bytes()!);
    const names = () => state.squad().map((mon) => mon.name);
    expect(state.squadChanged()).toBe(false);
    const [first, second] = state.squad();
    state.move('mine', 0, 1);
    state.dismiss(state.squad().at(-1)!.key);
    const kept = names();
    expect(state.squadChanged()).toBe(true);
    expect(state.saveSquad()).toBe(true);
    TestBed.tick();
    const save = bytes();
    expect(save.team.map((mon) => mon.speciesId)).toEqual(state.squad().map((m) => m.speciesId));
    expect(save.team[0].speciesId).toBe(second.speciesId);
    expect(names()).toEqual(kept);
    expect(state.squadChanged()).toBe(false);
    expect(session.canDownload()).toBe(true);

    // One that is not in the save
    state.add(first.speciesId);
    state.enlist(state.mine()!.key);
    expect(() => state.saveSquad()).toThrow('is not in your save');
    expect(bytes().team).toHaveLength(kept.length);
    state.dismiss(state.squad().at(-1)!.key);

    // With other changes: left to the Save Editor
    session.apply(session.save()!.team[1], { level: 10 });
    state.move('mine', 0, 1);
    expect(state.saveSquad()).toBe(false);
    expect(session.hasChanges()).toBe(true);
    expect(bytes().team[0].speciesId).toBe(second.speciesId);
  });

  it('refuses a move out of reach, and leaves other changes to the Save Editor', () => {
    const mon = state.mine()!;
    state.setMove(mon, 1, idOf('Rock Slide'));
    expect(() => state.saveMoves(mon)).toThrow('Not available yet: Rock Slide');
    expect(session.hasChanges()).toBe(false);

    session.apply(session.save()!.team[1], { level: 10 });
    state.setMove(mon, 1, idOf('Rock Blast'));
    expect(state.saveMoves(mon)).toBe(false);
    expect(session.changes()).toHaveLength(2);
    expect(state.movesChanged(mon)).toBe(false);
  });
});

describe('Emerald Kaizo trainers', () => {
  it('lists the bosses and the full teams, the others on demand', async () => {
    localStorage.clear();
    await TestBed.inject(PokemonDb).useGame('emerald-kaizo');
    const state = TestBed.inject(CalcState);
    await vi.waitFor(() => expect(state.trainers().length).toBe(556));
    const basic = (name: string) => state.isRandom(state.trainers().find((t) => t.name === name)!);
    for (const name of ['Leader Roxanne', 'Magma Leader Maxie', 'Expert Edgar', 'Superboss'])
      expect(basic(name), name).toBe(false);
    for (const name of ['Bug Catcher Rick', 'Hiker Marc']) expect(basic(name), name).toBe(true);
    const splits = state.trainers().map((t) => t.split);
    expect(splits).toEqual([...splits].sort((a, b) => a - b));
  });
});

describe('Emerald Imperium trainers', () => {
  it('has two levels less for the bosses in Easy mode', async () => {
    localStorage.clear();
    await TestBed.inject(PokemonDb).useGame('emerald-imperium');
    const state = TestBed.inject(CalcState);
    await vi.waitFor(() => expect(state.trainers().length).toBe(546));
    const level = (name: string) =>
      Math.max(
        ...state
          .trainers()
          .find((t) => t.name === name)!
          .party.map((mon) => mon.level),
      );
    const [roxanne, calvin] = [level('Leader Roxanne'), level('Youngster Calvin')];
    expect(roxanne).toBe(15);
    state.setMode('easy');
    await vi.waitFor(() => expect(level('Leader Roxanne')).toBe(roxanne - 2));
    expect(level('Youngster Calvin')).toBe(calvin);
  });
});

describe('Emerald Seaglass trainers', () => {
  it('has higher levels in Hard mode, more with each part of the game', async () => {
    localStorage.clear();
    await TestBed.inject(PokemonDb).useGame('emerald-seaglass');
    const state = TestBed.inject(CalcState);
    await vi.waitFor(() => expect(state.trainers().length).toBe(542));
    const levels = () =>
      ['Leader Roxanne', 'Leader Wattson', 'Leader Winona', 'Champion Wallace'].map((name) =>
        Math.max(
          ...state
            .trainers()
            .find((t) => t.name === name)!
            .party.map((mon) => mon.level),
        ),
      );
    expect(levels()).toEqual([15, 24, 33, 58]);
    state.setMode('hard');
    await vi.waitFor(() => expect(levels()).toEqual([16, 26, 36, 62]));
  });
});

describe('Radical Red trainers', () => {
  it('lists the bosses and mini bosses, the others on demand', async () => {
    localStorage.clear();
    await TestBed.inject(PokemonDb).useGame('radical-red');
    const state = TestBed.inject(CalcState);
    await vi.waitFor(() => expect(state.trainers().length).toBe(530));
    const names = (random: boolean) =>
      state.trainers().flatMap((t) => (state.isRandom(t) === random ? [t.name] : []));
    for (const name of ['Leader Brock', 'Brendan', 'Super Nerd Miguel', 'Champion Rival (Team 1)'])
      expect(names(false)).toContain(name);
    // The trainers of the Nugget Bridge, up to the Grunt at its end
    const bridge = state.trainers().filter((t) => t.place === 'Nugget Bridge');
    expect(bridge.at(-1)!.name).toBe('Team Rocket Grunt');
    expect(bridge.some((t) => state.isRandom(t))).toBe(false);
    // In the order of the game, each part with those who end it
    const splits = state.trainers().map((t) => t.split);
    expect(splits).toEqual([...splits].sort((a, b) => a - b));
    const first = (place: string) => state.trainers().findIndex((t) => t.place === place);
    const road = ['Viridian Forest', 'Pewter City', 'Route 3', 'Mt. Moon', 'Nugget Bridge'];
    expect(road.map(first)).toEqual(road.map(first).sort((a, b) => a - b));
    for (const name of ['Bug Catcher Rick', 'Team Rocket Grunt', 'Hiker Marcos'])
      expect(names(true)).toContain(name);

    state.trainerIndex.set(state.trainers().findIndex((t) => t.name === 'Leader Brock'));
    const brock = state.trainerIndex();
    state.step(1);
    expect(state.isRandom(state.trainer()!)).toBe(false);
    state.step(-1);
    expect(state.trainerIndex()).toBe(brock);
    // The same trainer stays on screen, then the arrows go through everyone
    state.setShowRandom(true);
    expect(state.trainerIndex()).toBe(brock);
    state.step(1);
    expect(state.trainerIndex()).toBe(brock + 1);
    state.setShowRandom(false);

    // The other difficulty: the same one, and not the one shown when it was last changed
    const shown = () => state.trainer()?.name;
    const change = async (id: string) => {
      state.setMode(id);
      await vi.waitFor(() => expect(state.trainers().length).toBe(530));
    };
    state.trainerIndex.set(brock);
    await change('hardcore');
    expect(shown()).toBe('Leader Brock');
    state.trainerIndex.set(state.trainers().findIndex((t) => t.name === 'Leader Misty'));
    TestBed.inject(GameStateService).setTeam([]);
    expect(shown()).toBe('Leader Misty');
    await change('normal');
    expect(shown()).toBe('Leader Misty');
  });
});

describe('Levels of the trainers of Radical Red', () => {
  it('follow the highest level of the team', async () => {
    localStorage.clear();
    await TestBed.inject(PokemonDb).useGame('radical-red');
    const state = TestBed.inject(CalcState);
    await vi.waitFor(() => expect(state.trainers().length).toBe(530));
    const game = TestBed.inject(GameStateService);
    const mon = { speciesId: 4, nature: 0, moves: [], ivs: {}, evs: {} };
    const load = (levels: number[], beatenTrainers: number[] = []) =>
      game.setPkmnData({
        ...{ game: 'radical-red', pc: [], trainerName: '', trainerId: 1, secretId: 1 },
        ...{ boxNames: [], beatenTrainers },
        team: levels.map((level, slot) => ({ ...mon, level, slot, personality: slot + 1 })),
      } as never);
    const levels = (name: string) => {
      state.trainerIndex.set(state.trainers().findIndex((t) => t.name === name));
      return state.foes().map((foe) => foe.level);
    };

    // Without a team: as with one at the level cap
    const lance = 'Elite Four Lance (Team 1)';
    load([]);
    expect(levels(lance)).toEqual([83, 83, 83, 83, 83, 83]);
    load([12, 20, 5]);
    expect(levels(lance)).toEqual([18, 18, 18, 18, 18, 18]);
    // Some are a few levels under
    state.trainerIndex.set(state.trainers().findIndex((t) => t.place === 'Dig House' && t.main));
    expect(state.foes().map((foe) => foe.level)).toEqual([16, 17, 15, 17]);
    // Those who raise the level cap, and the basic trainers, never change
    expect(levels('Leader Misty')).toEqual([25, 25, 27, 26]);
    expect(levels('Bug Catcher Rick')).toEqual(state.trainer()!.party.map((foe) => foe.level));
    // Once the Champion is beaten, and in hardcore: no longer two levels under
    load([12, 20, 5], [438]);
    expect(levels(lance)).toEqual([20, 20, 20, 20, 20, 20]);
    load([12, 20, 5]);
    state.setMode('hardcore');
    await vi.waitFor(() => expect(state.trainers().length).toBe(530));
    expect(levels(lance)).toEqual([20, 20, 20, 20, 20, 20]);
    state.setMode('normal');
  });
});

describe('Trainers left to beat', () => {
  const load = (beatenTrainers: number[], starter?: number) =>
    TestBed.inject(GameStateService).setPkmnData({
      ...{ game: 'radical-red', team: [], pc: [], trainerName: '', trainerId: 1, secretId: 1 },
      ...{ boxNames: [], beatenTrainers, starter },
    });

  it('lists the rival of the starter only, and the beaten ones on demand', async () => {
    localStorage.clear();
    await TestBed.inject(PokemonDb).useGame('radical-red');
    const state = TestBed.inject(CalcState);
    await vi.waitFor(() => expect(state.trainers().length).toBe(530));
    const listed = (name: RegExp) =>
      state.trainers().flatMap((t) => (name.test(t.name) && state.isListed(t) ? [t.ids[0]] : []));

    // Without a save every version is there
    expect(listed(/^Rival Terry/)).toEqual([326, 327, 328]);
    expect(state.tellsBeaten()).toBe(false);

    load([328], 0);
    expect(listed(/^Rival|^Champion Rival/)).toEqual([331, 334, 434, 437, 440]);
    expect(state.trainer()!.ids).toEqual([331]);
    state.setShowBeaten(true);
    expect(listed(/^Rival Terry/)).toEqual([328]);
    state.setShowBeaten(false);

    // One team drawn among several: beaten once, beaten for all
    const pryce = /^Leader Pryce \(Team/;
    expect(listed(pryce)).toHaveLength(3);
    load([328, 59, 440], 0);
    expect(listed(pryce)).toEqual([]);
    // The same one before or after another battle
    const bugsy = /^Leader Bugsy \((before|after)/;
    expect(listed(bugsy)).toHaveLength(2);
    load([328, 47], 0);
    expect(listed(bugsy)).toEqual([]);
    load([328, 59, 440], 0);
    // Once beaten, the Champion draws his team at random
    state.setShowBeaten(true);
    expect(listed(/^Champion Rival/)).toHaveLength(3);
    state.setShowBeaten(false);
  });
});

describe('Trainer shown while another list loads', () => {
  it('does not need the level caps that are not there yet', async () => {
    localStorage.clear();
    await TestBed.inject(PokemonDb).useGame('radical-red');
    const state = TestBed.inject(CalcState);
    await vi.waitFor(() => expect(state.trainers().length).toBe(530));
    state.trainerIndex();
    state.setMode('hardcore');
    TestBed.inject(GameStateService).setPkmnData({
      ...{ game: 'radical-red', team: [], pc: [], trainerName: '', trainerId: 1, secretId: 1 },
      boxNames: [],
    });
    expect(state.splits()).toEqual([]);
    expect(state.trainerIndex()).toBeGreaterThanOrEqual(0);
    await vi.waitFor(() => expect(state.trainers().length).toBe(530));
    expect(state.trainer()).not.toBeNull();
    state.setMode('normal');
  });
});

describe('Protean in the matrix', () => {
  it.each(['radical-red', 'unbound', 'run-and-bun', 'elite-redux'] as const)(
    'always counts the type of the move as its own in %s',
    async (game) => {
      localStorage.clear();
      const db = TestBed.inject(PokemonDb);
      await db.useGame(game);
      const state = TestBed.inject(CalcState);
      await vi.waitFor(() => expect(state.trainers().length).toBeGreaterThan(0));
      const id = (list: ReadonlyMap<number, { name: string }>, name: string) =>
        [...list].find(([, one]) => one.name.split(' / ').includes(name))![0];
      state.add(id(db.species, 'Greninja'));
      const { key } = state.mine()!;
      state.enlist(key);
      const damage = (ability: string) => {
        state.edit(key, { ability: id(db.abilities, ability), moves: [id(db.moves, 'Ice Beam')] });
        return state.matrix()[0][0].out.damage[1];
      };
      // Not one of the abilities it always has in Elite Redux
      const plain = damage('Run Away');
      expect(plain).toBeGreaterThan(0);
      const ratio = damage('Protean') / plain;
      const innate = [...(db.species.get(state.mine()!.speciesId)!.innateIds ?? [])];
      const always = innate.includes(id(db.abilities, 'Protean'));
      expect(Math.round(ratio * 10) / 10).toBe(always ? 1 : 1.5);
    },
  );
});
