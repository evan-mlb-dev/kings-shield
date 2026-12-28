import {
  experienceForLevel,
  type GrowthRate,
  levelFromExperience,
  MAX_LEVEL,
} from '../shared/experience';
import { EmeraldImperiumEditor } from './emerald-imperium-editor';
import { EmeraldKaizoEditor } from './emerald-kaizo-editor';
import { EmeraldSeaglassEditor } from './emerald-seaglass-editor';
import { SoulGoldEditor } from './soul-gold-editor';
import { RunAndBunEditor } from './run-and-bun-editor';
import {
  BOX_COUNT,
  BOX_MON_SIZE,
  DATA_SIZE,
  eliteReduxBall,
  EVS_ON,
  EVS_OPTION,
  OT_GENDER_BIT,
  PARTY,
  PARTY_MON_SIZE,
  PC_MONS,
  SLOTS_PER_BOX,
} from './elite-redux-parser';
import { EliteReduxRun } from './elite-redux-run';
import type { RunOptions } from '../shared/elite-redux-options';
import { SHINY_TIERS } from '../shared/shiny-tiers';
import { PlatinumEditor } from './platinum-editor';
import type { PokemonLookup } from './pokemon.models';
import {
  type AbilityChoice,
  checkSpread,
  computeStats,
  encodeText,
  MAX_FRIENDSHIP,
  isOwner,
  MonBytes,
  natureOf,
  OT_NAME_LENGTH,
  type Owner,
  PC_FULL,
  range,
  SaveEditError,
  SaveEditor,
  SPREAD_ORDER,
  writableName,
} from './save-editor';
import {
  choosableInnates,
  type Combo,
  compatibleWith,
  findCombos,
  type Forms,
  give,
  giveAbility,
  giveCombo,
  type Picks,
  type RandomRun,
  randomRun,
  setRandomInnates,
  type Target,
  turnOnRandomAbilities,
} from '../shared/elite-redux-personality';
import { tintOf } from '../shared/individual-colors';
import type { ParsedPokemon, ParsedSave, Stats } from './save-file-parser';
import type { SaveFileWriter } from './save-file-writer';

const OT_ID = 0x04;
const OT_NAME = 0x1f;
const NICKNAME = 0x26;
export const ELITE_REDUX_NAME_LENGTH = 12;
/** hp, atk, def, spe, spa, spd: a byte each */
const EVS = 0x18;
const FLAGS = 0x32;
/** In the flags: the Speed IV is 0 */
const SPEED_DOWN = 0x20;

/** Bit fields, as [offset of the 32-bit word, first bit, width] */
type Field = readonly [number, number, number];
const MOVES: readonly Field[] = [
  [0x08, 0, 11],
  [0x0c, 0, 11],
  [0x0c, 11, 11],
  [0x10, 16, 11],
];
const EXPERIENCE: Field = [0x08, 11, 21];
const FRIENDSHIP: Field = [0x0c, 22, 8];
const ALPHA: Field = [0x0c, 31, 1];
const SPECIES: Field = [0x10, 0, 16];
const HELD_ITEM: Field = [0x14, 0, 10];
const NATURE: Field = [0x14, 10, 5];
const SHINY: Field = [0x14, 26, 2];
/** Best shininess it ever had (the game lets the player switch back to it) */
const MAX_SHINY: Field = [0x14, 28, 2];
const ABILITY: Field = [0x14, 30, 2];

/** After the 52 bytes shared with the PC */
const PP = 0x34;
const LEVEL = 0x3c;
const MAIL = 0x3d;
const CURRENT_HP = 0x3e;
const MAX_HP = 0x40;
const STATS = 0x42;
const BATTLE_STATS = ['atk', 'def', 'spe', 'spa', 'spd'] as const;

const NO_STATS: Stats = { hp: 0, atk: 0, def: 0, spe: 0, spa: 0, spd: 0 };

/** As many HP lost as before; a fainted Pokémon stays so */
const keptHp = (hp: number, oldMax: number, newMax: number) =>
  hp === 0 ? 0 : Math.max(1, Math.min(newMax, hp + newMax - oldMax));

