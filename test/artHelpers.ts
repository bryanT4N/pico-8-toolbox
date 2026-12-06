import { setCell } from '../src/art/sheet';
import { blankMemory, FLAGS, spriteRowAddress } from '../src/cart/memory';
import type { Call, CallName } from '../src/code/ls';

// Pixel (x, y) of the sprite becomes 1 + (seed + x + 3 * y) % 15 and its flag byte flags: no painted sprite is empty, and
// equal seeds and flags give equal sprites. Of the two pixels in a byte, the left one is in the low four bits.
export function paint(memory: Uint8Array, sprite: number, seed: number, flags = 0): void {
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const byte = spriteRowAddress(sprite, y) + (x >> 1);
      const colour = 1 + (seed + x + 3 * y) % 15;
      memory[byte] = (x & 1) === 0 ? (memory[byte] & 0xf0) | colour : (memory[byte] & 0x0f) | (colour << 4);
    }
  }
  memory[FLAGS + sprite] = flags;
}

// A blank cart's memory with each sprite of painted painted with its seed and flag byte 0.
export function sheet(painted: Record<number, number>): Uint8Array {
  const memory = blankMemory();
  for (const [sprite, seed] of Object.entries(painted)) paint(memory, Number(sprite), seed);
  return memory;
}

// A seed that paints a sprite equal to no sprite that the tests copy.
export const OTHER = 9;

// A blank target with each of these sprites painted as another sprite.
export function others(...sprites: number[]): Uint8Array {
  const memory = blankMemory();
  for (const sprite of sprites) paint(memory, sprite, OTHER);
  return memory;
}

// Writes rows of cells from the cell at.
export function withCells(memory: Uint8Array, at: { x: number; y: number }, rows: number[][]): Uint8Array {
  rows.forEach((cells, dy) => cells.forEach((value, dx) => setCell(memory, at.x + dx, at.y + dy, value)));
  return memory;
}

const RANGE = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };

// A certain call whose arguments have these values; undefined is an argument without a value.
export function call(name: CallName, ...values: (number | undefined)[]): Call {
  const args = values.map(value => (value === undefined ? { range: RANGE } : { range: RANGE, value }));
  return { name, file: 'file:///c/main.lua', range: RANGE, certain: true, args };
}
