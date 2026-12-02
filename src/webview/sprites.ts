import type { SharedRegion } from '../cart/cart';
import type { Rect, WebviewStrings } from '../view/protocol';
import type { Cell, Corners, ViewState, ZoomSetting } from '../view/viewState';
import { FIRST_SHARED_SPRITE, spriteFlags, spritePixel } from '../cart/memory';
import { clampCell, cornersRect, growSelection, moveSelection, rectCorners, spriteBound, spriteSelectable } from '../view/viewState';
import { fitZoom, zoomPercent } from '../view/zoom';
import { element } from './dom';
import { PixelImage, scrollBoxIntoView, themeColour } from './draw';
import { artTools, ArtTools } from './tools';

export interface SpriteTabInput {
  memory: Uint8Array;
  shared: SharedRegion;
  state: ViewState['sprites'];
  flag: number | null;
  dpr: number;
}

// scroll is in pixels of the sheet.
export interface SpriteTabEvents {
  zoom(zoom: ZoomSetting): void;
  grid(grid: boolean): void;
  flag(flag: number | null): void;
  select(selection: Rect): void;
  scroll(scroll: { x: number; y: number }): void;
}

const SHEET = { width: 128, height: 128 };
const MAX_ZOOM = 16;
// As on the map, the scroll is saved once it has been still this long.
const SCROLL_SAVE_MS = 200;
const BOUNDARY_ROW = FIRST_SHARED_SPRITE >> 4;
const GRID = 'rgba(255,255,255,0.1)';
const DIM = 'rgba(0,0,0,0.66)';
const SHADE = 'rgba(0,0,0,0.63)';
// The blue of a light theme is too dark to see on black art, so the boundary over the sheet is PICO-8 blue, with a
// black line under it that shows on light art.
const BOUNDARY = '#29adff';
const BOUNDARY_EDGE = '#000000';
const STEPS: { [key: string]: Cell | undefined } = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const px = (value: number) => `${value}px`;
// The width of the selection ring in device pixels; its dark edge adds 1 more.
const ringWidth = (zoom: number) => (zoom === 1 ? 1 : 2);

function sheetImage(memory: Uint8Array): HTMLCanvasElement {
  const image = new PixelImage(128, 128);
  for (let sprite = 0; sprite < 256; sprite++) {
    const left = (sprite & 15) * 8, top = (sprite >> 4) * 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) image.set(left + x, top + y, spritePixel(memory, sprite, x, y));
  }
  return image.done();
}

// Diagonal lines 1 device pixel wide over the dimmed rows, a dark one and a light one in every 6, so that the hatching
// shows on light art and on black art alike.
function hatchTile(): HTMLCanvasElement {
  const period = 6;
  const image = new ImageData(period, period);
  for (let y = 0; y < period; y++) {
    for (let x = 0; x < period; x++) {
      const phase = (x + y) % period;
      if (phase === 0) image.data.set([0, 0, 0, Math.round(0.55 * 255)], 4 * (y * period + x));
      else if (phase === period / 2) image.data.set([255, 255, 255, Math.round(0.12 * 255)], 4 * (y * period + x));
    }
  }
  const tile = document.createElement('canvas');
  tile.width = tile.height = period;
  tile.getContext('2d')!.putImageData(image, 0, 0);
  return tile;
}

// A frame of the given thickness just inside the box.
function frame(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, thickness: number): void {
  context.fillRect(x, y, w, thickness);
  context.fillRect(x, y + h - thickness, w, thickness);
  context.fillRect(x, y + thickness, thickness, h - 2 * thickness);
  context.fillRect(x + w - thickness, y + thickness, thickness, h - 2 * thickness);
}

export class SpriteTab {
  readonly element = element('div', 'pane sprites');
  private readonly strings: WebviewStrings;
  private readonly content: HTMLElement;
  private readonly events: SpriteTabEvents;
  private readonly toolbar: ArtTools;
  private readonly scroller = element('div', 'scroller');
  private readonly sheetbox = element('div', 'sheetbox');
  private readonly sheet = element('div', 'sheet');
  private readonly canvas = element('canvas');
  private readonly note = element('div', 'bnote');
  private readonly noteText = element('span');
  private readonly hoverCell = element('div', 'hcell');
  private readonly tag = element('div', 'htag');
  private readonly resize = new ResizeObserver(() => this.layout());
  private readonly onKey = (event: KeyboardEvent) => this.key(event);
  private input: SpriteTabInput | undefined;
  // Device pixels per PICO-8 pixel, as shown.
  private zoom = 1;
  // CSS pixels per pixel of the sheet at the last layout, and none before the first.
  private scale: number | undefined;
  private scrollSave: ReturnType<typeof setTimeout> | undefined;
  private image: { memory: Uint8Array; canvas: HTMLCanvasElement } | undefined;
  private hatch: HTMLCanvasElement | undefined;
  private corners: Corners | undefined;
  private dragging = false;
  // The last place of the pointer over the sheet, in the coordinates of the window.
  private pointer: { x: number; y: number } | undefined;

