import type { SharedRegion } from '../cart/cart';
import type { Rect, WebviewStrings } from '../view/protocol';
import type { ViewState, ZoomSetting } from '../view/viewState';
import { FIRST_SHARED_SPRITE, spriteFlags, spritePixel } from '../cart/memory';
import { format } from '../view/describe';
import { spriteSelectable } from '../view/viewState';
import { fitZoom, zoomPercent } from '../view/zoom';
import { element, icon, IconName } from './dom';
import { PixelImage, scrollBoxIntoView, themeColour } from './draw';

export interface SpriteTabInput {
  memory: Uint8Array;
  shared: SharedRegion;
  state: ViewState['sprites'];
  flag: number | null;
  dpr: number;
}

export interface SpriteTabEvents {
  zoom(zoom: ZoomSetting): void;
  grid(grid: boolean): void;
  flag(flag: number | null): void;
  select(selection: Rect): void;
}

// A column and a row of the sheet.
type Cell = { x: number; y: number };

// anchor is where a drag started; Shift with an arrow moves end.
type Corners = { anchor: Cell; end: Cell };

const SHEET = { width: 128, height: 128 };
const MAX_ZOOM = 16;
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

// While the shared region is the map, the rows from 8 on are map data, which cannot be selected.
const selectableRows = (shared: SharedRegion) => (spriteSelectable(FIRST_SHARED_SPRITE, shared) ? 16 : BOUNDARY_ROW);

function rectOf({ anchor, end }: Corners): Rect {
  return { x: Math.min(anchor.x, end.x), y: Math.min(anchor.y, end.y), w: Math.abs(end.x - anchor.x) + 1, h: Math.abs(end.y - anchor.y) + 1 };
}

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

function iconButton(name: IconName, label: string, click: () => void): HTMLButtonElement {
  const button = element('button', 'ibtn', icon(name));
  button.title = label;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', click);
  return button;
}

export class SpriteTab {
  readonly element = element('div', 'pane sprites');
  private readonly strings: WebviewStrings;
  private readonly content: HTMLElement;
  private readonly events: SpriteTabEvents;
  private readonly toolbar: HTMLElement[];
  private readonly flagButtons: HTMLButtonElement[];
  private readonly gridButton: HTMLButtonElement;
  private readonly fitButton: HTMLButtonElement;
  private readonly level = element('span', 'zlvl');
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

