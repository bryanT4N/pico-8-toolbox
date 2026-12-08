import * as assert from 'assert';
import { movedPieces } from '../src/art/moves';
import type { MovedPiece } from '../src/art/moves';
import { setCell, worldOf } from '../src/art/sheet';
import type { World } from '../src/art/sheet';
import type { ArtDone, ArtStop, Step } from '../src/art/stops';
import type { Rect } from '../src/art/target';
import { blankMemory, FLAGS, spriteRowAddress } from '../src/cart/memory';
import { ALL_SPRITES } from '../src/cart/parts';
import type { PartUses } from '../src/cart/parts';
import type { Call, CallName } from '../src/code/ls';

// Every sprite number.
export const SPRITES = Array.from({ length: 256 }, (_, sprite) => sprite);

// Uses that split the shared memory: parts 0–3, sprites 128–191 and map rows 32–47, as map; parts 4–6, sprites 192–239
// and rows 48–59, as sprites; part 7, sprites 240–255 and rows 60–63, as other data.
export const SPLIT: PartUses = ['map', 'map', 'map', 'map', 'sprites', 'sprites', 'sprites', 'other'];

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

// A target with every sprite painted as another sprite but these.
export const crowded = (...free: number[]) => others(...SPRITES.filter(sprite => !free.includes(sprite)));

// Writes rows of cells from the cell at.
export function withCells(memory: Uint8Array, at: { x: number; y: number }, rows: number[][]): Uint8Array {
  rows.forEach((cells, dy) => cells.forEach((value, dx) => setCell(memory, at.x + dx, at.y + dy, value)));
  return memory;
}

// The world of a memory under the uses of the parts, all sprites unless given, where calls in code use the sprites of
// code, none unless given.
export const W = (memory: Uint8Array, uses: PartUses = ALL_SPRITES, code: number[] = []) => worldOf(memory, uses, new Set(code));

// Runs an operation and checks that it left the memory of its world as it was.
export function keeping<T>(world: World, run: (world: World) => T): T {
  const before = world.memory.slice();
  const result = run(world);
  assert.deepEqual(world.memory, before, 'the operation wrote the memory it was given');
  return result;
}

// The step of an operation that stopped.
export const stopped = (stop: ArtStop): Step => ({ kind: 'stopped', stop });

// What a step did, which fails the test where it stopped or did nothing.
export function doneOf(step: Step | undefined): ArtDone {
  if (step === undefined) return assert.fail('nothing done');
  return step.kind === 'done' ? step.done : assert.fail('stopped: ' + JSON.stringify(step.stop));
}

// The pieces of the move of the block to to, which fails the test where movedPieces gives undefined, a move that cannot
// be made.
export const piecesOf = (rect: Rect, to: number): MovedPiece[] => movedPieces(rect, to) ?? assert.fail(`no pieces for ${JSON.stringify(rect)} to ${to}`);

const RANGE = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };

// A certain call whose arguments have these values; undefined is an argument without a value.
export function call(name: CallName, ...values: (number | undefined)[]): Call {
  const args = values.map(value => (value === undefined ? { range: RANGE } : { range: RANGE, value }));
  return { name, file: 'file:///c/main.lua', range: RANGE, certain: true, args };
}
