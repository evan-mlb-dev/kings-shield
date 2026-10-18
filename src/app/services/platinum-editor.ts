import {
  experienceForLevel,
  type GrowthRate,
  levelFromExperience,
  MAX_LEVEL,
} from '../shared/experience';
import {
  BOX_COUNT,
  BOX_MON_SIZE,
  decodeMon,
  encodeMon,
  encodePlatinumText,
  GENERAL,
  MON,
  NICKNAME_LENGTH,
  NICKNAMED,
  PARTY,
  PARTY_COUNT,
  PARTY_MON_SIZE,
  PC_MONS,
  SLOTS_PER_BOX,
  STORAGE,
  storedSpecies,
  TRAINER_ID,
} from './platinum-format';
import { PLATINUM_BALL_COUNT } from '../shared/balls';
import {
  type AbilityChoice,
  checkSpread,
  computeStats,
  findPersonality,
  isOwner,
  isShinyPersonality,
  MAX_FRIENDSHIP,
  MonBytes,
  type Owner,
  PC_FULL,
  range,
  SaveEditError,
  SaveEditor,
  SPREAD_ORDER,
  withIvs,
  writableName,
} from './save-editor';
import type { ParsedPokemon, ParsedSave, Stats } from './save-file-parser';

const OT_NAME_LENGTH = 7;
/**
 * [offset, size] of what a copy does not keep: markings, contest stats and ribbons, moves, form and gender
 * (worked out again by the game), egg dates and places, Pokérus
 */
const OF_THE_MODEL = [
  [0x16, 1],
  [0x1e, 10],
  [MON.moves, 16],
  [0x3c, 5],
  [0x44, 2],
  [0x60, 8],
  [0x78, 3],
  [0x7e, 2],
  [0x82, 1],
] as const;

const BATTLE_STATS = ['atk', 'def', 'spe', 'spa', 'spd'] as const;

function checkTrainerId(...ids: number[]): void {
  if (ids.some((id) => !Number.isInteger(id) || id < 0 || id > 0xffff)) {
    throw new SaveEditError('A trainer ID is a number from 0 to 65535.');
  }
}

/** Edits a Renegade Platinum save: same operations, encrypted Pokémon (see platinum-format) */
export class PlatinumEditor extends SaveEditor {
  override growthRate(mon: ParsedPokemon): GrowthRate | null {
    return this.lookup.species.get(mon.speciesId)?.growthRate ?? null;
  }

