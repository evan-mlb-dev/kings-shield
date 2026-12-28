import { trainerClass } from '../shared/icons/trainer-classes';
import {
  computed,
  inject,
  Injectable,
  linkedSignal,
  resource,
  signal,
  untracked,
} from '@angular/core';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import { type Move, Pokemon } from '../services/pokemon.models';
import type { GameId, ParsedPokemon, ParsedSave, Stats } from '../services/save-file-parser';
import { rulesOf } from '../shared/calc-rules';
import { isOtherRival, unboundStarter } from '../shared/rivals';
import {
  ER_GRAVITY,
  ER_STARTS_ON,
  ER_TERRAIN,
  ER_TRICK_ROOM,
  ER_TRIGGERED,
  ER_WEATHER,
} from '../shared/elite-redux-calc';
import { directEvolutionsOf } from '../shared/evolutions';
import {
  abilityName,
  type ArenaId,
  attack,
  badgeStats,
  hpOf,
  intimidated,
  type Attack,
  type Boosts,
  type FieldState,
  type Fighter,
  type MoveOptions,
  type MoveResult,
  scares,
  type SideState,
  surestHits,
  type StatusId,
  type TerrainId,
  type WeatherId,
} from '../shared/damage-calc';
import {
  learnableMoves,
  type LearnableMove,
  learnLevel,
  learnsetOf,
  ownedTmNumbers,
  progressStage,
} from '../shared/learnset';
import { GameStateService, pokemonKey } from './game-state';
import { LevelCapState } from './level-cap';
import { SaveEditorSession } from './save-editor-session';
import { UnrestrictedState } from './unrestricted';

/** See build-run-and-bun-data.mjs and the build-*-trainers.mjs scripts */
interface TrainerMon {
  species: number;
  /** With a team at the level cap, when it follows the player */
  level: number;
  /** Radical Red: so many levels under the player's team; a fixed level when missing */
  under?: number;
  item: number;
  moves: number[];
  ability: number;
  nature: number;
  /** 31 everywhere when missing */
  ivs?: Stats;
  /** None when missing */
  evs?: Stats;
  /** Elite Redux: the type of its Hidden Power */
  hiddenPower?: string;
}

export interface Trainer {
  /** Two of them when they fight side by side */
  ids: number[];
  name: string;
  place: string;
  /** Which level cap is on when they are met */
  split: number;
  /** Their defeat raises the level cap */
  boss?: boolean;
  /** Radical Red: on the list of the main battles */
  main?: boolean;
  double?: boolean;
  woman?: boolean;
  /** The rival's other number: Brendan or May, the same team */
  twin?: number;
  /** Elite Redux: no team in this difficulty, the game takes the one of Ace */
  from?: 'Ace';
  /** Elite Redux, Hell: abilities given to the whole team, and what is always on */
  abilities?: number[];
  field?: Pick<Battlefield, 'weather' | 'terrain'>;
  party: TrainerMon[];
}

/**
 * Radical Red, Emerald Kaizo: a boss or a mini boss, not one of the trainers along the way. The
 * games have no such mark: those of the list of main battles, rivals and the like, and any full team of six.
 */
export function isMajor({ name, main, party }: Trainer): boolean {
  return !!main || party.length === SQUAD_SIZE || trainerClass(name).special;
}

/** One of several teams, drawn at the start or by when they are met: beaten once, beaten for all */
const fightOf = ({ ids, name, place, split }: Trainer) =>
  DRAWN.test(name) ? `${name.replace(DRAWN, '')} ${place} ${split}` : ids.join();
const DRAWN = / \((Team \d+|Rain|Snow|before .+|after .+)\)$/;
const CHAMPION = [438, 439, 440];

interface TrainerData {
  splits: { cap: number; boss: string }[];
  trainers: Trainer[];
}

/** Species → [item (or minus the move) that makes it a Mega, the Mega] */
type Megas = Record<string, [number, number][]>;
type Loader = () => Promise<{ default: unknown }>;

/** A difficulty, with its own teams */
interface Mode {
  id: string;
  label: string;
  load: Loader;
}

const imperiumTrainers: Loader = () => import('../data/emerald-imperium/trainers.json');

/** Emerald Imperium in Easy mode: two levels less for its bosses */
const easier = ({ default: data }: { default: unknown }) => {
  const { splits, trainers } = data as TrainerData;
  const lower = (mon: TrainerMon) => ({
    ...mon,
    level: mon.level - 2,
    ...(mon.under !== undefined && { under: mon.under + 2 }),
  });
  const weaker = (trainer: Trainer) =>
    trainer.main ? { ...trainer, party: trainer.party.map(lower) } : trainer;
  return { default: { splits, trainers: trainers.map(weaker) } };
};

const seaglassTrainers: Loader = () => import('../data/emerald-seaglass/trainers.json');

/** Emerald Seaglass in Hard mode: 1 level more, 2 from two Badges on, 3 from five on, 4 with all */
const harder = ({ default: data }: { default: unknown }) => {
  const { splits, trainers } = data as TrainerData;
  const higher = (trainer: Trainer) => {
    const more = trainer.split >= 8 ? 4 : trainer.split >= 5 ? 3 : trainer.split >= 2 ? 2 : 1;
    const raise = (mon: TrainerMon) => ({ ...mon, level: Math.min(100, mon.level + more) });
    return { ...trainer, party: trainer.party.map(raise) };
  };
  return { default: { splits, trainers: trainers.map(higher) } };
};

/** The trainers of each game: one list for each difficulty, the first one until another is chosen */
const GAMES: Readonly<Record<GameId, { modes: readonly Mode[]; megas?: Loader }>> = {
  'radical-red': {
    modes: [
      {
        id: 'normal',
        label: 'Normal',
        load: () => import('../data/radical-red/trainers-normal.json'),
      },
      {
        id: 'hardcore',
        label: 'Hardcore',
        load: () => import('../data/radical-red/trainers-hardcore.json'),
      },
    ],
    megas: () => import('../data/radical-red/megas.json'),
  },
  unbound: {
    modes: [
      {
        id: 'vanilla',
        label: 'Vanilla',
        load: () => import('../data/unbound/trainers-vanilla.json'),
      },
      {
        id: 'difficult',
        label: 'Difficult',
        load: () => import('../data/unbound/trainers-difficult.json'),
      },
      { id: 'expert', label: 'Expert', load: () => import('../data/unbound/trainers-expert.json') },
      { id: 'insane', label: 'Insane', load: () => import('../data/unbound/trainers-insane.json') },
    ],
    megas: () => import('../data/unbound/megas.json'),
  },
  'renegade-platinum': {
    modes: [{ id: '', label: '', load: () => import('../data/renegade-platinum/trainers.json') }],
  },
  'run-and-bun': {
    modes: [{ id: '', label: '', load: () => import('../data/run-and-bun/trainers.json') }],
  },
  'emerald-kaizo': {
    modes: [{ id: '', label: '', load: () => import('../data/emerald-kaizo/trainers.json') }],
  },
  'emerald-imperium': {
    modes: [
      { id: 'normal', label: 'Normal', load: imperiumTrainers },
      { id: 'easy', label: 'Easy', load: () => imperiumTrainers().then(easier) },
    ],
  },
  'emerald-seaglass': {
    modes: [
      { id: 'normal', label: 'Normal', load: seaglassTrainers },
      { id: 'hard', label: 'Hard', load: () => seaglassTrainers().then(harder) },
    ],
  },
  'soul-gold': {
    modes: [
      { id: 'normal', label: 'Normal', load: () => import('../data/soul-gold/trainers.json') },
      { id: 'hard', label: 'Hard', load: () => import('../data/soul-gold/trainers-hard.json') },
    ],
    megas: () => import('../data/soul-gold/megas.json'),
  },
  'elite-redux': {
    modes: [
      { id: 'ace', label: 'Ace', load: () => import('../data/elite-redux/trainers-ace.json') },
      {
        id: 'elite',
        label: 'Elite',
        load: () => import('../data/elite-redux/trainers-elite.json'),
      },
      { id: 'hell', label: 'Hell', load: () => import('../data/elite-redux/trainers-hell.json') },
    ],
  },
};