export function createSaveEditor(writer: SaveFileWriter, lookup: PokemonLookup): SaveEditor {
  if (writer.isPlatinum) return new PlatinumEditor(writer, lookup);
  if (writer.emerald === 'emerald-imperium') return new EmeraldImperiumEditor(writer, lookup);
  if (writer.emerald === 'emerald-seaglass') return new EmeraldSeaglassEditor(writer, lookup);
  if (writer.emerald === 'soul-gold') return new SoulGoldEditor(writer, lookup);
  if (writer.emerald === 'emerald-kaizo') return new EmeraldKaizoEditor(writer, lookup);
  if (writer.emerald) return new RunAndBunEditor(writer, lookup);
  return writer.isEliteRedux
    ? new EliteReduxEditor(writer, lookup)
    : new SaveEditor(writer, lookup);
}

function get(bytes: MonBytes, [at, shift, width]: Field): number {
  return (bytes.getU32(at) >>> shift) & (2 ** width - 1);
}

function set(bytes: MonBytes, [at, shift, width]: Field, value: number): void {
  const mask = ((2 ** width - 1) << shift) >>> 0;
  bytes.setU32(at, ((bytes.getU32(at) & ~mask) | ((value << shift) & mask)) >>> 0);
}

/** Edits an Elite Redux save: same operations, its own Pokémon format (see elite-redux-parser) */
export class EliteReduxEditor extends SaveEditor {
  override growthRate(): GrowthRate {
    return 'slow';
  }

  override setLevel(mon: ParsedPokemon, level: number): void {
    const target = Math.max(1, Math.min(MAX_LEVEL, Math.round(level)));
    const bytes = this.locate(mon);
    this.keepingStats(bytes, mon, () => {
      set(bytes, EXPERIENCE, experienceForLevel('slow', target));
      if (mon.location === 'party') bytes.setU8(LEVEL, target);
      return mon;
    });
  }

  override setNatureAndShiny(
    mon: ParsedPokemon,
    change: { nature?: number; shiny?: boolean; shinyTier?: number },
  ): ParsedPokemon {
    const nature = change.nature ?? natureOf(mon);
    if (!Number.isInteger(nature) || nature < 0 || nature > 24) {
      throw new SaveEditError(`Unknown nature #${nature}.`);
    }
    const bytes = this.locate(mon);
    const before = get(bytes, SHINY);
    const best = get(bytes, MAX_SHINY);
    let tier = change.shinyTier ?? before;
    // Switched on without a tier: the best one it had
    if (change.shinyTier === undefined && change.shiny !== undefined) {
      tier = change.shiny ? before || Math.max(1, best) : 0;
    }
    if (!Number.isInteger(tier) || tier < 0 || tier >= SHINY_TIERS.length) {
      throw new SaveEditError(`Unknown shininess #${tier}.`);
    }
    if (tier !== before) {
      set(bytes, SHINY, tier);
      set(bytes, MAX_SHINY, Math.max(best, tier));
    }
    return this.keepingStats(bytes, mon, () => {
      set(bytes, NATURE, nature);
      return { ...mon, nature, isShiny: tier > 0, shinyTier: tier };
    });
  }

  override setTrainerId(mon: ParsedPokemon, trainerId: number, secretId: number): ParsedPokemon {
    for (const id of [trainerId, secretId]) {
      if (!Number.isInteger(id) || id < 0 || id > 0xffff) {
        throw new SaveEditError('A trainer ID is a number from 0 to 65535.');
      }
    }
    this.locate(mon).setU32(OT_ID, ((secretId << 16) | trainerId) >>> 0);
    return { ...mon, trainerId, secretId };
  }

  /** Its nature, shininess and ability are stored apart: only its colours and gender follow */
  override setPersonality(mon: ParsedPokemon, personality: number): ParsedPokemon {
    this.locate(mon).setU32(0, personality);
    const tint = mon.tint && !mon.isAlpha ? tintOf(personality, true, false) : mon.tint;
    // A random run works the moves, types, abilities and innates out from the personality
    return {
      ...mon,
      personality,
      tint,
      ...(mon.randomMoves ? { randomMoves: { ...mon.randomMoves, personality } } : {}),
      ...(mon.randomTypes ? { randomTypes: { ...mon.randomTypes, personality } } : {}),
      ...(mon.randomAbilities ? { randomAbilities: { ...mon.randomAbilities, personality } } : {}),
      ...(mon.randomInnates ? { randomInnates: { ...mon.randomInnates, personality } } : {}),
    };
  }

  override setNickname(mon: ParsedPokemon, name: string): ParsedPokemon {
    const encoded = encodeText(name, ELITE_REDUX_NAME_LENGTH);
    if (!encoded || !name.trim()) {
      throw new SaveEditError(
        `"${name}" cannot be a nickname: 1 to ${ELITE_REDUX_NAME_LENGTH} letters, digits, spaces or simple symbols.`,
      );
    }
    const bytes = this.locate(mon);
    if (name === mon.nickname) return mon;
    encoded.forEach((b, i) => bytes.setU8(NICKNAME + i, b));
    return { ...mon, nickname: name };
  }

