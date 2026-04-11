import { TestBed } from '@angular/core/testing';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { Pokemon } from '../services/pokemon.models';
import type { GameId, ParsedPokemon, Stats } from '../services/save-file-parser';
import { type MoveInsight, moveInsight } from './move-insight';

const MAX: Stats = { hp: 31, atk: 31, def: 31, spe: 31, spa: 31, spd: 31 };

describe('moveInsight', () => {
  let db: PokemonDb;
  beforeEach(() => (db = TestBed.inject(PokemonDb)));
  afterEach(() => db.useGame('radical-red'));

  const named = (list: ReadonlyMap<number, { name: string }>, name: string) =>
    [...list].find(([, x]) => x.name === name)![0];

  /** A Pokémon of the species, with its first ability unless told otherwise */
  async function user(game: GameId, species: string, more: Partial<ParsedPokemon> = {}) {
    await db.useGame(game);
    const parsed = {
      speciesId: named(db.species, species),
      moves: [],
      ivs: MAX,
      evs: MAX,
      level: 50,
      abilitySlot: 0,
      heldItem: 0,
      personality: 0,
      ...(game === 'elite-redux' ? { innateLevels: [1, 1, 1], hiddenPower: 15 } : {}),
      ...more,
    } as unknown as ParsedPokemon;
    const mon = Pokemon.fromParsed(parsed, db);
    return (move: string) => moveInsight(db.moves.get(named(db.moves, move))!, mon);
  }

  describe('priority', () => {
    it('is the one of the move in each game', async () => {
      expect((await user('radical-red', 'Tauros'))('Quick Attack').priority).toBe(1);
      expect((await user('elite-redux', 'Tauros'))('Quick Attack').priority).toBe(2);
      expect((await user('unbound', 'Tauros'))('Trick Room').priority).toBe(-7);
    });

    it('counts Prankster, on status moves only', async () => {
      const use = await user('unbound', 'Sableye', { hiddenAbility: true });
      expect(use('Will-O-Wisp').priority).toBe(1);
      expect(use('Shadow Claw').priority).toBe(0);
    });
  });

  describe('Hidden Power', () => {
    it('has the type stored in an Elite Redux save', async () => {
      const use = await user('elite-redux', 'Tauros', { hiddenPower: 16 });
      expect(use('Hidden Power').type.name).toBe('Dragon');
      expect(use('Secret Power').type.name).toBe('Dragon');
      expect(use('Hidden Power').notes).toContain('Dragon type for this Pokémon');
      expect(use('Return').type.name).toBe('Normal');
    });

    it('is worked out from the IVs in the other games', async () => {
      expect((await user('radical-red', 'Tauros'))('Hidden Power').type.name).toBe('Dark');
      const ivs = { ...MAX, atk: 30, def: 30 };
      expect((await user('radical-red', 'Tauros', { ivs }))('Hidden Power')).toMatchObject({
        type: { name: 'Ice' },
        power: 60,
      });
      // Secret Power is a plain Normal move there
      expect((await user('radical-red', 'Tauros'))('Secret Power').type.name).toBe('Normal');
    });

    it('has a power that depends on the IVs in Renegade Platinum', async () => {
      expect((await user('renegade-platinum', 'Tauros'))('Hidden Power').power).toBe(70);
    });
  });

  describe('Heavy Slam', () => {
    it('depends on the weight of its user', async () => {
      // 360 kg against 50 kg
      const aggron = await user('elite-redux', 'Aggron');
      expect(aggron('Heavy Slam')).toMatchObject({ power: 120, approximate: true });
      expect(aggron('Heat Crash').power).toBe(120);
      const tauros = await user('radical-red', 'Tauros');
      expect(tauros('Heavy Slam').power).toBe(40);
      expect(tauros('Heavy Slam').notes[1]).toBe(
        '120 up to 17.7 kg · 100 up to 22.1 kg · 80 up to 29.5 kg · 60 up to 44.2 kg · 40 above',
      );
    });

    it('counts abilities and items that change the weight', async () => {
      const bronzong = (more = {}) => user('radical-red', 'Bronzong', more);
      const heavy = db.species
        .get(named(db.species, 'Bronzong'))!
        .abilityIds.findIndex((id) => db.abilities.get(id)?.name === 'Heavy Metal');
      expect((await bronzong({ abilitySlot: 0 }))('Heavy Slam').power).toBe(80);
      const ability = heavy === 0 ? { hiddenAbility: true } : { abilitySlot: heavy - 1 };
      const slam = (await bronzong(ability))('Heavy Slam');
      expect(slam.power).toBe(120);
      expect(slam.notes[0]).toContain('Weighs 374 kg (Heavy Metal ×2)');
      const heldItem = named(db.items, 'Float Stone');
      expect((await bronzong({ ...ability, heldItem }))('Heavy Slam').power).toBe(80);
    });
  });

  describe('abilities that boost moves', () => {
    /** With this ability (innates left out) */
    async function withAbility(game: GameId, ability: string, more: Partial<ParsedPokemon> = {}) {
      await db.useGame(game);
      const parsed = {
        speciesId: named(db.species, 'Tauros'),
        ivs: MAX,
        moves: [],
        personality: 0,
        level: 50,
        ...more,
      } as unknown as ParsedPokemon;
      const id = named(db.abilities, ability);
      const species = {
        ...db.species.get(parsed.speciesId)!,
        abilityIds: [0, id, 0],
        innateIds: [],
      };
      const mon = Pokemon.fromParsed(parsed, {
        ...db,
        species: new Map([[parsed.speciesId, species]]),
      });
      return (move: string) => moveInsight(db.moves.get(named(db.moves, move))!, mon);
    }

    it('marks the moves of their category only', async () => {
      for (const game of ['radical-red', 'unbound', 'elite-redux'] as const) {
        const use = await withAbility(game, 'Iron Fist');
        expect(use('Fire Punch')).toMatchObject({
          multiplier: 1.3,
          boosts: [{ source: 'Iron Fist', text: '×1.3' }],
        });
        expect(use('Flamethrower').boosts).toEqual([]);
      }
      expect((await withAbility('renegade-platinum', 'Iron Fist'))('Fire Punch').multiplier).toBe(
        1.2,
      );
    });

    it('tells apart the boosts that do not always apply', async () => {
      const red = (await withAbility('radical-red', 'Blaze'))('Flamethrower');
      expect(red).toMatchObject({ multiplier: 1, boosts: [{ text: '×1.5 at 1/3 HP or less' }] });
      const redux = (await withAbility('elite-redux', 'Blaze'))('Flamethrower');
      expect(redux).toMatchObject({
        multiplier: 1.2,
        boosts: [{ text: '×1.2, ×1.5 at 1/3 HP or less' }],
      });
    });

    it('changes the type before looking at the boosts', async () => {
      const red = (await withAbility('radical-red', 'Refrigerate'))('Body Slam');
      expect(red).toMatchObject({ type: { name: 'Ice' }, multiplier: 1.2 });
      const redux = await withAbility('elite-redux', 'Refrigerate');
      expect(redux('Body Slam')).toMatchObject({ type: { name: 'Ice' }, multiplier: 1.5 });
      // Already Ice: the ability still brings the same-type bonus
      expect(redux('Ice Beam').boosts).toEqual([{ source: 'Refrigerate', text: 'STAB (×1.5)' }]);
      expect(redux('Hidden Power').boosts).toEqual([]);
    });

    it('looks at the power of the move, when it has one', async () => {
      for (const game of ['radical-red', 'unbound', 'elite-redux', 'renegade-platinum'] as const) {
        const use = await withAbility(game, 'Technician');
        expect(use('Quick Attack').multiplier).toBe(1.5);
        expect(use('Earthquake').boosts).toEqual([]);
        expect(use('Seismic Toss').boosts).toEqual([]);
      }
    });

    it('counts the abilities that raise an attacking stat', async () => {
      for (const game of ['radical-red', 'unbound', 'elite-redux', 'renegade-platinum'] as const) {
        await db.useGame(game);
        const power = [...db.abilities.values()].find((x) => x.name.startsWith('Huge Power'))!;
        expect(power.rules).toContainEqual({ category: 'physical', x: 2 });
      }
    });

    it('boosts the moves Elite Redux gives a power instead of a set damage', async () => {
      const redux = await withAbility('elite-redux', 'Technician');
      expect(redux('Psywave').multiplier).toBe(1.5);
      const red = await withAbility('radical-red', 'Technician');
      expect(red('Psywave').boosts).toEqual([]);
    });

    it('counts the abilities another one combines', async () => {
      const use = await withAbility('elite-redux', 'Nika');
      expect(use('Fire Punch').multiplier).toBe(1.3);
    });

    it('ignores the innates that are still locked', async () => {
      const boosts = async (level: number) =>
        (await user('elite-redux', 'Toxtricity', { level, innateLevels: [10, 17, 24] }))(
          'Boomburst',
        ).boosts.map((b) => b.source);
      expect(await boosts(5)).not.toContain('Punk Rock');
      expect(await boosts(50)).toContain('Punk Rock');
    });
  });

  describe('held items that boost moves', () => {
    const holding = async (game: GameId, species: string, item: string) => {
      await db.useGame(game);
      return user(game, species, { heldItem: named(db.items, item) });
    };
    const boost = (insight: MoveInsight, item: string) =>
      insight.boosts.find((b) => b.source === item)?.text;

    it('follows the values of each game', async () => {
      for (const [game, text] of [
        ['radical-red', '×1.2'],
        ['unbound', '×1.2'],
        ['renegade-platinum', '×1.2'],
        ['elite-redux', '×1.3'],
      ] as const) {
        const use = await holding(game, 'Luxray', 'Magnet');
        expect(boost(use('Thunderbolt'), 'Magnet')).toBe(text);
        expect(boost(use('Crunch'), 'Magnet')).toBeUndefined();
        expect(boost(use('Thunder Wave'), 'Magnet')).toBeUndefined();
      }
    });

    it('knows an item for every type, whatever the spelling of the game', async () => {
      const count = async (game: GameId) => {
        await db.useGame(game);
        const always = [...db.items.values()].flatMap((i) => i.rules).filter((r) => !r.when);
        return new Set(always.filter((r) => !r.species).flatMap((r) => r.types ?? [])).size;
      };
      expect(await count('radical-red')).toBe(18);
      expect(await count('unbound')).toBe(18);
      expect(await count('elite-redux')).toBe(18);
      expect(await count('renegade-platinum')).toBe(17);
    });

    it('multiplies with the abilities', async () => {
      const use = await holding('elite-redux', 'Luxray', 'Magnet');
      // Short Circuit ×1.2 and Magnet ×1.3
      expect(use('Thunderbolt').multiplier).toBe(1.56);
    });

    it('looks at the category, and at the holder', async () => {
      const band = await holding('radical-red', 'Tauros', 'Choice Band');
      expect(boost(band('Earthquake'), 'Choice Band')).toBe('×1.5');
      expect(boost(band('Surf'), 'Choice Band')).toBeUndefined();
      const club = await holding('elite-redux', 'Cubone', 'Thick Club');
      expect(boost(club('Bone Club'), 'Thick Club')).toBe('×2');
      const other = await holding('elite-redux', 'Tauros', 'Thick Club');
      expect(boost(other('Earthquake'), 'Thick Club')).toBeUndefined();
    });

    it('does not count what happens once or not always', async () => {
      const gem = (await holding('elite-redux', 'Tauros', 'Normal Gem'))('Return');
      expect(boost(gem, 'Normal Gem')).toBe('×1.5 once');
      expect(gem.multiplier).toBe(1);
    });

    it('leaves moves alone when the item only changes Speed', async () => {
      const scarf = await holding('radical-red', 'Tauros', 'Choice Scarf');
      expect(boost(scarf('Earthquake'), 'Choice Scarf')).toBeUndefined();
    });
  });

  describe('power with the boosts and the hits', () => {
    it('applies the boosts to the power', async () => {
      const use = await user('radical-red', 'Luxray', {
        heldItem: named(db.items, 'Magnet'),
      });
      expect(use('Thunderbolt')).toMatchObject({ power: 108, hits: '', total: 108 });
      expect(use('Crunch')).toMatchObject({ power: 80, total: 80 });
      expect(use('Thunder Wave')).toMatchObject({ power: null, total: null });
    });

    it('counts the moves that hit several times', async () => {
      for (const game of ['radical-red', 'unbound', 'elite-redux', 'renegade-platinum'] as const) {
        await db.useGame(game);
        const use = await user(game, 'Magikarp');
        const each = use('Double Kick').power!;
        expect(use('Double Kick')).toMatchObject({ hits: '×2', total: each * 2 });
        const seeds = use('Bullet Seed');
        expect(seeds).toMatchObject({ hits: '×2-5', total: seeds.power! * 3 });
        const kicks = use('Triple Kick');
        expect(kicks).toMatchObject({ hits: '×6', total: kicks.power! * 6 });
        expect(use('Tackle').hits).toBe('');
      }
    });

    it('counts the abilities that hit again', async () => {
      const bond = named(db.abilities, 'Parental Bond');
      const [speciesId] = [...db.species].find(([, x]) => x.abilityIds[1] === bond)!;
      const use = await user('radical-red', 'Kangaskhan', { speciesId });
      const slam = use('Body Slam');
      expect(slam.hits).toBe('×1.25');
      expect(slam.total).toBe(Math.round(slam.power! * 1.25));
      // Already several hits, two turns, or a set damage
      expect(use('Double Kick').hits).toBe('×2');
      expect(use('Fly').hits).toBe('');
      expect(use('Seismic Toss').hits).toBe('');
      expect(use('Growl').hits).toBe('');
    });

    it('hits once per head with Multi-Headed', async () => {
      expect((await user('elite-redux', 'Doduo'))('Return').hits).toBe('×1.25');
      expect((await user('elite-redux', 'Dodrio'))('Return').hits).toBe('×1.35');
    });

    it('always gets 5 hits with Skill Link', async () => {
      const use = await user('radical-red', 'Cloyster', { abilitySlot: 1 });
      expect(use('Icicle Spear')).toMatchObject({ hits: '×5' });
      expect(use('Surging Strikes').hits).toBe('×3');
    });
  });
});
