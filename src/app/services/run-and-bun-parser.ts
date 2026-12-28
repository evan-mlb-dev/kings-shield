import { starterChoice } from '../shared/rivals';
import type { ParsedPokemon, ParsedSave, Stats } from './save-file-parser';

// Run & Bun (pokeemerald-expansion) keeps the Emerald layout: party in section 1, PC of 14 boxes
// of 80-byte encrypted Pokémon over sections 5-13. Its own bits: the egg flag is the one of the
// box Pokémon (0x13), the ability number takes 2 bits of the ribbons word (29-30).
export const PARTY_COUNT = 0x234;
export const PARTY = 0x238;
const PARTY_MON_SIZE = 100;
const BOX_MON_SIZE = 80;
const BOXES = 14;
const SLOTS_PER_BOX = 30;
const BOX_NAMES = 4 + BOXES * SLOTS_PER_BOX * BOX_MON_SIZE;
const BOX_NAME_SIZE = 9;
/** Every pocket of the bag, one after the other in section 1: [u16 item, u16 quantity ^ key] */
const BAG = 0x4e8;
const BAG_SLOTS = 539;
/** In section 0: the low half hides the quantities of the bag */
const ITEM_KEY = 0xa4;
/** In the flags of the game (saveblock 1, from section 2 on): one per trainer, set once beaten */
const FLAGS = 0x1614;
const TRAINER_FLAGS = 0x500;
/** The variable of the starter, after the flags */
const STARTER = FLAGS + 0x12c + 2 * 0x23;

/**
 * Level caps of Run & Bun ("Changements de mécaniques" of its documentation): a Pokémon stops
 * gaining experience at the cap, until the boss of the cap is beaten. Its trainers, by number
 */
const CAPS: readonly (readonly [number, readonly number[]])[] = [
  [12, [10]], // Aqua Grunt, Route 104
  [17, [20, 21]], // Aqua Grunts, Museum
  [21, [266]], // Brawly
  [25, [265]], // Roxanne
  [32, [855]], // Chelle, Route 117
  [35, [267]], // Wattson
  [38, [521, 524, 527, 530, 533, 536]], // Rival, Cycling Road
  [42, [269]], // Norman
  [48, [856]], // Vito, Fallarbor Town
  [54, [602]], // Maxie, Mt. Chimney
  [57, [268]], // Flannery
  [65, [32]], // Shelly, Weather Institute
  [66, [522, 525, 528, 531, 534, 537]], // Rival, Route 119
  [69, [270]], // Winona
  [73, [661, 662, 663, 664, 665, 666]], // Rival, Lilycove City
  [76, [859]], // Archie, Mt. Pyre
  [79, [601]], // Maxie, Magma Hideout
  [81, [30]], // Matt, Aqua Hideout
  [85, [271, 861, 862]], // Tate & Liza
  [89, [34]], // Archie, Seafloor Cavern
  [91, [272]], // Juan
  [95, [82]], // Vito, Victory Road
  [99, [335]], // Wallace
  [100, []],
];
export const RUN_AND_BUN_CAPS = CAPS.map(([cap]) => cap);

/** Numbers of the trainers: 1 to this one */
const TRAINERS = 863;

/** What a game on this layout stores its own way */
export interface MonFormat {
  pcSections: readonly number[];
  /** Bytes of data in each section */
  dataSize: number;
  own: (mon: {
    /** The Pokémon as stored, then its data decrypted, and where each part of it is */
    view: DataView;
    data: DataView;
    at: { G: number; A: number; M: number };
    party: boolean;
    personality: number;
    /** Trainer ID ^ secret ID ^ both halves of the personality: shiny under 8 */
    unlike: number;
    decode: (text: Uint8Array) => string;
  }) => Partial<ParsedPokemon>;
}

const RUN_AND_BUN: MonFormat = {
  pcSections: [5, 6, 7, 8, 9, 10, 11, 12, 13],
  dataSize: 0xf80,
  own: ({ view, data, at }) => {
    const ability = (data.getUint32(at.M + 8, true) >>> 29) & 3;
    return {
      isEgg: (view.getUint8(0x13) & 4) !== 0,
      abilitySlot: ability === 1 ? 1 : 0,
      hiddenAbility: ability === 2,
    };
  },
};

