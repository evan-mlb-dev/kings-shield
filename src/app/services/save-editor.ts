import type { Combo, Picks, RandomRun, Target } from '../shared/elite-redux-personality';
import type { RunOptions, TrainerGender } from '../shared/elite-redux-options';
import { computeStats } from '../shared/battle-stats';
import type { PokemonLookup } from './pokemon.models';
import type { ParsedPokemon, ParsedSave, Stats } from './save-file-parser';
import { SaveFileWriter } from './save-file-writer';
import { evTotal, MAX_EV, MAX_IV, MAX_TOTAL_EVS, STAT_LABELS } from '../shared/training';
import { BALLS } from '../shared/balls';
import { SYMBOL_BYTES } from './gen3-text';
import {
  experienceForLevel,
  type GrowthRate,
  levelFromExperience,
  MAX_LEVEL,
  reachesLevel,
} from '../shared/experience';

const PARTY_LIST_OFFSET = 0x38;
const PARTY_MON_SIZE = 100;
const BOX_MON_SIZE = 58;
const SLOTS_PER_BOX = 30;
const PC_FIRST_SECTION = 5;
const PC_SECTION_DATA_SIZE = 0xf80;
const PC_MAIN_HEADER = 4;
const PC_EXTRA_SECTION = 0;
const PC_EXTRA_OFFSET = 0xb0;
const PC_MAIN_SLOTS = 562;
const PC_EXTRA_SLOTS = 63;
const PARTY_COUNT_OFFSET = 0x34;

/** Player's trainer ID then secret ID (u16 each), in the trainer section */
const PLAYER_ID = 0x0a;
/** Original trainer ID (u16) then secret ID (u16), at 0x04 in both formats */
const OT_ID = 0x04;
/** Nickname: 10 bytes at 0x08 in both formats */
const NICKNAME = 0x08;
const NICKNAME_LENGTH = 10;
/** Original trainer name (7 bytes), then the markings, in both formats */
const OT_NAME = 0x14;
export const OT_NAME_LENGTH = 7;
const MARKINGS = 0x1b;

// Party layout (plain): data at 0x20 in the order Growth / Attacks / EVs / Misc
const PARTY = {
  species: 0x20,
  heldItem: 0x22,
  friendship: 0x29,
  /** CFRU: byte after friendship */
  ball: 0x2a,
  dataChecksum: 0x1c,
  experience: 0x24,
  ppBonuses: 0x28,
  moves: 0x2c,
  pp: 0x34,
  level: 0x54,
  currentHp: 0x56,
  maxHp: 0x58,
  /** atk, def, spe, spa, spd: u16 each, in this order */
  stats: 0x5a,
  /** hp, atk, def, spe, spa, spd: a byte each */
  evs: 0x38,
  /** Its last bit: the gender of the original trainer */
  metInfo: 0x47,
  /** IVs / egg / hidden ability flag (u32), in the Misc data */
  ivWord: 0x48,
} as const;

// PC layout (compressed)
const BOX = {
  species: 0x1c,
  heldItem: 0x1e,
  friendship: 0x25,
  ball: 0x26,
  experience: 0x20,
  ppBonuses: 0x24,
  /** 4 moves x 10 bits, packed over 5 bytes */
  moves: 0x27,
  /** hp, atk, def, spe, spa, spd: a byte each */
  evs: 0x2c,
  pokerus: 0x32,
  metInfo: 0x35,
  /** IVs / egg / hidden ability flag (u32) */
  ivWord: 0x36,
} as const;

export const MAX_FRIENDSHIP = 255;

/** Highest move ID the PC format can hold (10 bits) */
const MAX_BOX_MOVE_ID = 0x3ff;
/** Order of the EVs and IVs in every game */
export const SPREAD_ORDER = ['hp', 'atk', 'def', 'spe', 'spa', 'spd'] as const;
const BATTLE_STATS = ['atk', 'def', 'spe', 'spa', 'spd'] as const;

export { computeStats };

export class SaveEditError extends Error {}

export const PC_FULL = 'The PC is full: no room for another Pokémon.';

/** The player, as the original trainer of a Pokémon */
export type Owner = Pick<ParsedSave, 'trainerId' | 'secretId' | 'trainerName'>;

export function isOwner(mon: ParsedPokemon, { trainerId, secretId }: Omit<Owner, 'trainerName'>) {
  return mon.trainerId === trainerId && mon.secretId === secretId;
}

/** 7 bytes; throws when the game cannot write it */
function encodeTrainerName(name: string): number[] {
  const encoded = name.trim() ? encodeText(name, OT_NAME_LENGTH) : null;
  if (!encoded) {
    throw new SaveEditError(
      `"${name}" cannot be a trainer name: 1 to ${OT_NAME_LENGTH} letters, digits, spaces or simple symbols.`,
    );
  }
  return encoded;
}

