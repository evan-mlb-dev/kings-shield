import type { Rgb } from './ball-colors';

// "Individual Colors" option of Elite Redux (HueShiftMonPalette, src/palette.c): every colour of a
// Pokémon moves 1/16 of the way to a target made of the low 15 bits of its personality, 5 per
// channel. Alpha Pokémon move 5/16 of the way to red instead, whatever the option.

export interface SpriteTint {
  /** Target colour, 0 to 31 per channel */
  target: Rgb;
  /** Sixteenths */
  strength: number;
}

export interface ColorTarget {
  name: string;
  target: Rgb;
}

/** The strongest tints, and the faintest one (grey) */
export const COLOR_TARGETS: readonly ColorTarget[] = [
  { name: 'Red', target: [31, 0, 0] },
  { name: 'Yellow', target: [31, 31, 0] },
  { name: 'Green', target: [0, 31, 0] },
  { name: 'Cyan', target: [0, 31, 31] },
  { name: 'Blue', target: [0, 0, 31] },
  { name: 'Pink', target: [31, 0, 31] },
  { name: 'Light', target: [31, 31, 31] },
  { name: 'Neutral', target: [16, 16, 16] },
  { name: 'Dark', target: [0, 0, 0] },
];

export function colorOf(personality: number): Rgb {
  return [personality & 31, (personality >>> 5) & 31, (personality >>> 10) & 31];
}

export function tintOf(
  personality: number,
  individualColors: boolean,
  isAlpha: boolean,
): SpriteTint | null {
  if (isAlpha) return { target: [31, 0, 0], strength: 5 };
  return individualColors ? { target: colorOf(personality), strength: 1 } : null;
}

/** One 8-bit channel, moved by as many 5-bit steps as in the game */
export function tintChannel(value: number, target: number, strength: number): number {
  const level = value >> 3;
  return Math.max(0, Math.min(255, value + (((target - level) * strength) >> 4) * 8));
}

/** Limits of the low byte of the personality between female and male, for every gender ratio */
const GENDER_THRESHOLDS = [31, 63, 127, 191, 223];

function sameGender(a: number, b: number): boolean {
  // Sylveon's is read one higher
  return [0, 1].every((shift) =>
    GENDER_THRESHOLDS.every((t) => ((a + shift) & 0xff) < t === ((b + shift) & 0xff) < t),
  );
}

/** Personality giving the closest colour without changing the gender; the upper bits are kept */
export function personalityForColor(personality: number, [r, g, b]: Rgb): number {
  let best = personality & 0x7fff;
  let bestDistance = Infinity;
  for (let low = 0; low < 0x8000; low++) {
    if (!sameGender(low & 0xff, personality & 0xff)) continue;
    const [lr, lg, lb] = colorOf(low);
    const distance = (lr - r) ** 2 + (lg - g) ** 2 + (lb - b) ** 2;
    if (distance < bestDistance) {
      best = low;
      bestDistance = distance;
    }
  }
  return ((personality & ~0x7fff) | best) >>> 0;
}

const tinted = new Map<string, Promise<string | null>>();

/** The sprite in its colours, as a data URL; null when it cannot be read */
export function tintedSprite(
  src: string,
  { target, strength }: SpriteTint,
): Promise<string | null> {
  const key = `${src} ${target} ${strength}`;
  let result = tinted.get(key);
  if (!result) {
    result = tint(src, target, strength);
    tinted.set(key, result);
  }
  return result;
}

async function tint(src: string, target: Rgb, strength: number): Promise<string | null> {
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < image.data.length; i++) {
      if (i % 4 < 3) image.data[i] = tintChannel(image.data[i], target[i % 4], strength);
    }
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL();
  } catch {
    return null;
  }
}
