import { PALETTE } from '../cart/memory';
import { paletteIndex } from '../cart/palette';

// Pixels of 8 bits a channel, red, green, blue and alpha, row by row.
export interface Pixels { width: number; height: number; data: Uint8Array | Uint8ClampedArray }

// A pixel whose alpha is under it is colour 0 (m5 design 5.5).
export const OPAQUE_FROM = 128;

// The linear value of each of the 256 values of a channel, so that fitting a colour takes no power (m5 image Call 5).
const LINEAR = Float64Array.from({ length: 256 }, (_, channel) => {
  const v = channel / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

// Björn Ottosson's OKLab of a colour of 24 bits, written into lab from at, since the distance in red, green and blue,
// which PICO-8's import uses, fits a light green to a grey (m5 design 5.5, m5 image probe).
function oklab(colour: number, lab: Float64Array, at: number): void {
  const r = LINEAR[colour >> 16], g = LINEAR[(colour >> 8) & 255], b = LINEAR[colour & 255];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  lab[at] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  lab[at + 1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  lab[at + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
}

// The colour that a palette value shows, as 24 bits of red, green and blue.
const shownColour = (value: number) => PALETTE[paletteIndex(value)];

// The OKLab of the shown colour of each entry, three numbers an entry, and three more for the colour being fitted, so
// that no array is made for a colour (m5 image Call 5).
function labOf(palette: readonly number[]): Float64Array {
  const lab = new Float64Array(palette.length * 3 + 3);
  palette.forEach((value, entry) => oklab(shownColour(value), lab, entry * 3));
  return lab;
}

// The entries are tried from 0 up with a strict "less than", so that the lowest of those equally near wins, and a colour
// that entries show takes the lowest of them, at the distance 0 (m5 image Call 5).
function nearest(lab: Float64Array, colour: number): number {
  const at = lab.length - 3;
  oklab(colour, lab, at);
  const l = lab[at], a = lab[at + 1], b = lab[at + 2];
  let best = 0, least = Infinity;
  for (let entry = 0; entry * 3 < at; entry++) {
    const distance = (l - lab[entry * 3]) ** 2 + (a - lab[entry * 3 + 1]) ** 2 + (b - lab[entry * 3 + 2]) ** 2;
    if (distance < least) {
      least = distance;
      best = entry;
    }
  }
  return best;
}

// The colours of 24 bits: a table with a place for each has a fixed size, and nothing in it grows with the colours of a
// picture (m5 image Call 5).
const EVERY_COLOUR = 1 << 24;

// The entry, 0–15, of the palette whose shown colour is nearest to a colour in OKLab, the lowest of those equally near
// (m5 image Call 5). Red, green and blue are 0 to 255. The entry + 1 of each colour is kept in a table of every colour,
// 0 until it is worked out.
export function fitter(palette: readonly number[]): (red: number, green: number, blue: number) => number {
  const lab = labOf(palette), kept = new Uint8Array(EVERY_COLOUR);
  return (red, green, blue) => {
    const colour = (red << 16) | (green << 8) | blue;
    if (kept[colour] === 0) kept[colour] = nearest(lab, colour) + 1;
    return kept[colour] - 1;
  };
}

// values: the entry of each pixel, row by row, 0 for a transparent one. colours: the distinct colours of the opaque
// pixels. replaced: those of them that no entry of the palette shows. transparent, opaque: whether it has such pixels.
export interface Fitted { width: number; height: number; values: Uint8Array; colours: number; replaced: number; transparent: boolean; opaque: boolean }

// Where a fit keeps the entry + 1 of each colour, 0 until it is worked out: slot gives the place of a colour in kept.
interface Places { kept: Uint8Array; slot(colour: number): number }

// The most pixels of a block of a selection, 16 × 16 sprites (m5 image Call 5).
const BLOCK_PIXELS = 128 * 128;

// A place for each colour of 24 bits, for a picture larger than a block.
const everyColour = (): Places => ({ kept: new Uint8Array(EVERY_COLOUR), slot: colour => colour });

// For a block of a selection, twice as many places as it has pixels, found by a hash of the colour, so that a block does
// not pay for the table of every colour (m5 image Call 5). Half of them at least stay free, so a search ends.
function placesFor(pixels: number): Places {
  const bits = Math.max(1, Math.ceil(Math.log2(2 * pixels)));
  const mask = (1 << bits) - 1;
  const colourOf = new Int32Array(mask + 1).fill(-1);
  return {
    kept: new Uint8Array(mask + 1),
    slot: colour => {
      let slot = Math.imul(colour, 0x9e3779b1) >>> (32 - bits);
      while (colourOf[slot] !== colour && colourOf[slot] !== -1) slot = (slot + 1) & mask;
      colourOf[slot] = colour;
      return slot;
    },
  };
}

// Each pixel is fitted by itself, with no dithering, and a colour is counted by its red, green and blue whatever its
// alpha, once, when its entry is worked out (m5 design 5.5, m5 image Call 5). A colour that entries show takes the lowest
// of them, so a colour that no entry shows is one whose entry shows another.
export function fitPixels(pixels: Pixels, palette: readonly number[]): Fitted {
  const { width, height, data } = pixels;
  const values = new Uint8Array(width * height);
  const lab = labOf(palette), shown = palette.map(shownColour);
  const { kept, slot } = values.length <= BLOCK_PIXELS ? placesFor(values.length) : everyColour();
  let colours = 0, replaced = 0, transparent = false;
  for (let pixel = 0; pixel < values.length; pixel++) {
    const at = pixel * 4;
    if (data[at + 3] < OPAQUE_FROM) {
      transparent = true;
      continue;
    }
    const colour = (data[at] << 16) | (data[at + 1] << 8) | data[at + 2];
    const place = slot(colour);
    if (kept[place] === 0) {
      const entry = nearest(lab, colour);
      kept[place] = entry + 1;
      colours++;
      if (shown[entry] !== colour) replaced++;
    }
    values[pixel] = kept[place] - 1;
  }
  return { width, height, values, colours, replaced, transparent, opaque: colours > 0 };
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
