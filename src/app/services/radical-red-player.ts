import type { TrainerGender } from '../shared/elite-redux-options';
import { type PlayerLook, PLAYER_LOOKS } from '../shared/player-looks';

/** Radical Red: the character of the player */
export interface PlayerCharacter {
  gender: TrainerGender;
  /** null: graphics that are not one of the game's costumes */
  look: PlayerLook | null;
}

type SectionOffset = (section: number) => number;

/** Trainer section */
const GENDER = 0x08;
/** Characters of the map, in the section of the party: the first one is the player */
const MAP_PLAYER = 0x6a0;
const GRAPHICS_LOW = 0x05;
const GRAPHICS_HIGH = 0x23;
const LEAF_WALKING = 7;

/** The variables the engine adds are kept after the data of section 4: 0x5000 + n, u16 each */
const VARIABLES_SECTION = 4;
const VARIABLES = 0xecc;
const WALK = 0x1f;
const BACK = 0x06;
const BOY_CARD = 0x26;
const GIRL_CARD = 0x27;
/** Each other move of the character: its variable, and its graphics after the walking ones */
const MOVES: readonly (readonly [variable: number, offset: number])[] = [
  [0x20, 3], // Bike
  [0x21, 2], // Surf
  [0x22, 1], // HM
  [0x23, 4], // Fishing
  [0x24, 1], // VS Seeker, on the bike
  [0x25, 1], // Underwater
  [0x3d, 1], // VS Seeker
];

const walking = (gender: TrainerGender, id: number) => id || (gender === 'Girl' ? LEAF_WALKING : 0);

export function readCharacter(view: DataView, sectionOffset: SectionOffset): PlayerCharacter {
  const gender = view.getUint8(sectionOffset(0) + GENDER) === 1 ? 'Girl' : 'Boy';
  const id = view.getUint16(sectionOffset(VARIABLES_SECTION) + VARIABLES + WALK * 2, true);
  return { gender, look: PLAYER_LOOKS.find((l) => l.gender === gender && l.id === id) ?? null };
}

export function writeCharacter(
  view: DataView,
  sectionOffset: SectionOffset,
  look: PlayerLook,
): void {
  const variables = sectionOffset(VARIABLES_SECTION) + VARIABLES;
  const set = (variable: number, value: number) =>
    view.setUint16(variables + variable * 2, value, true);
  const { gender } = readCharacter(view, sectionOffset);
  const before = walking(gender, view.getUint16(variables + WALK * 2, true));

  view.setUint8(sectionOffset(0) + GENDER, look.gender === 'Girl' ? 1 : 0);
  set(WALK, look.id);
  for (const [variable, offset] of MOVES) set(variable, look.id && look.id + offset);
  set(BACK, look.back);
  set(BOY_CARD, look.gender === 'Boy' ? look.card : 0);
  set(GIRL_CARD, look.gender === 'Girl' ? look.card : 0);

  // The map is saved with its characters: without this, the old one stays until the next map.
  // shortcut: only on foot, on a bike or surfing the game updates it at the next change of map
  const player = sectionOffset(1) + MAP_PLAYER;
  const shown = view.getUint8(player + GRAPHICS_LOW) | (view.getUint8(player + GRAPHICS_HIGH) << 8);
  if (view.getUint8(player) & 1 && shown === before) {
    const now = walking(look.gender, look.id);
    view.setUint8(player + GRAPHICS_LOW, now & 0xff);
    view.setUint8(player + GRAPHICS_HIGH, now >> 8);
  }
}
