import * as assert from 'assert';
import { makeArtClip } from '../src/art/clip';
import { setCell } from '../src/art/sheet';
import type { Use } from '../src/art/sheet';
import type { ArtTarget, Rect } from '../src/art/target';
import { blankMemory } from '../src/cart/memory';
import { paint, sheet } from './artHelpers';

const SRC = 'file:///carts/source.p8';
const TREE: Rect = { x: 0, y: 2, w: 2, h: 2 };
const REGION: Rect = { x: 4, y: 6, w: 2, h: 2 };

const copy = (memory: Uint8Array, target: ArtTarget, use: Use = 'sprites') => makeArtClip(SRC, 'source.p8', memory, use, target);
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

  it('refuses cells that name sprites 128–255 of a cart that uses them as map', () => {
    const memory = blankMemory();
    setCell(memory, 4, 6, 200);
    const region: ArtTarget = { tab: 'map', rect: REGION };
    assert.deepEqual(copy(memory, region, 'map'), { kind: 'refused', refusal: { kind: 'cellsNameMapRows' } });
    assert.deepEqual(copy(memory, region, 'sprites'), mapClip(memory.slice(), REGION, [200]));
  });
});
