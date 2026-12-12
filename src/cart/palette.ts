import { PALETTE } from './memory';

// An entry of the display palette shows one of 32 colours: 0–15, the standard ones, or 128–143, the hidden ones
// (m5 findings §1). A palette is 16 such values, entry n giving the colour that n shows.

const run = (first: number) => Array.from({ length: 16 }, (_, i) => first + i);

export const STANDARD_PALETTE: readonly number[] = run(0);
export const HIDDEN_COLOURS: readonly number[] = run(128);

export function isPaletteValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && ((value >= 0 && value <= 15) || (value >= 128 && value <= 143));
}

// The colour that an entry's byte at 0x5f10 shows: bit 7 picks the hidden row, the low four bits the colour in the row,
// and bits 4 to 6 change nothing (m5 findings §1).
export function shownColour(byte: number): number {
  return byte & 0x8f;
}

// The index in PALETTE of a palette value: the hidden colours follow the standard ones.
export function paletteIndex(value: number): number {
  return value < 128 ? value : 16 + value - 128;
}

// The colour that a palette value shows, as 24 bits of red, green and blue.
export function colourRgb(value: number): number {
  return PALETTE[paletteIndex(value)];
}

export function rgbHex(rgb: number): string {
  return '#' + rgb.toString(16).padStart(6, '0');
}

export function colourHex(value: number): string {
  return rgbHex(colourRgb(value));
}

// The chequered ground that shows where a colour is transparent: squares of 8 pixels of a picture, CSS px in the view,
// of two greys of 24 bits, the first at the top left and the second beside it (m6 Call 9). The hover and the canvases
// of the view draw it from here; media/cart.css writes the same values for the ground under the picture of an image.
export const CHEQUER_SQUARE = 8;
export const CHEQUER: readonly [number, number] = [0xa0a0a0, 0x808080];

// A palette kept somewhere that may hold anything: 16 palette values, or undefined.
export function paletteFrom(stored: unknown): number[] | undefined {
  return Array.isArray(stored) && stored.length === 16 && stored.every(isPaletteValue) ? [...stored] : undefined;
}

export function samePalette(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, entry) => value === b[entry]);
}