  override setLevel(mon: ParsedPokemon, level: number): void {
    const target = Math.max(1, Math.min(MAX_LEVEL, Math.round(level)));
    this.edit(mon, (bytes) => {
      bytes.setU32(MON.experience, experienceForLevel(this.rateOf(mon.speciesId), target));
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
    return this.edit(mon, (bytes) => {
      // The low byte is kept, and the gender and ability slot with it
      const personality = findPersonality(mon, nature, shiny);
      bytes.setU32(0, personality);
      return { ...mon, personality, isShiny: shiny };
    });
  }

  override setTrainerId(mon: ParsedPokemon, trainerId: number, secretId: number): ParsedPokemon {
    checkTrainerId(trainerId, secretId);
    if (trainerId === mon.trainerId && secretId === mon.secretId) return mon;
    const edited = this.edit(mon, (bytes) => {
      bytes.setU16(MON.otId, trainerId);
      bytes.setU16(MON.otId + 2, secretId);
      const isShiny = isShinyPersonality(mon.personality, trainerId, secretId);
      return { ...mon, trainerId, secretId, isShiny };
    });
    return this.setNatureAndShiny(edited, { shiny: mon.isShiny });
  }

  override setPlayerTrainerId(trainerId: number, secretId: number): void {
    checkTrainerId(trainerId, secretId);
    const at = this.writer.sectionOffset(GENERAL) + TRAINER_ID;
    this.writer.view.setUint16(at, trainerId, true);
    this.writer.view.setUint16(at + 2, secretId, true);
  }

  override setNickname(mon: ParsedPokemon, name: string): ParsedPokemon {
    const encoded = encodePlatinumText(name, NICKNAME_LENGTH);
    if (!encoded || !name.trim()) {
      throw new SaveEditError(
        `"${name}" cannot be a nickname: 1 to ${NICKNAME_LENGTH} letters, digits, spaces or simple symbols.`,
      );
    }
    if (name === mon.nickname) return mon;
    return this.edit(mon, (bytes) => {
      encoded.forEach((code, i) => bytes.setU16(MON.nickname + i * 2, code));
      // Without this flag the game renames it when it evolves
      const named = name !== this.lookup.species.get(mon.speciesId)?.name;
      const word = bytes.getU32(MON.ivWord);
      bytes.setU32(MON.ivWord, (named ? word | NICKNAMED : word & ~NICKNAMED) >>> 0);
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

  override setBall(mon: ParsedPokemon, ball: number): ParsedPokemon {
    if (!Number.isInteger(ball) || ball < 0 || ball >= PLATINUM_BALL_COUNT) {
      throw new SaveEditError(`Unknown ball #${ball}.`);
    }
    return this.edit(mon, (bytes) => {
      bytes.setU8(MON.ball, ball + 1);
      return { ...mon, ball };
    });
  }

  override setHeldItem(mon: ParsedPokemon, itemId: number): ParsedPokemon {
    if (itemId !== 0 && !this.lookup.items.has(itemId)) {
      throw new SaveEditError(`Unknown item #${itemId}.`);
    }
    return this.edit(mon, (bytes) => {
      bytes.setU16(MON.heldItem, itemId);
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

  override setAbility(mon: ParsedPokemon, ability: AbilityChoice): ParsedPokemon {
    const abilityIds = this.lookup.species.get(mon.speciesId)?.abilityIds ?? [];
    if (ability === 2 || !abilityIds[1 + ability]) {
      throw new SaveEditError('This species does not have this ability.');
    }
    const abilityId = abilityIds[1 + ability];
    if (ability === mon.abilitySlot) return this.setAnyAbility(mon, abilityId);
    return this.edit(mon, (bytes) => {
      const personality = findPersonality(mon, mon.personality % 25, mon.isShiny, false, ability);
      bytes.setU32(0, personality);
      bytes.setU8(MON.ability, abilityId);
      return { ...mon, personality, abilitySlot: ability, abilityId };
    });
  }

  /** The game keeps it until the Pokémon evolves or changes form */
  override setAnyAbility(mon: ParsedPokemon, abilityId: number): ParsedPokemon {
    if (!this.lookup.abilities.has(abilityId)) {
      throw new SaveEditError(`Unknown ability #${abilityId}.`);
    }
    return this.edit(mon, (bytes) => {
      if (bytes.getU8(MON.ability) === abilityId) return mon;
      bytes.setU8(MON.ability, abilityId);
      return { ...mon, abilityId };
    });
  }

  override setSpecies(mon: ParsedPokemon, speciesId: number): ParsedPokemon {
    const from = this.lookup.species.get(mon.speciesId);
    const to = this.lookup.species.get(speciesId);
    if (!to) throw new SaveEditError(`Unknown species #${speciesId}.`);
    if (speciesId === mon.speciesId) return mon;
    return this.edit(mon, (bytes) => {
      const level = this.levelOf(mon, bytes);
      const stored = storedSpecies(speciesId);
      bytes.setU16(MON.species, stored.species);
      if (stored.form !== null) {
        bytes.setU8(MON.form, (bytes.getU8(MON.form) & 0x07) | (stored.form << 3));
      }
      const [, first, second] = to.abilityIds;
      const abilityId = (mon.abilitySlot === 1 && second) || first;
      bytes.setU8(MON.ability, abilityId);
      const edited: ParsedPokemon = { ...mon, speciesId, abilityId };

      // Same level under the new experience curve
      const rate = this.rateOf(speciesId);
      if (rate !== this.rateOf(mon.speciesId)) {
        edited.experience = experienceForLevel(rate, level);
        bytes.setU32(MON.experience, edited.experience);
      }

      const nicknamed = bytes.getU32(MON.ivWord) >>> 31 === 1;
      const encoded = encodePlatinumText(to.name, NICKNAME_LENGTH);
      if (encoded && (!nicknamed || mon.nickname === from?.name)) {
        encoded.forEach((code, i) => bytes.setU16(MON.nickname + i * 2, code));
        edited.nickname = to.name;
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
      for (let i = 0; i < 4; i++) {
        const id = ids[i] ?? 0;
        if (bytes.getU16(MON.moves + i * 2) === id) continue;
        bytes.setU16(MON.moves + i * 2, id);
        bytes.setU8(MON.pp + i, id ? this.lookup.moves.get(id)!.basePp : 0);
        bytes.setU8(MON.ppUps + i, 0);
      }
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

    const empty = new Uint8Array(BOX_MON_SIZE);
    const free: number[] = [];
    for (const mon of team.filter((p) => p.location === 'box')) {
      const at = this.offsetOf(mon);
      this.writer.bytes.set(encodeMon(empty), at);
      free.push(at);
    }
    for (let k = 0; k < BOX_COUNT * SLOTS_PER_BOX && free.length < leaving.length; k++) {
      const at = this.boxOffset(k);
      if (!free.includes(at) && this.isEmpty(at)) free.push(at);
    }
    if (free.length < leaving.length) {
      throw new SaveEditError('The PC is full: no room for the Pokémon leaving the team.');
    }
    leaving.forEach((data, i) => this.writer.bytes.set(encodeMon(data), free[i]));

    const general = this.writer.sectionOffset(GENERAL);
    for (let slot = 0; slot < 6; slot++) {
      const data = party[slot] ?? new Uint8Array(PARTY_MON_SIZE);
      this.writer.bytes.set(encodeMon(data), general + PARTY + slot * PARTY_MON_SIZE);
    }
    this.writer.bytes[general + PARTY_COUNT] = team.length;
  }

  override insertCopy(model: ParsedPokemon, personality: number, owner: Owner): void {
    // The PC format is the start of the party one
    const data = this.plain(model).slice(0, BOX_MON_SIZE);
    const bytes = monBytes(data);
    bytes.setU32(0, personality);
    bytes.setU16(MON.otId, owner.trainerId);
    bytes.setU16(MON.otId + 2, owner.secretId);
    if (!isOwner(model, owner)) {
      const name = encodePlatinumText(owner.trainerName, OT_NAME_LENGTH);
      name?.forEach((code, i) => bytes.setU16(MON.otName + i * 2, code));
    }
    for (const [at, size] of OF_THE_MODEL) data.fill(0, at, at + size);
    bytes.setU32(MON.ivWord, (bytes.getU32(MON.ivWord) & ~NICKNAMED) >>> 0);
    for (let k = 0; k < BOX_COUNT * SLOTS_PER_BOX; k++) {
      if (!this.isEmpty(this.boxOffset(k))) continue;
      this.writer.bytes.set(encodeMon(data), this.boxOffset(k));
      return;
    }
    throw new SaveEditError(PC_FULL);
  }

  override defaultName(speciesId: number): string {
    const name = this.lookup.species.get(storedSpecies(speciesId).species)?.name ?? '';
    return writableName(name, NICKNAME_LENGTH, encodePlatinumText);
  }

  override canStore(): boolean {
    return true;
  }

  /** A PC Pokémon as it joins the party: healed, as the game does */
  private joinParty(mon: ParsedPokemon): Uint8Array {
    const party = new Uint8Array(PARTY_MON_SIZE);
    party.set(this.plain(mon));
    const bytes = monBytes(party);
    for (let i = 0; i < 4; i++) {
      const pp = this.lookup.moves.get(bytes.getU16(MON.moves + i * 2))?.basePp ?? 0;
      bytes.setU8(MON.pp + i, Math.floor((pp * (5 + bytes.getU8(MON.ppUps + i))) / 5));
    }
    bytes.setU8(MON.level, levelFromExperience(this.rateOf(mon.speciesId), mon.experience));
    this.refreshStats(bytes, mon);
    bytes.setU16(MON.currentHp, bytes.getU16(MON.maxHp));
    return party;
  }

  private isEmpty(at: number): boolean {
    const stored = this.writer.bytes.subarray(at, at + BOX_MON_SIZE);
    // Never written, or written as an empty Pokémon
    return stored.every((b) => b === 0) || !!decodeMon(stored)?.every((b) => b === 0);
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
  private edit(mon: ParsedPokemon, change: (bytes: MonBytes) => ParsedPokemon): ParsedPokemon {
    const data = this.plain(mon);
    const bytes = monBytes(data);
    const edited = change(bytes);
    if (mon.location === 'party') this.refreshStats(bytes, edited);
    this.writer.bytes.set(encodeMon(data), this.offsetOf(mon));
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
      this.lookup.natures[mon.personality % 25] ?? null,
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
    const at = this.offsetOf(mon);
    const size = mon.location === 'party' ? PARTY_MON_SIZE : BOX_MON_SIZE;
    const data = decodeMon(this.writer.bytes.subarray(at, at + size));
    if (!data || monBytes(data).getU32(0) !== mon.personality >>> 0) {
      throw new SaveEditError('This Pokémon is not where expected in the save: was it moved?');
    }
    return data;
  }

  private boxOffset(index: number): number {
    return this.writer.sectionOffset(STORAGE) + PC_MONS + index * BOX_MON_SIZE;
  }

  private offsetOf(mon: ParsedPokemon): number {
    return mon.location === 'party'
      ? this.writer.sectionOffset(GENERAL) + PARTY + (mon.slot - 1) * PARTY_MON_SIZE
      : this.boxOffset(((mon.box ?? 1) - 1) * SLOTS_PER_BOX + mon.slot - 1);
  }

  /** A read-only copy: changes go through edit */
  protected override locate(mon: ParsedPokemon): MonBytes {
    return monBytes(this.plain(mon));
  }

  protected override byteOffsets(mon: ParsedPokemon): number[] {
    const start = this.offsetOf(mon);
    const size = mon.location === 'party' ? PARTY_MON_SIZE : BOX_MON_SIZE;
    return range(size).map((i) => start + i);
  }
}

function monBytes(data: Uint8Array): MonBytes {
  return new MonBytes(new DataView(data.buffer, data.byteOffset, data.length), range(data.length));
}