/** A name cut to the length of the game, without the characters it does not have */
export function writableName(
  name: string,
  length: number,
  encode: (text: string, length: number) => number[] | null,
): string {
  const letters = [...name]
    .map((c) => (encode(c, length) ? c : c.normalize('NFD')[0]))
    .filter((c) => encode(c, length));
  return letters.join('').slice(0, length).trim() || 'Pokemon';
}

/** Elite Redux stores the nature; elsewhere the personality decides it */
export function natureOf(mon: ParsedPokemon): number {
  return mon.nature ?? mon.personality % 25;
}

/** Throws when a spread is not one the games allow (one they already have may stay) */
export function checkSpread(mon: ParsedPokemon, ivs: Stats, evs: Stats): void {
  for (const [key, label] of STAT_LABELS) {
    if (!Number.isInteger(ivs[key]) || ivs[key] < 0 || ivs[key] > MAX_IV) {
      throw new SaveEditError(`The ${label} IV must be between 0 and ${MAX_IV}.`);
    }
    const max = Math.max(MAX_EV, mon.evs[key]);
    if (!Number.isInteger(evs[key]) || evs[key] < 0 || evs[key] > max) {
      throw new SaveEditError(`The ${label} EVs must be between 0 and ${MAX_EV}.`);
    }
  }
  if (evTotal(evs) > Math.max(MAX_TOTAL_EVS, evTotal(mon.evs))) {
    throw new SaveEditError(`A Pokémon has at most ${MAX_TOTAL_EVS} EVs in total.`);
  }
}

/** The IVs in a word that also holds two flags, which stay */
export function withIvs(word: number, ivs: Stats): number {
  return SPREAD_ORDER.reduce((w, key, i) => w | (ivs[key] << (5 * i)), word & 0xc0000000) >>> 0;
}

/** 0 = ability 1, 1 = ability 2, 2 = hidden ability */
export type AbilityChoice = 0 | 1 | 2;

export class SaveEditor {
  constructor(
    readonly writer: SaveFileWriter,
    protected readonly lookup: PokemonLookup,
  ) {}

  /** Party as saved, used to work out curves missing from the data */
  party: readonly ParsedPokemon[] = [];

  growthRate(mon: ParsedPokemon): GrowthRate | null {
    return resolveGrowthRate(
      mon,
      this.lookup.species.get(mon.speciesId)?.growthRate ?? null,
      this.party,
    );
  }

  setLevel(mon: ParsedPokemon, level: number): void {
    const target = Math.max(1, Math.min(MAX_LEVEL, Math.round(level)));
    const species = this.lookup.species.get(mon.speciesId);
    const rate = this.growthRate(mon);
    if (!rate) throw curveError(species?.name ?? `Species #${mon.speciesId}`);
    const experience = experienceForLevel(rate, target);
    const bytes = this.locate(mon);

    if (mon.location === 'box') {
      bytes.setU32(BOX.experience, experience);
      return;
    }

    bytes.setU32(PARTY.experience, experience);
    bytes.setU8(PARTY.level, target);
    this.refreshPartyStats(bytes, mon, target, mon.personality);
  }

  setNatureAndShiny(
    mon: ParsedPokemon,
    change: { nature?: number; shiny?: boolean; shinyTier?: number },
  ): ParsedPokemon {
    const nature = change.nature ?? mon.personality % 25;
    const shiny = change.shiny ?? mon.isShiny;
    if (!Number.isInteger(nature) || nature < 0 || nature > 24) {
      throw new SaveEditError(`Unknown nature #${nature}.`);
    }
    const bytes = this.locate(mon);
    if (nature === mon.personality % 25 && shiny === mon.isShiny) return mon;

    const isUnown = this.lookup.species.get(mon.speciesId)?.name.startsWith('Unown') ?? false;
    const personality = findPersonality(mon, nature, shiny, isUnown);
    bytes.setU32(0, personality);
    const edited: ParsedPokemon = { ...mon, personality, isShiny: shiny };
    if (mon.location === 'party') {
      this.refreshPartyStats(bytes, edited, bytes.getU8(PARTY.level), personality);
    }
    return edited;
  }

