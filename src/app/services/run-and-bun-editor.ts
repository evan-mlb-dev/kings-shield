import {
  experienceForLevel,
  type GrowthRate,
  levelFromExperience,
  MAX_LEVEL,
} from '../shared/experience';
import { ORDERS, PARTY, PARTY_COUNT } from './run-and-bun-parser';
import {
  type AbilityChoice,
  checkSpread,
  computeStats,
  encodeText,
  findPersonality,
  isOwner,
  isShinyPersonality,
  MAX_FRIENDSHIP,
  MonBytes,
  natureOf,
  type Owner,
  PC_FULL,
  range,
  SaveEditError,
  SaveEditor,
  SPREAD_ORDER,
  withIvs,
} from './save-editor';
import type { ParsedPokemon, ParsedSave, Stats } from './save-file-parser';

const PARTY_MON_SIZE = 100;
const BOX_MON_SIZE = 80;
const SLOTS_PER_BOX = 30;
const NICKNAME_LENGTH = 10;
const OT_NAME_LENGTH = 7;
const BATTLE_STATS = ['atk', 'def', 'spe', 'spa', 'spd'] as const;

/** Offsets in a decrypted Pokémon, its data in the order Growth / Attacks / EVs / Misc */
export const MON = {
  otId: 0x04,
  nickname: 0x08,
  otName: 0x14,
  markings: 0x1b,
  checksum: 0x1c,
  species: 0x20,
  heldItem: 0x22,
  experience: 0x24,
  ppBonuses: 0x28,
  friendship: 0x29,
  moves: 0x2c,
  pp: 0x34,
  evs: 0x38,
  pokerus: 0x44,
  /** Level, game and ball it was caught in */
  origins: 0x46,
  ivWord: 0x48,
  /** Bits 29-30: which ability of its species, 2 for the hidden one */
  ribbons: 0x4c,
  status: 0x50,
  level: 0x54,
  mail: 0x55,
  currentHp: 0x56,
  maxHp: 0x58,
  /** atk, def, spe, spa, spd: u16 each */
  stats: 0x5a,
} as const;
const ABILITY_BITS = 29;

/** Decrypted copy of a stored Pokémon; null when its checksum is wrong */
export function decodeMon(stored: Uint8Array): Uint8Array | null {
  const plain = stored.slice();
  const view = new DataView(plain.buffer);
  const key = (view.getUint32(0, true) ^ view.getUint32(MON.otId, true)) >>> 0;
  const order = ORDERS[view.getUint32(0, true) % 24];
  const source = new DataView(stored.buffer, stored.byteOffset, stored.length);
  let sum = 0;
  for (let j = 0; j < 4; j++) {
    const to = 0x20 + 12 * 'GAEM'.indexOf(order[j]);
    for (let w = 0; w < 3; w++) {
      const word = (source.getUint32(0x20 + 12 * j + 4 * w, true) ^ key) >>> 0;
      view.setUint32(to + 4 * w, word, true);
      sum += (word & 0xffff) + (word >>> 16);
    }
  }
  return (sum & 0xffff) === view.getUint16(MON.checksum, true) ? plain : null;
}

/** Encrypted copy of a decrypted Pokémon, with its checksum */
export function encodeMon(plain: Uint8Array): Uint8Array {
  if (plain.every((b) => b === 0)) return plain.slice();
  const stored = plain.slice();
  const source = new DataView(plain.buffer, plain.byteOffset, plain.length);
  const view = new DataView(stored.buffer);
  const key = (source.getUint32(0, true) ^ source.getUint32(MON.otId, true)) >>> 0;
  const order = ORDERS[source.getUint32(0, true) % 24];
  let sum = 0;
  for (let j = 0; j < 4; j++) {
    const from = 0x20 + 12 * 'GAEM'.indexOf(order[j]);
    for (let w = 0; w < 3; w++) {
      const word = source.getUint32(from + 4 * w, true);
      sum += (word & 0xffff) + (word >>> 16);
      view.setUint32(0x20 + 12 * j + 4 * w, (word ^ key) >>> 0, true);
    }
  }
  view.setUint16(MON.checksum, sum & 0xffff, true);
  return stored;
}

function monBytes(data: Uint8Array): MonBytes {
  return new MonBytes(new DataView(data.buffer, data.byteOffset, data.length), range(data.length));
}