/** Renegade Platinum Complete: other abilities, and a few teams corrected in 1.3.0 */
const COMPLETE_MODES: readonly Mode[] = [
  { id: '', label: '', load: () => import('../data/renegade-platinum/trainers-complete.json') },
];

const RANDOM_KEY = 'king_shield_calc_random_trainers';
function storedFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

const BEATEN_KEY = 'king_shield_calc_beaten_trainers';
const MODE_KEY = 'king_shield_calc_mode_';
function storedMode(game: GameId): string | null {
  try {
    return localStorage.getItem(MODE_KEY + game);
  } catch {
    return null;
  }
}

/** What a Pokémon is, by the numbers of the game's data */
interface Build {
  level: number;
  nature: number;
  ability: number;
  item: number;
  moves: readonly number[];
  ivs: Stats;
  evs: Stats;
}

/** What the player changed on a Pokémon, for the calc only */
export interface Edit extends Partial<Build> {
  boosts?: Boosts;
  status?: StatusId;
  hp?: number;
  abilityOn?: boolean;
  /** Elite Redux: which of its abilities the battle has switched on */
  active?: readonly string[];
  /** Allies that fainted */
  fainted?: number;
  /** Set to false to keep the holder of a Mega Stone as it is */
  mega?: boolean;
  options?: readonly MoveOptions[];
}

export interface Entrant extends Build {
  key: string;
  speciesId: number;
  /** The Mega its item makes of it */
  megaId: number | null;
  name: string;
  shiny: boolean;
  place: 'team' | 'box' | 'added' | 'foe';
  /** Elite Redux: what the save says of it (random types and innates, unlocked ones) */
  parsed?: ParsedPokemon;
  /** Elite Redux: abilities it has on top of its innates */
  extra?: readonly number[];
  hiddenPower?: string;
}

/** The best move of a Pokémon on another */
export interface Blow {
  damage: readonly [number, number];
  percent: readonly [number, number];
  /** HP the target has left */
  hp: number;
  /** All its HP, when some are missing */
  max?: number;
  /** What may save it from a one-hit KO */
  saved?: string;
}

/** How two Pokémon do against each other */
export interface Verdict {
  out: Blow;
  in: Blow;
  /** 1: moves first, 0: speed tie, -1: moves last */
  first: number;
}

/** Turns to take away the HP that are left */
const turns = (damage: number, hp: number) =>
  damage > 0 ? Math.min(10, Math.ceil(hp / damage)) : 10;
/** At the worst rolls: turns to beat the opponent, turns to be beaten */
const duel = ({ out, in: back }: Verdict) => ({
  kills: turns(out.damage[0], out.hp),
  dies: turns(back.damage[1], back.hp),
});

/**
 * The same duel when the player's Pokémon comes in: it takes the strongest hit first. With no HP
 * left it is beaten, in 0 turns.
 * shortcut: Multiscale, a berry or a Focus Sash used on the way in still count as whole after it;
 * when that misleads, work the duel out again from the HP left
 */
export function switchedIn(verdict: Verdict): Verdict {
  const { in: back } = verdict;
  const { hp, max = hp } = back;
  return { ...verdict, in: { ...back, hp: Math.max(0, hp - back.damage[1]), max } };
}

/**
 * Higher is better: who falls first, at the worst rolls; the speed settles the draws. Above all
 * others: the faster ones that knock out in one hit, the foe never strikes back.
 */
export function scoreOf(verdict: Verdict): number {
  const { kills, dies } = duel(verdict);
  const { out, in: back, first } = verdict;
  // Fallen on the way in: under all the others
  if (!dies) return -20 - kills;
  const untouched = kills === 1 && first > 0 && !out.saved ? 20 : 0;
  return untouched + dies - kills + first / 2 + (out.percent[0] - back.percent[1]) / 10000;
}

export type Tone = 'great' | 'win' | 'close' | 'lose' | 'awful';

/**
 * What a verdict means at a glance. Great: the opponent falls in one hit, before it can strike or
 * without a threat (three hits or more to beat you). Awful: you fall before you can strike, or
 * three times sooner. As many turns each: the faster one wins. Close: two hits or more each, and
 * the winner would have fallen to one more.
 */
export function toneOf(verdict: Verdict): Tone {
  const { kills, dies } = duel(verdict);
  const { first } = verdict;
  const lead = dies - kills;
  if (kills > 1 && dies > 1 && (!lead || lead === (first > 0 ? -1 : 1))) return 'close';
  if (kills < dies || (kills === dies && first > 0)) {
    return kills === 1 && dies > 1 && (first > 0 || dies >= 3) ? 'great' : 'win';
  }
  return (dies === 1 && first < 0) || kills >= 3 * dies ? 'awful' : 'lose';
}

export type ThreatLevel = 'Low' | 'Mid' | 'High' | 'Deadly';

/** How dangerous a foe is for a team, from the duel of each of its Pokémon with it */
export function threatOf(duels: readonly Verdict[]): {
  level: ThreatLevel;
  clear: number;
  close: number;
} {
  const tones = duels.map(toneOf);
  const clear = tones.filter((tone) => tone === 'win' || tone === 'great').length;
  const close = tones.filter((tone) => tone === 'close').length;
  return {
    level: clear > 1 ? 'Low' : clear ? 'Mid' : close ? 'High' : 'Deadly',
    clear,
    close,
  };
}

/** The damage taken, rounded up; 100 only when it takes everything */
export const roundUp = (percent: number) =>
  percent < 100 ? Math.min(99, Math.ceil(percent)) : Math.ceil(percent);

/** Without the decimals, never to the player's advantage: its damage down, the opponent's up */
export function wholePercents({ out, in: back }: Verdict): { out: string; in: string } {
  const range = (blow: Blow, round: (value: number) => number) =>
    `${blow.percent.map(round).join('–')}%`;
  return { out: range(out, Math.floor), in: range(back, roundUp) };
}

/** The same in hits to a knockout, at the worst rolls as well: those the tone is given on */
export function hitsToKo(verdict: Verdict): { out: string; in: string } {
  const { kills, dies } = duel(verdict);
  const text = (hits: number, { damage }: Blow) => (!damage[1] ? '—' : hits > 4 ? '5+' : `${hits}`);
  return { out: text(kills, verdict.out), in: text(dies, verdict.in) };
}

/**
 * Who wins and the share of its HP it keeps, at the worst rolls and by the rules of the tone; null
 * when neither can hurt the other.
 * shortcut: the same move each turn, no healing nor Focus Sash; when it misleads, play the turns
 */