  /**
   * Original trainer ID (visible) and secret ID. Shininess depends on them: it is kept by
   * changing the personality when needed, as the Shiny toggle does. Returns the updated Pokémon.
   */
  setTrainerId(mon: ParsedPokemon, trainerId: number, secretId: number): ParsedPokemon {
    for (const id of [trainerId, secretId]) {
      if (!Number.isInteger(id) || id < 0 || id > 0xffff) {
        throw new SaveEditError('A trainer ID is a number from 0 to 65535.');
      }
    }
    const bytes = this.locate(mon);
    if (trainerId === mon.trainerId && secretId === mon.secretId) return mon;
    bytes.setU32(OT_ID, ((secretId << 16) | trainerId) >>> 0);
    const edited: ParsedPokemon = {
      ...mon,
      trainerId,
      secretId,
      isShiny: isShinyPersonality(mon.personality, trainerId, secretId),
    };
    return edited.isShiny === mon.isShiny
      ? edited
      : this.setNatureAndShiny(edited, { shiny: mon.isShiny });
  }

  /** The player's own trainer ID and secret ID; Radical Red's randomizer seeds itself with them */
  setPlayerTrainerId(trainerId: number, secretId: number): void {
    for (const id of [trainerId, secretId]) {
      if (!Number.isInteger(id) || id < 0 || id > 0xffff) {
        throw new SaveEditError('A trainer ID is a number from 0 to 65535.');
      }
    }
    this.writer.view.setUint32(
      this.writer.sectionOffset(0) + PLAYER_ID,
      ((secretId << 16) | trainerId) >>> 0,
      true,
    );
  }

  /** The player's own name; Radical Red and Unbound */
  setPlayerName(name: string): void {
    this.writer.bytes.set(encodeTrainerName(name), this.writer.sectionOffset(0));
  }

  /** The original trainer's name and gender; Radical Red and Unbound */
  setOwnerName(mon: ParsedPokemon, name: string, gender: TrainerGender): void {
    const bytes = this.locate(mon);
    encodeTrainerName(name).forEach((b, i) => bytes.setU8(OT_NAME + i, b));
    const at = mon.location === 'party' ? PARTY.metInfo : BOX.metInfo;
    bytes.setU8(at, (bytes.getU8(at) & 0x7f) | (gender === 'Girl' ? 0x80 : 0));
  }

  /** Elite Redux: options of the run. mons: the Pokémon of the player */
  setRun(_run: Partial<RunOptions>, _mons: readonly ParsedPokemon[]): void {
    throw new SaveEditError('This game has no such option.');
  }

  /** Elite Redux: whether the stats of the party count the EVs */
  countEvs(_team: readonly ParsedPokemon[], _evs: boolean): void {
    throw new SaveEditError('This game has no such option.');
  }

  /** Nickname (10 characters max). Returns the updated Pokémon. */
  setNickname(mon: ParsedPokemon, name: string): ParsedPokemon {
    const encoded = encodeText(name, NICKNAME_LENGTH);
    if (!encoded || !name.trim()) {
      throw new SaveEditError(
        `"${name}" cannot be a nickname: 1 to 10 letters, digits, spaces or simple symbols.`,
      );
    }
    const bytes = this.locate(mon);
    if (name === mon.nickname) return mon;
    encoded.forEach((b, i) => bytes.setU8(NICKNAME + i, b));
    return { ...mon, nickname: name };
  }

  /** Elite Redux only: elsewhere the nature, shininess and ability come from it */
  setPersonality(_mon: ParsedPokemon, _personality: number): ParsedPokemon {
    throw new SaveEditError('This game does not have individual colors.');
  }

  /** Friendship (0-255). Returns the updated Pokémon. */
  setFriendship(mon: ParsedPokemon, friendship: number): ParsedPokemon {
    if (!Number.isInteger(friendship) || friendship < 0 || friendship > MAX_FRIENDSHIP) {
      throw new SaveEditError(`Friendship must be between 0 and ${MAX_FRIENDSHIP}.`);
    }
    const bytes = this.locate(mon);
    if (friendship === mon.friendship) return mon;
    bytes.setU8(mon.location === 'party' ? PARTY.friendship : BOX.friendship, friendship);
    return { ...mon, friendship };
  }

  /** Ball it was caught in (shared/balls.ts numbering). Returns the updated Pokémon. */
  setBall(mon: ParsedPokemon, ball: number): ParsedPokemon {
    if (!Number.isInteger(ball) || ball < 0 || ball >= BALLS.length) {
      throw new SaveEditError(`Unknown ball #${ball}.`);
    }
    const bytes = this.locate(mon);
    if (ball === mon.ball) return mon;
    bytes.setU8(mon.location === 'party' ? PARTY.ball : BOX.ball, ball);
    return { ...mon, ball };
  }

  /** Held item (0: none). Returns the updated Pokémon. */
  setHeldItem(mon: ParsedPokemon, itemId: number): ParsedPokemon {
    if (itemId !== 0 && !this.lookup.items.has(itemId)) {
      throw new SaveEditError(`Unknown item #${itemId}.`);
    }
    const bytes = this.locate(mon);
    if (itemId === mon.heldItem) return mon;
    bytes.setU16(mon.location === 'party' ? PARTY.heldItem : BOX.heldItem, itemId);
    return { ...mon, heldItem: itemId };
  }