/** Edits a Run & Bun save: the Emerald layout, Pokémon encrypted (see run-and-bun-parser) */
export class RunAndBunEditor extends SaveEditor {
  /** How many bits hold each of these: what is above them is kept */
  protected readonly bits: Readonly<
    Record<'species' | 'heldItem' | 'experience' | 'moves' | 'pp', number>
  > = { species: 16, heldItem: 16, experience: 32, moves: 16, pp: 8 };
  protected readonly boxes: number = 14;
  protected readonly pcFirstSection: number = 5;
  protected readonly sectionDataSize: number = 0xf80;
  protected readonly nicknameLength: number = NICKNAME_LENGTH;

  override growthRate(mon: ParsedPokemon): GrowthRate | null {
    return this.lookup.species.get(mon.speciesId)?.growthRate ?? null;
  }

  override setLevel(mon: ParsedPokemon, level: number): void {
    const target = Math.max(1, Math.min(MAX_LEVEL, Math.round(level)));
    this.edit(mon, (bytes) => {
      this.setExperience(bytes, experienceForLevel(this.rateOf(mon.speciesId), target));
      if (mon.location === 'party') bytes.setU8(MON.level, target);
      return mon;
    });
  }

  override setNatureAndShiny(
    mon: ParsedPokemon,
    change: { nature?: number; shiny?: boolean },
  ): ParsedPokemon {
    const nature = change.nature ?? mon.personality % 25;
    const shiny = change.shiny ?? mon.isShiny;
    if (!Number.isInteger(nature) || nature < 0 || nature > 24) {
      throw new SaveEditError(`Unknown nature #${nature}.`);
    }
    if (nature === mon.personality % 25 && shiny === mon.isShiny) return mon;
    const isUnown = this.lookup.species.get(mon.speciesId)?.name.startsWith('Unown') ?? false;
    return this.edit(mon, (bytes) => {
      // The low byte, and the gender with it, is kept
      const personality = findPersonality(mon, nature, shiny, isUnown);
      bytes.setU32(0, personality);
      return { ...mon, personality, isShiny: shiny };
    });
  }

  override setTrainerId(mon: ParsedPokemon, trainerId: number, secretId: number): ParsedPokemon {
    for (const id of [trainerId, secretId]) {
      if (!Number.isInteger(id) || id < 0 || id > 0xffff) {
        throw new SaveEditError('A trainer ID is a number from 0 to 65535.');
      }
    }
    if (trainerId === mon.trainerId && secretId === mon.secretId) return mon;
    const edited = this.edit(mon, (bytes) => {
      bytes.setU32(MON.otId, ((secretId << 16) | trainerId) >>> 0);
      const isShiny = this.shinyWith(bytes, trainerId, secretId);
      return { ...mon, trainerId, secretId, isShiny };
    });
    return this.setNatureAndShiny(edited, { shiny: mon.isShiny });
  }

  override setNickname(mon: ParsedPokemon, name: string): ParsedPokemon {
    const encoded = encodeText(name, this.nicknameLength);
    if (!encoded || !name.trim()) {
      throw new SaveEditError(
        `"${name}" cannot be a nickname: 1 to ${this.nicknameLength} letters, digits, spaces or simple symbols.`,
      );
    }
    if (name === mon.nickname) return mon;
    return this.edit(mon, (bytes) => {
      this.writeNickname(bytes, encoded);
      return { ...mon, nickname: name };
    });
  }

  override setFriendship(mon: ParsedPokemon, friendship: number): ParsedPokemon {
    if (!Number.isInteger(friendship) || friendship < 0 || friendship > MAX_FRIENDSHIP) {
      throw new SaveEditError(`Friendship must be between 0 and ${MAX_FRIENDSHIP}.`);
    }
    return this.edit(mon, (bytes) => {
      bytes.setU8(MON.friendship, friendship);
      return { ...mon, friendship };
    });
  }

  // shortcut: the ball numbering of Run & Bun is not known, read it from a save with several balls
  override setBall(..._change: [mon: ParsedPokemon, ball: number]): ParsedPokemon {
    throw new SaveEditError('The ball cannot be changed in Run & Bun yet.');
  }

  override setHeldItem(mon: ParsedPokemon, itemId: number): ParsedPokemon {
    if (itemId !== 0 && !this.lookup.items.has(itemId)) {
      throw new SaveEditError(`Unknown item #${itemId}.`);
    }
    return this.edit(mon, (bytes) => {
      this.setLow16(bytes, MON.heldItem, this.bits.heldItem, itemId);
      return { ...mon, heldItem: itemId };
    });
  }