export function outcomeOf(verdict: Verdict): { wins: boolean; left: number } | null {
  const { out, in: back, first } = verdict;
  if (!out.damage[1] && !back.damage[1]) return null;
  const { kills, dies } = duel(verdict);
  const wins = kills < dies || (kills === dies && first > 0);
  const share = ({ hp, max = hp }: Blow, lost: number) => (Math.max(0, hp - lost) / max) * 100;
  // The last hit gets no answer when its user moves first; a speed tie is taken as lost
  if (wins) {
    const left = share(back, back.damage[1] * (first > 0 ? kills - 1 : kills));
    return { wins, left: Math.max(1, Math.floor(left)) };
  }
  const left = share(out, out.damage[0] * (first > 0 ? dies : Math.max(0, dies - 1)));
  return { wins, left: Math.max(1, Math.ceil(left)) };
}

/**
 * The moves that hit 2 to 5 times: at the fewest for the player, at the most for the opponent,
 * unless the player says how many
 */
const surely = (mon: Fighter, side: SideId, options: readonly MoveOptions[] = []): MoveOptions[] =>
  mon.moves.map((move, i) => ({
    ...options[i],
    hits: options[i]?.hits ?? surestHits(move, mon, side === 'foe'),
  }));

export type SideId = 'mine' | 'foe';

/** A move a Pokémon could have instead of one of its own, and what it would do */
export interface MoveChoice extends LearnableMove {
  result: MoveResult;
}

/** TMs then HMs, as learnset.ts numbers them */
const ALL_TMS: ReadonlySet<number> = new Set(Array.from({ length: 200 }, (_, i) => i + 1));

export const NO_BOOSTS: Boosts = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
const NO_EVS: Stats = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
const FULL_IVS: Stats = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
export const EMPTY_SIDE: SideState = {
  reflect: false,
  lightScreen: false,
  auroraVeil: false,
  stealthRock: false,
  spikes: 0,
  toxicSpikes: 0,
  tailwind: false,
  helpingHand: false,
  friendGuard: false,
  leechSeed: false,
};

const ABILITY_WEATHER: Readonly<Record<string, WeatherId>> = {
  Drought: 'Sun',
  'Desolate Land': 'Sun',
  'Orichalcum Pulse': 'Sun',
  Drizzle: 'Rain',
  'Primordial Sea': 'Rain',
  'Sand Stream': 'Sand',
  'Snow Warning': 'Hail',
};
const ABILITY_TERRAIN: Readonly<Record<string, TerrainId>> = {
  'Electric Surge': 'Electric',
  'Hadron Engine': 'Electric',
  'Grassy Surge': 'Grassy',
  'Misty Surge': 'Misty',
  'Psychic Surge': 'Psychic',
};

/** What is always on in the battles of some trainers, from the calc of SkiDY */
interface Battlefield {
  weather?: WeatherId;
  terrain?: TerrainId;
  arena?: ArenaId;
}
const BATTLEFIELDS: readonly (Battlefield & { who: RegExp })[] = [
  { who: /\bAlice\b/, weather: 'Strong Winds' },
  { who: /\bMel\b/, arena: 'Inverse Battle' },
  { who: /\bGalavan\b/, terrain: 'Electric' },
  { who: /\bBig Mo\b/, arena: 'Weight Speed' },
  { who: /\bTessy\b/, weather: 'Heavy Rain' },
  { who: /\bMoleman\b/, weather: 'Vicious Sandstorm' },
  { who: /\bElias\b/, arena: 'Shadowy Veil' },
  { who: /\bArabella\b/, terrain: 'Misty' },
  { who: /\bTravon\b/, weather: 'Sand' },
];

export const SQUAD_SIZE = 6;
const NO_EDIT: Edit = {};

interface TrainerList {
  game: GameId;
  splits: TrainerData['splits'];
  trainers: readonly Trainer[];
}

/** A verdict, and the field it was given on */
interface Settled {
  sides: Readonly<Record<SideId, SideState>>;
  setting: string;
  verdict: Verdict;
}

/** Copies share their numbers, not their place */
/** The key the rest of the site knows it by; null for those that are not in the save */
export const siteKey = (mon: Entrant): string | null =>
  mon.place === 'team' || mon.place === 'box' ? mon.key.split(' ')[0] : null;
const keyOf = (mon: ParsedPokemon) => `${pokemonKey(mon)} ${mon.box ?? 0}.${mon.slot}`;

const sameList = <T>(a: readonly T[], b: readonly T[]) =>
  a.length === b.length && a.every((value, i) => value === b[i]);

/** The list with one entry put at another place */
function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const others = list.filter((_, i) => i !== from);
  return [...others.slice(0, to), list[from], ...others.slice(to)];
}

/** The damage calc: who fights, how, and what it gives. Kept while the site is open */
@Injectable({ providedIn: 'root' })
export class CalcState {
  private readonly db = inject(PokemonDb);
  private readonly gameState = inject(GameStateService);
  private readonly session = inject(SaveEditorSession);
  private readonly levelCaps = inject(LevelCapState);
  private readonly levelCap = this.levelCaps.cap;
  private readonly unrestricted = inject(UnrestrictedState).on;

  /** The game shown. Only changes with it, unlike the one of the data */
  readonly game = computed(() => this.db.game());
  readonly modes = computed(() =>
    this.db.edition() === 'complete' ? COMPLETE_MODES : GAMES[this.game()].modes,
  );
  private readonly chosenMode = linkedSignal(() => storedMode(this.game()));
  readonly mode = computed(
    () =>
      this.modes().find((mode) => mode.id === (this.chosenMode() ?? this.savedMode())) ??
      this.modes()[0],
  );
  /** Elite Redux: a save tells its difficulty by the levels that unlock the innates */
  private readonly savedMode = computed(() => {
    if (this.save()?.difficulty) return this.save()!.difficulty!;
    const [mon] = this.save() ? [...this.gameState.team(), ...this.gameState.pc()] : [];
    const [first = 1, second = 1] = mon?.innateLevels ?? [];
    return first > 1 ? 'hell' : second > 1 ? 'elite' : 'ace';
  });
  readonly rules = computed(() => rulesOf(this.game()));

  private readonly data = resource({
    params: () => this.mode(),
    loader: async ({ params: mode }) => {
      const { megas } = GAMES[this.game()];
      const [trainers, forms] = await Promise.all([mode.load(), megas?.()]);
      return { ...(trainers.default as TrainerData), megas: forms?.default as Megas | undefined };
    },
  });
  private readonly loaded = computed(() => (this.data.hasValue() ? this.data.value() : null));
  readonly trainers = computed(() => this.loaded()?.trainers ?? []);
  readonly splits = computed(() => this.loaded()?.splits ?? []);

  private readonly save = computed(() => {
    const save = this.gameState.pkmnData();
    return save?.game === this.game() ? save : null;
  });
  // Compared by content: saving a move must not change the trainer shown nor the six
  private readonly beaten = computed(() => this.told('beatenTrainers') ?? [], { equal: sameList });
  private readonly beatenIds = computed(() => new Set(this.beaten()));
  /** Whether the save tells which trainers are beaten */
  readonly tellsBeaten = computed(() => !!this.told('beatenTrainers'));
  private readonly starter = computed(() =>
    this.game() === 'unbound' && this.save()
      ? unboundStarter(
          this.beaten(),
          [...this.gameState.team(), ...this.gameState.pc()].map((mon) => mon.speciesId),
        )
      : this.told('starter'),
  );
  private readonly gender = computed(() => this.told('gender'));

  /** The site may have kept the Pokémon of the save before it read this: the file itself has it */
  private told<K extends 'beatenTrainers' | 'starter' | 'gender' | 'levelCap'>(
    key: K,
  ): ParsedSave[K] {
    const [save, file] = [this.save(), this.session.save()];
    return save?.[key] ?? (file?.game === save?.game ? file?.[key] : undefined);
  }