export const EMERALD: MonFormat = {
  ...RUN_AND_BUN,
  own: ({ data, at }) => {
    const ivWord = data.getUint32(at.M + 4, true);
    return {
      isEgg: ((ivWord >>> 30) & 1) === 1,
      abilitySlot: ivWord >>> 31,
      // Emerald counts the balls from 1, in the order of shared/balls.ts
      ball: ((data.getUint16(at.M + 2, true) >>> 11) & 15) - 1,
    };
  },
};

/** Growth, Attacks, EVs, Misc: where each one is, for each personality % 24 */
export const ORDERS = [
  'GAEM', 'GAME', 'GEAM', 'GEMA', 'GMAE', 'GMEA', 'AGEM', 'AGME', 'AEGM', 'AEMG', 'AMGE', 'AMEG',
  'EGAM', 'EGMA', 'EAGM', 'EAMG', 'EMGA', 'EMAG', 'MGAE', 'MGEA', 'MAGE', 'MAEG', 'MEGA', 'MEAG',
]; // prettier-ignore

/** The 48 bytes of data of a Pokémon, decrypted; null when its checksum is wrong */
function decrypt(bytes: Uint8Array, at: number): DataView | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset + at);
  const key = (view.getUint32(0, true) ^ view.getUint32(4, true)) >>> 0;
  const data = new DataView(new ArrayBuffer(48));
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    data.setUint32(i * 4, (view.getUint32(0x20 + i * 4, true) ^ key) >>> 0, true);
    sum = (sum + data.getUint16(i * 4, true) + data.getUint16(i * 4 + 2, true)) & 0xffff;
  }
  return sum === view.getUint16(0x1c, true) ? data : null;
}

function parseMon(
  bytes: Uint8Array,
  at: number,
  party: boolean,
  decode: (text: Uint8Array) => string,
  format: MonFormat,
): ParsedPokemon | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset + at);
  if (!view.getUint32(0, true) && !view.getUint32(4, true)) return null;
  const data = decrypt(bytes, at);
  const order = ORDERS[view.getUint32(0, true) % 24];
  return data && readMon(bytes, at, data, order, party, decode, format.own);
}

/** A Pokémon once its 48 bytes of data are decrypted, its four parts in this order */
export function readMon(
  bytes: Uint8Array,
  at: number,
  data: DataView,
  order: string,
  party: boolean,
  decode: (text: Uint8Array) => string,
  own: MonFormat['own'],
): ParsedPokemon | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset + at);
  const personality = view.getUint32(0, true);
  const otId = view.getUint32(4, true);
  const [G, A, E, M] = ['G', 'A', 'E', 'M'].map((part) => order.indexOf(part) * 12);
  const speciesId = data.getUint16(G, true);
  if (!speciesId) return null;

  const moves = [0, 1, 2, 3].map((i) => data.getUint16(A + 2 * i, true));
  const ivWord = data.getUint32(M + 4, true);
  const tid = otId & 0xffff;
  const sid = otId >>> 16;
  const unlike = tid ^ sid ^ (personality >>> 16) ^ (personality & 0xffff);
  const stat = (i: number) => view.getUint16(0x58 + 2 * i, true);
  return {
    location: party ? 'party' : 'box',
    slot: 0,
    personality,
    trainerId: tid,
    secretId: sid,
    nickname: decode(bytes.subarray(at + 0x08, at + 0x12)),
    otName: decode(bytes.subarray(at + 0x14, at + 0x1b)),
    language: bytes[at + 0x12],
    speciesId,
    heldItem: data.getUint16(G + 2, true),
    experience: data.getUint32(G + 4, true),
    ppBonuses: data.getUint8(G + 8),
    friendship: data.getUint8(G + 9),
    moves: moves.filter(Boolean),
    pp: party ? moves.flatMap((move, i) => (move ? [data.getUint8(A + 8 + i)] : [])) : [],
    evs: {
      hp: data.getUint8(E),
      atk: data.getUint8(E + 1),
      def: data.getUint8(E + 2),
      spe: data.getUint8(E + 3),
      spa: data.getUint8(E + 4),
      spd: data.getUint8(E + 5),
    },
    ivs: ivsOf(ivWord),
    isEgg: false,
    abilitySlot: 0,
    isShiny: unlike < 8,
    ...own({ view, data, at: { G, A, M }, party, personality, unlike, decode }),
    metLocation: data.getUint8(M + 1),
    ...(party && {
      level: bytes[at + 0x54],
      currentHp: view.getUint16(0x56, true),
      stats: {
        maxHp: stat(0),
        atk: stat(1),
        def: stat(2),
        spe: stat(3),
        spa: stat(4),
        spd: stat(5),
      },
    }),
  };
}

