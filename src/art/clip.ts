import { blankMemory, mapTile, spriteRowAddress } from '../cart/memory';
import type { PartUses } from '../cart/parts';
import { filledSquares, fitPixels } from './fit';
import type { FitOptions } from './fit';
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

// A copy of a selection of an image (m5 image Call 12): the block of w × h squares from the source pixel x, y, its pixels
// as the source picture has them, 8w × 8h of red, green, blue and alpha, row by row, file the name of the image's file,
// and strip that of the whole picture, through which its pixels are mapped (m6 Call 11). sprites: how many of its
// squares are not empty under the palette, the transparent colours and the mapping of the cart it was copied in (m6
// Calls 10 and 13). uri is no cart's: an image is no cart.
export interface ImageClip {
  kind: 'image'; uri: string; file: string; x: number; y: number; w: number; h: number; pixels: Uint8Array; strip: number[]; sprites: number;
}

// The block fitted to a palette through its strip by the options, as a copy of sprites in a blank memory: each square
// that is not empty is the sprite of its column and row in the rectangle of w × h sprites from sprite 0, with flags 0,
// and an empty one is no sprite of the copy, as between carts. undefined where every square is empty (m5 image Call 13,
// m6 Calls 10 to 13).
export function imageSprites(clip: ImageClip, palette: readonly number[], fit: Omit<FitOptions, 'strip'>): SpriteClip | undefined {
  const { w, h } = clip, width = 8 * w;
  const fitted = fitPixels({ width, height: 8 * h, data: clip.pixels }, palette, { ...fit, strip: clip.strip });
  const squares = filledSquares(fitted);
  if (squares.length === 0) return undefined;
  const memory = blankMemory();
  const sprites = squares.map(square => {
    const column = square % w, row = Math.floor(square / w), sprite = row * 16 + column;
    // Of the two pixels in a byte, the left one is in the low four bits.
    for (let y = 0; y < 8; y++) {
      const from = (row * 8 + y) * width + column * 8;
      for (let x = 0; x < 8; x += 2) memory[spriteRowAddress(sprite, y) + x / 2] = fitted.values[from + x] | (fitted.values[from + x + 1] << 4);
    }
    return sprite;
  });
  return { kind: 'sprites', uri: clip.uri, file: clip.file, memory, rect: { x: 0, y: 0, w, h }, sprites };
}