  override setSpread(mon: ParsedPokemon, ivs: Stats, evs: Stats): ParsedPokemon {
    checkSpread(mon, ivs, evs);
    return this.edit(mon, (bytes) => {
      SPREAD_ORDER.forEach((key, i) => bytes.setU8(MON.evs + i, evs[key]));
      bytes.setU32(MON.ivWord, withIvs(bytes.getU32(MON.ivWord), ivs));
      return { ...mon, ivs: { ...ivs }, evs: { ...evs } };
    });
  }

  /** The save holds the ability number itself: the personality stays */
  override setAbility(mon: ParsedPokemon, ability: AbilityChoice): ParsedPokemon {
    const abilityIds = this.lookup.species.get(mon.speciesId)?.abilityIds ?? [];
    if (![0, 1, 2].includes(ability) || !abilityIds[ability === 2 ? 0 : 1 + ability]) {
      throw new SaveEditError('This species does not have this ability.');
    }
    return this.edit(mon, (bytes) => {
      const ribbons = bytes.getU32(MON.ribbons) & ~(3 << ABILITY_BITS);
      bytes.setU32(MON.ribbons, (ribbons | (ability << ABILITY_BITS)) >>> 0);
      return { ...mon, abilitySlot: ability === 1 ? 1 : 0, hiddenAbility: ability === 2 };
    });
  }

  override setSpecies(mon: ParsedPokemon, speciesId: number): ParsedPokemon {
    const from = this.lookup.species.get(mon.speciesId);
    const to = this.lookup.species.get(speciesId);
    if (!to) throw new SaveEditError(`Unknown species #${speciesId}.`);
    if (speciesId === mon.speciesId) return mon;
    return this.edit(mon, (bytes) => {
      const level = this.levelOf(mon, bytes);
      this.setLow16(bytes, MON.species, this.bits.species, speciesId);
      const edited: ParsedPokemon = { ...mon, speciesId };
      // Same level under the new experience curve
      const rate = this.rateOf(speciesId);
      if (rate !== this.rateOf(mon.speciesId)) {
        edited.experience = experienceForLevel(rate, level);
        this.setExperience(bytes, edited.experience);
      }
      if (from && mon.nickname.trim().toLowerCase() === from.name.toLowerCase()) {
        const upper = mon.nickname === mon.nickname.toUpperCase();
        const name = upper ? to.name.toUpperCase() : to.name;
        const encoded = encodeText(name, this.nicknameLength);
        if (encoded) {
          this.writeNickname(bytes, encoded);
          edited.nickname = name;
        }
      }
      return edited;
    });
  }

  override setMoves(mon: ParsedPokemon, moves: readonly number[]): void {
    const ids = moves.filter((id) => id > 0);
    if (ids.length === 0) throw new SaveEditError('A Pokémon needs at least one move.');
    if (ids.length > 4) throw new SaveEditError('A Pokémon knows at most 4 moves.');
    if (new Set(ids).size !== ids.length) throw new SaveEditError('The same move appears twice.');
    for (const id of ids) {
      if (!this.lookup.moves.has(id)) throw new SaveEditError(`Unknown move #${id}.`);
    }
    this.edit(mon, (bytes) => {
      let bonuses = bytes.getU8(MON.ppBonuses);
      for (let i = 0; i < 4; i++) {
        const id = ids[i] ?? 0;
        if (this.moveAt(bytes, i) === id) continue;
        this.setLow16(bytes, MON.moves + i * 2, this.bits.moves, id);
        this.setPp(bytes, i, id ? this.lookup.moves.get(id)!.basePp : 0);
        bonuses &= ~(0b11 << (i * 2));
      }
      bytes.setU8(MON.ppBonuses, bonuses);
      return mon;
    });
  }