  /** IVs (0-31) and EVs (252 a stat, 510 in total). Returns the updated Pokémon. */
  setSpread(mon: ParsedPokemon, ivs: Stats, evs: Stats): ParsedPokemon {
    checkSpread(mon, ivs, evs);
    const bytes = this.locate(mon);
    const at = mon.location === 'party' ? PARTY : BOX;
    SPREAD_ORDER.forEach((key, i) => bytes.setU8(at.evs + i, evs[key]));
    bytes.setU32(at.ivWord, withIvs(bytes.getU32(at.ivWord), ivs));
    const edited: ParsedPokemon = { ...mon, ivs: { ...ivs }, evs: { ...evs } };
    if (mon.location === 'party') {
      this.refreshPartyStats(bytes, edited, bytes.getU8(PARTY.level), mon.personality);
    }
    return edited;
  }

  setAbility(mon: ParsedPokemon, ability: AbilityChoice): ParsedPokemon {
    const abilityIds = this.lookup.species.get(mon.speciesId)?.abilityIds ?? [];
    if (![0, 1, 2].includes(ability) || !abilityIds[ability === 2 ? 0 : 1 + ability]) {
      throw new SaveEditError('This species does not have this ability.');
    }
    const bytes = this.locate(mon);
    const hidden = ability === 2;
    const slot = hidden ? mon.abilitySlot : ability;
    if (hidden === !!mon.hiddenAbility && slot === mon.abilitySlot) return mon;

    let edited: ParsedPokemon = { ...mon, hiddenAbility: hidden };
    if (slot !== mon.abilitySlot) {
      const personality = findPersonality(mon, mon.personality % 25, mon.isShiny, false, slot);
      bytes.setU32(0, personality);
      edited = { ...edited, personality, abilitySlot: slot };
    }
    const at = mon.location === 'party' ? PARTY.ivWord : BOX.ivWord;
    const ivWord = bytes.getU32(at);
    bytes.setU32(at, hidden ? (ivWord | 0x80000000) >>> 0 : (ivWord & 0x7fffffff) >>> 0);
    return edited;
  }

  setSpecies(mon: ParsedPokemon, speciesId: number): ParsedPokemon {
    const from = this.lookup.species.get(mon.speciesId);
    const to = this.lookup.species.get(speciesId);
    if (!to) throw new SaveEditError(`Unknown species #${speciesId}.`);
    const bytes = this.locate(mon);
    if (speciesId === mon.speciesId) return mon;
    const fromRate = this.growthRate(mon);
    if (from?.growthRate && !fromRate) throw curveError(from.name);

    const isParty = mon.location === 'party';
    bytes.setU16(isParty ? PARTY.species : BOX.species, speciesId);
    const edited: ParsedPokemon = { ...mon, speciesId };

    // Same level under the new experience curve
    const level = isParty
      ? bytes.getU8(PARTY.level)
      : fromRate
        ? levelFromExperience(fromRate, mon.experience)
        : null;
    if (level !== null && to.growthRate && fromRate !== to.growthRate) {
      edited.experience = experienceForLevel(to.growthRate, level);
      bytes.setU32(isParty ? PARTY.experience : BOX.experience, edited.experience);
    }

    if (from && mon.nickname.trim().toLowerCase() === from.name.toLowerCase()) {
      const upper = mon.nickname === mon.nickname.toUpperCase();
      const encoded = encodeText(upper ? to.name.toUpperCase() : to.name, NICKNAME_LENGTH);
      if (encoded) {
        encoded.forEach((b, i) => bytes.setU8(NICKNAME + i, b));
        edited.nickname = upper ? to.name.toUpperCase() : to.name;
      }
    }

    if (isParty) this.refreshPartyStats(bytes, edited, bytes.getU8(PARTY.level), mon.personality);
    return edited;
  }

  private refreshPartyStats(
    bytes: MonBytes,
    mon: ParsedPokemon,
    level: number,
    personality: number,
  ): void {
    const species = this.lookup.species.get(mon.speciesId);
    if (!species) throw new SaveEditError(`Unknown species #${mon.speciesId}.`);
    const nature = this.lookup.natures[personality % 25] ?? null;
    const stats = computeStats(
      species.baseStats,
      mon.ivs,
      mon.evs,
      level,
      nature,
      species.name === 'Shedinja',
    );
    const oldMax = bytes.getU16(PARTY.maxHp);
    const oldCurrent = bytes.getU16(PARTY.currentHp);
    const current =
      oldCurrent === 0 ? 0 : Math.max(1, Math.min(stats.hp, oldCurrent + stats.hp - oldMax));
    bytes.setU16(PARTY.maxHp, stats.hp);
    bytes.setU16(PARTY.currentHp, current);
    BATTLE_STATS.forEach((stat, i) => bytes.setU16(PARTY.stats + i * 2, stats[stat]));
  }

