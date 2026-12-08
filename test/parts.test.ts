import * as assert from 'assert';
import {
  ALL_MAP, ALL_SPRITES, commonUse, isMapRow, isPartUse, isSpritePlace, isSpriteRow, MAP_ROWS, mapRowRuns, mapRowRunsOf, PART_COUNT, partMapRows,
  partOfMapRow, partOfSprite, partRun, partsOfMapRows, partsOfSheetRows, partSprites, spriteRunsOf, usesFrom, withUse,
} from '../src/cart/parts';
import type { PartUse } from '../src/cart/parts';
import { SPLIT } from './artHelpers';

const all = (use: PartUse) => Array<PartUse>(PART_COUNT).fill(use);

describe('the eight parts of the shared memory', () => {
  it('reads what a cart has stored as the uses of its eight parts', () => {
    assert.deepStrictEqual([PART_COUNT, MAP_ROWS, ALL_SPRITES, ALL_MAP], [8, 64, all('sprites'), all('map')]);
    assert.deepStrictEqual([isPartUse('sprites'), isPartUse('map'), isPartUse('other'), isPartUse('undecided'), isPartUse(undefined)],
      [true, true, true, false, false]);
    // Nothing for a cart that was never set, what milestone 4 stored, and damaged values.
    const damaged = [...SPLIT];
    damaged[5] = 'x' as PartUse;
    for (const stored of [undefined, 'sprites', 'undecided', 42, ['map'], damaged]) {
      assert.deepStrictEqual(usesFrom(stored), all('sprites'), JSON.stringify(stored));
    }
    assert.deepStrictEqual(usesFrom('map'), all('map'));
    assert.deepStrictEqual(usesFrom([...SPLIT]), SPLIT);
  });

  it('gives each part its sprites and its map rows', () => {
    assert.deepStrictEqual([partSprites(0), partMapRows(0), partSprites(7), partMapRows(7)], [[128, 143], [32, 35], [240, 255], [60, 63]]);
    assert.deepStrictEqual([127, 128, 191, 255].map(partOfSprite), [undefined, 0, 3, 7]);
    assert.deepStrictEqual([31, 32, 47, 63].map(partOfMapRow), [undefined, 0, 3, 7]);
  });

  it('says which sprites and which rows belong to a tab', () => {
    assert.deepStrictEqual([127, 192, 239, 128, 191, 240].map(sprite => isSpritePlace(SPLIT, sprite)), [true, true, true, false, false, false]);
    assert.deepStrictEqual([7, 8, 11, 12, 14, 15].map(row => isSpriteRow(SPLIT, row)), [true, false, false, true, true, false]);
    assert.deepStrictEqual([31, 32, 47, 48, 60].map(row => isMapRow(SPLIT, row)), [true, true, true, false, false]);
  });

  it('gives the rows that are map', () => {
    const partOneMap = all('sprites');
    partOneMap[1] = 'map';
    assert.deepStrictEqual([ALL_SPRITES, ALL_MAP, SPLIT, partOneMap].map(mapRowRuns), [[[0, 31]], [[0, 63]], [[0, 47]], [[0, 31], [36, 39]]]);
  });

  it('changes the use of the parts named and of no other', () => {
    const given = [...SPLIT];
    assert.deepStrictEqual(withUse(given, [3, 4], 'other'), ['map', 'map', 'map', 'other', 'other', 'sprites', 'sprites', 'other']);
    assert.deepStrictEqual(given, SPLIT);
  });

  it('finds the run of adjacent parts with one use, and the use that parts have in common', () => {
    assert.deepStrictEqual([1, 5, 7].map(part => partRun(SPLIT, part)), [[0, 3], [4, 6], [7, 7]]);
    assert.deepStrictEqual([commonUse(SPLIT, [0, 3]), commonUse(SPLIT, [3, 4])], ['map', undefined]);
  });

  it('gives the parts that rows touch', () => {
    assert.deepStrictEqual([partsOfSheetRows(7, 9), partsOfSheetRows(0, 7)], [[0, 1], []]);
    assert.deepStrictEqual([partsOfMapRows(30, 36), partsOfMapRows(49, 62)], [[0, 1], [4, 5, 6, 7]]);
  });

  it('words parts as sprites and as rows, adjacent parts as one range', () => {
    assert.deepStrictEqual([spriteRunsOf([0, 1, 3]), mapRowRunsOf([0, 1, 3])], [[[128, 159], [176, 191]], [[32, 39], [44, 47]]]);
    assert.deepStrictEqual([spriteRunsOf([4, 5, 6, 7]), mapRowRunsOf([4, 5, 6, 7])], [[[192, 255]], [[48, 63]]]);
  });
});