  override setParty(team: readonly ParsedPokemon[], save: ParsedSave): void {
    if (team.length < 1 || team.length > 6) {
      throw new SaveEditError('The team needs 1 to 6 Pokémon.');
    }
    // By slot: another one may have the same personality
    const staying = new Set(team.map((p) => (p.location === 'party' ? p.slot : 0)));
    const party = team.map((mon) =>
      mon.location === 'party' ? this.plain(mon) : this.joinParty(mon),
    );
    // The PC format is the start of the party one
    const leaving = save.team
      .filter((p) => !staying.has(p.slot))
      .map((mon) => this.plain(mon).slice(0, BOX_MON_SIZE));

    const free: number[] = [];
    for (const mon of team.filter((p) => p.location === 'box')) {
      const index = this.indexOf(mon);
      this.writeMon(this.boxOffsets(index), new Uint8Array(BOX_MON_SIZE));
      free.push(index);
    }
    for (let k = 0; k < this.boxes * SLOTS_PER_BOX && free.length < leaving.length; k++) {
      if (!free.includes(k) && this.isEmpty(k)) free.push(k);
    }
    if (free.length < leaving.length) {
      throw new SaveEditError('The PC is full: no room for the Pokémon leaving the team.');
    }
    leaving.forEach((data, i) => this.writeMon(this.boxOffsets(free[i]), data));

    for (let slot = 0; slot < 6; slot++) {
      const data = party[slot] ?? new Uint8Array(PARTY_MON_SIZE);
      this.writeMon(this.partyOffsets(slot + 1), data);
    }
    this.writer.view.setUint32(this.writer.sectionOffset(1) + PARTY_COUNT, team.length, true);
  }

  override insertCopy(model: ParsedPokemon, personality: number, owner: Owner): void {
    const data = this.plain(model).slice(0, BOX_MON_SIZE);
    const bytes = monBytes(data);
    bytes.setU32(0, personality);
    bytes.setU32(MON.otId, ((owner.secretId << 16) | owner.trainerId) >>> 0);
    if (!isOwner(model, owner)) {
      encodeText(owner.trainerName, OT_NAME_LENGTH)?.forEach((b, i) =>
        bytes.setU8(MON.otName + i, b),
      );
    }
    bytes.setU8(MON.markings, 0);
    bytes.setU8(MON.pokerus, 0);
    bytes.setU8(MON.ppBonuses, 0);
    for (let k = 0; k < this.boxes * SLOTS_PER_BOX; k++) {
      if (!this.isEmpty(k)) continue;
      this.writeMon(this.boxOffsets(k), data);
      return;
    }
    throw new SaveEditError(PC_FULL);
  }

  override canStore(): boolean {
    return true;
  }

  /** A PC Pokémon as it joins the party: healed, as the game does */
  private joinParty(mon: ParsedPokemon): Uint8Array {
    const party = new Uint8Array(PARTY_MON_SIZE);
    party.set(this.plain(mon));
    const bytes = monBytes(party);
    const ups = bytes.getU8(MON.ppBonuses);
    for (let i = 0; i < 4; i++) {
      const pp = this.lookup.moves.get(this.moveAt(bytes, i))?.basePp ?? 0;
      this.setPp(bytes, i, Math.floor((pp * (5 + ((ups >> (2 * i)) & 3))) / 5));
    }
    bytes.setU8(MON.level, levelFromExperience(this.rateOf(mon.speciesId), mon.experience));
    bytes.setU8(MON.mail, 0xff);
    this.heal(bytes);
    this.refreshStats(bytes, mon);
    bytes.setU16(MON.currentHp, bytes.getU16(MON.maxHp));
    return party;
  }

  /** What else a game keeps of the health of a Pokémon in the PC */
  protected heal(_bytes: MonBytes): void {
    // Nothing here
  }

  protected writeNickname(bytes: MonBytes, encoded: readonly number[]): void {
    encoded.forEach((b, i) => bytes.setU8(MON.nickname + i, b));
  }

  /** Whether it is shiny with these IDs */
  protected shinyWith(bytes: MonBytes, trainerId: number, secretId: number): boolean {
    return isShinyPersonality(bytes.getU32(0), trainerId, secretId);
  }

  private moveAt(bytes: MonBytes, slot: number): number {
    return bytes.getU16(MON.moves + slot * 2) & (2 ** this.bits.moves - 1);
  }

  private setLow16(bytes: MonBytes, at: number, bits: number, value: number): void {
    bytes.setU16(at, (bytes.getU16(at) & ~(2 ** bits - 1)) | value);
  }

  private setPp(bytes: MonBytes, slot: number, pp: number): void {
    const at = MON.pp + slot;
    bytes.setU8(at, (bytes.getU8(at) & ~(2 ** this.bits.pp - 1)) | pp);
  }

