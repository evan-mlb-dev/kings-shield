import { computed, effect, Injectable, signal } from '@angular/core';
import { ParsedPokemon, ParsedSave } from '../services/save-file-parser';

const CACHE_KEY = 'king_shield_save';
const CACHE_VERSION = 2;

export const MAX_TEAM_SIZE = 6;

export function pokemonKey(p: ParsedPokemon): string {
  return `${p.personality}-${p.trainerId}-${p.secretId}${p.twin ? `~${p.twin}` : ''}`;
}

const contentOf = (p: ParsedPokemon) =>
  [p.personality, p.trainerId, p.secretId, p.speciesId, p.experience, p.nickname]
    .concat(Object.values(p.ivs))
    .join();
const placeOf = (p: ParsedPokemon) => [p.location, p.box, p.slot].join();
/** What an evolution or a new place in the PC leaves as it is */
const originOf = (p: ParsedPokemon) => [p.metLocation, ...Object.values(p.ivs)].join();

/**
 * The games, cheats and the Save Editor can give two Pokémon the same personality: without a number
 * to tell them apart, one hides the other. Those of the same save before an edit keep theirs.
 */
export function markTwins(save: ParsedSave, before?: ParsedSave | null): void {
  let mons = [...save.team, ...save.pc];
  const left = new Set(before ? [...before.team, ...before.pc] : []);
  const ordered: ParsedPokemon[] = [];
  const same = (p: ParsedPokemon) => `${placeOf(p)} ${contentOf(p)}`;
  // Untouched, then moved, then edited where it is
  for (const by of before ? [same, contentOf, placeOf] : []) {
    const known = new Map<string, ParsedPokemon[]>();
    for (const p of left) known.set(by(p), [...(known.get(by(p)) ?? []), p]);
    mons = mons.filter((mon) => {
      const old = known.get(by(mon))?.shift();
      if (!old) return true;
      left.delete(old);
      mon.twin = old.twin;
      ordered.push(mon);
      return false;
    });
  }
  ordered.push(...mons.sort((a, b) => originOf(a).localeCompare(originOf(b))));
  const taken = new Set<string>();
  for (const mon of ordered) {
    while (taken.has(pokemonKey(mon))) mon.twin = (mon.twin ?? 0) + 1;
    if (!mon.twin) delete mon.twin;
    taken.add(pokemonKey(mon));
  }
}

@Injectable({
  providedIn: 'root',
})
export class GameStateService {
  readonly saveName = signal<string | null>(null);
  /** Full parser output, as read from the save file */
  readonly pkmnData = signal<ParsedSave | null>(null);

  private readonly _loads = signal(0);
  /** Saves loaded so far: unlike an edit, a new one may be further in the game */
  readonly loads = this._loads.asReadonly();

  private readonly _team = signal<ParsedPokemon[]>([]);
  readonly team = this._team.asReadonly();

  /** Every Pokémon of the save: party + PC */
  private readonly all = computed<ParsedPokemon[]>(() => {
    const data = this.pkmnData();
    return data ? [...data.team, ...data.pc] : [];
  });

  private readonly _faintedKeys = signal<ReadonlySet<string>>(new Set());

  private readonly _lockedKeys = signal<ReadonlySet<string>>(new Set());
  readonly lockedKeys = this._lockedKeys.asReadonly();

  private readonly _resetKeys = signal<readonly string[] | null>(null);
  readonly hasCustomReset = computed(() => this._resetKeys() !== null);

  /** Fainted Pokémon of the current save */
  readonly fainted = computed<ParsedPokemon[]>(() => {
    const keys = this._faintedKeys();
    return this.all().filter((p) => keys.has(pokemonKey(p)));
  });

  readonly pc = computed<ParsedPokemon[]>(() => {
    const inTeam = new Set(this._team().map(pokemonKey));
    const fainted = this._faintedKeys();
    return this.all().filter((p) => !inTeam.has(pokemonKey(p)) && !fainted.has(pokemonKey(p)));
  });

  readonly boxNames = computed<string[]>(() => this.pkmnData()?.boxNames ?? []);

  readonly playerName = computed(() => this.pkmnData()?.trainerName || 'Player');
  readonly isTeamFull = computed(() => this._team().length >= MAX_TEAM_SIZE);

