import * as assert from 'assert';
import { cellsUsing, clearSprite, copySprite, isEmptySprite, isFree, setCell, spriteKey, spritesOfRect, topLeft, unused, worldOf } from '../src/art/sheet';
import { blankMemory, FLAGS, mapTile, spritePixel, spriteRowAddress } from '../src/cart/memory';
import { ALL_MAP, ALL_SPRITES } from '../src/cart/parts';
import { paint, sheet, SPLIT } from './artHelpers';

const keys = (memory: Uint8Array) => Array.from({ length: 256 }, (_, sprite) => spriteKey(memory, sprite));
const othersThan = (sprite: number, all: string[]) => all.filter((_, s) => s !== sprite);

describe('sprites, map cells and free sprites', () => {
  it('a sprite is its 64 pixels and its flag byte', () => {
    const source = blankMemory();
    paint(source, 1, 4, 2);
    const other = blankMemory();
    paint(other, 200, 4, 2);
    paint(other, 201, 4, 3);
    paint(other, 202, 4, 2);
    other[spriteRowAddress(202, 7) + 3] ^= 0x10; // pixel (7, 7) of sprite 202
    assert.equal(spriteKey(other, 200), spriteKey(source, 1));
    assert.notEqual(spriteKey(other, 201), spriteKey(source, 1));
    assert.notEqual(spriteKey(other, 202), spriteKey(source, 1));

    const flagOnly = blankMemory();
    flagOnly[FLAGS + 3] = 1;
    assert.deepEqual([isEmptySprite(flagOnly, 3), isEmptySprite(flagOnly, 4), isEmptySprite(source, 1)], [false, true, false]);

    const target = sheet({ 22: 3, 37: 1, 38: 9, 39: 2, 54: 4 });
    const before = keys(target);
    copySprite(source, 1, target, 38);
    assert.equal(spriteKey(target, 38), spriteKey(source, 1));
    assert.deepEqual(othersThan(38, keys(target)), othersThan(38, before));
    clearSprite(target, 38);
    assert.equal(isEmptySprite(target, 38), true);
    assert.deepEqual(othersThan(38, keys(target)), othersThan(38, before));
  });

  it('lists the sprites of a rectangle of the sheet row by row', () => {
    assert.deepEqual(spritesOfRect({ x: 14, y: 2, w: 2, h: 3 }), [46, 47, 62, 63, 78, 79]);
    assert.deepEqual(spritesOfRect({ x: 0, y: 15, w: 1, h: 1 }), [240]);
  });

  it('gives the sprite at the top left of a rectangle of the sheet', () => {
    assert.equal(topLeft({ x: 14, y: 2, w: 2, h: 3 }), 46);
  });

  it('writes a cell of rows 32–63 into the shared memory', () => {
    const memory = blankMemory();
    setCell(memory, 0, 32, 0x21);
    assert.equal(memory[0x1000], 0x21);
    assert.equal(mapTile(memory, 0, 32), 0x21);
    // The cell is two pixels of sprite 128, the left one in the low four bits (m4 §3).
    assert.deepEqual([spritePixel(memory, 128, 0, 0), spritePixel(memory, 128, 1, 0)], [1, 2]);
    setCell(memory, 127, 31, 9);
    assert.deepEqual([memory[0x2fff], mapTile(memory, 127, 31)], [9, 9]);
  });

  it('a free sprite is empty, not 0, within the use, in no map cell and in no call', () => {
    const memory = sheet({ 5: 1 });
    setCell(memory, 3, 3, 9);
    setCell(memory, 0, 40, 7);
    const code = new Set([12]);
    const sprites = worldOf(memory, ALL_SPRITES, code);
    assert.deepEqual([1, 7, 200].map(s => isFree(sprites, s)), [true, true, true]);
    // The cell at 0, 40 is the first pixels of sprite 160.
    assert.deepEqual([0, 5, 9, 12, 160].map(s => isFree(sprites, s)), [false, false, false, false, false]);
    const map = worldOf(memory, ALL_MAP, code);
    assert.deepEqual([7, 200, 1].map(s => isFree(map, s)), [false, false, true]);
    assert.equal(unused(map, 200), true);

    // Cell 127, 63 lies in the bytes of sprite 255, not of sprite 200.
    setCell(memory, 127, 63, 200);
    assert.deepEqual([unused(worldOf(memory, ALL_MAP, code), 200), unused(worldOf(memory, ALL_SPRITES, code), 200)], [false, true]);
    // Cell 32, 48 is the first pixels of sprite 200.
    const named = blankMemory();
    setCell(named, 32, 48, 1);
    assert.equal(unused(worldOf(named, ALL_MAP, new Set()), 200), false);

    // Under SPLIT row 40 is map, and cell 0, 50 is the first pixels of sprite 192, which is a place for sprites.
    const split = blankMemory();
    setCell(split, 0, 40, 5);
    setCell(split, 0, 50, 6);
    const world = worldOf(split, SPLIT, new Set());
    assert.deepEqual([world.referenced.has(5), world.referenced.has(6)], [true, false]);
    assert.deepEqual([200, 130, 250].map(s => isFree(world, s)), [true, false, false]);
    assert.deepEqual([130, 250].map(s => unused(world, s)), [true, true]);
  });

  it('counts the cells of the use\'s rows that hold a sprite, but not value 0', () => {
    const memory = blankMemory();
    setCell(memory, 1, 1, 5);
    setCell(memory, 2, 31, 5);
    setCell(memory, 3, 3, 6);
    setCell(memory, 0, 40, 5);
    const sprites = new Set([0, 5]);
    assert.deepEqual([cellsUsing(worldOf(memory, ALL_SPRITES, new Set()), sprites), cellsUsing(worldOf(memory, ALL_MAP, new Set()), sprites)], [2, 3]);
    // Under SPLIT the cell of row 40 counts, and the byte of row 50 does not.
    setCell(memory, 0, 50, 6);
    const split = worldOf(memory, SPLIT, new Set());
    assert.deepEqual([cellsUsing(split, new Set([5])), cellsUsing(split, new Set([6]))], [3, 1]);
  });
});
