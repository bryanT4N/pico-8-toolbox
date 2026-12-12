import type { Pixels } from '../src/art/fit';
import { stripOf } from '../src/art/strip';
import { span } from './helpers';

export { GARDEN } from './paletteHelpers';

export const STANDARD: readonly number[] = span(0, 15);
export const HIDDEN: readonly number[] = span(128, 143);

// The red, green and blue of a colour written as #rrggbb.
export function rgb(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

// Pixel x, y is what at gives: red, green, blue and alpha, or red, green and blue at the alpha 255.
export function pixels(width: number, height: number, at: (x: number, y: number) => readonly number[]): Pixels {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [red, green, blue, alpha = 255] = at(x, y);
      data.set([red, green, blue, alpha], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

// The fields w, h, pixels and strip of a copyImage message: a block of w × h squares whose pixels are those of
// pixels(8 * w, 8 * h, at), in base64, and the strip of a picture that is the block alone.
export function block(w: number, h: number, at: (x: number, y: number) => readonly number[]): { w: number; h: number; pixels: string; strip: number[] } {
  const picture = pixels(8 * w, 8 * h, at);
  return { w, h, pixels: Buffer.from(picture.data).toString('base64'), strip: stripOf(picture) };
}

// Twenty pairs of colours, each across the middle of two colours of the standard palette, its first nearer the lower
// entry by red, green and blue and its second nearer the higher one.
const ACROSS = [
  ['#0d1426', '#10172d'], ['#4a2853', '#512853'], ['#105552', '#0d5d52'], ['#3b3f51', '#414351'], ['#933a46', '#963d43'], ['#703c51', '#6d4051'],
  ['#b91450', '#c41150'], ['#804a75', '#81517a'], ['#2c7150', '#336d50'], ['#00b245', '#00b942'], ['#1398a1', '#169caf'], ['#885442', '#825544'],
  ['#d22c41', '#d82642'], ['#d2771d', '#d87e19'], ['#996365', '#95656d'], ['#d2636a', '#d86674'], ['#706572', '#726879'], ['#ded8d6', '#e3dcd9'],
  ['#7cb9e1', '#6fb7e5'], ['#a5a0b3', '#a099b0'],
].map(pair => pair.map(rgb));

// A picture of 40 colours, 64 × 24 pixels, in squares of 8 × 8 counted row by row: square k holds pair k % 20 of ACROSS,
// its second colour where x + y is a multiple of 4 and its first elsewhere. Its strip of 32 colours merges eight pairs,
// whose pixels in squares 3, 4, 5, 9, 12, 14, 16, 17 and 23 take one entry of the standard palette by PICO-8's rule
// through the strip where their own colours take two (m6 Call 11).
export const FORTY = pixels(64, 24, (x, y) => ACROSS[((y >> 3) * 8 + (x >> 3)) % 20][(x + y) % 4 === 0 ? 1 : 0]);

// The five colours of the tile of flowers of tiles-x4.png, at 16, 0. Under the standard palette, by PICO-8's rule,
// the first three take entries 3, 5 and 4, which show other colours, and the last two are entries 10 and 7 themselves.
const FLOWER_COLOURS = ['#3a9d4a', '#6cc24a', '#d8343a', '#ffec27', '#fff1e8'].map(rgb);
// A block of 2 × 2 squares, each of which holds all five. No two squares are alike, and none is the same turned over its
// diagonal, so that a square pasted at another sprite or turned shows.
export const FLOWERS = block(2, 2, (x, y) => FLOWER_COLOURS[(x + 2 * y) % 5]);

// A block of one square with the colours of the key of tiles-x4.png, at 19, 34: black, yellow, orange and transparent.
const KEY_PIXELS: (readonly number[])[] = [rgb('#000000'), rgb('#ffec27'), rgb('#e88a2c'), [0, 0, 0, 0]];
export const KEY = block(1, 1, (x, y) => KEY_PIXELS[(x + y) % 4]);

const ascii = (view: DataView, at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));

// The first length bytes of a header of size bytes that write fills, with zeros after it.
function header(length: number, size: number, write: (view: DataView) => void): Uint8Array {
  const bytes = new Uint8Array(Math.max(length, size));
  write(new DataView(bytes.buffer));
  return bytes.slice(0, length);
}

// The eight bytes of a PNG and its IHDR chunk, of 8 bits a channel with alpha. The chunk's CRC is left 0, as nothing
// that reads a header checks it.
export const pngHeader = (width: number, height: number, length = 33) => header(length, 33, view => {
  [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].forEach((byte, i) => view.setUint8(i, byte));
  view.setUint32(8, 13);
  ascii(view, 12, 'IHDR');
  view.setUint32(16, width);
  view.setUint32(20, height);
  view.setUint8(24, 8);
  view.setUint8(25, 6);
});

// GIF89a and its logical screen descriptor.
export const gifHeader = (width: number, height: number, length = 13) => header(length, 13, view => {
  ascii(view, 0, 'GIF89a');
  view.setUint16(6, width, true);
  view.setUint16(8, height, true);
});

// BM, the file header and a BITMAPINFOHEADER of 24 bits a pixel, with the sides as signed numbers.
export const bmpHeader = (width: number, height: number, length = 54) => header(length, 54, view => {
  ascii(view, 0, 'BM');
  view.setUint32(2, 54, true);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
});
