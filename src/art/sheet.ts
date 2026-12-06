import { mapRowsUnder } from '../cart/cart';
import type { SharedRegion } from '../cart/cart';
import { cellAddress, FLAGS, mapTile, spriteRowAddress } from '../cart/memory';
import type { Rect } from './target';

// The use of the shared memory that an operation on sprites or map runs under: sprites 128–255, or map rows 32–63.
export type Use = Exclude<SharedRegion, 'undecided'>;

// The addresses of a sprite: the four bytes of each of its eight pixel rows, then its flag byte. A sprite is copied,
// compared and cleared as these 33 bytes together (design 3.1).
const SPRITE_BYTES: readonly (readonly number[])[] = Array.from({ length: 256 }, (_, sprite) => {
  const bytes: number[] = [];
  for (let y = 0; y < 8; y++) {
    const row = spriteRowAddress(sprite, y);
    bytes.push(row, row + 1, row + 2, row + 3);
  }
  bytes.push(FLAGS + sprite);
  return bytes;
});

// Equal keys: equal pixels and equal flags.
export function spriteKey(memory: Uint8Array, sprite: number): string {
  return SPRITE_BYTES[sprite].map(address => memory[address].toString(16).padStart(2, '0')).join('');
}

// Every pixel 0 and the flag byte 0 (design 3.1).
export function isEmptySprite(memory: Uint8Array, sprite: number): boolean {
  return SPRITE_BYTES[sprite].every(address => memory[address] === 0);
}

export function copySprite(from: Uint8Array, sprite: number, to: Uint8Array, at: number): void {
  const source = SPRITE_BYTES[sprite];
  SPRITE_BYTES[at].forEach((address, i) => { to[address] = from[source[i]]; });
}

export function clearSprite(memory: Uint8Array, sprite: number): void {
  for (const address of SPRITE_BYTES[sprite]) memory[address] = 0;
}

// The sprites of a rectangle of the sheet, row by row, which is ascending.
export function spritesOfRect(rect: Rect): number[] {
  const sprites: number[] = [];
  for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) sprites.push(y * 16 + x);
  return sprites;
}

// The sprite at the top left of a rectangle of the sheet.
export function topLeft(rect: Rect): number {
  return rect.y * 16 + rect.x;
}

// Rows 32–63 are the shared memory, as mapTile reads them (m4 §3).
export function setCell(memory: Uint8Array, x: number, y: number, value: number): void {
  memory[cellAddress(x, y)] = value;
}

// A cart's sprites and map under one use (design 3.5). top: the last sprite of the use. rows: its map rows. referenced:
// the sprites that cells of those rows name, read once when worldOf runs; a cell of 0 is an empty cell and names none
// (m4 §3). code: the sprites that calls use (Call 5). unused, isFree and cellsUsing read memory each time.
export interface World { memory: Uint8Array; use: Use; top: 127 | 255; rows: 32 | 64; referenced: ReadonlySet<number>; code: ReadonlySet<number> }

// The values of the cells of the first rows of the map, row by row.
function cellValues(memory: Uint8Array, rows: number): number[] {
  const values: number[] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < 128; x++) values.push(mapTile(memory, x, y));
  return values;
}

// The world of a memory that is not written afterwards, since referenced would then no longer match it: an operation
// writes a copy of the memory, and builds a new world from the copy when it needs one.
export function worldOf(memory: Uint8Array, use: Use, code: ReadonlySet<number>): World {
  const rows = mapRowsUnder(use);
  const referenced = new Set(cellValues(memory, rows).filter(value => value !== 0));
  return { memory, use, top: use === 'map' ? 127 : 255, rows, referenced, code };
}

// A free sprite without the limit of the use (Call 6). Sprite 0 is never one: map draws nothing for a cell of 0, so a
// sprite that cells use must never be put there (m4 §3, design 3.4).
export function unused(world: World, sprite: number): boolean {
  return sprite !== 0 && isEmptySprite(world.memory, sprite) && !world.referenced.has(sprite) && !world.code.has(sprite);
}

// An unused sprite at or below the last sprite of the use (Call 6, design 3.2).
export function isFree(world: World, sprite: number): boolean {
  return sprite <= world.top && unused(world, sprite);
}

// The count of the cells of the use's rows whose value is one of these sprites; a cell of 0 is empty and never counts
// (Call 20).
export function cellsUsing(world: World, sprites: ReadonlySet<number>): number {
  return cellValues(world.memory, world.rows).filter(value => value !== 0 && sprites.has(value)).length;
}
