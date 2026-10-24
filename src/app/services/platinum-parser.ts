import type { ParsedPokemon, Stats } from '../models/pokemon/pokemon';
import {
  BERRIES_POCKET,
  BOX_COUNT,
  BOX_MON_SIZE,
  BOX_NAME_SIZE,
  BOX_NAMES,
  decodeMon,
  decodePlatinumText,
  GENDER,
  GENERAL,
  ITEMS_POCKET,
  MAX_SPECIES,
  MON,
  PARTY,
  PARTY_COUNT,
  PARTY_MON_SIZE,
  PC_MONS,
  SLOTS_PER_BOX,
  speciesWithForm,
  STARTER,
  STORAGE,
  TM_POCKET,
  TRAINER_ID,
  TRAINER_NAME,
} from './platinum-format';
import type { ParsedSave } from './save-file-parser';

function readMon(stored: Uint8Array): ParsedPokemon | null {
  const data = decodeMon(stored);
  if (!data) return null;
  const view = new DataView(data.buffer);
  const u16 = (at: number) => view.getUint16(at, true);
  const species = u16(MON.species);
  if (species === 0 || species > MAX_SPECIES) return null;

  const personality = view.getUint32(0, true);
  const trainerId = u16(MON.otId);
  const secretId = u16(MON.otId + 2);
  const ivWord = view.getUint32(MON.ivWord, true);
  const slots = [0, 1, 2, 3].filter((i) => u16(MON.moves + i * 2) > 0);
  // In the order of the save: speed before the special stats
  const stats = (value: (index: number) => number): Stats => ({
    hp: value(0),
    atk: value(1),
    def: value(2),
    spe: value(3),
    spa: value(4),
    spd: value(5),
  });

  const mon: ParsedPokemon = {
    location: 'box',
    slot: 0,
    personality,
    trainerId,
    secretId,
    nickname: decodePlatinumText(view, MON.nickname, 22),
    otName: decodePlatinumText(view, MON.otName, 16),
    language: data[MON.language],
    speciesId: speciesWithForm(species, data[MON.form] >>> 3),
    heldItem: u16(MON.heldItem),
    experience: view.getUint32(MON.experience, true),
    friendship: data[MON.friendship],
    // Same order as shared/balls.ts, from 1
    ball: Math.max(0, data[MON.ball] - 1),
    moves: slots.map((i) => u16(MON.moves + i * 2)),
    pp: [],
    ppBonuses: slots.reduce((sum, i, n) => sum | ((data[MON.ppUps + i] & 3) << (2 * n)), 0),
    evs: stats((i) => data[MON.evs + i]),
    ivs: stats((i) => (ivWord >>> (5 * i)) & 0x1f),
    isEgg: ((ivWord >>> 30) & 1) === 1,
    abilitySlot: personality & 1,
    abilityId: data[MON.ability],
    hiddenAbility: false,
    isShiny: (trainerId ^ secretId ^ (personality >>> 16) ^ (personality & 0xffff)) < 8,
    metLocation: u16(MON.metLocation),
  };
  if (data.length === BOX_MON_SIZE) return mon;
  return {
    ...mon,
    location: 'party',
    pp: slots.map((i) => data[MON.pp + i]),
    level: data[MON.level],
    currentHp: u16(MON.currentHp),
    stats: {
      maxHp: u16(MON.maxHp),
      atk: u16(MON.stats),
      def: u16(MON.stats + 2),
      spe: u16(MON.stats + 4),
      spa: u16(MON.stats + 6),
      spd: u16(MON.stats + 8),
    },
  };
}

export function parsePlatinum(view: DataView, blocks: ReadonlyMap<number, number>): ParsedSave {
  const general = blocks.get(GENERAL)!;
  const storage = blocks.get(STORAGE)!;
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);

  const team: ParsedPokemon[] = [];
  for (let i = 0; i < Math.min(bytes[general + PARTY_COUNT], 6); i++) {
    const at = general + PARTY + i * PARTY_MON_SIZE;
    const mon = readMon(bytes.subarray(at, at + PARTY_MON_SIZE));
    if (mon) team.push({ ...mon, slot: i + 1 });
  }

  const pc: ParsedPokemon[] = [];
  for (let k = 0; k < BOX_COUNT * SLOTS_PER_BOX; k++) {
    const at = storage + PC_MONS + k * BOX_MON_SIZE;
    const mon = readMon(bytes.subarray(at, at + BOX_MON_SIZE));
    if (!mon) continue;
    const box = Math.floor(k / SLOTS_PER_BOX) + 1;
    pc.push({ ...mon, box, slot: (k % SLOTS_PER_BOX) + 1 });
  }

  const pocket = ({ at, slots }: { at: number; slots: number }) => {
    const ids: number[] = [];
    for (let i = 0; i < slots; i++) {
      const id = view.getUint16(general + at + i * 4, true);
      if (id && view.getUint16(general + at + i * 4 + 2, true)) ids.push(id);
    }
    return ids;
  };

  const starter = [387, 390, 393].indexOf(view.getUint16(general + STARTER, true));
  return {
    game: 'renegade-platinum',
    ...(starter >= 0 && { starter }),
    gender: bytes[general + GENDER] === 1 ? 'Girl' : 'Boy',
    team,
    pc,
    trainerName: decodePlatinumText(view, general + TRAINER_NAME, 16),
    trainerId: view.getUint16(general + TRAINER_ID, true),
    secretId: view.getUint16(general + TRAINER_ID + 2, true),
    boxNames: Array.from({ length: BOX_COUNT }, (_, i) =>
      decodePlatinumText(view, storage + BOX_NAMES + i * BOX_NAME_SIZE, BOX_NAME_SIZE),
    ),
    tmCase: pocket(TM_POCKET),
    bagItems: pocket(ITEMS_POCKET),
    bagBerries: pocket(BERRIES_POCKET),
  };
}
