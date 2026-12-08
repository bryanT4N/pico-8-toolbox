import type { Cell } from './viewState';

// A selection in the source picture of an image (m5 image Call 9): x, y the source pixel of its top left, and w, h its
// squares of 8 × 8 pixels, 1–16 each way.
export interface ImageSelection { x: number; y: number; w: number; h: number }

// The grid of the squares, from its origin, 0–7 each way, over a source picture of the size given.
export interface ImageGrid { origin: Cell; size: { width: number; height: number } }

// The most squares of a selection each way (m5 design 5.4).
const MOST = 16;

// A count of the squares of a selection, each way, is a whole number from 1 to 16, in a saved state, a copy and a drop
// as in the view (m5 image Call 9).
export const isSquares = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MOST;

// A selection is whole squares that lie wholly inside the picture (m5 image Call 9).
export function holdsSelection(size: { width: number; height: number }, { x, y, w, h }: ImageSelection): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && isSquares(w) && isSquares(h) && x + 8 * w <= size.width && y + 8 * h <= size.height;
}

// Two selections are one where they hold the same squares.
export const sameSelection = (a: ImageSelection, b: ImageSelection) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

// The source pixel of the top left of the square that a press starts from: with snap that of the square of the grid under
// it, and without, the pixel pressed, moved in where fewer than 8 pixels follow it. undefined where the press is off the
// picture or that square does not lie wholly inside it (m5 image Call 9).
function anchorOf(press: Cell, { origin, size }: ImageGrid, snap: boolean): Cell | undefined {
  if (press.x < 0 || press.y < 0 || press.x >= size.width || press.y >= size.height) return undefined;
  const at = snap
    ? { x: origin.x + 8 * Math.floor((press.x - origin.x) / 8), y: origin.y + 8 * Math.floor((press.y - origin.y) / 8) }
    : { x: Math.min(press.x, size.width - 8), y: Math.min(press.y, size.height - 8) };
  return holdsSelection(size, { ...at, w: 1, h: 1 }) ? at : undefined;
}

// The squares along one side from the anchor's to the pointer's, of the squares in line with the anchor's, held to the
// whole squares of the picture and to 16: the first pixel and the count.
function span(from: number, to: number, side: number): { start: number; count: number } {
  const least = -Math.min(MOST - 1, Math.floor(from / 8)), most = Math.min(MOST - 1, Math.floor((side - from) / 8) - 1);
  const step = Math.max(least, Math.min(most, Math.floor((to - from) / 8)));
  return { start: from + 8 * Math.min(0, step), count: Math.abs(step) + 1 };
}

// The selection of a press at one pixel and a pointer at another, with snap by the squares of the grid; undefined where
// the press is on no whole square, and the press then does nothing. With the pointer at the press it is what a press
// selects, and so what a release inside a selection and a right-click outside one select. Without snap the squares are
// in line with the pixel pressed, and the grid's origin plays no part (m5 image Call 9).
export function dragImage(press: Cell, pointer: Cell, grid: ImageGrid, snap: boolean): ImageSelection | undefined {
  const anchor = anchorOf(press, grid, snap);
  if (!anchor) return undefined;
  const across = span(anchor.x, pointer.x, grid.size.width), down = span(anchor.y, pointer.y, grid.size.height);
  return { x: across.start, y: down.start, w: across.count, h: down.count };
}

// An arrow: a move by a square, or without snap by a pixel; with shift a column or a row of squares more or fewer, from
// the top left. A step that would leave the picture, the 16 squares or the one square does nothing (m5 image Call 9).
export function stepImage(selection: ImageSelection, step: Cell, { size }: ImageGrid, snap: boolean, shift: boolean): ImageSelection {
  const by = snap ? 8 : 1;
  const next = shift
    ? { ...selection, w: selection.w + step.x, h: selection.h + step.y }
    : { ...selection, x: selection.x + by * step.x, y: selection.y + by * step.y };
  return holdsSelection(size, next) ? next : selection;
}

// The first whole square of the grid, row by row, whose top left is at or right of the pixel and at or below it.
export function firstSquare({ origin, size }: ImageGrid, from: Cell): ImageSelection | undefined {
  const first = (start: number, at: number) => start + 8 * Math.max(0, Math.ceil((at - start) / 8));
  const square = { x: first(origin.x, from.x), y: first(origin.y, from.y), w: 1, h: 1 };
  return holdsSelection(size, square) ? square : undefined;
}

// The grid's origin that a selection made without snap brings: its top left, 0–7 each way (m5 image Call 9).
export const originOf = (selection: ImageSelection): Cell => ({ x: selection.x % 8, y: selection.y % 8 });
