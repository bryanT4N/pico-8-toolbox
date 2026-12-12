import type { PartUses } from '../cart/parts';
import type { Rect } from '../view/protocol';
import type { Cell } from '../view/viewState';
import { mapTile, spriteFlags, spritePixel } from '../cart/memory';
import { paletteIndex } from '../cart/palette';
import { isMapRow, MAP_ROWS } from '../cart/parts';
import { ringBands } from '../view/ring';
import { DIM, frame, GRID, PixelImage, RING_MIDDLE, ringWidth, selectionRing } from './draw';

// The cells from left and top on, up to right and bottom, which are not included.
export interface CellSpan { left: number; top: number; right: number; bottom: number }

// The rulers' numbers: colour for rows 0–31 and the columns, shared for rows 32–63.
export interface RulerStyle { colour: string; shared: string; fontSize: number; fontFamily: string }

// size is the CSS size of a cell, and the scroll is the viewport's, in CSS px.
export interface RulerView { size: number; scrollLeft: number; scrollTop: number; dpr: number }

// Where a cell is smaller than this many CSS px, the rulers number every 16th column and 8th row, else every 8th and 4th.
const SMALL_CELL = 8;
// In CSS px: a column number starts this far right of its column, above the bottom of its ruler; a row number starts
// this far below the top of its row, left of the right of its ruler.
const NUMBER_SPACE = { column: 3, bottom: 6, row: 3, right: 7 };
const HOVER = '#ffffffc8';

// A pixel of value v shows what entry v of the palette shows. map() leaves out sprite 0, so its cells show what entry 0
// shows, as a screen cleared by cls() does (m5 palette Call 20). The map has its 64 rows under every use (m5 design
// 3.2). clear: the transparent colours while Show Transparency is pressed, under which a pixel of one of them and a cell
// of sprite 0 are left undrawn, as map() leaves them, for the ground to show (m6 Call 9).
export function mapImage(memory: Uint8Array, palette: readonly number[], clear?: readonly boolean[]): HTMLCanvasElement {
  const shown = palette.map(paletteIndex);
  const image = new PixelImage(128 * 8, MAP_ROWS * 8, clear ? undefined : shown[0]);
  for (let row = 0; row < MAP_ROWS; row++) {
    for (let column = 0; column < 128; column++) {
      const sprite = mapTile(memory, column, row);
      if (sprite === 0) continue;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const value = spritePixel(memory, sprite, x, y);
          if (!clear?.[value]) image.set(column * 8 + x, row * 8 + y, shown[value]);
        }
      }
    }
  }
  return image.done();
}

// The cells of the map that a canvas of width × height device pixels shows from the device pixel (x, y) of the map on;
// none when it shows no part of the map. cell is the device size of a cell.
export function cellsInView(x: number, y: number, width: number, height: number, cell: number): CellSpan | undefined {
  const span = {
    left: Math.max(0, Math.floor(x / cell)), right: Math.min(128, Math.ceil((x + width) / cell)),
    top: Math.max(0, Math.floor(y / cell)), bottom: Math.min(MAP_ROWS, Math.ceil((y + height) / cell)),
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

// The cells of the rows that are map whose sprite lacks the flag: the flag filter dims only what the tab has (m5 Call
// 13).
export function dimCells(context: CanvasRenderingContext2D, memory: Uint8Array, uses: PartUses, span: CellSpan, cell: number, flag: number): void {
  const dimmed = new Path2D();
  for (let row = span.top; row < span.bottom; row++) {
    if (!isMapRow(uses, row)) continue;
    for (let column = span.left; column < span.right; column++) {
      if (!((spriteFlags(memory, mapTile(memory, column, row)) >> flag) & 1)) dimmed.rect(column * cell, row * cell, cell, cell);
    }
  }
  context.fillStyle = DIM;
  context.fill(dimmed);
}

// The rows that are not map are dimmed and hatched, as the rows of the sheet that are not sprites (m5 Call 13). The
// hatch is laid from the map's origin, so that it scrolls with the map.
export function dimRows(context: CanvasRenderingContext2D, uses: PartUses, { left, top, right, bottom }: CellSpan, cell: number, hatch: HTMLCanvasElement): void {
  const pattern = context.createPattern(hatch, 'repeat')!;
  for (let row = top; row < bottom; row++) {
    if (isMapRow(uses, row)) continue;
    for (const fill of [DIM, pattern]) {
      context.fillStyle = fill;
      context.fillRect(left * cell, row * cell, (right - left) * cell, cell);
    }
  }
}

// The lines between cells, 1 device pixel wide; the edges of the map have none.
export function drawGrid(context: CanvasRenderingContext2D, { left, top, right, bottom }: CellSpan, cell: number): void {
  context.fillStyle = GRID;
  for (let column = Math.max(1, left); column < right; column++) context.fillRect(column * cell, top * cell, 1, (bottom - top) * cell);
  for (let row = Math.max(1, top); row < bottom; row++) context.fillRect(left * cell, row * cell, (right - left) * cell, 1);
}

// The cells of the rows that are map whose sprites marks holds are filled, with a line along the edges they share with
// other cells: the highlight marks what the info line of a sprite counts (m5 Call 14). One path for each, so that the
// translucent colours do not add up where rectangles meet.
export function highlightCells(
  context: CanvasRenderingContext2D, memory: Uint8Array, uses: PartUses, span: CellSpan, cell: number, marks: (sprite: number) => boolean, fill: string, line: string,
): void {
  const width = ringWidth(cell / 8), cells = new Path2D(), edges = new Path2D();
  const same = (column: number, row: number) => column >= 0 && column < 128 && row >= 0 && row < MAP_ROWS && isMapRow(uses, row) && marks(mapTile(memory, column, row));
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

// The ring of the selection, on the canvas of the ring, whose clip map.ts sets (m5 Call 18).
export function drawSelection(context: CanvasRenderingContext2D, { x, y, w, h }: Rect, cell: number, dpr: number): void {
  selectionRing(context, { x: x * cell, y: y * cell, w: w * cell, h: h * cell }, ringBands(cell, dpr), RING_MIDDLE);
}

// An outline inside the cell, a CSS pixel wide in whole device pixels.
export function drawHover(context: CanvasRenderingContext2D, { x, y }: Cell, cell: number, dpr: number): void {
  context.fillStyle = HOVER;
  frame(context, x * cell, y * cell, cell, cell, Math.max(1, Math.round(dpr)));
}

// The rulers' canvases are drawn in device pixels. The numbers of rows 32–63 are in the colour of the shared memory, as
// those of sprites 128–255 are on the sheet.
export function drawRulers(columnRuler: CanvasRenderingContext2D, rowRuler: CanvasRenderingContext2D, view: RulerView, style: RulerStyle): void {
  const { size, scrollLeft, scrollTop, dpr } = view, small = size < SMALL_CELL;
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
  for (let row = 0; row < MAP_ROWS; row += small ? 8 : 4) {
    rowRuler.fillStyle = row < 32 ? style.colour : style.shared;
    rowRuler.fillText(String(row), right, Math.round((row * size - scrollTop + NUMBER_SPACE.row) * dpr));
  }
}
