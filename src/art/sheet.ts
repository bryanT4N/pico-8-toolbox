import { cellAddress, FLAGS, mapTile, spriteRowAddress } from '../cart/memory';
import { isSpritePlace, mapRowRuns, partOfSprite } from '../cart/parts';
import type { PartUses } from '../cart/parts';
import type { Rect } from './target';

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

// The parts of the shared memory that these sprites lie in, with repeats; none for sprites 0–127.
export function partsOf(sprites: Iterable<number>): number[] {
  return [...sprites].flatMap(sprite => partOfSprite(sprite) ?? []);
}

// A cart's sprites and map under the uses of the eight parts of its shared memory (m5 design 3.1). referenced: the
// sprites that the cells of the rows that are map name, read once when worldOf runs; a cell of 0 is an empty cell and
// names none (m4 §3). code: the sprites that calls use (Call 5). unused, isFree and cellsUsing read memory each time.
export interface World { memory: Uint8Array; uses: PartUses; referenced: ReadonlySet<number>; code: ReadonlySet<number> }

// The values of the cells of the rows that are map, row by row (m5 Call 7).
function mapValues(memory: Uint8Array, uses: PartUses): number[] {
  const values: number[] = [];
  for (const [first, last] of mapRowRuns(uses)) {
    for (let y = first; y <= last; y++) for (let x = 0; x < 128; x++) values.push(mapTile(memory, x, y));
  }
  return values;
}

// The world of a memory that is not written afterwards, since referenced would then no longer match it: an operation
// writes a copy of the memory, and builds a new world from the copy when it needs one.
export function worldOf(memory: Uint8Array, uses: PartUses, code: ReadonlySet<number>): World {
  const referenced = new Set(mapValues(memory, uses).filter(value => value !== 0));
  return { memory, uses, referenced, code };
}

// An empty sprite that no cell and no call uses, in whatever part it lies (Call 6). Sprite 0 is never one: map draws
// nothing for a cell of 0, so a sprite that cells use must never be put there (m4 §3, design 3.4).
export function unused(world: World, sprite: number): boolean {
  return sprite !== 0 && isEmptySprite(world.memory, sprite) && !world.referenced.has(sprite) && !world.code.has(sprite);
}

// An unused sprite that is a place for sprites (Call 6, m5 Call 7).
export function isFree(world: World, sprite: number): boolean {
  return isSpritePlace(world.uses, sprite) && unused(world, sprite);
}

// The count of the cells of the rows that are map whose value is one of these sprites; a cell of 0 is empty and never
// counts (Call 20, m5 Call 7).
export function cellsUsing(world: World, sprites: ReadonlySet<number>): number {
  return mapValues(world.memory, world.uses).filter(value => value !== 0 && sprites.has(value)).length;
}
