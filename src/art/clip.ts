import { mapTile } from '../cart/memory';
import type { PartUses } from '../cart/parts';
import { isEmptySprite, partsOf, spritesOfRect } from './sheet';
import { otherUse } from './stops';
import type { ArtTarget, Rect } from './target';

// A copy of sprites or of a map region (design 2.3). memory is the source's memory as it was when copied, so that a later
// change there does not change what is pasted, and rect is where the copy lay. sprites: the non-empty sprites of the
// rectangle, in ascending order; the empty ones are neither placed nor written (design 2.4). values: the distinct
// non-zero values of the region's cells, in ascending order; a cell of 0 is empty (m4 §3).
export interface SpriteClip { kind: 'sprites'; uri: string; file: string; memory: Uint8Array; rect: Rect; sprites: number[] }
export interface MapClip { kind: 'map'; uri: string; file: string; memory: Uint8Array; rect: Rect; values: number[] }
export type ArtClip = SpriteClip | MapClip;

// A copy is not made of nothing, nor of cells whose values name sprites of a part that is not sprites, which are map rows
// or other data (design 2.3, m5 Call 6). use and parts name those parts by the rule of m5 Call 4.
export type CopyRefusal = { kind: 'emptySprites' } | { kind: 'emptyCells' } | { kind: 'cellsNameOtherUse'; use: 'map' | 'other'; parts: number[] };

function valuesIn(memory: Uint8Array, rect: Rect): number[] {
  const values = new Set<number>();
  for (let y = rect.y; y < rect.y + rect.h; y++) for (let x = rect.x; x < rect.x + rect.w; x++) values.add(mapTile(memory, x, y));
  values.delete(0);
  return [...values].sort((a, b) => a - b);
}

export function makeArtClip(uri: string, file: string, memory: Uint8Array, uses: PartUses, target: ArtTarget):
  { kind: 'clip'; clip: ArtClip } | { kind: 'refused'; refusal: CopyRefusal } {
  const copy = memory.slice();
  const { rect } = target;
  if (target.tab === 'sprites') {
    const sprites = spritesOfRect(rect).filter(sprite => !isEmptySprite(copy, sprite));
    if (sprites.length === 0) return { kind: 'refused', refusal: { kind: 'emptySprites' } };
    return { kind: 'clip', clip: { kind: 'sprites', uri, file, memory: copy, rect, sprites } };
  }
  const values = valuesIn(copy, rect);
  if (values.length === 0) return { kind: 'refused', refusal: { kind: 'emptyCells' } };
  // A value in a part that is not sprites names map rows or other data, not a sprite (m5 Call 6). The stop of the Sprites
  // tab never names sprites as its use; the test of the use narrows its type.
  const other = otherUse(uses, 'sprites', partsOf(values));
  if (other !== undefined && other.use !== 'sprites') return { kind: 'refused', refusal: { kind: 'cellsNameOtherUse', use: other.use, parts: other.parts } };
  return { kind: 'clip', clip: { kind: 'map', uri, file, memory: copy, rect, values } };
}
