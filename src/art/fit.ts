import { PALETTE } from '../cart/memory';
import { paletteIndex } from '../cart/palette';

// Pixels of 8 bits a channel, red, green, blue and alpha, row by row.
export interface Pixels { width: number; height: number; data: Uint8Array | Uint8ClampedArray }

// A pixel whose alpha is under it is colour 0 (m5 design 5.5).
export const OPAQUE_FROM = 128;

type Lab = readonly [number, number, number];

function linear(channel: number): number {
  const v = channel / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

// Björn Ottosson's OKLab, since the distance in red, green and blue, which PICO-8's import uses, fits a light green to a
// grey (m5 design 5.5, m5 image probe).
function oklab(red: number, green: number, blue: number): Lab {
  const r = linear(red), g = linear(green), b = linear(blue);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

// The colour that a palette value shows, as 24 bits of red, green and blue.
const shownColour = (value: number) => PALETTE[paletteIndex(value)];

// The entries are tried from 0 up with a strict "less than", so that the lowest of those equally near wins, and a colour
// that entries show takes the lowest of them, at the distance 0 (m5 image Call 5).
function nearest(entries: readonly Lab[], [l, a, b]: Lab): number {
  let best = 0, least = Infinity;
  entries.forEach(([l2, a2, b2], entry) => {
    const distance = (l - l2) ** 2 + (a - a2) ** 2 + (b - b2) ** 2;
    if (distance < least) {
      least = distance;
      best = entry;
    }
  });
  return best;
}

// The fit of each colour is kept in known by its 24 bits, so that a picture of few colours is fitted in a tenth of the
// time that fitting every pixel takes (m5 image probe).
function fitKeeping(palette: readonly number[], known: Map<number, number>) {
  const entries = palette.map(value => {
    const colour = shownColour(value);
    return oklab(colour >> 16, (colour >> 8) & 255, colour & 255);
  });
  return (red: number, green: number, blue: number): number => {
    const colour = (red << 16) | (green << 8) | blue;
    let entry = known.get(colour);
    if (entry === undefined) {
      entry = nearest(entries, oklab(red, green, blue));
      known.set(colour, entry);
    }
    return entry;
  };
}

// The entry, 0–15, of the palette whose shown colour is nearest to a colour in OKLab, the lowest of those equally near.
export function fitter(palette: readonly number[]): (red: number, green: number, blue: number) => number {
  return fitKeeping(palette, new Map());
}

// values: the entry of each pixel, row by row, 0 for a transparent one. colours: the distinct colours of the opaque
// pixels. replaced: those of them that no entry of the palette shows. transparent, opaque: whether it has such pixels.
export interface Fitted { width: number; height: number; values: Uint8Array; colours: number; replaced: number; transparent: boolean; opaque: boolean }

// Each pixel is fitted by itself, with no dithering (m5 design 5.5). A colour is counted by its red, green and blue
// whatever its alpha (m5 image Call 5): known then holds the colours of the opaque pixels, as only those are fitted.
export function fitPixels(pixels: Pixels, palette: readonly number[]): Fitted {
  const { width, height, data } = pixels;
  const known = new Map<number, number>();
  const fit = fitKeeping(palette, known);
  const values = new Uint8Array(width * height);
  let transparent = false;
  for (let pixel = 0; pixel < values.length; pixel++) {
    const at = pixel * 4;
    if (data[at + 3] < OPAQUE_FROM) transparent = true;
    else values[pixel] = fit(data[at], data[at + 1], data[at + 2]);
  }
  const shown = new Set(palette.map(shownColour));
  const replaced = [...known.keys()].filter(colour => !shown.has(colour)).length;
  return { width, height, values, colours: known.size, replaced, transparent, opaque: known.size > 0 };
}

function holdsValue(fitted: Fitted, column: number, row: number): boolean {
  for (let y = row * 8; y < row * 8 + 8; y++) {
    for (let x = column * 8; x < column * 8 + 8; x++) if (fitted.values[y * fitted.width + x] !== 0) return true;
  }
  return false;
}

// The squares of 8 × 8 of a fitted block that hold a value other than 0, counted from 0 row by row. A square whose values
// are all 0 is an empty sprite, as between carts (m5 design 5.6, m5 image Call 5).
export function filledSquares(fitted: Fitted): number[] {
  const columns = Math.floor(fitted.width / 8), rows = Math.floor(fitted.height / 8);
  const filled: number[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) if (holdsValue(fitted, column, row)) filled.push(row * columns + column);
  }
  return filled;
}
