import { colourRgb } from '../cart/palette';
import { transparentValue } from '../code/transparency';

// Pixels of 8 bits a channel, red, green, blue and alpha, row by row.
export interface Pixels { width: number; height: number; data: Uint8Array | Uint8ClampedArray }

// A pixel whose alpha is under it is transparent (m5 design 5.5).
export const OPAQUE_FROM = 128;

// How a colour takes an entry of the palette (import fixes brief 1): ciede2000 the entry whose shown colour is nearest
// by the CIEDE2000 difference of the two in CIELAB, which is the default (m6 brief 9); and pico8 the one nearest by the
// sum of the squared differences of red, green and blue, as PICO-8 0.2.7's own import fits an image.
export type Matching = 'ciede2000' | 'pico8';

export const DEFAULT_MATCHING: Matching = 'ciede2000';

export const isMatching = (value: unknown): value is Matching => value === 'ciede2000' || value === 'pico8';

// The method, which holds for every cart, and the entries that the user has set by hand in a cart for colours of 24
// bits: such a colour takes its entry by either method, and every other the method's (m6 brief 9).
export interface Mapping { matching: Matching; picks: ReadonlyMap<number, number> }

// The linear value of each of the 256 values of a channel of sRGB, so that fitting a colour takes no power (m5 image
// Call 5).
const LINEAR = Float64Array.from({ length: 256 }, (_, channel) => {
  const v = channel / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

// The function of CIELAB, with its straight part below (6/29)³.
const labPart = (t: number) => (t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29);

// The CIELAB of a colour of 24 bits in sRGB, by its XYZ under the white point D65, written into lab from at (import fixes
// brief 1).
export function cielab(colour: number, lab: Float64Array, at: number): void {
  const r = LINEAR[colour >> 16], g = LINEAR[(colour >> 8) & 255], b = LINEAR[colour & 255];
  const x = labPart((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = labPart(0.2126729 * r + 0.7151522 * g + 0.0721750 * b);
  const z = labPart((0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883);
  lab[at] = 116 * y - 16;
  lab[at + 1] = 500 * (x - y);
  lab[at + 2] = 200 * (y - z);
}

const RADIANS = Math.PI / 180;
const POW25_7 = 25 ** 7;

// The hue angle of a and b in degrees, from 0 up to 360, and 0 where both are 0.
const hue = (a: number, b: number) => (a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / RADIANS + 360) % 360);

// The CIEDE2000 difference of two colours in CIELAB, with kL = kC = kH = 1, by the formulas of Sharma, Wu and Dalal
// (2005) (import fixes brief 1).
export function ciede2000(l1: number, a1: number, b1: number, l2: number, a2: number, b2: number): number {
  const chroma7 = ((Math.sqrt(a1 * a1 + b1 * b1) + Math.sqrt(a2 * a2 + b2 * b2)) / 2) ** 7;
  const g = 1 + 0.5 * (1 - Math.sqrt(chroma7 / (chroma7 + POW25_7)));
  const c1 = Math.sqrt(g * g * a1 * a1 + b1 * b1), c2 = Math.sqrt(g * g * a2 * a2 + b2 * b2);
  const h1 = hue(g * a1, b1), h2 = hue(g * a2, b2), product = c1 * c2;
  const turn = h2 - h1 > 180 ? -360 : h2 - h1 < -180 ? 360 : 0;
  const dH = product === 0 ? 0 : 2 * Math.sqrt(product) * Math.sin((h2 - h1 + turn) * RADIANS / 2);
  const meanL = (l1 + l2) / 2, meanC = (c1 + c2) / 2;
  const meanH = product === 0 ? h1 + h2 : Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : (h1 + h2 + (h1 + h2 < 360 ? 360 : -360)) / 2;
  const t = 1 - 0.17 * Math.cos((meanH - 30) * RADIANS) + 0.24 * Math.cos(2 * meanH * RADIANS) + 0.32 * Math.cos((3 * meanH + 6) * RADIANS)
    - 0.2 * Math.cos((4 * meanH - 63) * RADIANS);
  const meanC7 = meanC ** 7, fromMiddle = (meanL - 50) ** 2;
  const rotation = -Math.sin(60 * Math.exp(-(((meanH - 275) / 25) ** 2)) * RADIANS) * 2 * Math.sqrt(meanC7 / (meanC7 + POW25_7));
  const l = (l2 - l1) / (1 + 0.015 * fromMiddle / Math.sqrt(20 + fromMiddle));
  const c = (c2 - c1) / (1 + 0.045 * meanC), h = dH / (1 + 0.015 * meanC * t);
  return Math.sqrt(l * l + c * c + h * h + rotation * c * h);
}

// The entry, 0–15, of the palette whose shown colour is nearest to a colour of 24 bits by the method (import fixes
// brief 1). The entries are tried from 0 up with a strict "less than", so that the lowest of those equally near wins,
// and a colour that entries show takes the lowest of them, at the distance 0.
function nearestBy(palette: readonly number[], matching: Matching): (colour: number) => number {
  const shown = palette.map(colourRgb);
  return matching === 'pico8' ? nearestByRgb(shown) : nearestByCiede2000(shown);
}

// The place in colours of the one nearest to a colour by the sum of the squared differences of red, green and blue, the
// first of those equally near. It finds the entry of PICO-8's matching among the shown colours, and the strip colour of
// a pixel among those of the strip (m6 Call 11).
export function nearestByRgb(shown: readonly number[]): (colour: number) => number {
  return colour => {
    const red = colour >> 16, green = (colour >> 8) & 255, blue = colour & 255;
    let best = 0, least = Infinity;
    for (let entry = 0; entry < shown.length; entry++) {
      const other = shown[entry];
      const distance = (red - (other >> 16)) ** 2 + (green - ((other >> 8) & 255)) ** 2 + (blue - (other & 255)) ** 2;
      if (distance < least) {
        least = distance;
        best = entry;
      }
    }
    return best;
  };
}

// The CIELAB of the shown colour of each entry is kept, three numbers an entry, and three more for the colour being
// fitted, so that no array is made for a colour (m5 image Call 5).
function nearestByCiede2000(shown: readonly number[]): (colour: number) => number {
  const at = shown.length * 3, lab = new Float64Array(at + 3);
  shown.forEach((colour, entry) => cielab(colour, lab, entry * 3));
  return colour => {
    cielab(colour, lab, at);
    const l = lab[at], a = lab[at + 1], b = lab[at + 2];
    let best = 0, least = Infinity;
    for (let entry = 0; entry < shown.length; entry++) {
      const distance = ciede2000(l, a, b, lab[entry * 3], lab[entry * 3 + 1], lab[entry * 3 + 2]);
      if (distance < least) {
        least = distance;
        best = entry;
      }
    }
    return best;
  };
}

// The entry of each colour of 24 bits under the palette by the mapping: the one set by hand, else the method's (m6
// brief 9).
function entryFor(palette: readonly number[], { matching, picks }: Mapping): (colour: number) => number {
  const nearest = nearestBy(palette, matching);
  return colour => picks.get(colour) ?? nearest(colour);
}

// The entry, 0–15, that a colour of 24 bits takes under the palette by the mapping (m6 brief 9).
export const entryOf = (rgb: number, palette: readonly number[], mapping: Mapping): number => entryFor(palette, mapping)(rgb);

// The entry of each colour of a strip under the palette by the mapping, with one search for them all (m6 Call 12): what
// the view shows and keys its caches on, and what a fit gives each pixel.
export function stripEntries(strip: readonly number[], palette: readonly number[], mapping: Mapping): number[] {
  return strip.map(entryFor(palette, mapping));
}

// The colours of 24 bits: a table with a place for each has a fixed size, and nothing in it grows with the colours of a
// picture (m5 image Call 5).
const EVERY_COLOUR = 1 << 24;

// How a picture is fitted to a cart (m6 Calls 10 to 12): the mapping, the strip of the whole picture, through which each
// opaque pixel goes, and the cart's transparent colours, which give the colour of a transparent pixel.
export interface FitOptions { mapping: Mapping; strip: readonly number[]; transparent: readonly boolean[] }

// values: the entry of each pixel, row by row, a transparent one's by the transparent colours. clear: 1 for each pixel
// that is transparent, else 0. transparent, opaque: whether it has such pixels.
export interface Fitted { width: number; height: number; values: Uint8Array; clear: Uint8Array; transparent: boolean; opaque: boolean }

// Where the number of each colour is kept, + 1, and 0 until it is worked out: slot gives the place of a colour in kept.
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

// The number, 0–254, that of gives for a colour of 24 bits, worked out once for each colour of a picture of this many
// pixels, whose pixels are far more than its colours (m5 image Call 5).
export function oncePerColour(pixels: number, of: (colour: number) => number): (colour: number) => number {
  const { kept, slot } = pixels <= BLOCK_PIXELS ? placesFor(pixels) : everyColour();
  return colour => {
    const place = slot(colour);
    if (kept[place] === 0) kept[place] = of(colour) + 1;
    return kept[place] - 1;
  };
}

// Each pixel is fitted by itself, with no dithering, by its red, green and blue whatever its alpha (m5 design 5.5, m5 image
// Call 5): an opaque one takes its strip colour, the nearest of the strip as stripColourOf gives it, and then the entry of
// that colour by the mapping (m6 Calls 11 and 12). A strip with no colour, which only a picture of no opaque pixel has,
// leaves each colour its own. A transparent pixel takes the lowest transparent colour, else 0 (m6 Call 10).
export function fitPixels(pixels: Pixels, palette: readonly number[], options: FitOptions): Fitted {
  const { width, height, data } = pixels;
  const values = new Uint8Array(width * height), clear = new Uint8Array(width * height);
  const { strip, mapping } = options, hidden = transparentValue(options.transparent);
  const entries = stripEntries(strip, palette, mapping), inStrip = nearestByRgb(strip);
  const entryOfColour = oncePerColour(values.length, strip.length === 0 ? entryFor(palette, mapping) : colour => entries[inStrip(colour)]);
  let opaque = false, transparent = false;
  for (let pixel = 0; pixel < values.length; pixel++) {
    const at = pixel * 4;
    if (data[at + 3] < OPAQUE_FROM) {
      transparent = true;
      values[pixel] = hidden;
      clear[pixel] = 1;
      continue;
    }
    opaque = true;
    values[pixel] = entryOfColour((data[at] << 16) | (data[at + 1] << 8) | data[at + 2]);
  }
  return { width, height, values, clear, transparent, opaque };
}

function holdsSprite(fitted: Fitted, column: number, row: number): boolean {
  let opaque = false, value = false;
  for (let y = row * 8; y < row * 8 + 8; y++) {
    for (let x = column * 8; x < column * 8 + 8; x++) {
      const pixel = y * fitted.width + x;
      opaque ||= fitted.clear[pixel] === 0;
      value ||= fitted.values[pixel] !== 0;
    }
  }
  return opaque && value;
}

// The squares of 8 × 8 of a fitted block that are sprites, counted from 0 row by row: those that hold an opaque pixel and
// a value other than 0 (m6 Call 10). Any other is an empty sprite, as between carts (m5 design 5.6): a square of
// transparent pixels alone stays empty whatever colour they take.
export function filledSquares(fitted: Fitted): number[] {
  const columns = Math.floor(fitted.width / 8), rows = Math.floor(fitted.height / 8);
  const filled: number[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) if (holdsSprite(fitted, column, row)) filled.push(row * columns + column);
  }
  return filled;
}
