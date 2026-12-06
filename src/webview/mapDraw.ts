import type { Rect } from '../view/protocol';
import type { Cell } from '../view/viewState';
import { mapTile, spriteFlags, spritePixel } from '../cart/memory';
import { DIM, frame, GRID, PixelImage, ringWidth, selectionRing } from './draw';

// The cells from left and top on, up to right and bottom, which are not included.
export interface CellSpan { left: number; top: number; right: number; bottom: number }

// The rulers' numbers: colour for rows 0–31 and the columns, shared for rows 32–63.
export interface RulerStyle { colour: string; shared: string; fontSize: number; fontFamily: string }

// size is the CSS size of a cell, and the scroll is the viewport's, in CSS px.
export interface RulerView { size: number; scrollLeft: number; scrollTop: number; rows: number; dpr: number }

// Where a cell is smaller than this many CSS px, the rulers number every 16th column and 8th row, else every 8th and 4th.
const SMALL_CELL = 8;
// In CSS px: a column number starts this far right of its column, above the bottom of its ruler; a row number starts
// this far below the top of its row, left of the right of its ruler.
const NUMBER_SPACE = { column: 3, bottom: 6, row: 3, right: 7 };
const HOVER = '#ffffffc8';

// map() leaves out sprite 0, so its cells stay black.
export function mapImage(memory: Uint8Array, rows: number): HTMLCanvasElement {
  const image = new PixelImage(128 * 8, rows * 8, 0);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < 128; column++) {
      const sprite = mapTile(memory, column, row);
      if (sprite === 0) continue;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) image.set(column * 8 + x, row * 8 + y, spritePixel(memory, sprite, x, y));
    }
  }
  return image.done();
}

// The cells of the map that a canvas of width × height device pixels shows from the device pixel (x, y) of the map on;
// none when it shows no part of the map. cell is the device size of a cell.
export function cellsInView(x: number, y: number, width: number, height: number, cell: number, rows: number): CellSpan | undefined {
  const span = {
    left: Math.max(0, Math.floor(x / cell)), right: Math.min(128, Math.ceil((x + width) / cell)),
    top: Math.max(0, Math.floor(y / cell)), bottom: Math.min(rows, Math.ceil((y + height) / cell)),
  };
  return span.left < span.right && span.top < span.bottom ? span : undefined;
}

// The functions below draw on a context whose origin is the top left of the map, in device pixels; cell is the device
// size of a cell, 8 times the device pixels of a PICO-8 pixel.

// From the 1× image of the map, so that a PICO-8 pixel covers whole device pixels from 1 up.
export function drawCells(context: CanvasRenderingContext2D, image: HTMLCanvasElement, { left, top, right, bottom }: CellSpan, cell: number): void {
  context.imageSmoothingEnabled = false;
  context.drawImage(image, left * 8, top * 8, (right - left) * 8, (bottom - top) * 8,
    left * cell, top * cell, (right - left) * cell, (bottom - top) * cell);
}

// The cells whose sprite lacks the flag.
export function dimCells(context: CanvasRenderingContext2D, memory: Uint8Array, span: CellSpan, cell: number, flag: number): void {
  const dimmed = new Path2D();
  for (let row = span.top; row < span.bottom; row++) {
    for (let column = span.left; column < span.right; column++) {
      if (!((spriteFlags(memory, mapTile(memory, column, row)) >> flag) & 1)) dimmed.rect(column * cell, row * cell, cell, cell);
    }
  }
  context.fillStyle = DIM;
  context.fill(dimmed);
}

// The lines between cells, 1 device pixel wide; the edges of the map have none.
export function drawGrid(context: CanvasRenderingContext2D, { left, top, right, bottom }: CellSpan, cell: number): void {
  context.fillStyle = GRID;
  for (let column = Math.max(1, left); column < right; column++) context.fillRect(column * cell, top * cell, 1, (bottom - top) * cell);
  for (let row = Math.max(1, top); row < bottom; row++) context.fillRect(left * cell, row * cell, (right - left) * cell, 1);
}

// The cells of the sprites that marks holds are filled, with a line along the edges they share with other cells. One
// path for each, so that the translucent colours do not add up where rectangles meet.
export function highlightCells(
  context: CanvasRenderingContext2D, memory: Uint8Array, rows: number, span: CellSpan, cell: number, marks: (sprite: number) => boolean, fill: string, line: string,
): void {
  const width = ringWidth(cell / 8), cells = new Path2D(), edges = new Path2D();
  const same = (column: number, row: number) => column >= 0 && column < 128 && row >= 0 && row < rows && marks(mapTile(memory, column, row));
  for (let row = span.top; row < span.bottom; row++) {
    for (let column = span.left; column < span.right; column++) {
      if (!same(column, row)) continue;
      const x = column * cell, y = row * cell;
      cells.rect(x, y, cell, cell);
      if (!same(column, row - 1)) edges.rect(x, y, cell, width);
      if (!same(column, row + 1)) edges.rect(x, y + cell - width, cell, width);
      if (!same(column - 1, row)) edges.rect(x, y, width, cell);
      if (!same(column + 1, row)) edges.rect(x + cell - width, y, width, cell);
    }
  }
  context.fillStyle = fill;
  context.fill(cells);
  context.fillStyle = line;
  context.fill(edges);
}

export function drawSelection(context: CanvasRenderingContext2D, { x, y, w, h }: Rect, rows: number, cell: number, colour: string): void {
  const box = { x: x * cell, y: y * cell, w: w * cell, h: h * cell };
  selectionRing(context, box, { width: 128 * cell, height: rows * cell }, ringWidth(cell / 8), colour);
}

// An outline inside the cell, a CSS pixel wide in whole device pixels.
export function drawHover(context: CanvasRenderingContext2D, { x, y }: Cell, cell: number, dpr: number): void {
  context.fillStyle = HOVER;
  frame(context, x * cell, y * cell, cell, cell, Math.max(1, Math.round(dpr)));
}

// The rulers' canvases are drawn in device pixels. The numbers of rows 32–63 are in the colour of the shared memory, as
// those of sprites 128–255 are on the sheet.
export function drawRulers(columnRuler: CanvasRenderingContext2D, rowRuler: CanvasRenderingContext2D, view: RulerView, style: RulerStyle): void {
  const { size, scrollLeft, scrollTop, rows, dpr } = view, small = size < SMALL_CELL;
  for (const context of [columnRuler, rowRuler]) {
    context.clearRect(0, 0, context.canvas.width, context.canvas.height);
    context.font = `${style.fontSize * dpr}px ${style.fontFamily}`;
    context.fillStyle = style.colour;
  }
  columnRuler.textBaseline = 'bottom';
  const baseline = columnRuler.canvas.height - Math.round(NUMBER_SPACE.bottom * dpr);
  for (let column = 0; column < 128; column += small ? 16 : 8) {
    columnRuler.fillText(String(column), Math.round((column * size - scrollLeft + NUMBER_SPACE.column) * dpr), baseline);
  }
  rowRuler.textBaseline = 'top';
  rowRuler.textAlign = 'right';
  const right = rowRuler.canvas.width - Math.round(NUMBER_SPACE.right * dpr);
  for (let row = 0; row < rows; row += small ? 8 : 4) {
    rowRuler.fillStyle = row < 32 ? style.colour : style.shared;
    rowRuler.fillText(String(row), right, Math.round((row * size - scrollTop + NUMBER_SPACE.row) * dpr));
  }
}