  override setFriendship(mon: ParsedPokemon, friendship: number): ParsedPokemon {
    if (!Number.isInteger(friendship) || friendship < 0 || friendship > MAX_FRIENDSHIP) {
      throw new SaveEditError(`Friendship must be between 0 and ${MAX_FRIENDSHIP}.`);
    }
    set(this.locate(mon), FRIENDSHIP, friendship);
    return { ...mon, friendship };
  }

  override setBall(mon: ParsedPokemon, ball: number): ParsedPokemon {
    const value = eliteReduxBall(ball);
    if (value < 0) throw new SaveEditError(`Unknown ball #${ball}.`);
    const bytes = this.locate(mon);
    bytes.setU8(FLAGS, (bytes.getU8(FLAGS) & ~0x1f) | value);
    return { ...mon, ball };
  }

  /** The game has no IVs of its own: 31 everywhere, but for a Speed that can be brought to 0 */
  override setSpread(mon: ParsedPokemon, ivs: Stats, evs: Stats): ParsedPokemon {
    checkSpread(mon, ivs, evs);
    if (SPREAD_ORDER.some((key) => ivs[key] !== 31 && (key !== 'spe' || ivs.spe !== 0))) {
      throw new SaveEditError('In this game, only the Speed IV changes: 31 or 0.');
    }
    const bytes = this.locate(mon);
    return this.keepingStats(bytes, mon, () => {
      SPREAD_ORDER.forEach((key, i) => bytes.setU8(EVS + i, evs[key]));
      const flags = bytes.getU8(FLAGS) & ~SPEED_DOWN;
      bytes.setU8(FLAGS, ivs.spe === 0 ? flags | SPEED_DOWN : flags);
      return { ...mon, ivs: { ...ivs }, evs: { ...evs } };
    });
  }

  override setHeldItem(mon: ParsedPokemon, itemId: number): ParsedPokemon {
    if (itemId !== 0 && !this.lookup.items.has(itemId)) {
      throw new SaveEditError(`Unknown item #${itemId}.`);
    }
    set(this.locate(mon), HELD_ITEM, itemId);
    return { ...mon, heldItem: itemId };
  }

  override setAbility(mon: ParsedPokemon, ability: AbilityChoice): ParsedPokemon {
    const abilityIds = this.lookup.species.get(mon.speciesId)?.abilityIds ?? [];
    if (![0, 1, 2].includes(ability) || !abilityIds[ability === 2 ? 0 : 1 + ability]) {
      throw new SaveEditError('This species does not have this ability.');
    }
    const bytes = this.locate(mon);
    if (get(bytes, ABILITY) === ability) return mon;
    set(bytes, ABILITY, ability);
    return { ...mon, abilitySlot: ability === 1 ? 1 : 0, hiddenAbility: ability === 2 };
  }

  override get random(): RandomRun {
    return randomRun(this.writer.view, this.writer.sectionOffset(0));
  }

  override extend(): void {
    turnOnRandomAbilities(this.writer.view, this.writer.sectionOffset(0));
  }

  override choosableInnates(speciesId: number): number[] {
    if (!this.random.innates) return [];
    return choosableInnates(this.innatesOf(speciesId), this.lastAbility);
  }

  /** To be read again from the save afterwards */
  override setAnyAbility(mon: ParsedPokemon, abilityId: number): ParsedPokemon {
    const mega = this.megaOf(mon);
    const forms = (mega ? [mon.speciesId, mega] : [mon.speciesId]).map((id) => [
      id,
      ...(this.lookup.species.get(id)?.abilityIds ?? []),
    ]);
    this.check(abilityId, giveAbility(this.locate(mon), forms, abilityId, this.lastAbility));
    return mon;
  }

  /** To be read again from the save afterwards */
  override givePick(mon: ParsedPokemon, target: Target, id: number, keep: Picks): Target[] {
    const { abilities, innates } = this.random;
    const kept =
      innates && (abilities || target !== 'ability')
        ? give(this.locate(mon), this.formsOf(mon), target, id, keep, this.lastAbility)
        : null;
    this.check(id, kept !== null);
    return kept!;
  }

  override compatible(mon: ParsedPokemon, target: Target, keep: Picks): number[] {
    return compatibleWith(this.locate(mon), this.formsOf(mon), target, keep, this.lastAbility);
  }

