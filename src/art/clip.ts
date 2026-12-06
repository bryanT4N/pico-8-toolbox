import { FIRST_SHARED_SPRITE, mapTile } from '../cart/memory';
import { isEmptySprite } from './sheet';
import type { Use } from './sheet';
import type { ArtTarget, Rect } from './target';

// A copy of sprites or of a map region (design 2.3). memory is the source's memory as it was when copied, so that a later
// change there does not change what is pasted, and rect is where the copy lay. sprites: the non-empty sprites of the
// rectangle, in ascending order; the empty ones are neither placed nor written (design 2.4). values: the distinct
// non-zero values of the region's cells, in ascending order; a cell of 0 is empty (m4 §3).
export interface SpriteClip { kind: 'sprites'; uri: string; file: string; memory: Uint8Array; rect: Rect; sprites: number[] }
export interface MapClip { kind: 'map'; uri: string; file: string; memory: Uint8Array; rect: Rect; values: number[] }
export type ArtClip = SpriteClip | MapClip;

// A copy is not made of nothing, nor of cells whose values name map rows rather than sprites (design 2.3).
export type CopyRefusal = { kind: 'emptySprites' } | { kind: 'emptyCells' } | { kind: 'cellsNameMapRows' };

// The sprites of a rectangle of the sheet, row by row, which is ascending.
export function spritesIn(rect: Rect): number[] {
  const sprites: number[] = [];
  for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) sprites.push(y * 16 + x);
  return sprites;
}

function valuesIn(memory: Uint8Array, rect: Rect): number[] {
  const values = new Set<number>();
  for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) values.add(mapTile(memory, x, y));
  values.delete(0);
  return [...values].sort((a, b) => a - b);
}

export function makeArtClip(uri: string, file: string, memory: Uint8Array, use: Use, target: ArtTarget):
  { kind: 'clip'; clip: ArtClip } | { kind: 'refused'; refusal: CopyRefusal } {
  const copy = memory.slice();
  const { rect } = target;
  if (target.tab === 'sprites') {
    const sprites = spritesIn(rect).filter(sprite => !isEmptySprite(copy, sprite));
    if (sprites.length === 0) return { kind: 'refused', refusal: { kind: 'emptySprites' } };
    return { kind: 'clip', clip: { kind: 'sprites', uri, file, memory: copy, rect, sprites } };
  }
  const values = valuesIn(copy, rect);
  if (values.length === 0) return { kind: 'refused', refusal: { kind: 'emptyCells' } };
  // Under the map use sprites 128–255 are map rows 32–63, so such a value names no sprite (design 2.3, 3.5).
  if (use === 'map' && values.some(value => value >= FIRST_SHARED_SPRITE)) return { kind: 'refused', refusal: { kind: 'cellsNameMapRows' } };
  return { kind: 'clip', clip: { kind: 'map', uri, file, memory: copy, rect, values } };
}
