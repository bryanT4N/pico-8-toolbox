import type { Rect, WebviewStrings } from '../view/protocol';
import { mapTile, spritePixel } from '../cart/memory';
import { format } from '../view/describe';
import { outline, paintScaled, PixelImage, zoomSelect } from './draw';

const MAP_ZOOMS: readonly number[] = [0.5, 1, 2, 3, 4];
const DEFAULT_ZOOM = 2;

const zoomOf = (zoom: number | null) => zoom ?? DEFAULT_ZOOM;

interface MapCell { column: number; row: number }

export interface MapTabInput {
  memory: Uint8Array;
  rows: number;
  selection: Rect | undefined;
  zoom: number | null;
}

export interface MapTabEvents {
  zoom(zoom: number): void;
  select(selection: Rect): void;
}

// map() leaves tile 0 out, so its cells stay black.
function mapImage(memory: Uint8Array, rows: number): HTMLCanvasElement {
  const image = new PixelImage(128 * 8, rows * 8, 0);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < 128; column++) {
      const tile = mapTile(memory, column, row);
      if (tile === 0) continue;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) image.set(column * 8 + x, row * 8 + y, spritePixel(memory, tile, x, y));
    }
  }
  return image.done();
}

const DRAG_THRESHOLD = 3;

export class MapTab {
  readonly element = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly scroll = document.createElement('div');
  private readonly hover = document.createElement('span');
  private input: MapTabInput | undefined;
  private image: { memory: Uint8Array; rows: number; canvas: HTMLCanvasElement } | undefined;
  private drag: { x: number; y: number; left: number; top: number; moved: boolean } | undefined;

  constructor(strings: WebviewStrings, initial: { zoom: number | null }, events: MapTabEvents) {
    const controls = document.createElement('div');
    controls.className = 'controls';
    this.hover.className = 'hover';
    controls.append(zoomSelect(MAP_ZOOMS, zoomOf(initial.zoom), strings.zoom, events.zoom), this.hover);

    this.scroll.className = 'scroll';
    this.scroll.append(this.canvas);
    this.element.className = 'pane map';
    this.element.append(controls, this.scroll);

    const showHover = (e: PointerEvent) => {
      const cell = this.cellAt(e);
      this.hover.textContent = cell && this.input
        ? format(strings.cellHover, cell.column, cell.row, mapTile(this.input.memory, cell.column, cell.row))
        : '';
    };
    this.canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      this.drag = { x: e.clientX, y: e.clientY, left: this.scroll.scrollLeft, top: this.scroll.scrollTop, moved: false };
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', e => {
      const drag = this.drag;
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > DRAG_THRESHOLD) drag.moved = true;
        if (drag.moved) {
          this.canvas.classList.add('dragging');
          this.scroll.scrollLeft = drag.left - dx;
          this.scroll.scrollTop = drag.top - dy;
        }
      }
      showHover(e);
    });
    this.canvas.addEventListener('pointerup', e => {
      const drag = this.drag;
      this.drag = undefined;
      this.canvas.classList.remove('dragging');
      const cell = this.cellAt(e);
      if (drag && !drag.moved && cell) events.select({ x: cell.column, y: cell.row, w: 1, h: 1 });
    });
    this.canvas.addEventListener('pointercancel', () => {
      this.drag = undefined;
      this.canvas.classList.remove('dragging');
    });
    this.canvas.addEventListener('pointerleave', () => { this.hover.textContent = ''; });
  }

  tools(): HTMLElement[] {
    return [];
  }

  render(input: MapTabInput): void {
    const previous = this.input;
    this.input = input;
    if (!this.image || this.image.memory !== input.memory || this.image.rows !== input.rows) {
      this.image = { memory: input.memory, rows: input.rows, canvas: mapImage(input.memory, input.rows) };
    }
    // Zooming keeps the map point at the middle of the view in place, so the part of the map in view stays there.
    const scroll = this.scroll, canvas = this.canvas;
    const zoom = zoomOf(input.zoom);
    const middle = previous && zoomOf(previous.zoom) !== zoom
      ? {
        x: (scroll.scrollLeft + scroll.clientWidth / 2 - canvas.offsetLeft) / zoomOf(previous.zoom),
        y: (scroll.scrollTop + scroll.clientHeight / 2 - canvas.offsetTop) / zoomOf(previous.zoom),
      }
      : undefined;
    const context = paintScaled(canvas, this.image.canvas, zoom);
    if (middle) {
      scroll.scrollLeft = middle.x * zoom + canvas.offsetLeft - scroll.clientWidth / 2;
      scroll.scrollTop = middle.y * zoom + canvas.offsetTop - scroll.clientHeight / 2;
    }
    const cell = 8 * zoom;
    const selection = input.selection;
    if (selection) outline(context, selection.x * cell, selection.y * cell, selection.w * cell, selection.h * cell);
  }

  dispose(): void {}

  private cellAt(e: MouseEvent): MapCell | undefined {
    if (!this.input) return undefined;
    const rect = this.canvas.getBoundingClientRect();
    const zoom = zoomOf(this.input.zoom);
    const column = Math.floor((e.clientX - rect.left) / (8 * zoom));
    const row = Math.floor((e.clientY - rect.top) / (8 * zoom));
    return column >= 0 && column < 128 && row >= 0 && row < this.input.rows ? { column, row } : undefined;
  }
}