  private readonly saveTeam = computed(
    () =>
      (this.save() ? this.gameState.team() : [])
        .filter((mon) => !mon.isEgg)
        .map((mon) => keyOf(mon)),
    { equal: sameList },
  );

  private readonly teamLevel = computed(() =>
    Math.max(0, ...(this.save() ? this.gameState.team() : []).map((mon) => mon.level ?? 0)),
  );

  setMode(id: string): void {
    if (id === this.mode()?.id) return;
    // Read now: it is found again in the other list
    this.trainerIndex();
    this.chosenMode.set(id);
    try {
      localStorage.setItem(MODE_KEY + this.game(), id);
    } catch {
      // Storage unavailable: only for this visit
    }
  }

  /** These have hundreds of trainers along the way: apart from the bosses, on demand */
  readonly hasRandom = computed(() =>
    [
      ...['radical-red', 'emerald-kaizo', 'emerald-imperium', 'emerald-seaglass', 'soul-gold'],
    ].includes(this.game()),
  );
  readonly showRandom = signal(storedFlag(RANDOM_KEY));
  isRandom(trainer: Trainer): boolean {
    return this.hasRandom() && !isMajor(trainer);
  }

  setShowRandom(show: boolean): void {
    this.showRandom.set(show);
    this.keep(RANDOM_KEY, show);
  }

  readonly showBeaten = signal(storedFlag(BEATEN_KEY));
  setShowBeaten(show: boolean): void {
    this.showBeaten.set(show);
    this.keep(BEATEN_KEY, show);
  }

  private keep(key: string, show: boolean): void {
    try {
      localStorage.setItem(key, String(show));
    } catch {
      // Storage unavailable: only for this visit
    }
  }

  /** The Champion of Radical Red: by the starter the first time, at random once beaten */
  private readonly freeRival = computed(
    () => this.game() === 'radical-red' && CHAMPION.some((id) => this.beatenIds().has(id)),
  );

  /** Not the rival of another starter; the beaten and the basic ones on demand */
  isListed(trainer: Trainer): boolean {
    const who = { starter: this.starter(), gender: this.gender() };
    return (
      (this.showRandom() || !this.isRandom(trainer)) &&
      (this.showBeaten() || !this.isBeaten(trainer)) &&
      (!isOtherRival(this.game(), trainer, who) ||
        (this.freeRival() && CHAMPION.includes(trainer.ids[0])))
    );
  }

  /** The next trainer of the list from a position, itself included; -1 without any */
  private listedFrom(index: number, by: 1 | -1 = 1): number {
    const trainers = this.trainers();
    for (let i = index; i in trainers; i += by) {
      if (this.isListed(trainers[i])) return i;
    }
    return -1;
  }

  // ---------- Who fights ----------
  /** The last list loaded: there is none while another difficulty loads */
  private readonly list = linkedSignal<readonly Trainer[], TrainerList | null>({
    source: this.trainers,
    computation: (trainers, previous) =>
      trainers.length
        ? { game: untracked(this.game), splits: untracked(this.splits), trainers }
        : (previous?.value ?? null),
  });
  /**
   * The same trainer, in the other difficulty too, until another save is loaded. Then the one after
   * the last trainer beaten in the save. The saves that do not tell: the first one of the part of
   * the game where the levels of the team are allowed
   */
  readonly trainerIndex = linkedSignal<{ list: TrainerList | null; loads: number }, number>({
    source: () => ({ list: this.list(), loads: this.gameState.loads() }),
    computation: ({ list, loads }, previous) => {
      const before = previous?.source;
      const shown = before?.list?.trainers[previous!.value];
      if (list && shown && before.loads === loads && before.list?.game === list.game) {
        if (before.list === list) return previous!.value;
        const { ids, name, place } = shown;
        const same = list.trainers.findIndex((t) => t.name === name && t.ids[0] === ids[0]);
        const near = list.trainers.findIndex((t) => t.name === name && t.place === place);
        if (Math.max(same, near) >= 0) return same >= 0 ? same : near;
      }
      return untracked(() => (list ? this.startOf(list) : 0));
    },
  });
  /** With the splits of the list: those of the next one may still be loading */
  private startOf({ trainers, splits }: TrainerList): number {
    const last = trainers.reduce((at, t, i) => (this.isBeaten(t) ? i : at), -1);
    const level = this.teamLevel();
    const start =
      last >= 0
        ? Math.min(last + 1, trainers.length - 1)
        : Math.max(
            0,
            trainers.findIndex((t) => splits[t.split].cap >= level),
          );
    const listed = this.listedFrom(start);
    if (listed >= 0) return listed;
    const before = this.listedFrom(start, -1);
    return before < 0 ? start : before;
  }
  readonly previousIndex = computed(() => this.listedFrom(this.trainerIndex() - 1, -1));
  readonly nextIndex = computed(() => this.listedFrom(this.trainerIndex() + 1));
  /** The type two thirds of a team have, for each trainer; the first type counts in a draw */
  readonly mainTypes = computed(() => {
    const { species } = this.db;
    return this.trainers().map(({ party }) => {
      const count = new Map<string, number>();
      for (const mon of party) {
        species.get(mon.species)?.types.forEach(({ name }, i) => {
          count.set(name, (count.get(name) ?? 0) + 1 + (i ? 0 : 0.01));
        });
      }
      const [type, most] = [...count].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
      return Math.floor(most) >= Math.max(2, (party.length * 2) / 3) ? type : null;
    });
  });
  readonly trainer = computed<Trainer | null>(() => this.trainers()[this.trainerIndex()] ?? null);
  readonly cap = computed(() => this.splits()[this.trainer()?.split ?? 0]?.cap ?? 100);

  /** Emerald Kaizo: how many Badges the player has against this trainer, one for each Gym */
  private readonly badges = computed(() =>
    this.rules().badgeBoosts ? Math.min(8, this.trainer()?.split ?? 0) : 0,
  );
  /** The stats those Badges raise */
  readonly badgeStats = computed(() => badgeStats(this.badges()).join(', '));

  private readonly redux = computed(() => this.game() === 'elite-redux');
  /** Elite Redux, Hell: everyone but the first ones is tougher, then five levels above */
  private readonly hell = computed(() => this.redux() && this.mode()?.id === 'hell');
  /** Elite Redux: the trainers are at the highest level of the player's team; the cap without one */
  private readonly foeLevel = computed(() => {
    if (!this.redux()) return null;
    const level = this.teamLevel() || this.cap();
    return Math.min(100, level + (this.hell() && (this.trainer()?.split ?? 0) >= 3 ? 5 : 0));
  });

  /**
   * Radical Red: what the levels of many trainers are counted from. The highest level of the
   * player's team, two less in normal mode until the Champion is beaten; 0 without a team
   */
  private readonly scaledLevel = computed(() => {
    const level = this.teamLevel();
    const ended = this.freeRival() || this.cap() >= 100;
    const normal = this.game() === 'radical-red' && this.mode()?.id === 'normal';
    return level && normal && !ended ? Math.max(1, level - 2) : level;
  });