  /** Any ability, even one its species never has */
  setAnyAbility(_mon: ParsedPokemon, _abilityId: number): ParsedPokemon {
    throw new SaveEditError('This save only holds which ability of its species a Pokémon has.');
  }

  /** Elite Redux: what the run has random */
  get random(): RandomRun {
    return { abilities: false, innates: false, others: false };
  }

  /** Elite Redux: the slots (0 to 2) of the innates that can be chosen */
  choosableInnates(_speciesId: number): number[] {
    return [];
  }

  extend(): void {
    throw new SaveEditError('This game has no such option.');
  }

  /** Elite Redux: an ability or an innate, with as many as possible of those to keep; returns them */
  givePick(_mon: ParsedPokemon, _target: Target, _abilityId: number, _keep: Picks): Target[] {
    throw new SaveEditError('This game has no innates.');
  }

  /** Elite Redux: what can be given to the target with all of those to keep */
  compatible(_mon: ParsedPokemon, _target: Target, _keep: Picks): number[] {
    return [];
  }

  /** Elite Redux: every placement of these abilities and innates together */
  combos(_mon: ParsedPokemon, _wanted: readonly number[]): Combo[] {
    return [];
  }

  setCombo(_mon: ParsedPokemon, _combo: Combo): void {
    throw new SaveEditError('This game has no innates.');
  }

  setMoves(mon: ParsedPokemon, moves: readonly number[]): void {
    const ids = moves.filter((id) => id > 0);
    if (ids.length === 0) throw new SaveEditError('A Pokémon needs at least one move.');
    if (ids.length > 4) throw new SaveEditError('A Pokémon knows at most 4 moves.');
    if (new Set(ids).size !== ids.length) throw new SaveEditError('The same move appears twice.');
    for (const id of ids) {
      if (!this.lookup.moves.has(id)) throw new SaveEditError(`Unknown move #${id}.`);
      if (mon.location === 'box' && id > MAX_BOX_MOVE_ID) {
        throw new SaveEditError(`Move #${id} cannot be stored in the PC.`);
      }
    }
    const next = [0, 1, 2, 3].map((i) => ids[i] ?? 0);
    const bytes = this.locate(mon);

    if (mon.location === 'box') {
      const old = readBoxMoves(bytes);
      let bonuses = bytes.getU8(BOX.ppBonuses);
      let packed = 0n;
      next.forEach((id, i) => {
        if (id !== old[i]) bonuses &= ~(0b11 << (i * 2));
        packed |= BigInt(id) << BigInt(10 * i);
      });
      for (let i = 0; i < 5; i++)
        bytes.setU8(BOX.moves + i, Number((packed >> BigInt(8 * i)) & 0xffn));
      bytes.setU8(BOX.ppBonuses, bonuses);
      return;
    }

    let bonuses = bytes.getU8(PARTY.ppBonuses);
    next.forEach((id, i) => {
      const old = bytes.getU16(PARTY.moves + i * 2);
      if (id === old) return;
      bonuses &= ~(0b11 << (i * 2));
      bytes.setU16(PARTY.moves + i * 2, id);
      bytes.setU8(PARTY.pp + i, id ? this.lookup.moves.get(id)!.basePp : 0);
    });
    bytes.setU8(PARTY.ppBonuses, bonuses);
  }

  /** The bytes of a Pokémon in the save, checked against its personality value */
  restore(mon: ParsedPokemon, original: Uint8Array): void {
    this.locate(mon);
    for (const offset of this.byteOffsets(mon)) this.writer.bytes[offset] = original[offset];
  }

  protected locate(mon: ParsedPokemon): MonBytes {
    const offsets = this.byteOffsets(mon);
    const bytes = new MonBytes(this.writer.view, offsets);
    if (bytes.getU32(0) !== mon.personality >>> 0) {
      throw new SaveEditError('This Pokémon is not where expected in the save: was it moved?');
    }
    if (mon.location === 'party' && bytes.getU16(PARTY.dataChecksum) !== 0) {
      throw new SaveEditError('This party format is not supported for editing.');
    }
    return bytes;
  }