  constructor() {
    this.hydrate();
    effect(() =>
      this.persist(
        this.saveName(),
        this.pkmnData(),
        this._team(),
        this._faintedKeys(),
        this._lockedKeys(),
        this._resetKeys(),
      ),
    );
  }

  setSaveName(name: string): void {
    this.saveName.set(name);
  }

  setPkmnData(data: ParsedSave): void {
    markTwins(data);
    this._loads.update((count) => count + 1);
    this.pkmnData.set(data);
    this._team.set(data.team.slice(0, MAX_TEAM_SIZE));
  }

  replaceSaveData(data: ParsedSave, renamed: ReadonlyMap<string, string>): void {
    const map = (key: string) => renamed.get(key) ?? key;
    const remap = (keys: ReadonlySet<string>) => new Set([...keys].map(map));
    const byKey = new Map([...data.team, ...data.pc].map((p) => [pokemonKey(p), p]));
    const team = this._team()
      .map((p) => byKey.get(map(pokemonKey(p))))
      .filter((p): p is ParsedPokemon => !!p);
    this.pkmnData.set(data);
    this._team.set(team);
    this._faintedKeys.update(remap);
    this._lockedKeys.update(remap);
    this._resetKeys.update((keys) => keys?.map(map) ?? null);
  }

  addToTeam(mon: ParsedPokemon, index = this._team().length): void {
    const key = pokemonKey(mon);
    this._team.update((team) => {
      if (team.some((p) => pokemonKey(p) === key)) return team;
      const next = [...team];
      const at = Math.max(0, Math.min(index, next.length));
      if (next.length >= MAX_TEAM_SIZE) {
        let slot = Math.min(at, next.length - 1);
        while (slot >= 0 && this.isLocked(next[slot])) slot--;
        if (slot < 0) return team;
        next[slot] = mon;
      } else {
        next.splice(at, 0, mon);
      }
      return next;
    });
  }

  placeInTeam(mon: ParsedPokemon, slot: number): void {
    const key = pokemonKey(mon);
    this._team.update((team) => {
      if (team.some((p) => pokemonKey(p) === key)) return team;
      if (slot < 0 || slot >= MAX_TEAM_SIZE) return team;
      if (slot < team.length && this.isLocked(team[slot])) return team;
      const next = [...team];
      if (slot < next.length) next[slot] = mon;
      else next.push(mon);
      return next;
    });
  }

  swapInTeam(from: number, to: number): void {
    this._team.update((team) => {
      if (from === to || from < 0 || from >= team.length || to < 0) return team;
      if (this.isLocked(team[from]) || (to < team.length && this.isLocked(team[to]))) return team;
      const next = [...team];
      if (to < next.length) {
        [next[from], next[to]] = [next[to], next[from]];
      } else {
        next.push(...next.splice(from, 1));
      }
      return next;
    });
  }

  removeFromTeam(mon: ParsedPokemon): void {
    if (this.isLocked(mon)) return;
    const key = pokemonKey(mon);
    this._team.update((team) => team.filter((p) => pokemonKey(p) !== key));
  }

  isLocked(mon: ParsedPokemon): boolean {
    return this._lockedKeys().has(pokemonKey(mon));
  }

