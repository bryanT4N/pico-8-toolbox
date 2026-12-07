import type { Pixels } from '../src/art/fit';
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