  setParty(team: readonly ParsedPokemon[], save: ParsedSave): void {
    if (team.length < 1 || team.length > 6) {
      throw new SaveEditError('The team needs 1 to 6 Pokémon.');
    }
    const key = (p: ParsedPokemon) => `${p.personality}:${p.trainerId}:${p.secretId}`;
    const joining = new Set(team.map(key));
    const partyBytes = team.map((mon) =>
      mon.location === 'party' ? this.read(this.locate(mon), PARTY_MON_SIZE) : this.toParty(mon),
    );
    const leaving = save.team.filter((p) => !joining.has(key(p)));
    const leavingBytes = leaving.map((mon) => this.toBox(mon));

    // Slots freed by the newcomers, then the empty ones
    const free: number[][] = [];
    for (const mon of team.filter((p) => p.location === 'box')) {
      const offsets = this.byteOffsets(mon);
      offsets.forEach((o) => this.writer.view.setUint8(o, 0));
      free.push(offsets);
    }
    for (const slot of this.emptyBoxSlots()) {
      if (free.length >= leavingBytes.length) break;
      free.push(slot);
    }
    if (free.length < leavingBytes.length) {
      throw new SaveEditError('The PC is full: no room for the Pokémon leaving the team.');
    }
    leavingBytes.forEach((data, i) =>
      free[i].forEach((o, j) => this.writer.view.setUint8(o, data[j])),
    );

    const partyStart = this.writer.sectionOffset(1) + PARTY_LIST_OFFSET;
    for (let slot = 0; slot < 6; slot++) {
      const data = partyBytes[slot] ?? new Uint8Array(PARTY_MON_SIZE);
      data.forEach((b, j) => this.writer.view.setUint8(partyStart + slot * PARTY_MON_SIZE + j, b));
    }
    this.writer.view.setUint32(
      this.writer.sectionOffset(1) + PARTY_COUNT_OFFSET,
      team.length,
      true,
    );
  }

  /**
   * Puts a copy of a Pokémon in the first empty PC slot, under another personality and the trainer
   * given. What the app cannot set is cleared; the rest (species, level...) is left to the setters.
   */
  insertCopy(model: ParsedPokemon, personality: number, owner: Owner): void {
    const data =
      model.location === 'party' ? this.toBox(model) : this.read(this.locate(model), BOX_MON_SIZE);
    const bytes = new MonBytes(new DataView(data.buffer), range(BOX_MON_SIZE));
    bytes.setU32(0, personality);
    bytes.setU32(OT_ID, ((owner.secretId << 16) | owner.trainerId) >>> 0);
    if (!isOwner(model, owner)) {
      encodeText(owner.trainerName, OT_NAME_LENGTH)?.forEach((b, i) => bytes.setU8(OT_NAME + i, b));
    }
    bytes.setU8(MARKINGS, 0);
    bytes.setU8(BOX.pokerus, 0);
    bytes.setU8(BOX.ppBonuses, 0);
    const [slot] = this.emptyBoxSlots();
    if (!slot) throw new SaveEditError(PC_FULL);
    slot.forEach((offset, i) => this.writer.view.setUint8(offset, data[i]));
  }

  /** Name of a Pokémon without a nickname, as far as the game can write it */
  defaultName(speciesId: number): string {
    const name = this.lookup.species.get(speciesId)?.name ?? '';
    return writableName(name, NICKNAME_LENGTH, encodeText);
  }

  /** Whether the PC can hold this move */
  canStore(moveId: number): boolean {
    return moveId <= MAX_BOX_MOVE_ID;
  }

  protected read(bytes: MonBytes, size: number): Uint8Array {
    return Uint8Array.from(range(size), (i) => bytes.getU8(i));
  }

  /** Byte offsets of every empty PC slot, main boxes first */
  private emptyBoxSlots(): number[][] {
    const slots: number[][] = [];
    const empty = (offsets: number[]) =>
      offsets.slice(0, 8).every((o) => this.writer.view.getUint8(o) === 0);
    for (let k = 0; k < PC_MAIN_SLOTS; k++) {
      const offsets = this.byteOffsets({
        location: 'box',
        region: 'main',
        box: Math.floor(k / SLOTS_PER_BOX) + 1,
        slot: (k % SLOTS_PER_BOX) + 1,
      } as ParsedPokemon);
      if (empty(offsets)) slots.push(offsets);
    }
    for (let k = 0; k < PC_EXTRA_SLOTS; k++) {
      const offsets = this.byteOffsets({
        location: 'box',
        region: 'extra',
        slot: k + 1,
      } as ParsedPokemon);
      if (empty(offsets)) slots.push(offsets);
    }
    return slots;
  }

