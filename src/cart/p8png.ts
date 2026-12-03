import { PNG } from 'pngjs';
import { Cart } from './cart';
import { clearSilentSlides, MEMORY_SIZE } from './memory';

export const PNG_WIDTH = 160;
export const PNG_HEIGHT = 205;
export const LABEL_X = 16;
export const LABEL_Y = 24;

const VERSION = 0x8000;

export type PngRead = { kind: 'cart'; cart: Cart } | { kind: 'notPng' } | { kind: 'wrongSize'; width: number; height: number };

export function readP8Png(bytes: Uint8Array): PngRead {
  let png: PNG;
  try {
    png = PNG.sync.read(Buffer.from(bytes));
  } catch {
    return { kind: 'notPng' };
  }
  if (png.width !== PNG_WIDTH || png.height !== PNG_HEIGHT) return { kind: 'wrongSize', width: png.width, height: png.height };

  // PICO-8 0.2.7 keeps byte i of the cart in the low two bits of each channel of pixel i, counted row by row:
  // alpha holds bits 6–7, red 4–5, green 2–3 and blue 0–1. Byte 0x8000 is the cart version.
  const data = png.data;
  const byteAt = (i: number) => (data[4 * i + 3] & 3) << 6 | (data[4 * i] & 3) << 4 | (data[4 * i + 1] & 3) << 2 | (data[4 * i + 2] & 3);
  const memory = new Uint8Array(MEMORY_SIZE);
  for (let i = 0; i < MEMORY_SIZE; i++) memory[i] = byteAt(i);
  clearSilentSlides(memory, byteAt(VERSION));
  // Every .p8.png that PICO-8 0.2.7 writes has a label; a cart without one gets colour 13 throughout.
  return { kind: 'cart', cart: { format: 'p8png', memory, label: undefined, hasLabel: true, unreadable: [], layout: undefined } };
}
