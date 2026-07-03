import { SEASONS, type Season, type TrainerGender } from '../shared/elite-redux-options';
import {
  DATA_SIZE,
  FLAG_AUTOMATIC_SEASON,
  FLAGS,
  GENDER,
  SEASON,
  VARS,
} from './elite-redux-parser';
import type { SaveFileWriter } from './save-file-writer';

const WARP_FLAGS = 0x09;
const CONTINUE_GAME_WARP = 0x01;

// The map: position, then where the player is and where loading the save takes them
const MAP = 2 * DATA_SIZE;
const CONTINUE_WARP = MAP + 0x0c;

const VAR_RIVAL_SPRITE = 0x10;
const RIVAL_BRENDAN = 100;
const RIVAL_MAY = 105;
/** What the story tracks apart for the house of Brendan and the one of May */
const HOUSE_FLAGS = [
  [0x2f6, 0x2f7], // mother of the player
  [0x2f9, 0x2fa], // truck
  [0x310, 0x311], // mother of the rival
  [0x2df, 0x2e0], // sibling of the rival
  [0x2f8, 0x2d2], // rival in their bedroom
  [0x331, 0x332], // Poké Ball of the rival
  [0x2e9, 0x2ea], // the player themselves
];
const HOUSE_VARS = [0x8c, 0x82];

/** The data of an Elite Redux save, which runs from a section to the next */
export class EliteReduxRun {
  constructor(private readonly writer: SaveFileWriter) {}

  private offset(at: number): number {
    return this.writer.sectionOffset(Math.floor(at / DATA_SIZE)) + (at % DATA_SIZE);
  }

  read(at: number): number {
    return this.writer.view.getUint8(this.offset(at));
  }

  write(at: number, bytes: ArrayLike<number>): void {
    Array.from(bytes).forEach((b, i) => this.writer.view.setUint8(this.offset(at + i), b));
  }

  private flag(id: number): number {
    return (this.read(FLAGS + (id >> 3)) >> (id & 7)) & 1;
  }

  private setFlag(id: number, on: number): void {
    const at = FLAGS + (id >> 3);
    this.write(at, [(this.read(at) & ~(1 << (id & 7))) | (on << (id & 7))]);
  }

  setSeason(season: Season): void {
    this.setFlag(FLAG_AUTOMATIC_SEASON, season === 'Automatic' ? 1 : 0);
    if (season === 'Automatic') return;
    this.write(SEASON, [(this.read(SEASON) & ~0x18) | (SEASONS.indexOf(season) << 3)]);
  }

  /** A girl lives in the other house and has the other rival */
  setGender(gender: TrainerGender): void {
    const value = gender === 'Girl' ? 1 : 0;
    if (this.read(GENDER) === value) return;
    this.write(GENDER, [value]);
    for (const [brendan, may] of HOUSE_FLAGS) {
      const [a, b] = [this.flag(brendan), this.flag(may)];
      this.setFlag(brendan, b);
      this.setFlag(may, a);
    }
    const [a, b] = HOUSE_VARS.map((id) => {
      const at = VARS + id * 2;
      return [this.read(at), this.read(at + 1)];
    });
    this.write(VARS + HOUSE_VARS[0] * 2, b);
    this.write(VARS + HOUSE_VARS[1] * 2, a);
    // Other characters use the same variable: only a rival is replaced (0: not met yet)
    const rival = VARS + VAR_RIVAL_SPRITE * 2;
    if ([0, RIVAL_BRENDAN, RIVAL_MAY].includes(this.read(rival)) && !this.read(rival + 1)) {
      this.write(rival, [gender === 'Girl' ? RIVAL_BRENDAN : RIVAL_MAY, 0]);
    }
    // The save also holds the characters on screen: have the game load the map again, same place
    const flags = this.read(WARP_FLAGS);
    if (flags & CONTINUE_GAME_WARP) return;
    this.write(CONTINUE_WARP, [this.read(MAP + 4), this.read(MAP + 5), 0xff, 0]);
    this.write(
      CONTINUE_WARP + 4,
      [0, 1, 2, 3].map((i) => this.read(MAP + i)),
    );
    this.write(WARP_FLAGS, [flags | CONTINUE_GAME_WARP]);
  }
}