  private readonly party = computed<Entrant[]>(() => {
    const trainer = this.trainer();
    if (!trainer) return [];
    const level = this.foeLevel();
    const scaled = this.scaledLevel();
    return trainer.party.map((mon, i) => ({
      ...mon,
      level:
        level ?? (scaled && mon.under !== undefined ? Math.max(1, scaled - mon.under) : mon.level),
      extra: trainer.abilities,
      ivs: mon.ivs ?? FULL_IVS,
      evs: (!this.save()?.evsDisabled && mon.evs) || NO_EVS,
      key: `foe ${this.game()} ${this.mode()?.id} ${trainer.ids[0]} ${i}`,
      speciesId: mon.species,
      megaId: this.megaOf(mon.species, mon.item, mon.moves),
      name: this.db.species.get(mon.species)?.name ?? '',
      shiny: false,
      place: 'foe',
    }));
  });

  /** As the trainer has them, until the player moves them */
  private readonly foeOrder = linkedSignal<readonly number[]>(() => this.party().map((_, i) => i));
  readonly foes = computed(() => this.foeOrder().map((i) => this.party()[i]));

  private readonly added = linkedSignal<GameId, readonly Entrant[]>({
    source: this.game,
    computation: () => [],
  });
  readonly roster = computed<Entrant[]>(() => {
    const save = this.save();
    const from = (mons: readonly ParsedPokemon[], place: 'team' | 'box') =>
      mons.filter((mon) => !mon.isEgg).map((mon) => this.fromSave(mon, place));
    return [
      ...(save ? from(this.gameState.team(), 'team') : []),
      ...(save ? from(this.gameState.pc(), 'box') : []),
      ...this.added(),
    ];
  });

  readonly foeIndex = linkedSignal({ source: this.trainer, computation: () => 0 });
  readonly foe = computed(() => this.foes()[this.foeIndex()] ?? null);
  private readonly mineKey = signal('');
  readonly mine = computed(
    () => this.roster().find((mon) => mon.key === this.mineKey()) ?? this.roster()[0] ?? null,
  );

  // ---------- How ----------
  private readonly edits = signal<Readonly<Record<string, Edit>>>({});
  /** undefined: the one the abilities bring */
  readonly weather = signal<WeatherId | null | undefined>(undefined);
  readonly terrain = signal<TerrainId | null | undefined>(undefined);
  readonly gravity = signal(false);
  private readonly battlefield = computed<Battlefield | undefined>(() => {
    if (this.redux()) return this.trainer()?.field;
    const name = this.game() === 'unbound' ? (this.trainer()?.name ?? '') : '';
    return BATTLEFIELDS.find(({ who }) => who.test(name));
  });
  /** As the trainer fights, until the player changes it */
  readonly arena = linkedSignal<ArenaId | null>(() => this.battlefield()?.arena ?? null);
  readonly trickRoom = signal(false);
  /** undefined: as the trainer fights */
  readonly doubles = linkedSignal(() => !!this.trainer()?.double);
  readonly sides = signal<Readonly<Record<SideId, SideState>>>({
    mine: EMPTY_SIDE,
    foe: EMPTY_SIDE,
  });

  private readonly duelists = computed(() => `${this.mine()?.key} ${this.foe()?.key}`);
  /** The sides whose Intimidate (and the like) is on: until one of the two Pokémon leaves */
  readonly intimidate = linkedSignal<string, Readonly<Record<SideId, boolean>>>({
    source: this.duelists,
    computation: () => ({ mine: false, foe: false }),
  });

  /** The Pokémon opposite this one, when it uses Intimidate on it */
  private fears(mon: Entrant): Fighter | null {
    const [mine, foe] = [this.mine(), this.foe()];
    const [side, other] =
      mon.key === mine?.key ? (['foe', foe] as const) : (['mine', mine] as const);
    if (!other || (mon.key !== mine?.key && mon.key !== foe?.key)) return null;
    if (!this.intimidate()[side]) return null;
    const by = this.unafraid(other);
    return scares(by).length ? by : null;
  }

  // ---------- What it gives ----------
  readonly fighters = computed(() => {
    const [mine, foe] = [this.mine(), this.foe()];
    return { mine: mine && this.fighter(mine), foe: foe && this.fighter(foe) };
  });
  readonly field = computed(() => this.fieldOf(this.fighters().mine, this.fighters().foe));

  readonly attacks = computed<Record<SideId, Attack> | null>(() => {
    const { mine, foe } = this.fighters();
    if (!mine || !foe) return null;
    const sides = this.sides();
    const field = this.field();
    const options = (mon: Entrant | null) => (mon && this.edits()[mon.key]?.options) ?? [];
    return {
      mine: attack(mine, foe, field, sides.mine, sides.foe, options(this.mine())),
      foe: attack(foe, mine, field, sides.foe, sides.mine, options(this.foe())),
    };
  });

  /** The chosen Pokémon against each one of the trainer's */
  readonly againstFoes = computed(() => {
    const { mine } = this.fighters();
    return this.foes().map((foe) => (mine ? this.verdict(mine, this.fighter(foe)) : null));
  });

  /** An HP bar is being dragged: the roster waits for the end to be worked out and sorted again */
  readonly sliding = signal(false);

  /** The player's Pokémon take a hit as they come in, in the matrix and in the picks */
  readonly switchIn = signal(false);
  private entering(mine: Fighter, foe: Fighter): Verdict {
    const verdict = this.verdict(mine, foe);
    return this.switchIn() ? switchedIn(verdict) : verdict;
  }

  /** Every Pokémon of the player against the chosen one of the trainer */
  readonly verdicts = linkedSignal<boolean, ReadonlyMap<string, Verdict>>({
    source: () => this.sliding(),
    computation: (sliding, previous) => {
      if (sliding && previous) return previous.value;
      const { foe } = this.fighters();
      return new Map(
        foe ? this.roster().map((mon) => [mon.key, this.entering(this.fighter(mon), foe)]) : [],
      );
    },
  });

  // ---------- Battle Readiness ----------
  /** The six who will fight: those of the save, until the player changes them */
  readonly squadKeys = linkedSignal<readonly string[]>(() => this.saveTeam());
  readonly squad = computed(() => {
    const byKey = new Map(this.roster().map((mon) => [mon.key, mon]));
    return this.squadKeys().flatMap((key) => byKey.get(key) ?? []);
  });

  /** Each one of the six (rows) against each one of the trainer's (columns) */
  readonly matrix = linkedSignal<boolean, Verdict[][]>({
    source: () => this.sliding(),
    computation: (sliding, previous) => {
      if (sliding && previous) return previous.value;
      const foes = this.foes().map((foe) => this.fighter(foe));
      return this.squad().map((mon) => {
        const mine = this.fighter(mon);
        return foes.map((foe) => this.entering(mine, foe));
      });
    },
  });

  /** Moves one of the six, or one of the trainer's; the duel stays the same */
  move(side: SideId, from: number, to: number): void {
    if (side === 'mine') {
      this.squadKeys.set(
        moved(
          this.squad().map((mon) => mon.key),
          from,
          to,
        ),
      );
      return;
    }
    const foe = this.foe();
    this.foeOrder.update((order) => moved(order, from, to));
    this.foeIndex.set(
      Math.max(
        0,
        this.foes().findIndex((mon) => mon.key === foe?.key),
      ),
    );
  }

  enlist(key: string): void {
    this.squadKeys.update((keys) =>
      keys.includes(key) || this.squad().length >= SQUAD_SIZE
        ? keys
        : [...this.squad().map((mon) => mon.key), key],
    );
  }

  dismiss(key: string): void {
    this.squadKeys.update((keys) => keys.filter((other) => other !== key));
  }