    const flagsLabel = element('span', 'glabel', strings.flags);
    flagsLabel.id = 'sprite-flags';
    this.flagButtons = [0, 1, 2, 3, 4, 5, 6, 7].map(flag => {
      const button = element('button', `flagbtn flag-${flag}`, element('span', '', String(flag)));
      button.title = format(strings.flag, flag);
      button.setAttribute('aria-label', button.title);
      button.addEventListener('click', () => events.flag(this.input?.flag === flag ? null : flag));
      return button;
    });
    const flags = element('div', 'group', flagsLabel, ...this.flagButtons);
    flags.setAttribute('role', 'group');
    flags.setAttribute('aria-labelledby', flagsLabel.id);
    this.gridButton = iconButton('grid', strings.grid, () => events.grid(!this.input?.state.grid));
    const zoomOut = iconButton('zoomOut', strings.zoomOut, () => events.zoom(Math.max(1, this.zoom - 1)));
    const zoomIn = iconButton('zoomIn', strings.zoomIn, () => events.zoom(Math.min(MAX_ZOOM, this.zoom + 1)));
    this.fitButton = element('button', 'tbtn', strings.fit);
    this.fitButton.addEventListener('click', () => events.zoom('fit'));
    this.toolbar = [flags, element('div', 'vsep'), this.gridButton, element('div', 'vsep'), element('div', 'group', zoomOut, this.level, zoomIn, this.fitButton)];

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
    this.canvas.addEventListener('pointermove', event => {
      this.pointer = { x: event.clientX, y: event.clientY };
      this.showHover();
      if (this.dragging) this.drag(event);
    });
    const release = () => { this.dragging = false; };
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);
    this.canvas.addEventListener('pointerleave', () => {
      this.pointer = undefined;
      this.showHover();
    });
    this.scroller.addEventListener('scroll', () => this.showHover());
    content.addEventListener('keydown', this.onKey);
    this.resize.observe(content);
  }

  tools(): HTMLElement[] {
    return this.toolbar;
  }

  render(input: SpriteTabInput): void {
    this.input = input;
    this.flagButtons.forEach((button, flag) => button.setAttribute('aria-pressed', String(input.flag === flag)));
    this.gridButton.setAttribute('aria-pressed', String(input.state.grid));
    this.fitButton.setAttribute('aria-pressed', String(input.state.zoom === 'fit'));
    this.noteText.textContent = input.shared === 'map' ? this.strings.boundaryMap : this.strings.boundaryShared;
    this.layout();
  }

  scrollToSelected(): void {
    const selection = this.input?.state.selection;
    if (!selection) return;
    const { offsetLeft, offsetTop, offsetWidth } = this.sheet;
    const size = offsetWidth / 16;
    scrollBoxIntoView(this.scroller, offsetLeft + selection.x * size, offsetTop + selection.y * size, selection.w * size, selection.h * size);
  }

  dispose(): void {
    this.resize.disconnect();
    this.content.removeEventListener('keydown', this.onKey);
  }

  // The fit is the largest whole zoom at which the sheet and its numbers fit in the content.
  private layout(): void {
    const input = this.input;
    if (!input || this.element.hidden) return;
    const padding = getComputedStyle(this.sheetbox);
    const area = {
      width: this.scroller.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight),
      height: this.scroller.clientHeight - parseFloat(padding.paddingTop) - parseFloat(padding.paddingBottom),
    };
    this.zoom = input.state.zoom === 'fit' ? fitZoom(area, SHEET, input.dpr) : input.state.zoom;
    this.level.textContent = zoomPercent(this.zoom, input.dpr);
    this.draw(input);
    this.canvas.style.width = this.canvas.style.height = px(128 * this.zoom / input.dpr);
    this.sheet.style.setProperty('--cell', px(8 * this.zoom / input.dpr));
    this.placeNote();
    this.showHover();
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
    const rows = selectableRows(shared);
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
      const { x, y, w, h } = state.selection;
      context.fillStyle = SHADE;
      frame(context, x * cell - line, y * cell - line, w * cell + 2 * line, h * cell + 2 * line, line);
      context.fillStyle = themeColour('--accent', '#0078d4');
      frame(context, x * cell, y * cell, w * cell, h * cell, 2 * line);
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

  private showHover(): void {
    const cell = this.pointer && this.input ? this.cellAt(this.pointer.x, this.pointer.y) : undefined;
    const over = cell !== undefined && cell.x >= 0 && cell.x < 16 && cell.y >= 0 && cell.y < 16;
    this.hoverCell.hidden = !over;
    this.tag.hidden = !over;
    if (!over || !this.input) return;
    const sprite = cell.y * 16 + cell.x;
    this.canvas.classList.toggle('locked', !spriteSelectable(sprite, this.input.shared));
    const pane = this.element.getBoundingClientRect(), sheet = this.canvas.getBoundingClientRect();
    const size = sheet.width / 16;
    const left = sheet.left - pane.left + cell.x * size, top = sheet.top - pane.top + cell.y * size;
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
    const cell = this.cellAt(event.clientX, event.clientY);
    const end = { x: clamp(cell.x, 0, 15), y: clamp(cell.y, 0, selectableRows(this.input.shared) - 1) };
    if (end.x !== this.corners.end.x || end.y !== this.corners.end.y) this.select({ anchor: this.corners.anchor, end });
  }

  // The arrows move the selection and keep its size; with Shift they move the corner opposite the anchor.
  private key(event: KeyboardEvent): void {
    const step = STEPS[event.key], input = this.input;
    if (!step || !input || this.element.hidden || event.target !== this.content || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const selection = input.state.selection;
    if (!selection) {
      this.select({ anchor: { x: 0, y: 0 }, end: { x: 0, y: 0 } });
      return;
    }
    const rows = selectableRows(input.shared);
    const { anchor, end } = this.cornersOf(selection);
    if (event.shiftKey) {
      this.select({ anchor, end: { x: clamp(end.x + step.x, 0, 15), y: clamp(end.y + step.y, 0, rows - 1) } });
      return;
    }
    const dx = clamp(selection.x + step.x, 0, 16 - selection.w) - selection.x;
    const dy = clamp(selection.y + step.y, 0, rows - selection.h) - selection.y;
    this.select({ anchor: { x: anchor.x + dx, y: anchor.y + dy }, end: { x: end.x + dx, y: end.y + dy } });
  }

  // A selection made elsewhere, such as by a link, has its anchor at the top left.
  private cornersOf(selection: Rect): Corners {
    const corners = this.corners, rect = corners && rectOf(corners);
    if (corners && rect && rect.x === selection.x && rect.y === selection.y && rect.w === selection.w && rect.h === selection.h) return corners;
    return { anchor: { x: selection.x, y: selection.y }, end: { x: selection.x + selection.w - 1, y: selection.y + selection.h - 1 } };
  }

  private select(corners: Corners): void {
    this.corners = corners;
    this.events.select(rectOf(corners));
  }
}