  private toParty(mon: ParsedPokemon): Uint8Array {
    const box = this.read(this.locate(mon), BOX_MON_SIZE);
    const species = this.lookup.species.get(mon.speciesId);
    if (!species?.growthRate) {
      throw new SaveEditError(
        `${species?.name ?? 'This Pokémon'}: its level is unknown (experience curve), it cannot join the team from here.`,
      );
    }
    const party = new Uint8Array(PARTY_MON_SIZE);
    const view = new DataView(party.buffer);
    party.set(box.subarray(0, 0x1c), 0);
    // Growth: species, item, XP, PP Ups, friendship, ball
    party.set(box.subarray(0x1c, 0x27), 0x20);
    mon.moves.forEach((id, i) => {
      view.setUint16(0x2c + i * 2, id, true);
      const ups = (mon.ppBonuses >> (2 * i)) & 3;
      const base = this.lookup.moves.get(id)?.basePp ?? 0;
      party[0x34 + i] = Math.floor((base * (5 + ups)) / 5);
    });
    // EVs (contest stats stay 0), then Misc
    party.set(box.subarray(0x2c, 0x32), 0x38);
    party.set(box.subarray(0x32, 0x3a), 0x44);
    // Status 0, no mail
    party[0x55] = 0xff;
    const level = levelFromExperience(species.growthRate, mon.experience);
    party[PARTY.level] = level;
    const bytes = new MonBytes(view, range(PARTY_MON_SIZE));
    bytes.setU16(PARTY.currentHp, 1);
    bytes.setU16(PARTY.maxHp, 1);
    this.refreshPartyStats(bytes, { ...mon, location: 'party' }, level, mon.personality);
    return party;
  }

  private toBox(mon: ParsedPokemon): Uint8Array {
    const party = this.read(this.locate(mon), PARTY_MON_SIZE);
    const box = new Uint8Array(BOX_MON_SIZE);
    box.set(party.subarray(0, 0x1c), 0);
    box.set(party.subarray(0x20, 0x2b), 0x1c);
    let packed = 0n;
    [0, 1, 2, 3].forEach((i) => {
      const id = party[0x2c + i * 2] | (party[0x2d + i * 2] << 8);
      if (id > MAX_BOX_MOVE_ID) throw new SaveEditError(`Move #${id} cannot be stored in the PC.`);
      packed |= BigInt(id) << BigInt(10 * i);
    });
    for (let i = 0; i < 5; i++) box[0x27 + i] = Number((packed >> BigInt(8 * i)) & 0xffn);
    box.set(party.subarray(0x38, 0x3e), 0x2c);
    box.set(party.subarray(0x44, 0x4c), 0x32);
    return box;
  }

  /** File offset of every byte of the Pokémon */
  protected byteOffsets(mon: ParsedPokemon): number[] {
    if (mon.location === 'party') {
      const start =
        this.writer.sectionOffset(1) + PARTY_LIST_OFFSET + (mon.slot - 1) * PARTY_MON_SIZE;
      return range(PARTY_MON_SIZE).map((i) => start + i);
    }
    if (mon.region === 'extra') {
      const start =
        this.writer.sectionOffset(PC_EXTRA_SECTION) +
        PC_EXTRA_OFFSET +
        (mon.slot - 1) * BOX_MON_SIZE;
      return range(BOX_MON_SIZE).map((i) => start + i);
    }
    const index = ((mon.box ?? 1) - 1) * SLOTS_PER_BOX + (mon.slot - 1);
    const start = PC_MAIN_HEADER + index * BOX_MON_SIZE;
    return range(BOX_MON_SIZE).map((i) => {
      const position = start + i;
      const section = PC_FIRST_SECTION + Math.floor(position / PC_SECTION_DATA_SIZE);
      return this.writer.sectionOffset(section) + (position % PC_SECTION_DATA_SIZE);
    });
  }
}

/** Little-endian access to a Pokémon's bytes, wherever they are in the file */
export class MonBytes {
  constructor(
    private readonly view: DataView,
    private readonly offsets: readonly number[],
  ) {}

  getU8(at: number): number {
    return this.view.getUint8(this.offsets[at]);
  }

  setU8(at: number, value: number): void {
    this.view.setUint8(this.offsets[at], value & 0xff);
  }

  getU16(at: number): number {
    return this.getU8(at) | (this.getU8(at + 1) << 8);
  }

  setU16(at: number, value: number): void {
    this.setU8(at, value);
    this.setU8(at + 1, value >>> 8);
  }

  getU32(at: number): number {
    return (this.getU16(at) | (this.getU16(at + 2) << 16)) >>> 0;
  }

  setU32(at: number, value: number): void {
    this.setU16(at, value & 0xffff);
    this.setU16(at + 2, value >>> 16);
  }
}

export function isShinyPersonality(
  personality: number,
  trainerId: number,
  secretId: number,
): boolean {
  return (trainerId ^ secretId ^ (personality >>> 16) ^ (personality & 0xffff)) < 8;
}