  override combos(mon: ParsedPokemon, wanted: readonly number[]): Combo[] {
    const { abilities, innates } = this.random;
    if (!innates) return [];
    return findCombos(this.locate(mon), this.formsOf(mon), wanted, abilities, this.lastAbility);
  }

  /** To be read again from the save afterwards */
  override setCombo(mon: ParsedPokemon, combo: Combo): void {
    giveCombo(this.locate(mon), combo);
  }

  private formsOf(mon: ParsedPokemon): Forms {
    return {
      own: [mon.speciesId, ...(this.lookup.species.get(mon.speciesId)?.abilityIds ?? [])],
      innate: this.innatesOf(this.megaOf(mon) ?? mon.speciesId),
    };
  }

  private get lastAbility(): number {
    return Math.max(...this.lookup.abilities.keys());
  }

  private megaOf(mon: ParsedPokemon): number | undefined {
    return this.lookup.megas?.get(mon.speciesId)?.get(mon.heldItem);
  }

  private innatesOf(speciesId: number): number[] {
    return [speciesId, ...(this.lookup.species.get(speciesId)?.innateIds ?? [])];
  }

  private check(abilityId: number, done: boolean): void {
    if (done) return;
    const name = this.lookup.abilities.get(abilityId)?.name ?? `#${abilityId}`;
    throw new SaveEditError(`The game cannot give ${name} to this Pokémon.`);
  }

  override setSpecies(mon: ParsedPokemon, speciesId: number): ParsedPokemon {
    if (!this.lookup.species.has(speciesId)) {
      throw new SaveEditError(`Unknown species #${speciesId}.`);
    }
    const bytes = this.locate(mon);
    if (speciesId === mon.speciesId) return mon;
    let edited = this.keepingStats(bytes, mon, () => {
      set(bytes, SPECIES, speciesId);
      return { ...mon, speciesId };
    });
    // A few species have no second or third ability
    const choice = get(bytes, ABILITY);
    if (!this.lookup.species.get(speciesId)!.abilityIds[choice === 2 ? 0 : 1 + choice]) {
      edited = this.setAbility(edited, 0);
    }
    // Named after its species: follows an evolution, but forms share their name
    const from = this.baseName(mon.speciesId);
    const to = this.baseName(speciesId);
    return to && from !== to && mon.nickname === from && encodeText(to, ELITE_REDUX_NAME_LENGTH)
      ? this.setNickname(edited, to)
      : edited;
  }

  private baseName(speciesId: number): string | undefined {
    const base = this.lookup.forms?.get(speciesId)?.[0] ?? speciesId;
    return this.lookup.species.get(base)?.name;
  }

  override setMoves(mon: ParsedPokemon, moves: readonly number[]): void {
    const ids = moves.filter((id) => id > 0);
    if (ids.length === 0) throw new SaveEditError('A Pokémon needs at least one move.');
    if (ids.length > 4) throw new SaveEditError('A Pokémon knows at most 4 moves.');
    if (new Set(ids).size !== ids.length) throw new SaveEditError('The same move appears twice.');
    for (const id of ids) {
      if (!this.lookup.moves.has(id)) throw new SaveEditError(`Unknown move #${id}.`);
    }
    const bytes = this.locate(mon);
    MOVES.forEach((field, i) => {
      const id = ids[i] ?? 0;
      if (get(bytes, field) === id) return;
      set(bytes, field, id);
      if (mon.location === 'party') bytes.setU8(PP + i, this.maxPp(id));
    });
  }

  /** Every move has its PP Ups from the start */
  private maxPp(moveId: number): number {
    return Math.floor(((this.lookup.moves.get(moveId)?.basePp ?? 0) * 8) / 5);
  }

  /**
   * Runs a change, then works the party stats out again. Which IVs and EVs count depends on the
   * difficulty and the options of the run: the set that gives the current stats is the right one.
   */
  private keepingStats(
    bytes: MonBytes,
    mon: ParsedPokemon,
    change: () => ParsedPokemon,
  ): ParsedPokemon {
    if (mon.location !== 'party') return change();
    const oldMax = bytes.getU16(MAX_HP);
    const counted = this.countedIn(bytes, mon);
    const edited = change();
    const stats = this.countedStats(edited, bytes.getU8(LEVEL), counted);
    this.writeStats(bytes, stats, keptHp(bytes.getU16(CURRENT_HP), oldMax, stats.hp));
    return edited;
  }

