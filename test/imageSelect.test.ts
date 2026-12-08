import * as assert from 'assert';
import { dragImage, firstSquare, holdsSelection, ImageGrid, ImageSelection, originOf, stepImage } from '../src/view/imageSelect';
import type { Cell } from '../src/view/viewState';

// A source picture of 64 × 48 pixels, as that of tiles-x4.png, unless a size is given, with the grid's origin given or at
// 0, 0 (m5 image Call 9).
const grid = (origin: Cell = { x: 0, y: 0 }, width = 64, height = 48): ImageGrid => ({ origin, size: { width, height } });
const at = (x: number, y: number): Cell => ({ x, y });
const square = (x: number, y: number, w = 1, h = 1): ImageSelection => ({ x, y, w, h });
const RIGHT = at(1, 0), LEFT = at(-1, 0), UP = at(0, -1), DOWN = at(0, 1);

describe('a selection in the image', () => {
  it('selects the squares of the grid from the press to the pointer', () => {
    const drag = (press: Cell, pointer: Cell, on = grid()) => dragImage(press, pointer, on, true);
    assert.deepStrictEqual([drag(at(17, 3), at(17, 3)), drag(at(17, 3), at(30, 12)), drag(at(17, 3), at(2, 2)), drag(at(17, 3), at(-5, 100))],
      [square(16, 0), square(16, 0, 2, 2), square(0, 0, 3, 1), square(0, 0, 3, 6)]);
    assert.deepStrictEqual(drag(at(0, 0), at(199, 199), grid(undefined, 200, 200)), square(0, 0, 16, 16));
    // The square from 56 of a picture 60 pixels wide does not lie inside it.
    const sixty = grid(undefined, 60, 44);
    assert.equal(drag(at(58, 3), at(58, 3), sixty), undefined);
    assert.deepStrictEqual(drag(at(3, 3), at(59, 43), sixty), square(0, 0, 7, 5));
  });

  it('selects only whole squares of a grid whose origin has moved', () => {
    const moved = grid(at(3, 2)), press = (x: number, y: number) => dragImage(at(x, y), at(x, y), moved, true);
    const starts = (pressed: (i: number) => ImageSelection | undefined, side: 'x' | 'y', count: number) =>
      [...new Set(Array.from({ length: count }, (_, i) => pressed(i)?.[side]).filter(start => start !== undefined))];
    assert.deepStrictEqual(starts(x => press(x, 5), 'x', 64), [3, 11, 19, 27, 35, 43, 51]);
    assert.deepStrictEqual(starts(y => press(12, y), 'y', 48), [2, 10, 18, 26, 34]);
    assert.deepStrictEqual(press(12, 3), square(11, 2));
    assert.deepStrictEqual([press(1, 5), press(60, 5)], [undefined, undefined]);
    assert.deepStrictEqual(dragImage(at(12, 3), at(63, 47), moved, true), square(11, 2, 6, 5));
  });

  it('starts at the pixel pressed without snap', () => {
    const drag = (press: Cell, pointer: Cell, on = grid()) => dragImage(press, pointer, on, false);
    const pressed = drag(at(19, 34), at(19, 34));
    assert.deepStrictEqual([pressed, pressed && originOf(pressed)], [square(19, 34), at(3, 2)]);
    assert.deepStrictEqual(drag(at(60, 44), at(60, 44)), square(56, 40));
    assert.deepStrictEqual([drag(at(19, 34), at(30, 36)), drag(at(19, 34), at(12, 34)), drag(at(19, 34), at(0, 0))],
      [square(19, 34, 2, 1), square(11, 34, 2, 1), square(3, 2, 3, 5)]);
    // The grid's origin plays no part.
    assert.deepStrictEqual(drag(at(19, 34), at(0, 0), grid(at(5, 1))), square(3, 2, 3, 5));
  });

  it('selects nothing from a press off the picture', () => {
    for (const press of [at(-3, 5), at(64, 5), at(10, 48)]) {
      for (const pointer of [press, at(30, 20), at(-100, 100), at(200, 200)]) {
        for (const snap of [true, false]) assert.equal(dragImage(press, pointer, grid(), snap), undefined, `${JSON.stringify([press, pointer])}, snap ${snap}`);
      }
    }
  });

  it('moves by a square with snap and by a pixel without', () => {
    const snapped = (from: ImageSelection, step: Cell) => stepImage(from, step, grid(), true, false);
    assert.deepStrictEqual(snapped(square(16, 0, 2, 2), RIGHT), square(24, 0, 2, 2));
    assert.deepStrictEqual([snapped(square(48, 0, 2, 2), RIGHT), snapped(square(48, 0, 2, 2), UP)], [square(48, 0, 2, 2), square(48, 0, 2, 2)]);
    const free = (from: ImageSelection, step: Cell) => stepImage(from, step, grid(), false, false);
    assert.deepStrictEqual([free(square(19, 34), RIGHT), free(square(56, 34), RIGHT)], [square(20, 34), square(56, 34)]);
  });

  it('adds and takes away squares with Shift', () => {
    for (const snap of [true, false]) {
      const grown = (from: ImageSelection, step: Cell, on = grid()) => stepImage(from, step, on, snap, true);
      const after = (from: ImageSelection, ...steps: Cell[]) => steps.reduce<ImageSelection>((selection, step) => grown(selection, step), from);
      assert.deepStrictEqual([grown(square(16, 0, 2, 2), RIGHT), grown(square(16, 0, 6, 2), RIGHT)], [square(16, 0, 3, 2), square(16, 0, 6, 2)], `snap ${snap}`);
      assert.deepStrictEqual([grown(square(16, 0, 2, 2), LEFT), after(square(16, 0, 2, 2), LEFT, LEFT)], [square(16, 0, 1, 2), square(16, 0, 1, 2)], `snap ${snap}`);
      assert.deepStrictEqual(grown(square(16, 0, 2, 2), DOWN), square(16, 0, 2, 3), `snap ${snap}`);
      assert.deepStrictEqual(grown(square(0, 0, 16, 16), RIGHT, grid(undefined, 200, 200)), square(0, 0, 16, 16), `snap ${snap}`);
    }
  });

  it('finds the first whole square', () => {
    const moved = grid(at(3, 2));
    assert.deepStrictEqual([firstSquare(moved, at(0, 0)), firstSquare(moved, at(20, 11)), firstSquare(moved, at(60, 40))], [square(3, 2), square(27, 18), undefined]);
    assert.equal(firstSquare(grid(undefined, 7, 7), at(0, 0)), undefined);
  });

  it('tells whether a picture holds a selection', () => {
    const size = { width: 64, height: 48 };
    assert.deepStrictEqual([square(56, 40), square(0, 0, 8, 6)].map(selection => holdsSelection(size, selection)), [true, true]);
    assert.deepStrictEqual([square(57, 40), square(0, 0, 9, 1), square(0, 0, 0, 1), square(0, 0, 17, 1)].map(selection => holdsSelection(size, selection)),
      [false, false, false, false]);
  });
});