export function findPersonality(
  mon: Pick<ParsedPokemon, 'personality' | 'trainerId' | 'secretId'>,
  nature: number,
  shiny: boolean,
  keepUnownLetter = false,
  abilitySlot?: number,
): number {
  const old = mon.personality >>> 0;
  const ids = mon.trainerId ^ mon.secretId;
  // Gender byte: kept, unless the ability slot (its parity) changes
  const lowByte =
    abilitySlot === undefined || (old & 1) === abilitySlot
      ? old & 0xff
      : sameGenderByte(old & 0xff, abilitySlot);
  if (keepUnownLetter && lowByte !== (old & 0xff)) {
    throw new SaveEditError('Unown cannot change its ability.');
  }
  const keep = (candidate: number) =>
    keepUnownLetter ? ((candidate & ~0x03030303) | (old & 0x03030303)) >>> 0 : candidate >>> 0;
  const fits = (p: number) =>
    (p & 0xff) === lowByte &&
    p % 25 === nature &&
    isShinyPersonality(p, mon.trainerId, mon.secretId) === shiny;

  const start = Math.floor(Math.random() * 0x10000);
  for (let n = 0; n < 0x10000; n++) {
    const seed = (start + n) & 0xffff;
    const low = ((seed & 0xff00) | lowByte) & 0xffff;
    if (shiny) {
      for (let r = 0; r < 8; r++) {
        const high = (ids ^ low ^ r) & 0xffff;
        const p = keep(((high << 16) | low) >>> 0);
        if (fits(p)) return p;
      }
    } else {
      const high = (seed * 0x9e37 + start) & 0xffff;
      const p = keep(((high << 16) | low) >>> 0);
      if (fits(p)) return p;
    }
  }
  throw new SaveEditError('No personality found for this nature and shininess.');
}

export function followsCurve(mon: ParsedPokemon, rate: GrowthRate): boolean {
  if (mon.location !== 'party' || !mon.level) return true;
  if (mon.level >= MAX_LEVEL) return reachesLevel(rate, mon.experience, MAX_LEVEL);
  return (
    reachesLevel(rate, mon.experience, mon.level) &&
    !reachesLevel(rate, mon.experience, mon.level + 1)
  );
}

const GROWTH_RATES: GrowthRate[] = [
  'fast',
  'medium-fast',
  'medium-slow',
  'slow',
  'erratic',
  'fluctuating',
];

// The data curve when the Pokémon follows it, otherwise the only curve that fits the
// level and experience of a party Pokémon of that species (party mons store both).
export function resolveGrowthRate(
  mon: ParsedPokemon,
  known: GrowthRate | null,
  party: readonly ParsedPokemon[],
): GrowthRate | null {
  if (known && followsCurve(mon, known)) return known;
  const sources = [mon, ...party.filter((p) => p.speciesId === mon.speciesId)];
  for (const source of sources) {
    if (source.location !== 'party' || !source.level) continue;
    const fits = GROWTH_RATES.filter((r) => followsCurve(source, r) && followsCurve(mon, r));
    if (fits.length === 1) return fits[0];
  }
  return null;
}

function curveError(species: string): SaveEditError {
  return new SaveEditError(
    `${species}: Radical Red uses another experience curve for this species. Level it in game.`,
  );
}

/** Gender thresholds of the species gender ratios (female when the byte is below) */
const GENDER_THRESHOLDS = [31, 63, 127, 191];

export function sameGenderByte(byte: number, parity: number): number {
  for (let distance = 1; distance < 256; distance += 2) {
    for (const candidate of [byte + distance, byte - distance]) {
      if (candidate < 0 || candidate > 255 || (candidate & 1) !== parity) continue;
      if (GENDER_THRESHOLDS.every((t) => byte < t === candidate < t)) return candidate;
    }
  }
  return byte;
}

export function encodeText(text: string, length: number): number[] | null {
  if (text.length > length) return null;
  const out: number[] = [];
  for (const c of text) {
    const code = c.charCodeAt(0);
    if (c >= 'A' && c <= 'Z') out.push(0xbb + code - 65);
    else if (c >= 'a' && c <= 'z') out.push(0xd5 + code - 97);
    else if (c >= '0' && c <= '9') out.push(0xa1 + code - 48);
    else if (c === ' ') out.push(0x00);
    else if (c in SYMBOL_BYTES) out.push(SYMBOL_BYTES[c]);
    else return null;
  }
  while (out.length < length) out.push(0xff);
  return out;
}

function readBoxMoves(bytes: MonBytes): number[] {
  let packed = 0n;
  for (let i = 0; i < 5; i++) packed |= BigInt(bytes.getU8(BOX.moves + i)) << BigInt(8 * i);
  return [0, 1, 2, 3].map((i) => Number((packed >> BigInt(10 * i)) & 0x3ffn));
}

export function range(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i);
}