  private countedIn(bytes: MonBytes, mon: ParsedPokemon): { ivs: boolean; evs: boolean } {
    // Several can fit (no EVs yet): the option of the run first
    const on = (new EliteReduxRun(this.writer).read(EVS_OPTION) & EVS_ON) !== 0;
    const options = [
      { ivs: true, evs: on },
      { ivs: true, evs: !on },
      { ivs: false, evs: on },
      { ivs: false, evs: !on },
    ];
    const found = options.find((counted) => {
      const stats = this.countedStats(mon, bytes.getU8(LEVEL), counted);
      return (
        stats.hp === bytes.getU16(MAX_HP) &&
        BATTLE_STATS.every((stat, i) => stats[stat] === bytes.getU16(STATS + i * 2))
      );
    });
    return found ?? { ivs: true, evs: on };
  }

  override setRun(run: Partial<RunOptions>, mons: readonly ParsedPokemon[]): void {
    const data = new EliteReduxRun(this.writer);
    if (run.season !== undefined) data.setSeason(run.season);
    if (run.gender !== undefined) {
      data.setGender(run.gender);
      for (const mon of mons) {
        const bytes = this.locate(mon);
        const rest = bytes.getU8(FLAGS) & ~OT_GENDER_BIT;
        bytes.setU8(FLAGS, rest | (run.gender === 'Girl' ? OT_GENDER_BIT : 0));
      }
    }
    if (run.innates !== undefined) {
      setRandomInnates(this.writer.view, this.writer.sectionOffset(0), run.innates);
    }
    if (run.evs !== undefined) {
      data.write(EVS_OPTION, [(data.read(EVS_OPTION) & ~EVS_ON) | (run.evs ? EVS_ON : 0)]);
    }
  }

  /** The stats of the party are in the save: worked out again with or without the EVs */
  override countEvs(team: readonly ParsedPokemon[], evs: boolean): void {
    for (const mon of team) {
      const bytes = this.locate(mon);
      const { ivs } = this.countedIn(bytes, mon);
      const stats = this.countedStats(mon, bytes.getU8(LEVEL), { ivs, evs });
      const hp = keptHp(bytes.getU16(CURRENT_HP), bytes.getU16(MAX_HP), stats.hp);
      this.writeStats(bytes, stats, hp);
    }
  }

  private countedStats(
    mon: ParsedPokemon,
    level: number,
    counted: { ivs: boolean; evs: boolean },
  ): Stats {
    return this.stats(
      mon,
      level,
      counted.ivs ? mon.ivs : NO_STATS,
      counted.evs ? mon.evs : NO_STATS,
    );
  }

  private stats(mon: ParsedPokemon, level: number, ivs: Stats, evs: Stats): Stats {
    const species = this.lookup.species.get(mon.speciesId);
    if (!species) throw new SaveEditError(`Unknown species #${mon.speciesId}.`);
    const nature = this.lookup.natures[natureOf(mon)] ?? null;
    const oneHp = species.name.startsWith('Shedinja');
    return computeStats(species.baseStats, ivs, evs, level, nature, oneHp);
  }

  private writeStats(bytes: MonBytes, stats: Stats, currentHp: number): void {
    bytes.setU16(MAX_HP, stats.hp);
    bytes.setU16(CURRENT_HP, currentHp);
    BATTLE_STATS.forEach((stat, i) => bytes.setU16(STATS + i * 2, stats[stat]));
  }

  override setParty(team: readonly ParsedPokemon[], save: ParsedSave): void {
    if (team.length < 1 || team.length > 6) {
      throw new SaveEditError('The team needs 1 to 6 Pokémon.');
    }
    // By slot: another one may have the same personality
    const staying = new Set(team.map((p) => (p.location === 'party' ? p.slot : 0)));
    const partyBytes = team.map((mon) =>
      mon.location === 'party'
        ? this.read(this.locate(mon), PARTY_MON_SIZE)
        : this.partyBytes(mon, save),
    );
    // The PC format is the start of the party one
    const leaving = save.team
      .filter((p) => !staying.has(p.slot))
      .map((mon) => this.read(this.locate(mon), BOX_MON_SIZE));

    const free: number[][] = [];
    for (const mon of team.filter((p) => p.location === 'box')) {
      const offsets = this.byteOffsets(mon);
      offsets.forEach((o) => this.writer.view.setUint8(o, 0));
      free.push(offsets);
    }
    for (let k = 0; k < BOX_COUNT * SLOTS_PER_BOX && free.length < leaving.length; k++) {
      const offsets = this.offsets(PC_MONS + k * BOX_MON_SIZE, BOX_MON_SIZE);
      const empty = offsets.every((o) => this.writer.view.getUint8(o) === 0);
      if (empty && !free.some((f) => f[0] === offsets[0])) free.push(offsets);
    }
    if (free.length < leaving.length) {
      throw new SaveEditError('The PC is full: no room for the Pokémon leaving the team.');
    }
    leaving.forEach((data, i) => free[i].forEach((o, j) => this.writer.view.setUint8(o, data[j])));

    for (let slot = 0; slot < 6; slot++) {
      const data = partyBytes[slot] ?? new Uint8Array(PARTY_MON_SIZE);
      this.offsets(PARTY + 4 + slot * PARTY_MON_SIZE, PARTY_MON_SIZE).forEach((o, j) =>
        this.writer.view.setUint8(o, data[j]),
      );
    }
    this.writer.view.setUint8(this.offsets(PARTY, 1)[0], team.length);
  }