  /** The six are not the team of the save, or not in that order */
  readonly squadChanged = computed(
    () =>
      !!this.save() &&
      this.squad().length > 0 &&
      (this.session.partyChanged() ||
        !sameList(
          this.squad().map((mon) => mon.key),
          this.saveTeam(),
        )),
  );

  /**
   * Makes the six the team of the save, in this order; the others go to the PC. Throws when it
   * cannot. Returns false when the save waits in the Save Editor, with the changes made there.
   */
  saveSquad(): boolean {
    const { gameState, session } = this;
    const before = gameState.team();
    const byKey = new Map([...before, ...gameState.pc()].map((mon) => [keyOf(mon), mon]));
    const team = this.squad().map((mon) => {
      const parsed = byKey.get(mon.key);
      if (!parsed) throw new Error(`${mon.name} is not in your save: take it out first.`);
      return parsed;
    });
    const locked = before.filter((mon) => gameState.isLocked(mon));
    const left = locked.find((mon) => !team.includes(mon));
    if (left) throw new Error(`${left.nickname} is locked in your team: unlock it first.`);
    if (!session.save()) throw new Error(session.unavailable() ?? 'No save to edit.');

    const set = (mons: readonly ParsedPokemon[]) => {
      gameState.setTeam(mons);
      for (const mon of locked) gameState.toggleLock(mon);
    };
    // The eggs of the team are not among the six: they stay while there is room
    set([...team, ...before.filter((mon) => mon.isEgg)]);
    if (session.hasEdits()) return false;
    try {
      if (session.hasChanges()) session.saveToSite();
    } catch (error) {
      set(before);
      throw error;
    }
    return true;
  }

  hp(mon: Entrant): { max: number; left: number } {
    return hpOf(this.fighter(mon));
  }

  moves(mon: Entrant): readonly Move[] {
    return this.fighter(mon).moves;
  }

  /** Every move of a Pokémon on one of the other side */
  blows(user: Entrant, target: Entrant, moves?: readonly Move[]): Attack {
    const [from, to]: SideId[] = user.place === 'foe' ? ['foe', 'mine'] : ['mine', 'foe'];
    const own = this.fighter(user);
    const fighters = {
      [from]: moves ? { ...own, moves } : own,
      [to]: this.fighter(target),
    };
    return attack(
      fighters[from],
      fighters[to],
      this.fieldOf(fighters['mine'], fighters['foe']),
      this.sides()[from],
      this.sides()[to],
      surely(fighters[from], from, moves ? [] : this.editOf(user.key).options),
      false,
    );
  }

  /** The other moves it can learn: those it can have now first, the hardest hitting on top */
  choices(user: Entrant, target: Entrant): MoveChoice[] {
    const { level, moves } = this.build(user);
    const save = this.save();
    const free = user.place === 'foe';
    const learnable = learnableMoves(
      user.speciesId,
      free ? 100 : level,
      // Without a save, nothing tells which TMs are owned
      save && !free ? ownedTmNumbers(save.tmCase ?? [], this.db) : ALL_TMS,
      this.db,
      free ? Infinity : progressStage(this.cap(), this.db),
    ).filter(({ move }) => !moves.includes(move.id));
    const { results } = this.blows(
      user,
      target,
      learnable.map(({ move }) => move),
    );
    return learnable
      .map((choice, i) => ({ ...choice, result: results[i] }))
      .sort(
        (a, b) =>
          Number(b.available) - Number(a.available) ||
          b.result.damage[1] - a.result.damage[1] ||
          Number(a.move.category === 'status') - Number(b.move.category === 'status') ||
          a.move.name.localeCompare(b.move.name),
      );
  }

  /** Another move in this place (0: none), without the critical hit and the hits of the old one */
  setMove(mon: Entrant, slot: number, move: number): void {
    const moves = [...this.build(mon).moves];
    const options = [0, 1, 2, 3].map((i) => this.editOf(mon.key).options?.[i] ?? {});
    if (move) {
      const place = Math.min(slot, moves.length);
      moves[place] = move;
      options[place] = {};
    } else {
      moves.splice(slot, 1);
      options.splice(slot, 1);
    }
    this.edit(mon.key, { moves, options });
  }

  private readonly beatenFights = computed(() => {
    const beaten = this.beatenIds();
    const fallen = ({ ids, twin }: Trainer) =>
      ids.every((id) => beaten.has(id)) || beaten.has(twin ?? 0);
    return new Set(this.trainers().filter(fallen).map(fightOf));
  });
  isBeaten(trainer: Trainer): boolean {
    return this.beatenFights().has(fightOf(trainer));
  }

  pickMine(key: string): void {
    this.mineKey.set(key);
  }

  step(by: 1 | -1): void {
    const index = by > 0 ? this.nextIndex() : this.previousIndex();
    if (index >= 0) this.trainerIndex.set(index);
  }

  /** The abilities of one side that the battle switches on */
  switches(side: SideId): { name: string; on: boolean }[] {
    const fighter = this.fighters()[side];
    if (!fighter) return [];
    const scary = scares(fighter);
    const entry = scary.map((name) => ({ name, on: this.intimidate()[side] }));
    if (this.redux()) {
      const own = [fighter.ability, ...(fighter.innates ?? [])].flatMap((a) => a?.name ?? []);
      const others = own.filter((name) => ER_TRIGGERED.has(name) && !scary.includes(name));
      return [...entry, ...others.map((name) => ({ name, on: !!fighter.active?.includes(name) }))];
    }
    const name = abilityName(fighter);
    const known = !entry.length && this.rules().triggered.has(name);
    return known ? [{ name, on: fighter.abilityOn }] : entry;
  }

  switch(side: SideId, name: string): void {
    const [mon, fighter] = [side === 'mine' ? this.mine() : this.foe(), this.fighters()[side]];
    if (!mon || !fighter) return;
    if (scares(fighter).includes(name)) {
      this.intimidate.update((sides) => ({ ...sides, [side]: !sides[side] }));
    } else if (fighter.active) {
      const on = fighter.active;
      this.edit(mon.key, {
        active: on.includes(name) ? on.filter((other) => other !== name) : [...on, name],
      });
    } else this.edit(mon.key, { abilityOn: !fighter.abilityOn });
  }

  /** The Intimidate of this side does nothing to the other one */
  readonly blocked = computed<Readonly<Record<SideId, boolean>>>(() => {
    const [mine, foe] = [this.mine(), this.foe()];
    if (!mine || !foe) return { mine: false, foe: false };
    const [us, them] = [this.unafraid(mine), this.unafraid(foe)];
    const field = this.fieldOf(us, them);
    return {
      mine: intimidated(them, us, field) === them.boosts,
      foe: intimidated(us, them, field) === us.boosts,
    };
  });

  editOf(key: string): Edit {
    return this.edits()[key] ?? {};
  }

  edit(key: string, change: Edit): void {
    this.edits.update((edits) => ({ ...edits, [key]: { ...edits[key], ...change } }));
  }

  /** What applies to one move of a Pokémon: critical hit, number of hits */
  setOption(key: string, move: number, change: MoveOptions): void {
    const options = [0, 1, 2, 3].map((i) => this.editOf(key).options?.[i] ?? {});
    options[move] = { ...options[move], ...change };
    this.edit(key, { options });
  }

  /** The Pokémon in the save being edited, with the changes made in the Save Editor */
  private inSave(mon: Entrant): ParsedPokemon | null {
    const save = this.session.save();
    if (!save || (mon.place !== 'team' && mon.place !== 'box')) return null;
    return [...save.team, ...save.pc].find((parsed) => keyOf(parsed) === mon.key) ?? null;
  }

