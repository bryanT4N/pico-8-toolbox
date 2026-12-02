import type { Rect, WebviewStrings } from '../view/protocol';
import type { Cell, Corners, ViewState } from '../view/viewState';
import { mapTile, spriteFlags, spritePixel } from '../cart/memory';
import { format } from '../view/describe';
import { ARROW_STEPS, clampCell, cornersRect, growSelection, moveSelection, rectCorners, selectionCorners } from '../view/viewState';
import { MAP_LEVELS, mapFitLevel, nearestLevel, zoomPercent } from '../view/zoom';
import { clamp, element, px } from './dom';
import { DIM, frame, GRID, PixelImage, ringWidth, scrollBoxIntoView, selectionRing, themeColour } from './draw';
import { Minimap } from './minimap';
import { artTools, ArtTools } from './tools';

export interface MapTabInput {
  memory: Uint8Array;
  rows: 32 | 64;
  state: ViewState['map'];
  flag: number | null;
  dpr: number;
}

// scroll is in cells.
export interface MapTabEvents {
  zoom(zoom: number): void;
  grid(grid: boolean): void;
  flag(flag: number | null): void;
  select(selection: Rect): void;
  scroll(scroll: { x: number; y: number }): void;
}

// As on the sprite sheet, the scroll is saved once it has been still this long.
const SCROLL_SAVE_MS = 200;
// A notch of a mouse wheel comes as one Ctrl+wheel event of about 100 px, a trackpad pinch as many of a few px.
const WHEEL_STEP = 50;
// Where a cell is smaller than this many CSS px, the rulers number every 16th column and 8th row, else every 8th and 4th.
const SMALL_CELL = 8;
// In a content narrower than this, the minimap takes 1.5 CSS px a cell instead of 2.
const NARROW = 560;
// In CSS px: a column number starts this far right of its column, above the bottom of its ruler; a row number starts
// this far below the top of its row, left of the right of its ruler.
const NUMBER_SPACE = { column: 3, bottom: 6, row: 3, right: 7 };
const HOVER = '#ffffffc8';

interface Theme { accent: string; sameSprite: string; sameSpriteLine: string; shared: string; numbers: string; fontSize: number; fontFamily: string }

// A pan keeps the map under the pointer, from where the pointer and the scroll were at its start.
type Pan = { x: number; y: number; left: number; top: number };

