import type { Pixels } from './fit';

export type ImageType = 'image/png' | 'image/gif' | 'image/bmp';
export interface ImageHeader { type: ImageType; width: number; height: number }

// The host refuses an image wider or higher (m5 design 5.2, m5 image Call 2).
export const MAX_IMAGE_SIDE = 4096;

const ascii = (text: string) => [...text].map(c => c.charCodeAt(0));
const PNG = [0x89, ...ascii('PNG\r\n'), 0x1a, 0x0a];
const IHDR = ascii('IHDR');
const GIFS = [ascii('GIF87a'), ascii('GIF89a')];
const BM = ascii('BM');
// The sizes of header other than 12 that the platform's decoder takes: 16 to 64 in steps of 4, and 42, 46, 108 and 124
// (m5 image Call 2).
const BMP_HEADERS = [...Array.from({ length: 13 }, (_, i) => 16 + 4 * i), 42, 46, 108, 124];

const holds = (bytes: Uint8Array, at: number, expected: readonly number[]) =>
  bytes.length >= at + expected.length && expected.every((byte, i) => bytes[at + i] === byte);

// The eight bytes of a PNG and its first chunk, which is IHDR, with the sides unsigned and high byte first.
function readPng(bytes: Uint8Array, view: DataView): ImageHeader | undefined {
  if (!holds(bytes, 0, PNG) || !holds(bytes, 12, IHDR) || bytes.length < 24) return undefined;
  return { type: 'image/png', width: view.getUint32(16), height: view.getUint32(20) };
}

// The sides of the logical screen, low byte first.
function readGif(bytes: Uint8Array, view: DataView): ImageHeader | undefined {
  if (!GIFS.some(gif => holds(bytes, 0, gif)) || bytes.length < 10) return undefined;
  return { type: 'image/gif', width: view.getUint16(6, true), height: view.getUint16(8, true) };
}

// The size of the header at byte 14 tells the sides: a BITMAPCOREHEADER of 12 bytes has them of 16 bits, and every other
// size that the platform's decoder takes has them signed of 32 bits, low byte first, with a negative height where the
// rows run from the top. Any other size is no BMP, so that a text that begins with BM is not refused for its size
// (m5 image Call 2).
function readBmp(bytes: Uint8Array, view: DataView): ImageHeader | undefined {
  if (!holds(bytes, 0, BM) || bytes.length < 18) return undefined;
  const size = view.getUint32(14, true);
  if (size === 12) {
    return bytes.length < 22 ? undefined : { type: 'image/bmp', width: view.getUint16(18, true), height: view.getUint16(20, true) };
  }
  if (!BMP_HEADERS.includes(size) || bytes.length < 26) return undefined;
  return { type: 'image/bmp', width: view.getInt32(18, true), height: Math.abs(view.getInt32(22, true)) };
}

// Known by the first bytes of the file, whatever its name, so that a JPEG named .png is no image; a side under 1 is no
// size (m5 image Call 2).
export function imageHeader(bytes: Uint8Array): ImageHeader | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header = readPng(bytes, view) ?? readGif(bytes, view) ?? readBmp(bytes, view);
  return header !== undefined && header.width >= 1 && header.height >= 1 ? header : undefined;
}

// Every pixel has the colour and the alpha of the top left pixel of its block of k × k.
function inBlocksOf({ width, height, data }: Pixels, k: number): boolean {
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4, first = ((y - y % k) * width + x - x % k) * 4;
      for (let channel = 0; channel < 4; channel++) if (data[at + channel] !== data[first + channel]) return false;
    }
  }
  return true;
}

// The largest k from 16 down to 1 for which the width and the height are multiples of k and every block of k × k pixels
// from the top left has one colour and one alpha (m5 design 5.3, m5 image Call 4).
export function detectScale(image: Pixels): number {
  for (let k = 16; k > 1; k--) {
    if (image.width % k === 0 && image.height % k === 0 && inBlocksOf(image, k)) return k;
  }
  return 1;
}

// The most that an image can be scaled by, which leaves its source picture a pixel each way: 16, or the image's shorter
// side where that is less (m5 image Call 4).
export function mostScale(image: { width: number; height: number }): number {
  return Math.min(16, image.width, image.height);
}

// floor(width / k) × floor(height / k) pixels, pixel x, y the image's pixel at x × k + floor(k / 2), y × k + floor(k / 2),
// the middle of its block (m5 design 5.3, m5 image Call 4). At the scale 1 that is the image itself. A scale above
// mostScale would leave a side of 0, and nothing asks for one.
export function sourcePicture(image: Pixels, scale: number): Pixels {
  if (scale === 1) return image;
  const width = Math.floor(image.width / scale), height = Math.floor(image.height / scale);
  const middle = Math.floor(scale / 2);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = ((y * scale + middle) * image.width + x * scale + middle) * 4, to = (y * width + x) * 4;
      for (let channel = 0; channel < 4; channel++) data[to + channel] = image.data[from + channel];
    }
  }
  return { width, height, data };
}

// A copy of the rectangle from x, y, which lies inside the picture.
export function blockOf(picture: Pixels, x: number, y: number, width: number, height: number): Pixels {
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const from = ((y + row) * picture.width + x) * 4;
    data.set(picture.data.subarray(from, from + width * 4), row * width * 4);
  }
  return { width, height, data };
}
