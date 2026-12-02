import type { WebviewStrings } from '../view/protocol';
import { mapTile, spritePixel } from '../cart/memory';
import { format } from '../view/describe';
import { outline, paintScaled, PixelImage, zoomSelect } from './draw';

const MAP_ZOOMS: readonly number[] = [0.5, 1, 2, 3, 4];

export interface MapCell { column: number; row: number }

export interface MapTabInput {
  memory: Uint8Array;
  rows: number;
  selected: MapCell | undefined;
  zoom: number;
}

export interface MapTabEvents {
  zoom(zoom: number): void;
  select(cell: MapCell): void;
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

  constructor(strings: WebviewStrings, initial: { zoom: number }, events: MapTabEvents) {
    const controls = document.createElement('div');
    controls.className = 'controls';
    this.hover.className = 'hover';
    controls.append(zoomSelect(MAP_ZOOMS, initial.zoom, strings.zoom, events.zoom), this.hover);

    this.scroll.className = 'scroll';
    this.scroll.append(this.canvas);
    this.element.className = 'tab map';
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
      if (drag && !drag.moved && cell) events.select(cell);
    });
    this.canvas.addEventListener('pointercancel', () => {
      this.drag = undefined;
      this.canvas.classList.remove('dragging');
    });
    this.canvas.addEventListener('pointerleave', () => { this.hover.textContent = ''; });
  }

  render(input: MapTabInput): void {
    const previous = this.input;
    this.input = input;
    if (!this.image || this.image.memory !== input.memory || this.image.rows !== input.rows) {
      this.image = { memory: input.memory, rows: input.rows, canvas: mapImage(input.memory, input.rows) };
    }
    // Zooming keeps the map point at the middle of the view in place, so the part of the map in view stays there.
    const scroll = this.scroll, canvas = this.canvas;
    const middle = previous && previous.zoom !== input.zoom
      ? {
        x: (scroll.scrollLeft + scroll.clientWidth / 2 - canvas.offsetLeft) / previous.zoom,
        y: (scroll.scrollTop + scroll.clientHeight / 2 - canvas.offsetTop) / previous.zoom,
      }
      : undefined;
    const context = paintScaled(canvas, this.image.canvas, input.zoom);
    if (middle) {
      scroll.scrollLeft = middle.x * input.zoom + canvas.offsetLeft - scroll.clientWidth / 2;
      scroll.scrollTop = middle.y * input.zoom + canvas.offsetTop - scroll.clientHeight / 2;
    }
    const cell = 8 * input.zoom;
    if (input.selected) outline(context, input.selected.column * cell, input.selected.row * cell, cell);
  }

  private cellAt(e: MouseEvent): MapCell | undefined {
    if (!this.input) return undefined;
    const rect = this.canvas.getBoundingClientRect();
    const column = Math.floor((e.clientX - rect.left) / (8 * this.input.zoom));
    const row = Math.floor((e.clientY - rect.top) / (8 * this.input.zoom));
    return column >= 0 && column < 128 && row >= 0 && row < this.input.rows ? { column, row } : undefined;
  }
}
