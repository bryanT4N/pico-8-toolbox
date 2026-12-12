import * as assert from 'assert';
import { imageSprites, makeArtClip } from '../src/art/clip';
import type { ImageClip } from '../src/art/clip';
import type { Matching } from '../src/art/fit';
import { setCell } from '../src/art/sheet';
import { stripOf } from '../src/art/strip';
import type { ArtTarget, Rect } from '../src/art/target';
import { blankMemory, spritePixel, spriteRowAddress } from '../src/cart/memory';
import { colourHex } from '../src/cart/palette';
import { ALL_MAP, ALL_SPRITES } from '../src/cart/parts';
import type { PartUses } from '../src/cart/parts';
import { DEFAULT_TRANSPARENT } from '../src/code/transparency';
import { paint, sheet, SPLIT } from './artHelpers';
import { HIDDEN, pixels, rgb, STANDARD } from './imageHelpers';

// A fit by the mode, with no entry recorded for a colour and colour 0 alone transparent, as by default.
const fit = (matching: Matching) => ({ mapping: { matching, custom: new Map<number, number>() }, transparent: DEFAULT_TRANSPARENT });

const SRC = 'file:///carts/source.p8';
const TREE: Rect = { x: 0, y: 2, w: 2, h: 2 };
const REGION: Rect = { x: 4, y: 6, w: 2, h: 2 };

const copy = (memory: Uint8Array, target: ArtTarget, uses: PartUses = ALL_SPRITES) => makeArtClip(SRC, 'source.p8', memory, uses, target);
const spriteClip = (memory: Uint8Array, rect: Rect, sprites: number[]) =>
  ({ kind: 'clip', clip: { kind: 'sprites', uri: SRC, file: 'source.p8', memory, rect, sprites } });
const mapClip = (memory: Uint8Array, rect: Rect, values: number[]) =>
  ({ kind: 'clip', clip: { kind: 'map', uri: SRC, file: 'source.p8', memory, rect, values } });