  override insertCopy(model: ParsedPokemon, personality: number, owner: Owner): void {
    // The PC format is the start of the party one
    const data = this.read(this.locate(model), BOX_MON_SIZE);
    const bytes = new MonBytes(new DataView(data.buffer), range(BOX_MON_SIZE));
    bytes.setU32(0, personality);
    bytes.setU32(OT_ID, ((owner.secretId << 16) | owner.trainerId) >>> 0);
    if (!isOwner(model, owner)) {
      encodeText(owner.trainerName, OT_NAME_LENGTH)?.forEach((b, i) => bytes.setU8(OT_NAME + i, b));
    }
    set(bytes, ALPHA, 0);
    set(bytes, SHINY, 0);
    set(bytes, MAX_SHINY, 0);
    for (let k = 0; k < BOX_COUNT * SLOTS_PER_BOX; k++) {
      const offsets = this.offsets(PC_MONS + k * BOX_MON_SIZE, BOX_MON_SIZE);
      if (offsets.some((o) => this.writer.view.getUint8(o) !== 0)) continue;
      offsets.forEach((o, i) => this.writer.view.setUint8(o, data[i]));
      return;
    }
    throw new SaveEditError(PC_FULL);
  }

  override defaultName(speciesId: number): string {
    return writableName(this.baseName(speciesId) ?? '', ELITE_REDUX_NAME_LENGTH, encodeText);
  }

  override canStore(): boolean {
    return true;
  }

  /** A PC Pokémon as it joins the party: healed, as the game does */
  private partyBytes(mon: ParsedPokemon, save: ParsedSave): Uint8Array {
    const party = new Uint8Array(PARTY_MON_SIZE);
    party.set(this.read(this.locate(mon), BOX_MON_SIZE));
    const bytes = new MonBytes(new DataView(party.buffer), range(PARTY_MON_SIZE));
    MOVES.forEach((field, i) => bytes.setU8(PP + i, this.maxPp(get(bytes, field))));
    const level = levelFromExperience('slow', mon.experience);
    bytes.setU8(LEVEL, level);
    bytes.setU8(MAIL, 0xff);
    const evs = save.evsDisabled ? NO_STATS : mon.evs;
    const stats = this.stats(mon, level, mon.ivs, evs);
    this.writeStats(bytes, stats, stats.hp);
    return party;
  }

  protected override locate(mon: ParsedPokemon): MonBytes {
    const bytes = new MonBytes(this.writer.view, this.byteOffsets(mon));
    if (bytes.getU32(0) !== mon.personality >>> 0) {
      throw new SaveEditError('This Pokémon is not where expected in the save: was it moved?');
    }
    return bytes;
  }

  protected override byteOffsets(mon: ParsedPokemon): number[] {
    if (mon.location === 'party') {
      return this.offsets(PARTY + 4 + (mon.slot - 1) * PARTY_MON_SIZE, PARTY_MON_SIZE);
    }
    const index = ((mon.box ?? 1) - 1) * SLOTS_PER_BOX + (mon.slot - 1);
    return this.offsets(PC_MONS + index * BOX_MON_SIZE, BOX_MON_SIZE);
  }

  /** File offsets of a range of the save data, which runs from a section to the next */
  private offsets(start: number, size: number): number[] {
    return range(size).map((i) => {
      const position = start + i;
      return this.writer.sectionOffset(Math.floor(position / DATA_SIZE)) + (position % DATA_SIZE);
    });
  }
}