function ivsOf(word: number): Stats {
  const iv = (i: number) => (word >>> (5 * i)) & 0x1f;
  return { hp: iv(0), atk: iv(1), def: iv(2), spe: iv(3), spa: iv(4), spd: iv(5) };
}

/** A save with the Emerald layout: its party holds a Pokémon whose checksum is right */
export function isEmeraldLayout(bytes: Uint8Array, sections: ReadonlyMap<number, number>): boolean {
  const party = sections.get(1)!;
  const count = new DataView(bytes.buffer, bytes.byteOffset).getUint32(party + PARTY_COUNT, true);
  return count >= 1 && count <= 6 && !!decrypt(bytes, party + PARTY);
}

/** What every game on the Emerald layout shares: the trainer, the party, the PC and block 1 */
export function readEmerald(
  bytes: Uint8Array,
  sections: ReadonlyMap<number, number>,
  decode: (text: Uint8Array) => string,
  format = RUN_AND_BUN,
) {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const { pcSections, dataSize } = format;
  const trainer = sections.get(0)!;
  const partyAt = sections.get(1)!;
  const team: ParsedPokemon[] = [];
  for (let i = 0; i < Math.min(view.getUint32(partyAt + PARTY_COUNT, true), 6); i++) {
    const mon = parseMon(bytes, partyAt + PARTY + i * PARTY_MON_SIZE, true, decode, format);
    if (mon) team.push({ ...mon, slot: i + 1 });
  }

  const pcData = new Uint8Array(pcSections.length * dataSize);
  pcSections.forEach((id, i) => {
    const at = sections.get(id)!;
    pcData.set(bytes.subarray(at, at + dataSize), i * dataSize);
  });
  const pc: ParsedPokemon[] = [];
  for (let k = 0; k < BOXES * SLOTS_PER_BOX; k++) {
    const mon = parseMon(pcData, 4 + k * BOX_MON_SIZE, false, decode, format);
    if (!mon) continue;
    pc.push({
      ...mon,
      box: Math.floor(k / SLOTS_PER_BOX) + 1,
      slot: (k % SLOTS_PER_BOX) + 1,
    });
  }
  const boxNames = Array.from({ length: BOXES }, (_, i) => {
    const at = BOX_NAMES + i * BOX_NAME_SIZE;
    return decode(pcData.subarray(at, at + BOX_NAME_SIZE)).trim();
  });

  const block1 = new Uint8Array(
    [1, 2, 3, 4].flatMap((id) => {
      const at = sections.get(id)!;
      return [...bytes.subarray(at, at + dataSize)];
    }),
  );
  const otId = view.getUint32(trainer + 0x0a, true);
  return {
    block1,
    save: {
      team,
      pc,
      trainerName: decode(bytes.subarray(trainer, trainer + 7)),
      trainerId: otId & 0xffff,
      secretId: otId >>> 16,
      boxNames,
    },
  };
}

export function parseRunAndBun(
  bytes: Uint8Array,
  sections: ReadonlyMap<number, number>,
  decode: (text: Uint8Array) => string,
): ParsedSave {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const { block1, save } = readEmerald(bytes, sections, decode);
  const partyAt = sections.get(1)!;

  // shortcut: past the last boss beaten, a boss whose trainer number is wrong does not hold it back
  const beaten = (trainer: number) => {
    const flag = TRAINER_FLAGS + trainer;
    return (block1[FLAGS + (flag >> 3)] >> (flag & 7)) & 1;
  };
  const last = CAPS.reduce((at, [, trainers], i) => (trainers.some(beaten) ? i : at), -1);

  const key = view.getUint16(sections.get(0)! + ITEM_KEY, true);
  const owned: number[] = [];
  for (let i = 0; i < BAG_SLOTS; i++) {
    const at = partyAt + BAG + 4 * i;
    const item = view.getUint16(at, true);
    if (item && (view.getUint16(at + 2, true) ^ key) > 0) owned.push(item);
  }

  return {
    game: 'run-and-bun',
    ...save,
    // Every pocket together: the TMs, and the items to hold sorted by their pocket
    tmCase: owned,
    bagItems: owned,
    levelCap: CAPS[last + 1][0],
    levelCaps: RUN_AND_BUN_CAPS,
    starter: starterChoice(block1[STARTER] | (block1[STARTER + 1] << 8), save.team),
    beatenTrainers: Array.from({ length: TRAINERS }, (_, i) => i + 1).filter(beaten),
  };
}
