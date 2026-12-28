import { starterChoice } from '../shared/rivals';
import { hasSeaglassBag } from './emerald-seaglass-parser';
import { EMERALD, isEmeraldLayout, readEmerald } from './run-and-bun-parser';
import type { ParsedSave } from './save-file-parser';

// Emerald Kaizo keeps the saves of Pokémon Emerald as they are.
/** In section 0: hides the money, and its low half the quantities of the bag */
const KEY = 0xac;
const GENDER = 0x08;
// Block 1, from section 1 on
const MONEY = 0x490;
const COINS = 0x494;
const MAX_MONEY = 999_999;
const MAX_COINS = 9_999;
/** [u16 item, u16 quantity ^ key]: items, key items, balls, TMs and HMs, berries, one after the other */
const BAG = 0x560;
const BAG_END = 0x848;
const FLAGS = 0x1270;
const TRAINER_FLAGS = 0x500;
const BADGES = 0x867;
const STARTER = 0x139c + 2 * 0x23;
/** Numbers of the trainers: 1 to this one */
const TRAINERS = 854;

/**
 * Nothing holds the levels back in the game: these are the caps players set themselves, the highest
 * level of the next Gym Leader, then of the League (build-emerald-kaizo-data.mjs prints them)
 */
export const EMERALD_KAIZO_CAPS = [15, 19, 29, 42, 48, 55, 70, 77, 100];

/**
 * Which game wrote a save with the Emerald layout. Run & Bun keeps its key elsewhere: read with the
 * one of Emerald, its money is out of bounds.
 * shortcut: a save of Emerald itself is read as Emerald Kaizo, nothing in it tells them apart
 */
export function emeraldGame(
  bytes: Uint8Array,
  sections: ReadonlyMap<number, number>,
): 'run-and-bun' | 'emerald-kaizo' | 'emerald-seaglass' | null {
  if (!isEmeraldLayout(bytes, sections)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const key = view.getUint32(sections.get(0)! + KEY, true);
  const block = sections.get(1)!;
  const money = (view.getUint32(block + MONEY, true) ^ key) >>> 0;
  const coins = view.getUint16(block + COINS, true) ^ (key & 0xffff);
  if (money > MAX_MONEY || coins > MAX_COINS) return 'run-and-bun';
  return hasSeaglassBag(bytes, sections) ? 'emerald-seaglass' : 'emerald-kaizo';
}

export function parseEmeraldKaizo(
  bytes: Uint8Array,
  sections: ReadonlyMap<number, number>,
  decode: (text: Uint8Array) => string,
): ParsedSave {
  const { block1, save } = readEmerald(bytes, sections, decode, EMERALD);
  const block = new DataView(block1.buffer);
  const key = new DataView(bytes.buffer, bytes.byteOffset).getUint16(sections.get(0)! + KEY, true);
  const hasFlag = (flag: number) => ((block1[FLAGS + (flag >> 3)] >> (flag & 7)) & 1) === 1;

  const owned: number[] = [];
  for (let at = BAG; at < BAG_END; at += 4) {
    const item = block.getUint16(at, true);
    if (item && (block.getUint16(at + 2, true) ^ key) > 0) owned.push(item);
  }
  const badges = Array.from({ length: 8 }, (_, i) => BADGES + i).filter(hasFlag).length;

  return {
    game: 'emerald-kaizo',
    ...save,
    // Every pocket together: the TMs, and the items to hold sorted by their pocket
    tmCase: owned,
    bagItems: owned,
    levelCap: EMERALD_KAIZO_CAPS[badges],
    levelCaps: EMERALD_KAIZO_CAPS,
    gender: bytes[sections.get(0)! + GENDER] ? 'Girl' : 'Boy',
    starter: starterChoice(block.getUint16(STARTER, true), save.team),
    beatenTrainers: Array.from({ length: TRAINERS }, (_, i) => i + 1).filter((id) =>
      hasFlag(TRAINER_FLAGS + id),
    ),
  };
}
