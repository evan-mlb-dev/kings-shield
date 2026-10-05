import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { GameStateService } from './game-state';
import { SoulLinkService } from './soul-link';
import {
  linesOf,
  newDraft,
  ownerOf,
  picksInARow,
  picksOf,
  pickOffer,
  type StarterDraft,
  turnOf,
} from './starter-draft';

const draft = (more: Partial<StarterDraft> = {}): StarterDraft => ({
  id: 'a',
  game: 'elite-redux',
  offers: Array.from({ length: 12 }, (_, i) => 100 + i),
  first: 'host',
  picks: [],
  ...more,
});

describe('Starter draft', () => {
  it('offers 12 Pokémon, never two of the same line', async () => {
    const db = TestBed.inject(PokemonDb);
    await db.useGame('elite-redux');
    const lineOf = linesOf(db.forms, db.evolutions as Parameters<typeof linesOf>[1]);
    const ids = (...names: string[]) =>
      names.map((name) => lineOf([...db.species].find(([, s]) => s.name === name)![0]));
    expect(new Set(ids('Pichu', 'Pikachu', 'Raichu', 'Raichu Alolan')).size).toBe(1);
    expect(new Set(ids('Eevee', 'Vaporeon', 'Sylveon')).size).toBe(1);
    expect(new Set(ids('Bulbasaur', 'Charmander', 'Squirtle')).size).toBe(3);
    for (let n = 0; n < 200; n++) {
      const { offers } = newDraft('elite-redux', db.draftPool, lineOf);
      expect(offers).toHaveLength(12);
      expect(new Set(offers.map(lineOf)).size).toBe(12);
    }
    expect(db.draftPool.some((id) => / (Mega|Primal)\b/.test(db.species.get(id)!.name))).toBe(
      false,
    );
    await db.useGame('radical-red');
  });

  it.each(['2.65.5', '2.65-final'] as const)(
    'offers only 400 base stats or more (%s)',
    async (edition) => {
      const db = TestBed.inject(PokemonDb);
      await db.useGame('elite-redux', edition);
      const totals = db.draftPool.map((id) =>
        Object.values(db.species.get(id)!.baseStats).reduce((sum, stat) => sum + stat, 0),
      );
      expect(Math.min(...totals)).toBeGreaterThanOrEqual(400);
      const names = db.draftPool.map((id) => db.species.get(id)!.name);
      // Strong only once it evolves
      expect(names).not.toContain('Magikarp');
      expect(names).toContain('Gyarados');
      await db.useGame('radical-red');
    },
  );

  it('picks 1, 2, 2, 2 then 1, until both have 4 Pokémon', () => {
    let current = draft({ first: 'guest' });
    const inARow = [1, 2, 1, 2, 1, 2, 1, 1];
    for (let i = 0; i < 8; i++) {
      const side = [0, 3, 4, 7].includes(i) ? 'guest' : 'host';
      expect(turnOf(current)).toBe(side);
      expect(picksInARow(current)).toBe(inARow[i]);
      expect(pickOffer(current, side === 'host' ? 'guest' : 'host', i)).toBeNull();
      current = pickOffer(current, side, i)!;
    }
    expect(turnOf(current)).toBeNull();
    expect(picksInARow(current)).toBe(0);
    expect(pickOffer(current, 'guest', 9)).toBeNull();
    expect(picksOf(current, 'guest')).toEqual([100, 103, 104, 107]);
    expect(picksOf(current, 'host')).toEqual([101, 102, 105, 106]);
    expect([ownerOf(current, 0), ownerOf(current, 1), ownerOf(current, 11)]).toEqual([
      'guest',
      'host',
      null,
    ]);
  });

  it('gives each player 6 Pokémon in Radical Red', () => {
    let current = draft({ game: 'radical-red', offers: Array.from({ length: 16 }, (_, i) => i) });
    let order = '';
    for (let side = turnOf(current); side; side = turnOf(current)) {
      order += side[0];
      current = pickOffer(current, side, current.picks.length)!;
    }
    expect(order).toBe('hgghhgghhggh');
    expect(picksOf(current, 'host')).toHaveLength(6);
    expect(picksOf(current, 'guest')).toHaveLength(6);
  });

  it('refuses a Pokémon already picked or not offered', () => {
    const current = draft({ picks: [3] });
    expect(pickOffer(current, 'guest', 3)).toBeNull();
    expect(pickOffer(current, 'guest', 12)).toBeNull();
  });

  describe('between two players', () => {
    /** Internals the connection normally drives */
    interface Wired {
      conn: unknown;
      receive(message: unknown): void;
    }
    let host: SoulLinkService;
    let guest: SoulLinkService;
    let online: boolean;

    beforeEach(() => {
      localStorage.clear();
      sessionStorage.clear();
      online = true;
      const player = () =>
        createEnvironmentInjector(
          [SoulLinkService, GameStateService],
          TestBed.inject(EnvironmentInjector),
        ).get(SoulLinkService);
      [host, guest] = [player(), player()];
      const wire = (from: SoulLinkService, to: SoulLinkService) => {
        const target = to as unknown as Wired;
        (from as unknown as Wired).conn = {
          open: true,
          send: (m: unknown) => online && target.receive(structuredClone(m)),
        };
        from.status.set('connected');
      };
      wire(host, guest);
      wire(guest, host);
      host.isHost.set(true);
    });
    afterEach(() => sessionStorage.clear());

    const same = () => expect(guest.starter()?.draft).toEqual(host.starter()?.draft);

    it('keeps the same draft on both sides', () => {
      guest.startStarterDraft(draft());
      same();
      expect([host.starter()?.side, guest.starter()?.side]).toEqual(['host', 'guest']);
      guest.pickStarter(0); // not their turn
      expect(host.starter()?.draft.picks).toEqual([]);
      host.pickStarter(5);
      guest.pickStarter(5); // taken
      guest.pickStarter(2);
      expect(host.starter()?.draft.picks).toEqual([5, 2]);
      same();
      host.setStarterName('Ash');
      expect(guest.partnerStarterName()).toBe('Ash');
      guest.startStarterDraft(draft({ id: 'b' }));
      expect(host.starter()?.draft).toMatchObject({ id: 'b', picks: [] });
      same();
    });

    it('follows the host when both start at once or a pick gets lost', () => {
      online = false;
      host.startStarterDraft(draft({ id: 'h' }));
      online = true;
      guest.startStarterDraft(draft({ id: 'g' }));
      expect(guest.starter()?.draft.id).toBe('h');
      same();
      online = false;
      host.pickStarter(1);
      guest.starter.set({ side: 'guest', draft: draft({ id: 'h', first: 'guest' }) });
      online = true;
      guest.pickStarter(4);
      expect(guest.starter()?.draft.picks).toEqual([1]);
      same();
    });
  });
});