  private setExperience(bytes: MonBytes, experience: number): void {
    const size = 2 ** this.bits.experience;
    const above = Math.floor(bytes.getU32(MON.experience) / size) * size;
    bytes.setU32(MON.experience, above + experience);
  }

  private isEmpty(index: number): boolean {
    const stored = this.load(this.boxOffsets(index));
    return stored.subarray(0, 8).every((b) => b === 0);
  }

  private rateOf(speciesId: number): GrowthRate {
    const species = this.lookup.species.get(speciesId);
    if (!species?.growthRate) throw new SaveEditError(`Unknown species #${speciesId}.`);
    return species.growthRate;
  }

  private levelOf(mon: ParsedPokemon, bytes: MonBytes): number {
    return mon.location === 'party'
      ? bytes.getU8(MON.level)
      : levelFromExperience(this.rateOf(mon.speciesId), mon.experience);
  }

  /** Decrypts a Pokémon, changes it, works its party stats out again and stores it */
  protected edit(mon: ParsedPokemon, change: (bytes: MonBytes) => ParsedPokemon): ParsedPokemon {
    const data = this.plain(mon);
    const bytes = monBytes(data);
    const edited = change(bytes);
    if (mon.location === 'party') this.refreshStats(bytes, edited);
    this.writeMon(this.byteOffsets(mon), data);
    return edited;
  }

  private refreshStats(bytes: MonBytes, mon: ParsedPokemon): void {
    const species = this.lookup.species.get(mon.speciesId);
    if (!species) throw new SaveEditError(`Unknown species #${mon.speciesId}.`);
    const stats = computeStats(
      species.baseStats,
      mon.ivs,
      mon.evs,
      bytes.getU8(MON.level),
      this.lookup.natures[natureOf(mon)] ?? null,
      species.name === 'Shedinja',
    );
    const lost = bytes.getU16(MON.maxHp) - bytes.getU16(MON.currentHp);
    const fainted = bytes.getU16(MON.currentHp) === 0;
    bytes.setU16(MON.maxHp, stats.hp);
    bytes.setU16(MON.currentHp, fainted ? 0 : Math.max(1, stats.hp - lost));
    BATTLE_STATS.forEach((stat, i) => bytes.setU16(MON.stats + i * 2, stats[stat]));
  }

  /** Decrypted bytes of a Pokémon, checked against its personality value */
  private plain(mon: ParsedPokemon): Uint8Array {
    const data = this.readMon(this.byteOffsets(mon));
    if (!data || monBytes(data).getU32(0) !== mon.personality >>> 0) {
      throw new SaveEditError('This Pokémon is not where expected in the save: was it moved?');
    }
    return data;
  }

  /** A Pokémon decrypted, its data in the order of MON; null when its checksum is wrong */
  protected readMon(offsets: readonly number[]): Uint8Array | null {
    return decodeMon(this.load(offsets));
  }

  protected writeMon(offsets: readonly number[], plain: Uint8Array): void {
    this.store(offsets, encodeMon(plain));
  }

  protected load(offsets: readonly number[]): Uint8Array {
    return Uint8Array.from(offsets, (o) => this.writer.bytes[o]);
  }

  protected store(offsets: readonly number[], data: Uint8Array): void {
    offsets.forEach((o, i) => (this.writer.bytes[o] = data[i]));
  }

  private indexOf(mon: ParsedPokemon): number {
    return ((mon.box ?? 1) - 1) * SLOTS_PER_BOX + mon.slot - 1;
  }

  protected partyOffsets(slot: number): number[] {
    const start = this.writer.sectionOffset(1) + PARTY + (slot - 1) * PARTY_MON_SIZE;
    return range(PARTY_MON_SIZE).map((i) => start + i);
  }

  /** A PC Pokémon can sit across two sections */
  protected boxOffsets(index: number): number[] {
    return range(BOX_MON_SIZE).map((i) => {
      const position = 4 + index * BOX_MON_SIZE + i;
      const section = this.pcFirstSection + Math.floor(position / this.sectionDataSize);
      return this.writer.sectionOffset(section) + (position % this.sectionDataSize);
    });
  }

  /** A read-only copy: changes go through edit */
  protected override locate(mon: ParsedPokemon): MonBytes {
    return monBytes(this.plain(mon));
  }

  protected override byteOffsets(mon: ParsedPokemon): number[] {
    return mon.location === 'party'
      ? this.partyOffsets(mon.slot)
      : this.boxOffsets(this.indexOf(mon));
  }
}