  /** Its moves here are not those of the save */
  movesChanged(mon: Entrant): boolean {
    if (mon.place !== 'team' && mon.place !== 'box') return false;
    return !sameList(this.build(mon).moves, this.inSave(mon)?.moves ?? mon.moves);
  }

  /**
   * Writes its moves in the save of the site, with the rules of the Save Editor. Throws when they
   * cannot be. Returns false when they wait in the Save Editor, with the other changes made there.
   */
  saveMoves(mon: Entrant): boolean {
    const parsed = this.inSave(mon);
    if (!parsed) {
      throw new Error(this.session.unavailable() ?? 'This Pokémon is not in the save anymore.');
    }
    const { moves } = this.build(mon);
    if (!moves.length) throw new Error('A Pokémon needs at least one move.');
    if (!this.unrestricted()) {
      const learnable = learnableMoves(
        parsed.speciesId,
        mon.level,
        this.session.ownedTms(),
        this.db,
        progressStage(this.levelCap(), this.db),
      );
      const refused = moves
        .filter((id) => !parsed.moves.includes(id))
        .map((id) => ({ id, how: learnable.find(({ move }) => move.id === id) }))
        .filter(({ how }) => !how?.available)
        .map(({ id, how }) => `${this.db.moves.get(id)?.name} (${how?.note ?? 'cannot learn it'})`);
      if (refused.length) throw new Error(`Not available yet: ${refused.join(', ')}.`);
    }
    // Those are for the player to save or to drop, in the Save Editor
    const others = this.session.hasChanges();
    this.session.apply(parsed, { moves: [...moves] });
    this.session.moveLayouts.update((all) => new Map(all).set(pokemonKey(parsed), [...moves]));
    if (others) return false;
    this.session.saveToSite();
    this.edits.update((edits) => {
      const { moves: _saved, ...rest } = edits[mon.key] ?? {};
      return { ...edits, [mon.key]: rest };
    });
    return true;
  }

  /**
   * The level cap of the player: that of the save, else the one they typed, as in the Save Editor.
   * Without either, that of the trainer
   */
  readonly playerCap = computed(() => {
    const { detected, explicit } = this.levelCaps;
    return detected() === null
      ? (this.told('levelCap') ?? explicit() ?? this.cap())
      : this.levelCap();
  });
  /** Someone is under it */
  readonly belowCap = computed(() =>
    this.roster().some((mon) => this.build(mon).level < this.playerCap()),
  );

  /**
   * Everyone under the level cap of the player is raised to it, in the save of the site too.
   * Returns false when it waits in the Save Editor, with the other changes made there.
   */
  levelUpAll(): boolean {
    const { session } = this;
    const cap = this.playerCap();
    let saved = true;
    if (this.roster().some((mon) => mon.place !== 'added' && mon.level < cap)) {
      if (!session.save()) throw new Error(session.unavailable() ?? 'No save to edit.');
      const others = session.hasChanges();
      const { raised } = session.applyLevelCap(cap, true);
      if (!raised) throw new Error('Their experience curve is unknown: level them in game.');
      if (others) saved = false;
      else session.saveToSite();
    }
    this.added.update((mons) =>
      mons.map((mon) => (mon.level < cap ? { ...mon, level: cap } : mon)),
    );
    this.edits.update((edits) =>
      Object.fromEntries(
        Object.entries(edits).map(([key, { level, ...edit }]) => [
          key,
          level === undefined || level >= cap || key.startsWith('foe ') ? { ...edit, level } : edit,
        ]),
      ),
    );
    return saved;
  }

  reset(key: string): void {
    if (key === this.mine()?.key) this.intimidate.update((on) => ({ ...on, mine: false }));
    if (key === this.foe()?.key) this.intimidate.update((on) => ({ ...on, foe: false }));
    this.edits.update((edits) => {
      const rest = { ...edits };
      delete rest[key];
      return rest;
    });
  }

  setSide(side: SideId, change: Partial<SideState>): void {
    this.sides.update((sides) => ({ ...sides, [side]: { ...sides[side], ...change } }));
  }

  resetField(): void {
    this.weather.set(undefined);
    this.terrain.set(undefined);
    this.gravity.set(false);
    this.trickRoom.set(false);
    this.arena.set(this.battlefield()?.arena ?? null);
    this.doubles.set(!!this.trainer()?.double);
    this.sides.set({ mine: EMPTY_SIDE, foe: EMPTY_SIDE });
  }

  /** A Pokémon that is not in the save, at the level cap, with the last moves it learnt */
  add(speciesId: number): void {
    const species = this.db.species.get(speciesId);
    if (!species) return;
    const key = `added ${speciesId} ${Date.now()}`;
    const [hidden, first] = species.abilityIds;
    const learnt = learnsetOf(speciesId, this.db)
      .levelUp.map(({ move }) => move.id)
      .filter((id) => learnLevel(speciesId, id, this.db) <= this.cap());
    this.added.update((mons) => [
      ...mons,
      {
        key,
        speciesId,
        megaId: null,
        name: species.name,
        shiny: false,
        place: 'added',
        level: this.cap(),
        nature: 0,
        ability: first || hidden,
        item: 0,
        moves: [...new Set(learnt)].slice(-4),
        ivs: FULL_IVS,
        evs: NO_EVS,
      },
    ]);
    this.mineKey.set(key);
  }

  remove(key: string): void {
    this.added.update((mons) => mons.filter((mon) => mon.key !== key));
    this.reset(key);
  }

  /** The Pokémon with its changes, by numbers: what the editor shows */
  build(mon: Entrant): Build & { speciesId: number; megaId: number | null } {
    const edit = this.editOf(mon.key);
    const item = edit.item ?? mon.item;
    const megaId = this.megaOf(mon.speciesId, item, edit.moves ?? mon.moves);
    const speciesId = (edit.mega !== false && megaId) || mon.speciesId;
    const mega = speciesId !== mon.speciesId;
    return {
      speciesId,
      megaId,
      item,
      level: edit.level ?? mon.level,
      nature: edit.nature ?? mon.nature,
      ability:
        edit.ability ??
        (mega ? this.db.species.get(speciesId)?.abilityIds.find((id) => id) : undefined) ??
        mon.ability,
      moves: edit.moves ?? mon.moves,
      ivs: edit.ivs ?? mon.ivs,
      evs: edit.evs ?? mon.evs,
    };
  }

  // What did not change is not worked out again: a full PC is hundreds of duels at each click
  private readonly fighterOf = new WeakMap<
    Entrant,
    { own: Fighter; by: Fighter; sky: string; is: Fighter }
  >();
  private readonly unafraidOf = new WeakMap<Entrant, { edit: Edit; is: Fighter }>();
  private readonly verdictOf = new WeakMap<Fighter, WeakMap<Fighter, Settled>>();

  /** The same object as long as nothing changed on it, but for what the other one does to it */
  private unafraid(mon: Entrant): Fighter {
    const edit = this.edits()[mon.key] ?? NO_EDIT;
    const known = this.unafraidOf.get(mon);
    const badges = mon.place === 'foe' ? 0 : this.badges();
    if (known?.edit === edit && (known.is.badges ?? 0) === badges) return known.is;
    const is = this.newFighter(mon, edit, badges);
    this.unafraidOf.set(mon, { edit, is });
    return is;
  }