  constructor(strings: WebviewStrings, content: HTMLElement, events: SpriteTabEvents) {
    this.strings = strings;
    this.content = content;
    this.events = events;

    this.toolbar = artTools(strings, {
      flag: flag => events.flag(flag),
      grid: grid => events.grid(grid),
      zoomOut: () => events.zoom(Math.max(1, this.zoom - 1)),
      zoomIn: () => events.zoom(Math.min(MAX_ZOOM, this.zoom + 1)),
      fit: () => events.zoom('fit'),
    });

    const columns = element('div', 'colnums', ...Array.from({ length: 16 }, (_, x) => element('span', '', x.toString(16).toUpperCase())));
    const rows = element('div', 'rownums', ...Array.from({ length: 16 }, (_, y) => element('span', y >= BOUNDARY_ROW ? 'sh' : '', String(y * 16))));
    columns.setAttribute('aria-hidden', 'true');
    rows.setAttribute('aria-hidden', 'true');
    this.sheet.append(this.canvas, columns, rows);
    this.sheetbox.append(this.sheet);
    this.note.append(element('b', '', strings.boundaryTitle), this.noteText);
    this.scroller.append(this.sheetbox, this.note);
    this.hoverCell.hidden = true;
    this.tag.hidden = true;
    this.tag.setAttribute('aria-hidden', 'true');
    this.element.append(this.scroller, this.hoverCell, this.tag);

    this.canvas.addEventListener('pointerdown', event => this.press(event));
    const release = () => {
      this.dragging = false;
      this.showHover();
    };
    this.canvas.addEventListener('pointermove', event => {
      this.pointer = { x: event.clientX, y: event.clientY };
      // A release that the canvas did not see, outside the webview, shows as a move with no button down.
      if (this.dragging && event.buttons === 0) release();
      else if (this.dragging) this.drag(event);
      else this.showHover();
    });
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);
    this.canvas.addEventListener('lostpointercapture', release);
    this.canvas.addEventListener('pointerleave', () => {
      this.pointer = undefined;
      this.showHover();
    });
    this.scroller.addEventListener('scroll', () => {
      this.showHover();
      clearTimeout(this.scrollSave);
      this.scrollSave = setTimeout(() => {
        if (this.scale) events.scroll({ x: this.scroller.scrollLeft / this.scale, y: this.scroller.scrollTop / this.scale });
      }, SCROLL_SAVE_MS);
    });
    content.addEventListener('keydown', this.onKey);
    this.resize.observe(content);
  }

  tools(): HTMLElement[] {
    return this.toolbar.elements;
  }

  render(input: SpriteTabInput): void {
    this.input = input;
    this.noteText.textContent = input.shared === 'map' ? this.strings.boundaryMap : this.strings.boundaryShared;
    this.layout();
  }

  scrollToSelected(): void {
    const selection = this.input?.state.selection;
    if (selection) this.bringIntoView(selection);
  }

  dispose(): void {
    this.resize.disconnect();
    this.content.removeEventListener('keydown', this.onKey);
    clearTimeout(this.scrollSave);
  }

  // The fit is the largest whole zoom at which the sheet and its numbers fit in the content.
  private layout(): void {
    const input = this.input;
    if (!input || this.element.hidden) return;
    const { scroller, sheet } = this;
    const padding = getComputedStyle(this.sheetbox);
    const area = {
      width: scroller.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight),
      height: scroller.clientHeight - parseFloat(padding.paddingTop) - parseFloat(padding.paddingBottom),
    };
    this.zoom = input.state.zoom === 'fit' ? fitZoom(area, SHEET, input.dpr) : input.state.zoom;
    const scale = this.zoom / input.dpr, before = this.scale;
    // The point of the sheet in the middle of the view, where a change of zoom keeps it when nothing is selected.
    const middle = before !== undefined && before !== scale ? {
      x: (scroller.scrollLeft + scroller.clientWidth / 2 - sheet.offsetLeft) / before,
      y: (scroller.scrollTop + scroller.clientHeight / 2 - sheet.offsetTop) / before,
    } : undefined;
    this.scale = scale;
    this.toolbar.show({ flag: input.flag, grid: input.state.grid, zoom: zoomPercent(this.zoom, input.dpr), fitting: input.state.zoom === 'fit' });
    this.draw(input);
    this.canvas.style.width = this.canvas.style.height = px(128 * scale);
    sheet.style.setProperty('--cell', px(8 * scale));
    if (before === undefined && input.state.zoom !== 'fit') {
      // VS Code builds the view again when its tab is shown again, and the view opens where the sheet was scrolled.
      scroller.scrollLeft = input.state.scroll.x * scale;
      scroller.scrollTop = input.state.scroll.y * scale;
    } else if (middle && input.state.selection) {
      this.bringIntoView(input.state.selection);
    } else if (middle) {
      scroller.scrollLeft = sheet.offsetLeft + middle.x * scale - scroller.clientWidth / 2;
      scroller.scrollTop = sheet.offsetTop + middle.y * scale - scroller.clientHeight / 2;
    }
    this.placeNote();
    this.showHover();
  }

  // Scrolls the least that brings a block of sprites into view, with the ring around it.
  private bringIntoView({ x, y, w, h }: Rect): void {
    if (!this.scale || !this.input) return;
    const size = 8 * this.scale, margin = (ringWidth(this.zoom) + 1) / this.input.dpr;
    const { offsetLeft, offsetTop } = this.sheet;
    scrollBoxIntoView(this.scroller, offsetLeft + x * size - margin, offsetTop + y * size - margin, w * size + 2 * margin, h * size + 2 * margin);
  }

  private draw({ memory, shared, state, flag, dpr }: SpriteTabInput): void {
    const canvas = this.canvas, size = 128 * this.zoom, cell = 8 * this.zoom;
    if (canvas.width !== size) {
      canvas.width = size;
      canvas.height = size;
    }
    const context = canvas.getContext('2d')!;
    context.imageSmoothingEnabled = false;
    if (this.image?.memory !== memory) this.image = { memory, canvas: sheetImage(memory) };
    context.drawImage(this.image.canvas, 0, 0, size, size);
    const { rows } = spriteBound(shared);
    if (flag !== null) {
      context.fillStyle = DIM;
      for (let sprite = 0; sprite < rows * 16; sprite++) {
        if (!((spriteFlags(memory, sprite) >> flag) & 1)) context.fillRect((sprite & 15) * cell, (sprite >> 4) * cell, cell, cell);
      }
    }
    if (rows < 16) {
      const top = rows * cell;
      this.hatch ??= hatchTile();
      context.fillStyle = DIM;
      context.fillRect(0, top, size, size - top);
      context.fillStyle = context.createPattern(this.hatch, 'repeat')!;
      context.fillRect(0, top, size, size - top);
    }
    if (state.grid) {
      context.fillStyle = GRID;
      for (let i = 1; i < 16; i++) {
        context.fillRect(i * cell, 0, 1, size);
        context.fillRect(0, i * cell, size, 1);
      }
    }
    const line = Math.max(1, Math.round(dpr)), boundary = BOUNDARY_ROW * cell;
    context.fillStyle = BOUNDARY;
    for (let x = 0; x < size; x += 8 * line) context.fillRect(x, boundary, 4 * line, line);
    context.fillStyle = BOUNDARY_EDGE;
    for (let x = 0; x < size; x += 8 * line) context.fillRect(x, boundary + line, 4 * line, 1);
    if (state.selection) {
      // The ring lies outside the selected sprites, so that they show as they are, but inside the canvas at its edges.
      const { x, y, w, h } = state.selection, ring = ringWidth(this.zoom);
      const left = Math.max(0, x * cell - ring), top = Math.max(0, y * cell - ring);
      const right = Math.min(size, (x + w) * cell + ring), bottom = Math.min(size, (y + h) * cell + ring);
      context.fillStyle = SHADE;
      frame(context, left - 1, top - 1, right - left + 2, bottom - top + 2, 1);
      context.fillStyle = themeColour('--accent', '#0078d4');
      frame(context, left, top, right - left, bottom - top, ring);
    }
  }

  // The container query hides the note in a narrow content; it is also left out where it would make the sheet scroll.
  private placeNote(): void {
    const { note, sheet } = this;
    note.hidden = false;
    note.style.left = px(sheet.offsetLeft + sheet.offsetWidth);
    note.style.top = px(sheet.offsetTop + sheet.offsetHeight / 2);
    note.hidden = note.offsetLeft + note.offsetWidth > this.scroller.clientWidth;
  }

  // The column and row under a point of the window, which may lie outside the sheet.
  private cellAt(x: number, y: number): Cell {
    const rect = this.canvas.getBoundingClientRect();
    return { x: Math.floor((x - rect.left) * 16 / rect.width), y: Math.floor((y - rect.top) * 16 / rect.height) };
  }

  // The sprite under the pointer and its box in the pane, while no drag goes on and the sprite is in view.
  private hovered(): { sprite: number; left: number; top: number; size: number; pane: DOMRect } | undefined {
    if (!this.pointer || !this.input || this.dragging) return undefined;
    const cell = this.cellAt(this.pointer.x, this.pointer.y);
    if (cell.x < 0 || cell.x > 15 || cell.y < 0 || cell.y > 15) return undefined;
    const pane = this.element.getBoundingClientRect(), sheet = this.canvas.getBoundingClientRect(), size = sheet.width / 16;
    const left = sheet.left - pane.left + cell.x * size, top = sheet.top - pane.top + cell.y * size;
    if (left >= pane.width || top >= pane.height || left + size <= 0 || top + size <= 0) return undefined;
    return { sprite: cell.y * 16 + cell.x, left, top, size, pane };
  }

  private showHover(): void {
    const hovered = this.hovered();
    this.hoverCell.hidden = !hovered;
    this.tag.hidden = !hovered;
    if (!hovered || !this.input) return;
    const { sprite, left, top, size, pane } = hovered;
    this.canvas.classList.toggle('locked', !spriteSelectable(sprite, this.input.shared));
    // The outline covers the part of the sprite in view, and the tag stays inside the content.
    const visibleLeft = Math.max(0, left), visibleTop = Math.max(0, top);
    Object.assign(this.hoverCell.style, {
      left: px(visibleLeft),
      top: px(visibleTop),
      width: px(Math.min(pane.width, left + size) - visibleLeft),
      height: px(Math.min(pane.height, top + size) - visibleTop),
    });
    this.tag.textContent = String(sprite);
    this.tag.style.left = px(clamp(left, 0, pane.width - this.tag.getBoundingClientRect().width));
    this.tag.style.top = px(top);
    const cut = pane.top - this.tag.getBoundingClientRect().top;
    if (cut > 0) this.tag.style.top = px(top + cut);
  }

  private press(event: PointerEvent): void {
    const cell = this.cellAt(event.clientX, event.clientY);
    const inside = cell.x >= 0 && cell.x < 16 && cell.y >= 0 && cell.y < 16;
    if (event.button !== 0 || !this.input || !inside || !spriteSelectable(cell.y * 16 + cell.x, this.input.shared)) return;
    this.canvas.setPointerCapture(event.pointerId);
    this.dragging = true;
    this.select({ anchor: cell, end: cell });
  }

  // A block reaches only as far as the sprites that can be selected.
  private drag(event: PointerEvent): void {
    if (!this.input || !this.corners) return;
    const end = clampCell(this.cellAt(event.clientX, event.clientY), spriteBound(this.input.shared));
    if (end.x !== this.corners.end.x || end.y !== this.corners.end.y) this.select({ anchor: this.corners.anchor, end });
  }

  // The arrows move the selection and keep its size; with Shift they move the corner opposite the anchor.
  private key(event: KeyboardEvent): void {
    const step = STEPS[event.key], input = this.input;
    if (!step || !input || this.element.hidden || event.target !== this.content || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const selection = input.state.selection, bound = spriteBound(input.shared);
    const corners = selection ? this.cornersOf(selection) : undefined;
    const next = !corners ? rectCorners({ x: 0, y: 0, w: 1, h: 1 })
      : event.shiftKey ? growSelection(corners, step, bound) : moveSelection(corners, step, bound);
    this.select(next);
    // The view follows the block, or with Shift the corner that moved.
    this.bringIntoView(event.shiftKey ? { ...next.end, w: 1, h: 1 } : cornersRect(next));
  }

  // The corners of the last selection made here, while it is still the selection.
  private cornersOf(selection: Rect): Corners {
    const corners = this.corners, rect = corners && cornersRect(corners);
    if (corners && rect && rect.x === selection.x && rect.y === selection.y && rect.w === selection.w && rect.h === selection.h) return corners;
    return rectCorners(selection);
  }

  private select(corners: Corners): void {
    this.corners = corners;
    this.events.select(cornersRect(corners));
  }
}