describe('copying sprites and map regions', () => {
  it('copies the non-empty sprites of a rectangle as they were', () => {
    const source = sheet({ 32: 1, 33: 2, 48: 3, 49: 4 });
    const before = source.slice();
    const tree = copy(source, { tab: 'sprites', rect: TREE });
    assert.deepEqual(tree, spriteClip(before, TREE, [32, 33, 48, 49]));
    const without49 = sheet({ 32: 1, 33: 2, 48: 3 });
    assert.deepEqual(copy(without49, { tab: 'sprites', rect: TREE }), spriteClip(without49.slice(), TREE, [32, 33, 48]));

    paint(source, 32, 9);
    paint(source, 49, 9);
    assert.deepEqual(tree, spriteClip(before, TREE, [32, 33, 48, 49]));
  });

  it('copies a region with the values of its cells', () => {
    const memory = blankMemory();
    setCell(memory, 4, 6, 1);
    setCell(memory, 5, 6, 1);
    setCell(memory, 4, 7, 17);
    assert.deepEqual(copy(memory, { tab: 'map', rect: REGION }), mapClip(memory.slice(), REGION, [1, 17]));
    setCell(memory, 4, 6, 9);
    assert.deepEqual(copy(memory, { tab: 'map', rect: REGION }), mapClip(memory.slice(), REGION, [1, 9, 17]));
  });

  it('refuses a copy with nothing in it', () => {
    const memory = sheet({ 32: 1 });
    setCell(memory, 0, 0, 32);
    assert.deepEqual(copy(memory, { tab: 'sprites', rect: { x: 4, y: 4, w: 2, h: 2 } }), { kind: 'refused', refusal: { kind: 'emptySprites' } });
    assert.deepEqual(copy(memory, { tab: 'map', rect: REGION }), { kind: 'refused', refusal: { kind: 'emptyCells' } });
  });

  it('refuses cells that name sprites of a part that is not sprites', () => {
    const region: ArtTarget = { tab: 'map', rect: REGION };
    const naming = (...values: number[]) => {
      const memory = blankMemory();
      values.forEach((value, i) => setCell(memory, 4 + i, 6, value));
      return memory;
    };
    const refused = (use: 'map' | 'other', parts: number[]) => ({ kind: 'refused', refusal: { kind: 'cellsNameOtherUse', use, parts } });
    assert.deepEqual(copy(naming(130), region, SPLIT), refused('map', [0]));
    assert.deepEqual(copy(naming(250), region, SPLIT), refused('other', [7]));
    assert.deepEqual(copy(naming(130, 250), region, SPLIT), refused('map', [0]));
    const sprite200 = naming(200);
    assert.deepEqual(copy(sprite200, region, SPLIT), mapClip(sprite200.slice(), REGION, [200]));
    assert.deepEqual(copy(sprite200, region, ALL_MAP), refused('map', [4]));
    assert.deepEqual(copy(sprite200, region, ALL_SPRITES), mapClip(sprite200.slice(), REGION, [200]));
  });

  // The copy of sprites is that of a blank memory whose sprite 0 alone has every pixel at the value, and flags 0. Its uri
  // is the image's, the empty string, which is no cart's (m5 image Calls 12 and 13).
  it('makes sprites of a block of an image under a palette', () => {
    const image = (w: number, h: number, at: (x: number, y: number) => readonly number[]): ImageClip => {
      const block = pixels(8 * w, 8 * h, at);
      return { kind: 'image', uri: '', file: 'tiles.png', x: 8, y: 16, w, h, pixels: new Uint8Array(block.data), strip: stripOf(block), sprites: 1 };
    };
    const spriteZeroAt = (value: number) => {
      const memory = blankMemory();
      for (let y = 0; y < 8; y++) memory.fill(value * 17, spriteRowAddress(0, y), spriteRowAddress(0, y) + 4);
      return memory;
    };
    const made = (memory: Uint8Array) => ({ kind: 'sprites', uri: '', file: 'tiles.png', memory, rect: { x: 0, y: 0, w: 2, h: 1 }, sprites: [0] });
    // The left square is #00e436, colour 11 of the standard palette, and the right one is transparent. The hidden colours
    // lack it: by red, green and blue it is nearest to #00b543, their entry 11, and by CIEDE2000 to #a8e72e, their entry
    // 10 (import fixes brief 1).
    const green = image(2, 1, x => (x < 8 ? rgb('#00e436') : [0, 0, 0, 0]));
    assert.deepEqual(imageSprites(green, STANDARD, fit('pico8')), made(spriteZeroAt(11)));
    assert.deepEqual(imageSprites(green, HIDDEN, fit('pico8')), made(spriteZeroAt(11)));
    assert.deepEqual(imageSprites(green, HIDDEN, fit('ciede2000')), made(spriteZeroAt(10)));
    assert.equal(imageSprites(image(2, 1, () => [255, 0, 77, 127]), STANDARD, fit('pico8')), undefined);
    assert.equal(imageSprites(image(1, 1, () => rgb('#000000')), STANDARD, fit('pico8')), undefined);
    // #00001e is colour 0 by red, green and blue, and colour 1, #1d2b53, by CIEDE2000.
    const navy = image(2, 1, x => (x < 8 ? rgb('#00001e') : [0, 0, 0, 0]));
    assert.deepEqual([imageSprites(navy, STANDARD, fit('pico8')), imageSprites(navy, STANDARD, fit('ciede2000'))], [undefined, made(spriteZeroAt(1))]);
  });

  // Sprites 0–2 and 16–18 of a sheet, drawn in the colours of the standard palette as a block of 3 × 2 squares, come back
  // as that sheet (m5 image Call 13). The block is not square, its squares differ, and paint draws no sprite that is the
  // same turned over its diagonal, so a square written at another sprite or turned shows.
  it('puts each square of a block of an image at the sprite of its column and row', () => {
    const memory = sheet({ 0: 1, 1: 2, 2: 3, 16: 4, 17: 5, 18: 6 });
    const at = (x: number, y: number) => rgb(colourHex(spritePixel(memory, 16 * (y >> 3) + (x >> 3), x & 7, y & 7)));
    const block = pixels(24, 16, at);
    const clip: ImageClip = { kind: 'image', uri: '', file: 'tiles.png', x: 0, y: 0, w: 3, h: 2, pixels: new Uint8Array(block.data), strip: stripOf(block), sprites: 6 };
    assert.deepEqual(imageSprites(clip, STANDARD, fit('pico8')),
      { kind: 'sprites', uri: '', file: 'tiles.png', memory, rect: { x: 0, y: 0, w: 3, h: 2 }, sprites: [0, 1, 2, 16, 17, 18] });
  });
});