  /** The same object as long as nothing changed on it */
  private fighter(mon: Entrant): Fighter {
    const own = this.unafraid(mon);
    const by = this.fears(mon);
    if (!by) return own;
    const field = mon.place === 'foe' ? this.fieldOf(by, own) : this.fieldOf(own, by);
    const sky = String(field.weather);
    const known = this.fighterOf.get(mon);
    if (known?.own === own && known.by === by && known.sky === sky) return known.is;
    const is = { ...own, boosts: intimidated(own, by, field) };
    this.fighterOf.set(mon, { own, by, sky, is });
    return is;
  }

  private newFighter(mon: Entrant, edit: Edit, badges: number): Fighter {
    const build = this.build(mon);
    const fighter: Fighter = {
      game: this.game(),
      species: this.db.species.get(build.speciesId)!,
      level: build.level,
      nature: this.db.natures[build.nature] ?? null,
      ability: this.db.abilityOf(build.speciesId, build.ability) ?? null,
      abilityOn: false,
      item: this.db.items.get(build.item) ?? null,
      moves: build.moves.map((id) => this.db.moves.get(id)).filter((move) => !!move),
      ivs: build.ivs,
      evs: build.evs,
      boosts: edit.boosts ?? NO_BOOSTS,
      status: edit.status ?? '',
      hp: edit.hp ?? 100,
      fainted: edit.fainted,
      ...(badges && { badges }),
    };
    if (this.redux()) return { ...fighter, ...this.reduxPart(mon, edit, build) };
    const ability = abilityName(fighter);
    // Intimidate is already in the stages of the other one
    if (ability !== 'Intimidate') {
      fighter.abilityOn = edit.abilityOn ?? this.rules().startsOn.has(ability);
    }
    return fighter;
  }

  /** What a Pokémon of Elite Redux has more: its innates, those that are on… */
  private reduxPart(
    { parsed, extra = [], hiddenPower, place }: Entrant,
    edit: Edit,
    { speciesId, level }: { speciesId: number; level: number },
  ): Partial<Fighter> {
    const species = this.db.species.get(speciesId)!;
    const is = parsed && Pokemon.fromParsed({ ...parsed, speciesId, level }, this.db);
    const own = is
      ? is.innates.filter((innate) => innate.unlocked).map((innate) => innate.ability)
      : (species.innateIds ?? []).flatMap((id) => this.db.abilities.get(id) ?? []);
    const innates = [...own, ...extra.flatMap((id) => this.db.abilities.get(id) ?? [])];
    return {
      species: is?.types.length ? { ...species, types: is.types } : species,
      innates,
      active: edit.active ?? [...ER_STARTS_ON],
      hiddenPower: is?.hiddenPower?.name ?? hiddenPower,
      evolves: directEvolutionsOf(speciesId, this.db).length > 0,
      guarded: place === 'foe' && this.hell() && (this.trainer()?.split ?? 0) >= 2,
    };
  }

  /** What the abilities of both sides bring to the field of Elite Redux */
  private reduxField(mine: Fighter | null, foe: Fighter | null): Partial<FieldState> {
    const names = [foe, mine].flatMap((mon) =>
      mon ? [mon.ability, ...(mon.innates ?? [])].flatMap((ability) => ability?.name ?? []) : [],
    );
    const brought = <T>(by: ReadonlyMap<string, T>) =>
      names.map((name) => by.get(name)).find((value) => value !== undefined) ?? null;
    const [weather, terrain, always] = [this.weather(), this.terrain(), this.battlefield()];
    return {
      weather: weather === undefined ? (always?.weather ?? brought(ER_WEATHER)) : weather,
      terrain: terrain === undefined ? (always?.terrain ?? brought(ER_TERRAIN)) : terrain,
      gravity: this.gravity() || names.some((name) => ER_GRAVITY.includes(name)),
      trickRoom: this.trickRoom() !== names.includes(ER_TRICK_ROOM),
      lasting: weather === undefined && !!always?.weather,
      hell: this.hell(),
    };
  }

  private fieldOf(mine: Fighter | null, foe: Fighter | null): FieldState {
    const abilities = [foe, mine].map((mon) => (mon ? abilityName(mon) : ''));
    const brought = <T>(by: Readonly<Record<string, T>>) =>
      abilities.map((name) => by[name]).find((value) => value !== undefined) ?? null;
    const [weather, terrain] = [this.weather(), this.terrain()];
    const always = this.battlefield();
    const own = brought(ABILITY_WEATHER);
    // Hail in the older generations
    const auto = own === 'Hail' && this.rules().weathers.includes('Snow') ? 'Snow' : own;
    return {
      weather: weather === undefined ? (always?.weather ?? auto) : weather,
      terrain: terrain === undefined ? (always?.terrain ?? brought(ABILITY_TERRAIN)) : terrain,
      gravity: this.gravity(),
      trickRoom: this.trickRoom(),
      doubles: this.doubles(),
      arena: this.arena(),
      ...(this.redux() ? this.reduxField(mine, foe) : {}),
    };
  }

  private verdict(mine: Fighter, foe: Fighter): Verdict {
    const field = this.fieldOf(mine, foe);
    const sides = this.sides();
    const against = this.verdictOf.get(mine) ?? new WeakMap<Fighter, Settled>();
    const known = against.get(foe);
    const setting = Object.values(field).join();
    if (known?.sides === sides && known.setting === setting) return known.verdict;
    const verdict = this.newVerdict(mine, foe, field, sides);
    this.verdictOf.set(mine, against.set(foe, { sides, setting, verdict }));
    return verdict;
  }

  private newVerdict(
    mine: Fighter,
    foe: Fighter,
    field: FieldState,
    sides: Readonly<Record<SideId, SideState>>,
  ): Verdict {
    const out = attack(mine, foe, field, sides.mine, sides.foe, surely(mine, 'mine'), false);
    const back = attack(foe, mine, field, sides.foe, sides.mine, surely(foe, 'foe'), false);
    const best = ({ results }: Attack, target: Fighter) =>
      results.reduce<Blow>(
        (top, { damage, percent, saved }) =>
          damage[1] > top.damage[1] ? { ...top, damage, percent, saved } : top,
        { damage: [0, 0], percent: [0, 0], hp: hpOf(target).left, max: hpOf(target).max },
      );
    const first = Math.sign(out.speed - back.speed) * (field.trickRoom ? -1 : 1);
    return { out: best(out, foe), in: best(back, mine), first };
  }

  private megaOf(speciesId: number, item: number, moves: readonly number[]): number | null {
    const own = this.db.megas.get(speciesId)?.get(item);
    if (own) return own;
    const forms = this.loaded()?.megas?.[speciesId] ?? [];
    return forms.find(([by]) => (by < 0 ? moves.includes(-by) : by === item))?.[1] ?? null;
  }

  private fromSave(parsed: ParsedPokemon, place: 'team' | 'box'): Entrant {
    const mon = Pokemon.fromParsed(parsed, this.db);
    return {
      key: keyOf(parsed),
      speciesId: parsed.speciesId,
      megaId: this.megaOf(parsed.speciesId, parsed.heldItem, parsed.moves),
      name: mon.nickname,
      shiny: mon.isShiny,
      place,
      level: mon.level ?? 1,
      nature: mon.nature ? this.db.natures.indexOf(mon.nature) : 0,
      ability: mon.ability?.id ?? 0,
      item: parsed.heldItem,
      moves: parsed.moves,
      ivs: parsed.ivs,
      evs: this.save()?.evsDisabled ? NO_EVS : parsed.evs,
      ...(this.redux() ? { parsed } : {}),
    };
  }
}
