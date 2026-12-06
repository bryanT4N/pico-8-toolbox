import * as assert from 'assert';
import { renumberSpriteCalls } from '../src/art/codeEdits';
import type { MovedPiece } from '../src/art/moves';
import type { Rect } from '../src/art/target';
import type { CodeEdit } from '../src/code/codeEdit';
import type { Call } from '../src/code/ls';
import { call, piecesOf } from './artHelpers';
import { codeOf, range } from './helpers';

// Variables of the code, and the true of fset, as arguments without a value.
const n = undefined, x = undefined, y = undefined, w = undefined, h = undefined, sx = undefined, on = undefined;

// T, the block of sprites 32, 33, 48 and 49. To 36 it changes places with sprites 36, 37, 52 and 53.
const T: Rect = { x: 0, y: 2, w: 2, h: 2 };
const SWAP = piecesOf(T, 36);

// The cart, the first file of the code, and the file where call puts its calls.
const CART = 'file:///c/game.p8', MAIN = 'file:///c/main.lua';

// A call of the code and the edits expected of it, each as the place of its argument and its new text.
type Row = [Call, ...[number, string][]];

// Moves the pieces in code of the rows' calls, each on a line of its own, line i for row i, with argument k at
// characters 10 k + 4 to 10 k + 8. Gives the calls as placed, what renumberSpriteCalls gives, and the edits that the rows
// expect, in their order, each at the range of its argument and in the file of its call.
function moveIn(rows: Row[], pieces: readonly MovedPiece[], mset: boolean) {
  const calls = rows.map(([c], line): Call => ({
    ...c, range: range(line, 0, 80), args: c.args.map((arg, k) => ({ ...arg, range: range(line, 10 * k + 4, 10 * k + 8) })),
  }));
  const expected = rows.flatMap(([, ...edits], i) =>
    edits.map(([place, text]): CodeEdit => ({ file: calls[i].file, range: calls[i].args[place].range, text })));
  return { calls, actual: renumberSpriteCalls(codeOf([CART, MAIN], calls), pieces, mset), expected };
}

// Checks that the move of the pieces makes the edits of the rows and names no call.
function rewrites(rows: Row[], pieces: readonly MovedPiece[]): void {
  const { actual, expected } = moveIn(rows, pieces, true);
  assert.deepEqual(actual, { edits: expected, partial: [], left: [] });
}

describe('the move of sprites in code', () => {
  it('rewrites a call only where its whole rectangle moves as one piece', () => {
    rewrites([
      [call('spr', 32, x, y, 2, 2), [0, '36']],
      // An uncertain call changes as well.
      [{ ...call('spr', 33, x, y), certain: false }, [0, '37']],
      [call('spr', 48, x, y, 2, 1), [0, '52']],
      // It draws the piece that the block pushes aside.
      [call('spr', 36, x, y, 2, 2), [0, '32']],
      // 12 pixels wide, and a sprite number floored.
      [call('spr', 32, x, y, 1.5, 1), [0, '36']],
      [call('spr', 32.5, x, y), [0, '36']],
      [call('fget', 32), [0, '36']],
      // In the cart, not in the file of the other calls.
      [{ ...call('fset', 49, 1, on), file: CART }, [0, '53']],
      [call('fget', 36), [0, '32']],
      [call('sspr', 0, 16, 16, 16, x, y), [0, '32']],
      [call('sspr', 4, 20, 8, 8, x, y), [0, '36']],
      // In the piece that the block pushes aside, with sx floored.
      [call('sspr', 32.5, 16, 8, 8, x, y), [0, '0']],
    ], SWAP);
    // Two rows down, then four columns right and four rows down.
    rewrites([[call('sspr', 0, 16, 16, 16, x, y), [1, '32']]], piecesOf(T, 64));
    rewrites([[call('sspr', 0, 16, 16, 16, x, y), [0, '32'], [1, '48']]], piecesOf(T, 100));
  });

  it('rewrites mset only while the map follows', () => {
    const rows: Row[] = [[call('mset', x, y, 32), [2, '36']], [call('mset', x, y, 288), [2, '36']], [call('mset', x, y, 0)], [call('mset', x, y, 5)]];
    rewrites(rows, SWAP);
    const stays = moveIn(rows, SWAP, false);
    assert.deepEqual(stays.actual, { edits: [], partial: [], left: stays.calls.slice(0, 2) });
  });

  it('names the calls whose rectangle does not move as a whole', () => {
    // Past the block, across both pieces, 12 pixels from the block's second column, and one column off the block.
    const parts = moveIn([[call('spr', 32, x, y, 3, 2)], [call('spr', 32, x, y, 6, 2)], [call('spr', 33, x, y, 1.5, 1)],
      [call('sspr', 8, 16, 16, 16, x, y)]], SWAP, true);
    assert.deepEqual(parts.actual, { edits: [], partial: parts.calls, left: [] });
    // Cut by the sheet's right edge.
    const edge = moveIn([[call('spr', 15, x, y, 2, 1)]], piecesOf({ x: 15, y: 0, w: 1, h: 1 }, 20), true);
    assert.deepEqual(edge.actual, { edits: [], partial: edge.calls, left: [] });
    // The pair goes one column right and sprite 34, which it pushes aside, to 32: a spr across the two draws part of each.
    const shift = moveIn([[call('spr', 33, x, y, 2, 1)], [call('spr', 32, x, y, 2, 1), [0, '33']], [call('spr', 34, x, y), [0, '32']]],
      piecesOf({ x: 0, y: 2, w: 2, h: 1 }, 33), true);
    assert.deepEqual(shift.actual, { edits: shift.expected, partial: shift.calls.slice(0, 1), left: [] });
  });

  it('leaves alone what the move does not touch or cannot read', () => {
    rewrites([call('spr', 1, x, y), call('spr', 40, x, y, 2, 2), call('spr', n, x, y), call('spr', 32, x, y, w, h),
      call('sspr', sx, 16, 16, 16, x, y), call('spr', 32, x, y, 0, 1), call('map', 0, 0, 0, 0, 16, 16), call('mget', 1, 1)].map((c): Row => [c]), SWAP);
  });
});