  /** Locks / unlocks a team member */
  toggleLock(mon: ParsedPokemon): void {
    const key = pokemonKey(mon);
    if (!this._team().some((p) => pokemonKey(p) === key)) return;
    this._lockedKeys.update((keys) => {
      const next = new Set(keys);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  moveInTeam(from: number, to: number): void {
    this._team.update((team) => {
      if (from === to || from < 0 || from >= team.length) return team;
      const next = [...team];
      const [mon] = next.splice(from, 1);
      next.splice(Math.max(0, Math.min(to, next.length)), 0, mon);
      return next;
    });
  }

  clearTeam(): void {
    this._team.update((team) => team.filter((p) => this.isLocked(p)));
  }

  setTeam(team: readonly ParsedPokemon[]): void {
    // A whole new team: previous locks no longer apply
    this._lockedKeys.set(new Set());
    this._team.set(team.slice(0, MAX_TEAM_SIZE));
  }

  faint(mon: ParsedPokemon): void {
    if (this.isLocked(mon)) return;
    const key = pokemonKey(mon);
    this.removeFromTeam(mon);
    this._faintedKeys.update((keys) => new Set(keys).add(key));
  }

  endRun(): void {
    this._faintedKeys.set(new Set());
    this._lockedKeys.set(new Set());
    this._resetKeys.set(null);
  }

  forceFaint(mon: ParsedPokemon): void {
    const key = pokemonKey(mon);
    this._lockedKeys.update((keys) => {
      const next = new Set(keys);
      next.delete(key);
      return next;
    });
    this.faint(mon);
  }

  revive(mon: ParsedPokemon): void {
    const key = pokemonKey(mon);
    this._faintedKeys.update((keys) => {
      const next = new Set(keys);
      next.delete(key);
      return next;
    });
  }

  isFainted(mon: ParsedPokemon): boolean {
    return this._faintedKeys().has(pokemonKey(mon));
  }

  setResetTeam(team: readonly ParsedPokemon[]): void {
    this._resetKeys.set(team.map(pokemonKey));
  }

  private readonly resetResult = computed<ParsedPokemon[]>(() => {
    const locked = this._team().filter((p) => this.isLocked(p));
    const lockedKeys = new Set(locked.map(pokemonKey));
    const resetKeys = this._resetKeys();
    const byKey = new Map(this.all().map((p) => [pokemonKey(p), p]));
    const base = resetKeys
      ? resetKeys.map((k) => byKey.get(k)).filter((p): p is ParsedPokemon => !!p)
      : (this.pkmnData()?.team ?? []);
    const fainted = this._faintedKeys();
    const rest = base.filter((p) => !lockedKeys.has(pokemonKey(p)) && !fainted.has(pokemonKey(p)));
    return [...locked, ...rest].slice(0, MAX_TEAM_SIZE);
  });

  readonly isTeamModified = computed(() => {
    const team = this._team();
    const target = this.resetResult();
    return (
      team.length !== target.length || team.some((p, i) => pokemonKey(p) !== pokemonKey(target[i]))
    );
  });

  resetTeam(): void {
    this._team.set(this.resetResult());
  }

  clear(): void {
    this.saveName.set(null);
    this.pkmnData.set(null);
    this._team.set([]);
    this._faintedKeys.set(new Set());
    this._lockedKeys.set(new Set());
    this._resetKeys.set(null);
    try {
      localStorage.removeItem(CACHE_KEY);
    } catch (error) {
      console.warn('Could not clear the cached save (storage unavailable):', error);
    }
  }

  private hydrate(): void {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return;

      const cached = JSON.parse(raw);
      if (cached.version !== CACHE_VERSION) {
        console.warn(
          `Cached save ignored: version ${cached.version} does not match expected ${CACHE_VERSION}.`,
        );
        return;
      }

      const data: ParsedSave = cached.data;
      markTwins(data);
      const byKey = new Map([...data.team, ...data.pc].map((p) => [pokemonKey(p), p]));
      const team = (cached.teamKeys as string[])
        .map((k) => byKey.get(k))
        .filter((p): p is ParsedPokemon => !!p);

      this.saveName.set(cached.saveName);
      this.pkmnData.set(data);
      this._team.set(team.slice(0, MAX_TEAM_SIZE));
      this._faintedKeys.set(new Set((cached.faintedKeys as string[] | undefined) ?? []));
      this._lockedKeys.set(new Set((cached.lockedKeys as string[] | undefined) ?? []));
      this._resetKeys.set((cached.resetKeys as string[] | undefined) ?? null);
    } catch (error) {
      console.error('Failed to restore the cached save, starting empty:', error);
    }
  }

  private persist(
    saveName: string | null,
    data: ParsedSave | null,
    team: ParsedPokemon[],
    faintedKeys: ReadonlySet<string>,
    lockedKeys: ReadonlySet<string>,
    resetKeys: readonly string[] | null,
  ): void {
    try {
      if (!saveName || !data) return;
      localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({
          version: CACHE_VERSION,
          saveName,
          data,
          teamKeys: team.map(pokemonKey),
          faintedKeys: [...faintedKeys],
          lockedKeys: [...lockedKeys],
          // Optional field: older caches reset to the save's party
          resetKeys,
        }),
      );
    } catch (error) {
      console.warn('Could not cache the save (storage full or blocked):', error);
    }
  }
}
