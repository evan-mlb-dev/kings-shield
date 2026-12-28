import { inject, Injectable, signal } from '@angular/core';
import { PokemonDb } from '../models/pokemon/pokemon-db';
import type { GameId } from '../services/save-file-parser';
import type { Place } from '../shared/encounters';
import { type RomGame, romPlaces } from '../shared/rom-encounters';

const STORAGE_KEY = 'king_shield_rom_encounters';

type Tables = Place['tables'];

/** Games without a randomizer of their own: an outside program changes the ROM, not the save */
export const ROM_RANDOMIZED: readonly GameId[] = [
  'renegade-platinum',
  'run-and-bun',
  'emerald-kaizo',
  'emerald-seaglass',
  'soul-gold',
];

/** The places that only have gifts come last: the ROM is not read for them */
const wild = (places: readonly Place[]) =>
  places.filter(({ tables }) => Object.keys(tables).length);

function read(): Partial<Record<GameId, Tables[]>> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
  } catch {
    return {};
  }
}

/** The wild Pokémon of the player's own randomized ROM. The ROM is read here and never sent */
@Injectable({ providedIn: 'root' })
export class RomEncounters {
  private readonly db = inject(PokemonDb);
  private readonly tables = signal(read());

  /** The places of the game with what that ROM puts in them; null: no ROM read */
  placesOf(game: GameId): Place[] | null {
    const tables = this.tables()[game];
    // Kept by an older version of the site: the places may have changed since
    if (tables?.length !== wild(this.db.encounters).length) return null;
    return this.db.encounters.map((place, i) => ({ ...place, tables: tables[i] ?? {} }));
  }

  /** Whether it is a ROM of this game */
  async load(file: Blob, game: GameId): Promise<boolean> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const usual = wild(this.db.encounters);
    const found = romPlaces(bytes, game as RomGame, (id) => this.db.hasLocation(id));
    if (found.length !== usual.length || found.some((p, i) => p.area !== usual[i].area))
      return false;
    this.set(
      game,
      found.map((place) => place.tables),
    );
    return true;
  }

  forget(game: GameId): void {
    this.set(game, undefined);
  }

  private set(game: GameId, tables: Tables[] | undefined): void {
    this.tables.update((all) => ({ ...all, [game]: tables }));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.tables()));
    } catch {
      // Storage unavailable: only lasts for this visit
    }
  }
}