// map() leaves out sprite 0, so its cells stay black.
function mapImage(memory: Uint8Array, rows: number): HTMLCanvasElement {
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

export class MapTab {
  readonly element = element('div', 'pane map');
  private readonly strings: WebviewStrings;
  private readonly content: HTMLElement;
  private readonly events: MapTabEvents;
  private readonly toolbar: ArtTools;
  private readonly columnRuler = element('canvas', 'ruler top');
  private readonly rowRuler = element('canvas', 'ruler left');
  private readonly viewport = element('div', 'vp');
  private readonly canvas = element('canvas');
  private readonly world = element('div', 'world');
  private readonly cells = element('div', 'cells');
  private readonly strip = element('div', 'strip');
  private readonly stripText = element('span');
  private readonly tag = element('div', 'htag');
  private readonly minimap = new Minimap((x, y) => this.centreOn(x, y));
  private readonly resize = new ResizeObserver(() => this.layout());
  private readonly onKey = (event: KeyboardEvent) => this.key(event);
  private readonly onSpace = (event: KeyboardEvent) => this.space(event);
  private readonly onBlur = () => this.holdSpace(false);
  private input: MapTabInput | undefined;
  // Device pixels per PICO-8 pixel, one of MAP_LEVELS, as shown.
  private level = MAP_LEVELS[0];
  // CSS pixels per PICO-8 pixel at the last layout, and none before the first.
  private scale: number | undefined;
  private fitLevel = MAP_LEVELS[0];
  private image: { memory: Uint8Array; rows: number; canvas: HTMLCanvasElement } | undefined;
  // What the canvases draw with, read at each layout, which a new theme brings.
  private theme: Theme = { accent: '', sameSprite: '', sameSpriteLine: '', shared: '', numbers: '', fontSize: 0, fontFamily: '' };
  private frameRequest = 0;
  private scrollSave: ReturnType<typeof setTimeout> | undefined;
  private corners: Corners | undefined;
  private drag: 'select' | Pan | undefined;
  // The last place of the pointer over the viewport, in the coordinates of the window.
  private pointer: { x: number; y: number } | undefined;
  private spaceHeld = false;
  // The point of the map, in PICO-8 pixels, that the next change of zoom keeps at a point of the viewport.
  private anchor: { x: number; y: number; at: { x: number; y: number } } | undefined;
  // The Ctrl+wheel turn that has not yet made a step of the zoom.
  private wheel = 0;

  constructor(strings: WebviewStrings, content: HTMLElement, events: MapTabEvents) {
    this.strings = strings;
    this.content = content;
    this.events = events;

    this.toolbar = artTools(strings, {
      flag: flag => events.flag(flag),
      grid: grid => events.grid(grid),
      zoomOut: () => this.zoomTo(this.nextLevel(-1)),
      zoomIn: () => this.zoomTo(this.nextLevel(1)),
      fit: () => this.zoomTo(this.fitLevel),
    });

    this.stripText.textContent = strings.rowsBelow;
    this.strip.append(this.stripText);
    this.world.append(this.cells, this.strip);
    this.viewport.append(this.canvas, this.world);
    for (const decoration of [this.columnRuler, this.rowRuler, this.tag]) decoration.setAttribute('aria-hidden', 'true');
    this.tag.hidden = true;
    this.element.append(element('div', 'mapview', this.columnRuler, this.rowRuler, this.viewport), this.minimap.element, this.tag);

    const viewport = this.viewport;
    viewport.addEventListener('pointerdown', event => this.press(event));
    viewport.addEventListener('pointermove', event => this.move(event));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) viewport.addEventListener(type, () => this.release());
    viewport.addEventListener('pointerleave', () => {
      this.pointer = undefined;
      this.schedule();
    });
    // A press of the middle button would start Chromium's autoscroll.
    viewport.addEventListener('mousedown', event => {
      if (event.button === 1) event.preventDefault();
    });
    viewport.addEventListener('wheel', event => this.zoomByWheel(event), { passive: false });
    viewport.addEventListener('scroll', () => this.scrolled());
    content.addEventListener('keydown', this.onKey);
    document.addEventListener('keydown', this.onSpace);
    document.addEventListener('keyup', this.onSpace);
    window.addEventListener('blur', this.onBlur);
    this.resize.observe(content);
  }

  tools(): HTMLElement[] {
    return this.toolbar.elements;
  }

  render(input: MapTabInput): void {
    this.input = input;
    this.layout();
  }

  // A link to the map shows the cells of the sprite it highlights: when none of them is in view, the first in reading
  // order comes to the middle of the view.
  scrollToHighlight(): void {
    const input = this.input;
    if (!input || input.state.highlight === null || this.scale === undefined) return;
    const { memory, rows, state: { highlight } } = input, shows = this.cellShows();
    let first: Cell | undefined;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < 128; column++) {
        if (mapTile(memory, column, row) !== highlight) continue;
        if (shows(column, row)) return;
        first ??= { x: column, y: row };
      }
    }
    if (!first) return;
    const size = 8 * this.scale, viewport = this.viewport;
    viewport.scrollLeft = (first.x + 0.5) * size - viewport.clientWidth / 2;
    viewport.scrollTop = (first.y + 0.5) * size - viewport.clientHeight / 2;
    this.clearOfMinimap({ ...first, w: 1, h: 1 }, 0);
  }

  dispose(): void {
    this.resize.disconnect();
    this.content.removeEventListener('keydown', this.onKey);
    document.removeEventListener('keydown', this.onSpace);
    document.removeEventListener('keyup', this.onSpace);
    window.removeEventListener('blur', this.onBlur);
    clearTimeout(this.scrollSave);
    cancelAnimationFrame(this.frameRequest);
  }

  // The world is the map, the strip under it while the map shows 32 rows, and room under both in which the minimap
  // floats, so that every row can scroll clear of the minimap.
  private layout(): void {
    const input = this.input;
    if (!input || this.element.hidden) return;
    const { memory, rows, state, dpr } = input, viewport = this.viewport;
    const anchor = this.anchor;
    this.anchor = undefined;
    if (this.image?.memory !== memory || this.image.rows !== rows) this.image = { memory, rows, canvas: mapImage(memory, rows) };
    this.level = state.zoom ?? nearestLevel(MAP_LEVELS, 2 * dpr);
    const scale = this.level / dpr, before = this.scale, size = 8 * scale;
    // A new zoom or pixel ratio keeps the point of the map at the anchor, or else in the middle of the view, in place.
    const keep = before !== undefined && before !== scale ? anchor ?? this.pointAt(before) : undefined;
    this.scale = scale;
    this.readTheme();
    this.minimap.paint(this.image.canvas, rows, this.content.clientWidth < NARROW ? 1.5 : 2, dpr);
    // The minimap is measured with its caption in.
    this.showMinimap(input);
    const minimap = this.minimap.element.getBoundingClientRect(), offset = parseFloat(getComputedStyle(this.minimap.element).bottom);
    this.strip.hidden = rows !== 32;
    // The text of the strip stays at the left of the view and ends short of the minimap, unless that leaves it less
    // than half the view.
    const view = viewport.getBoundingClientRect(), margin = parseFloat(getComputedStyle(this.strip).paddingLeft);
    this.stripText.style.maxWidth = px(Math.max(minimap.left - view.left, view.width / 2) - 2 * margin);
    this.world.style.width = px(128 * size);
    this.world.style.paddingBottom = px(minimap.height + 2 * offset);
    this.cells.style.height = px(rows * size);
    this.sizeCanvases(dpr);
    if (before === undefined) {
      // VS Code builds the view again when its tab is shown again, and the view opens where the map was scrolled.
      viewport.scrollLeft = state.scroll.x * size;
      viewport.scrollTop = state.scroll.y * size;
    } else if (keep) {
      viewport.scrollLeft = keep.x * scale - keep.at.x;
      viewport.scrollTop = keep.y * scale - keep.at.y;
    }
    const below = this.world.getBoundingClientRect().height - rows * size;
    this.fitLevel = mapFitLevel({ width: viewport.clientWidth, height: viewport.clientHeight - below }, rows, dpr);
    this.toolbar.show({ flag: input.flag, grid: state.grid, zoom: zoomPercent(this.level, dpr), fitting: this.level === this.fitLevel });
    this.draw();
  }

  private readTheme(): void {
    const ruler = getComputedStyle(this.columnRuler);
    this.theme = {
      accent: themeColour('--accent', '#0078d4'),
      sameSprite: themeColour('--same-sprite', '#ea5c0055'),
      sameSpriteLine: themeColour('--same-sprite-line', '#d186167e'),
      shared: themeColour('--shared', '#59a4f9'),
      numbers: ruler.color,
      fontSize: parseFloat(ruler.fontSize),
      fontFamily: ruler.fontFamily,
    };
  }

  // Each canvas covers its box in whole device pixels. The view canvas, as large as the viewport, shows them at its CSS
  // size, so that a PICO-8 pixel covers whole device pixels on screen.
  private sizeCanvases(dpr: number): void {
    const box = this.viewport.getBoundingClientRect(), canvas = this.canvas;
    resize(canvas, Math.floor(box.width * dpr), Math.floor(box.height * dpr));
    canvas.style.width = px(canvas.width / dpr);
    canvas.style.height = px(canvas.height / dpr);
    for (const ruler of [this.columnRuler, this.rowRuler]) {
      const r = ruler.getBoundingClientRect();
      resize(ruler, Math.round(r.width * dpr), Math.round(r.height * dpr));
    }
  }

  private schedule(): void {
    if (!this.frameRequest) this.frameRequest = requestAnimationFrame(() => this.draw());
  }

  private draw(): void {
    cancelAnimationFrame(this.frameRequest);
    this.frameRequest = 0;
    const input = this.input;
    if (!input || this.element.hidden || this.scale === undefined) return;
    this.drawMap(input);
    this.drawRulers(input);
    this.showHover(input);
    this.showMinimap(input);
  }

  // The canvas shows the world's device pixels from those at the scroll on, of the cells in view only.
  private drawMap({ memory, rows, state, flag, dpr }: MapTabInput): void {
    const canvas = this.canvas, context = canvas.getContext('2d')!, cell = 8 * this.level;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    const x0 = Math.round(this.viewport.scrollLeft * dpr), y0 = Math.round(this.viewport.scrollTop * dpr);
    const left = Math.max(0, Math.floor(x0 / cell)), right = Math.min(128, Math.ceil((x0 + canvas.width) / cell));
    const top = Math.max(0, Math.floor(y0 / cell)), bottom = Math.min(rows, Math.ceil((y0 + canvas.height) / cell));
    if (!this.image || left >= right || top >= bottom) return;
    context.setTransform(1, 0, 0, 1, -x0, -y0);
    context.imageSmoothingEnabled = false;
    context.drawImage(this.image.canvas, left * 8, top * 8, (right - left) * 8, (bottom - top) * 8,
      left * cell, top * cell, (right - left) * cell, (bottom - top) * cell);
    if (flag !== null) {
      const dimmed = new Path2D();
      for (let row = top; row < bottom; row++) {
        for (let column = left; column < right; column++) {
          if (!((spriteFlags(memory, mapTile(memory, column, row)) >> flag) & 1)) dimmed.rect(column * cell, row * cell, cell, cell);
        }
      }
      context.fillStyle = DIM;
      context.fill(dimmed);
    }
    if (state.grid) {
      context.fillStyle = GRID;
      for (let column = Math.max(1, left); column < right; column++) context.fillRect(column * cell, top * cell, 1, (bottom - top) * cell);
      for (let row = Math.max(1, top); row < bottom; row++) context.fillRect(left * cell, row * cell, (right - left) * cell, 1);
    }
    if (state.highlight !== null) {
      // The cells of the sprite are filled, with a line along the edges they share with other cells.
      const sprite = state.highlight, line = ringWidth(this.level), fill = new Path2D(), edges = new Path2D();
      const same = (column: number, row: number) => column >= 0 && column < 128 && row >= 0 && row < rows && mapTile(memory, column, row) === sprite;
      for (let row = top; row < bottom; row++) {
        for (let column = left; column < right; column++) {
          if (!same(column, row)) continue;
          const x = column * cell, y = row * cell;
          fill.rect(x, y, cell, cell);
          if (!same(column, row - 1)) edges.rect(x, y, cell, line);
          if (!same(column, row + 1)) edges.rect(x, y + cell - line, cell, line);
          if (!same(column - 1, row)) edges.rect(x, y, line, cell);
          if (!same(column + 1, row)) edges.rect(x + cell - line, y, line, cell);
        }
      }
      context.fillStyle = this.theme.sameSprite;
      context.fill(fill);
      context.fillStyle = this.theme.sameSpriteLine;
      context.fill(edges);
    }
    if (state.selection) {
      const { x, y, w, h } = state.selection;
      const box = { x: x * cell, y: y * cell, w: w * cell, h: h * cell };
      selectionRing(context, box, { width: 128 * cell, height: rows * cell }, ringWidth(this.level), this.theme.accent);
    }
    const hovered = this.hovered();
    if (hovered) {
      context.fillStyle = HOVER;
      frame(context, hovered.x * cell, hovered.y * cell, cell, cell, Math.max(1, Math.round(dpr)));
    }
  }

  // The numbers of rows 32–63 are in the colour of the shared memory, as those of sprites 128–255 are on the sheet.
  private drawRulers({ rows, dpr }: MapTabInput): void {
    const size = 8 * this.scale!, small = size < SMALL_CELL, { scrollLeft, scrollTop } = this.viewport;
    const columns = this.columnRuler.getContext('2d')!, numbers = this.rowRuler.getContext('2d')!;
    for (const context of [columns, numbers]) {
      context.clearRect(0, 0, context.canvas.width, context.canvas.height);
      context.font = `${this.theme.fontSize * dpr}px ${this.theme.fontFamily}`;
      context.fillStyle = this.theme.numbers;
    }
    columns.textBaseline = 'bottom';
    const baseline = columns.canvas.height - Math.round(NUMBER_SPACE.bottom * dpr);
    for (let column = 0; column < 128; column += small ? 16 : 8) {
      columns.fillText(String(column), Math.round((column * size - scrollLeft + NUMBER_SPACE.column) * dpr), baseline);
    }
    numbers.textBaseline = 'top';
    numbers.textAlign = 'right';
    const right = numbers.canvas.width - Math.round(NUMBER_SPACE.right * dpr);
    for (let row = 0; row < rows; row += small ? 8 : 4) {
      numbers.fillStyle = row < 32 ? this.theme.numbers : this.theme.shared;
      numbers.fillText(String(row), right, Math.round((row * size - scrollTop + NUMBER_SPACE.row) * dpr));
    }
  }

  // The tag stands above the hovered cell, or under it at the top of the view, and inside the viewport.
  private showHover({ memory }: MapTabInput): void {
    const hovered = this.hovered(), tag = this.tag;
    tag.hidden = !hovered;
    if (!hovered) return;
    const size = 8 * this.scale!, viewport = this.viewport, pane = this.element.getBoundingClientRect(), box = viewport.getBoundingClientRect();
    tag.textContent = format(this.strings.hoverCell, hovered.x, hovered.y, mapTile(memory, hovered.x, hovered.y));
    const left = box.left - pane.left + hovered.x * size - viewport.scrollLeft, top = box.top - pane.top + hovered.y * size - viewport.scrollTop;
    tag.style.left = px(clamp(left, box.left - pane.left, box.right - pane.left - tag.getBoundingClientRect().width));
    tag.classList.remove('under');
    tag.style.top = px(top);
    if (tag.getBoundingClientRect().top < box.top) {
      tag.classList.add('under');
      tag.style.top = px(top + size);
    }
  }

  private showMinimap({ rows }: MapTabInput): void {
    const size = 8 * this.scale!, width = 128 * size, height = rows * size;
    const { scrollLeft: x, scrollTop: y, clientWidth: w, clientHeight: h } = this.viewport;
    const last = (offset: number, extent: number, count: number) => Math.min(count - 1, Math.floor((offset + extent - 1) / size));
    const cells = format(this.strings.visibleCells, Math.floor(x / size), last(x, w, 128), Math.min(rows - 1, Math.floor(y / size)), last(y, h, rows));
    this.minimap.show({ left: x / width, top: y / height, right: (x + w) / width, bottom: (y + h) / height }, cells, format(this.strings.mapSize, rows));
  }

  // The cell under the pointer, while the pointer is over the map in the viewport and neither selects nor pans.
  private hovered(): Cell | undefined {
    const pointer = this.pointer;
    if (!pointer || this.drag || this.spaceHeld) return undefined;
    const box = this.viewport.getBoundingClientRect();
    if (pointer.x < box.left || pointer.x >= box.right || pointer.y < box.top || pointer.y >= box.bottom) return undefined;
    const cell = this.cellAt(pointer.x, pointer.y);
    return this.onMap(cell) ? cell : undefined;
  }

  // The cell under a point of the window, which may lie outside the map.
  private cellAt(x: number, y: number): Cell {
    const viewport = this.viewport, box = viewport.getBoundingClientRect(), size = 8 * (this.scale ?? 1);
    return { x: Math.floor((x - box.left + viewport.scrollLeft) / size), y: Math.floor((y - box.top + viewport.scrollTop) / size) };
  }

  private onMap({ x, y }: Cell): boolean {
    return !!this.input && x >= 0 && x < 128 && y >= 0 && y < this.input.rows;
  }

  // Whether the middle of a cell is in the viewport, clear of the minimap.
  private cellShows(): (column: number, row: number) => boolean {
    const viewport = this.viewport, size = 8 * this.scale!, box = viewport.getBoundingClientRect(), minimap = this.minimap.element.getBoundingClientRect();
    return (column, row) => {
      const x = box.left + (column + 0.5) * size - viewport.scrollLeft, y = box.top + (row + 0.5) * size - viewport.scrollTop;
      const covered = x >= minimap.left && x < minimap.right && y >= minimap.top && y < minimap.bottom;
      return x >= box.left && x < box.right && y >= box.top && y < box.bottom && !covered;
    };
  }

  // A left press selects, and a press of the middle button, or of the left one with Space held, pans.
  private press(event: PointerEvent): void {
    if (!this.input || this.drag) return;
    const viewport = this.viewport;
    if (event.button === 1 || (event.button === 0 && this.spaceHeld)) {
      viewport.setPointerCapture(event.pointerId);
      this.drag = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
      viewport.classList.add('panning');
      this.schedule();
      return;
    }
    const cell = this.cellAt(event.clientX, event.clientY);
    if (event.button !== 0 || !this.onMap(cell)) return;
    viewport.setPointerCapture(event.pointerId);
    this.drag = 'select';
    this.select({ anchor: cell, end: cell });
  }

  private move(event: PointerEvent): void {
    this.pointer = { x: event.clientX, y: event.clientY };
    const drag = this.drag;
    // A release that the viewport did not see, outside the webview, shows as a move with no button down.
    if (drag && event.buttons === 0) this.release();
    else if (drag === 'select') this.extend();
    else if (drag) {
      this.viewport.scrollLeft = drag.left - (event.clientX - drag.x);
      this.viewport.scrollTop = drag.top - (event.clientY - drag.y);
    } else this.schedule();
  }

  private release(): void {
    if (!this.drag) return;
    this.drag = undefined;
    this.viewport.classList.remove('panning');
    this.schedule();
  }

  // A selection reaches only as far as the map.
  private extend(): void {
    if (!this.input || !this.corners || !this.pointer) return;
    const end = clampCell(this.cellAt(this.pointer.x, this.pointer.y), { columns: 128, rows: this.input.rows });
    if (end.x !== this.corners.end.x || end.y !== this.corners.end.y) this.select({ anchor: this.corners.anchor, end });
  }

  private scrolled(): void {
    // A drag reaches the cell that the scroll brings under a pointer that stays put.
    if (this.drag === 'select') this.extend();
    this.schedule();
    if (this.scale === undefined) return;
    // The scroll is read now, since a viewport hidden by the time it is saved reads 0.
    const size = 8 * this.scale, scroll = { x: this.viewport.scrollLeft / size, y: this.viewport.scrollTop / size };
    clearTimeout(this.scrollSave);
    this.scrollSave = setTimeout(() => this.events.scroll(scroll), SCROLL_SAVE_MS);
  }

  // Ctrl+wheel zooms; a plain wheel and the trackpad scroll the view natively.
  private zoomByWheel(event: WheelEvent): void {
    if (!event.ctrlKey || this.scale === undefined) return;
    event.preventDefault();
    this.wheel = Math.sign(event.deltaY) === Math.sign(this.wheel) ? this.wheel + event.deltaY : event.deltaY;
    if (Math.abs(this.wheel) < WHEEL_STEP) return;
    const level = this.nextLevel(this.wheel < 0 ? 1 : -1), box = this.viewport.getBoundingClientRect();
    this.wheel = 0;
    this.zoomTo(level, { x: event.clientX - box.left, y: event.clientY - box.top });
  }

  private nextLevel(step: number): number {
    return MAP_LEVELS[clamp(MAP_LEVELS.indexOf(this.level) + step, 0, MAP_LEVELS.length - 1)];
  }

  // A new zoom keeps the point of the map at `at` in the viewport, the pointer of a Ctrl+wheel, or else the middle.
  private zoomTo(level: number, at?: { x: number; y: number }): void {
    if (this.scale === undefined || level === this.level) return;
    this.anchor = this.pointAt(this.scale, at);
    this.events.zoom(level);
  }

  // The point of the map, in PICO-8 pixels, at a point of the viewport, its middle unless given.
  private pointAt(scale: number, at = { x: this.viewport.clientWidth / 2, y: this.viewport.clientHeight / 2 }) {
    return { x: (this.viewport.scrollLeft + at.x) / scale, y: (this.viewport.scrollTop + at.y) / scale, at };
  }

  // x and y are fractions of the map's width and height.
  private centreOn(x: number, y: number): void {
    if (!this.input || this.scale === undefined) return;
    const size = 8 * this.scale, viewport = this.viewport;
    viewport.scrollLeft = x * 128 * size - viewport.clientWidth / 2;
    viewport.scrollTop = y * this.input.rows * size - viewport.clientHeight / 2;
  }

  // The arrows move the selection and keep its size; with Shift they move the corner opposite the anchor. With nothing
  // selected they select the first cell in view.
  private key(event: KeyboardEvent): void {
    const step = ARROW_STEPS[event.key], input = this.input;
    if (!step || !input || this.scale === undefined || this.element.hidden || this.drag || event.defaultPrevented) return;
    // Chromium can give the focus to the viewport itself, a scroller with nothing in it to focus.
    if (event.target !== this.content && event.target !== this.viewport) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const bound = { columns: 128, rows: input.rows }, selection = input.state.selection, size = 8 * this.scale;
    const corners = selection ? selectionCorners(this.corners, selection) : undefined;
    const first = clampCell({ x: Math.ceil(this.viewport.scrollLeft / size), y: Math.ceil(this.viewport.scrollTop / size) }, bound);
    const next = !corners ? rectCorners({ ...first, w: 1, h: 1 })
      : event.shiftKey ? growSelection(corners, step, bound) : moveSelection(corners, step, bound);
    this.select(next);
    // The view follows the block, or with Shift the corner that moved.
    this.bringIntoView(event.shiftKey ? { ...next.end, w: 1, h: 1 } : cornersRect(next));
  }

  private select(corners: Corners): void {
    this.corners = corners;
    this.events.select(cornersRect(corners));
  }

  // Scrolls the least that brings cells into view with the ring around them, then on until they are clear of the minimap.
  private bringIntoView(cells: Rect): void {
    if (this.scale === undefined || !this.input) return;
    const size = 8 * this.scale, margin = (ringWidth(this.level) + 1) / this.input.dpr;
    scrollBoxIntoView(this.viewport, cells.x * size - margin, cells.y * size - margin, cells.w * size + 2 * margin, cells.h * size + 2 * margin);
    this.clearOfMinimap(cells, margin);
  }

  // The minimap floats over the bottom right of the viewport, and the room under the map lets any row scroll above it.
  private clearOfMinimap({ x, y, w, h }: Rect, margin: number): void {
    const size = 8 * this.scale!, viewport = this.viewport, box = viewport.getBoundingClientRect(), minimap = this.minimap.element.getBoundingClientRect();
    const left = box.left + x * size - margin - viewport.scrollLeft, top = box.top + y * size - margin - viewport.scrollTop;
    const right = left + w * size + 2 * margin, bottom = top + h * size + 2 * margin;
    const covered = left < minimap.right && right > minimap.left && top < minimap.bottom && bottom > minimap.top;
    if (covered && bottom - top <= minimap.top - box.top) viewport.scrollTop += bottom - minimap.top;
  }

  // Space held turns a left drag into a pan.
  private space(event: KeyboardEvent): void {
    if (event.key !== ' ') return;
    if (event.type === 'keyup') {
      this.holdSpace(false);
      return;
    }
    if (this.element.hidden) return;
    this.holdSpace(true);
    // Space would page down a focused viewport.
    if (event.target === this.content || event.target === this.viewport) event.preventDefault();
  }

  private holdSpace(held: boolean): void {
    if (this.spaceHeld === held) return;
    this.spaceHeld = held;
    this.viewport.classList.toggle('space', held);
    this.schedule();
  }
}

// Setting the size clears a canvas, even to the same size.
function resize(canvas: HTMLCanvasElement, width: number, height: number): void {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}
