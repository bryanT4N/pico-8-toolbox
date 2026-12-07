import type { PartUses } from '../cart/parts';
import type { Rect, WebviewStrings } from '../view/protocol';
import type { Cell, Corners, ViewState } from '../view/viewState';
import { mapTile } from '../cart/memory';
import { isMapRow, MAP_ROWS, mapRowRuns, mapRowRunsOf, PART_COUNT, partOfMapRow } from '../cart/parts';
import { format } from '../view/describe';
import { ringBands, ringMargin } from '../view/ring';
import {
  ARROW_STEPS, clampCell, cornersRect, growSelection, mapRun, moveSelection, rectCorners, rectHolds, selectionCorners, spriteCell,
} from '../view/viewState';
import { MAP_LEVELS, mapFitLevel, nearestLevel, zoomPercent } from '../view/zoom';
import { clamp, element, MAC, px } from './dom';
import { devicePixels, hatchTile, scrollBoxIntoView, ScrollSaver, scrollToOffset, themeColour } from './draw';
import {
  cellsInView, dimCells, dimRows, drawCells, drawGrid, drawHover, drawRulers, drawSelection, highlightCells, mapImage, RulerStyle,
} from './mapDraw';
import { Minimap } from './minimap';
import { artTools, ArtTools } from './tools';

// uses are those of the parts of the shared memory, which say the rows that are map; the map has its 64 rows under
// every use (m5 design 3.2). palette is the cart's current palette, in which the map and the minimap show.
export interface MapTabInput {
  memory: Uint8Array;
  uses: PartUses;
  palette: readonly number[];
  state: ViewState['map'];
  flag: number | null;
  dpr: number;
}

// scroll is in cells. menu opens the menu of the tab at a point of the window, after a right-click has selected the cell
// under it where the selection did not hold it; part is the part of the shared memory under a right-click on a dimmed
// row.
export interface MapTabEvents {
  zoom(zoom: number): void;
  grid(grid: boolean): void;
  flag(flag: number | null): void;
  select(selection: Rect): void;
  scroll(scroll: { x: number; y: number }): void;
  menu(at: { x: number; y: number }, part?: number): void;
}

// The sprites whose cells the highlight marks: those of its block but sprite 0, whose cells map() leaves empty.
const highlighted = (block: Rect) => (sprite: number) => sprite !== 0 && rectHolds(block, spriteCell(sprite));

// The rows that are not map, as runs of their first and last row.
const dimmedRuns = (uses: PartUses) => mapRowRunsOf(Array.from({ length: PART_COUNT }, (_, part) => part).filter(part => uses[part] !== 'map'));

// A notch of a mouse wheel comes as one Ctrl+wheel event of about 100 px, a trackpad pinch as many of a few px.
const WHEEL_STEP = 50;
// A wheel turn counted in lines scrolls this many CSS px a line, Chromium's line step.
const WHEEL_LINE = 40;
// The minimap takes its narrow form in a content narrower than this, and its compact form, which leaves more of the
// view to the map, in a viewport lower than SHORT.
const NARROW = 560;
const SHORT = 320;

interface Theme { sameSprite: string; sameSpriteLine: string; ruler: RulerStyle }

// A pan keeps the map under the pointer, from where the pointer and the scroll were at its start.
type Pan = { x: number; y: number; left: number; top: number };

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
  // The ring of the selection, over the viewport and ringMargin device pixels past its left and its top, over the blank
  // inner edge of the rulers, so that the ring of a cell at the map's edge is whole and the view's canvas, the world and
  // every conversion from the pointer and the scroll stay as they are (m5 Call 18).
  private readonly ring = element('canvas', 'ring');
  // As wide as the map and the margin of the ring, so that the view scrolls the ring of column 127 into the viewport,
  // while the world keeps the map's width.
  private readonly room = element('div', 'room');
  private readonly tag = element('div', 'htag');
  private readonly minimap = new Minimap((x, y) => this.centreOn(x, y));
  private readonly resize = new ResizeObserver(() => this.layout());
  private readonly onKey = (event: KeyboardEvent) => this.key(event);
  private readonly onSpace = (event: KeyboardEvent) => this.space(event);
  private readonly onBlur = () => this.holdSpace(false);
  private readonly scrollSaver: ScrollSaver;
  private input: MapTabInput | undefined;
  // Device pixels per PICO-8 pixel, one of MAP_LEVELS, as shown.
  private level = MAP_LEVELS[0];
  // CSS pixels per PICO-8 pixel at the last layout, and none before the first.
  private scale: number | undefined;
  private fitLevel = MAP_LEVELS[0];
  private image: { memory: Uint8Array; canvas: HTMLCanvasElement } | undefined;
  private hatch: HTMLCanvasElement | undefined;
  // What the canvases draw with, read at each layout, which a new theme brings.
  private theme: Theme = { sameSprite: '', sameSpriteLine: '', ruler: { colour: '', shared: '', fontSize: 0, fontFamily: '' } };
  private frameRequest = 0;
  private corners: Corners | undefined;
  private drag: 'select' | Pan | undefined;
  // The last place of the pointer over the viewport, in the coordinates of the window.
  private pointer: { x: number; y: number } | undefined;
  private spaceHeld = false;
  // Whether a pan has overlapped the Space press under way, from its first keydown to its keyup.
  private spacePanned = false;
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

    this.world.append(this.cells);
    this.viewport.append(this.canvas, this.world, this.room);
    for (const decoration of [this.columnRuler, this.rowRuler, this.ring, this.tag]) decoration.setAttribute('aria-hidden', 'true');
    this.tag.hidden = true;
    this.element.append(element('div', 'mapview', this.columnRuler, this.rowRuler, this.viewport, this.ring), this.minimap.element, this.tag);

    const viewport = this.viewport;
    viewport.addEventListener('pointerdown', event => this.press(event));
    viewport.addEventListener('contextmenu', event => this.rightClick(event));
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
    viewport.addEventListener('wheel', event => this.wheelOverView(event), { passive: false });
    // The rulers and the minimap lie outside the viewport, where the browser would do nothing with a wheel.
    const outside: HTMLElement[] = [this.columnRuler, this.rowRuler, this.minimap.element];
    for (const part of outside) part.addEventListener('wheel', event => this.wheelOutside(event), { passive: false });
    viewport.addEventListener('scroll', () => this.scrolled());
    this.scrollSaver = new ScrollSaver(viewport, () => (this.scale === undefined ? undefined : 8 * this.scale), scroll => events.scroll(scroll));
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

  // A link to the map shows the cells of the sprites it highlights, those of the rows that are map (m5 Call 14): when
  // none of them is in view, the first in reading order comes to the middle of the view.
  scrollToHighlight(): void {
    const input = this.input;
    if (!input || input.state.highlight === null || this.scale === undefined) return;
    const { memory, uses, state: { highlight } } = input, shows = this.cellShows(), marks = highlighted(highlight);
    let first: Cell | undefined;
    for (const [top, bottom] of mapRowRuns(uses)) {
      for (let row = top; row <= bottom; row++) {
        for (let column = 0; column < 128; column++) {
          if (!marks(mapTile(memory, column, row))) continue;
          if (shows(column, row)) return;
          first ??= { x: column, y: row };
        }
      }
    }
    if (!first) return;
    const size = 8 * this.scale, viewport = this.viewport;
    viewport.scrollLeft = (first.x + 0.5) * size - viewport.clientWidth / 2;
    viewport.scrollTop = (first.y + 0.5) * size - viewport.clientHeight / 2;
    this.clearOfMinimap({ ...first, w: 1, h: 1 }, 0);
  }

  // After a paste of map cells, and for a link to a region: the region comes to the middle of the view where it fits in
  // it, and its top left to the top left of the view where it does not. The zoom stays (m4 design 7.7).
  showRegion({ x, y, w, h }: Rect): void {
    if (this.scale === undefined) return;
    const size = 8 * this.scale, viewport = this.viewport;
    const fits = w * size <= viewport.clientWidth && h * size <= viewport.clientHeight;
    viewport.scrollLeft = fits ? (x + w / 2) * size - viewport.clientWidth / 2 : x * size;
    viewport.scrollTop = fits ? (y + h / 2) * size - viewport.clientHeight / 2 : y * size;
  }

  dispose(): void {
    this.resize.disconnect();
    this.content.removeEventListener('keydown', this.onKey);
    document.removeEventListener('keydown', this.onSpace);
    document.removeEventListener('keyup', this.onSpace);
    window.removeEventListener('blur', this.onBlur);
    this.scrollSaver.dispose();
    cancelAnimationFrame(this.frameRequest);
  }

  // Ends a drag that selects, for a show of other uses, whose runs of rows may differ (m5 Call 12). The selection made so
  // far stays as the show leaves it.
  cancelDrag(): void {
    if (this.drag !== 'select') return;
    this.drag = undefined;
    this.schedule();
  }

  // The world is the map and room under it in which the minimap floats, so that every row can scroll clear of the
  // minimap. Fit leaves the margin of the ring at the right, so that a map that fits does not scroll (m5 Call 18).
  private layout(): void {
    const input = this.input;
    if (!input || this.element.hidden) return;
    const { memory, uses, palette, state, dpr } = input, viewport = this.viewport;
    const anchor = this.anchor;
    this.anchor = undefined;
    // The image is kept for the memory it was built from: every show brings a memory of its own with its palette, so a
    // new palette comes with a new memory (m5 palette Call 20).
    if (this.image?.memory !== memory) this.image = { memory, canvas: mapImage(memory, palette) };
    this.level = state.zoom ?? nearestLevel(MAP_LEVELS, 2 * dpr);
    const scale = this.level / dpr, before = this.scale, size = 8 * scale;
    // A new zoom or pixel ratio keeps the point of the map at the anchor, or else in the middle of the view, in place.
    const keep = before !== undefined && before !== scale ? anchor ?? this.pointAt(before) : undefined;
    this.scale = scale;
    this.readTheme();
    this.minimap.paint(this.image.canvas, dimmedRuns(uses), { narrow: this.content.clientWidth < NARROW, compact: viewport.clientHeight < SHORT }, dpr);
    // The minimap is measured in the form it takes, with its caption in.
    this.showMinimap();
    const minimap = this.minimap.element.getBoundingClientRect(), offset = parseFloat(getComputedStyle(this.minimap.element).bottom);
    const margin = ringMargin(dpr) / dpr;
    this.world.style.width = px(128 * size);
    this.world.style.paddingBottom = px(minimap.height + 2 * offset);
    this.cells.style.height = px(MAP_ROWS * size);
    this.room.style.width = px(128 * size + margin);
    this.sizeCanvases(dpr);
    if (before === undefined) {
      // VS Code builds the view again when its tab is shown again, and the view opens where the map was scrolled.
      scrollToOffset(viewport, state.scroll.x * size, state.scroll.y * size, dpr);
    } else if (keep) {
      scrollToOffset(viewport, keep.x * scale - keep.at.x, keep.y * scale - keep.at.y, dpr);
      this.scrollSaver.saveNow();
    }
    const below = this.world.getBoundingClientRect().height - MAP_ROWS * size;
    this.fitLevel = mapFitLevel({ width: viewport.clientWidth - margin, height: viewport.clientHeight - below }, dpr);
    this.toolbar.show({ flag: input.flag, grid: state.grid, zoom: zoomPercent(this.level, dpr), fitting: this.level === this.fitLevel });
    this.draw();
  }

  private readTheme(): void {
    const ruler = getComputedStyle(this.columnRuler);
    this.theme = {
      sameSprite: themeColour('--same-sprite', '#ea5c0055'),
      sameSpriteLine: themeColour('--same-sprite-line', '#d186167e'),
      ruler: { colour: ruler.color, shared: themeColour('--shared', '#59a4f9'), fontSize: parseFloat(ruler.fontSize), fontFamily: ruler.fontFamily },
    };
  }

  // Each canvas has the whole device pixels of its box, so that a ruler, which shares a side with the viewport, has as
  // many along it as the view canvas. The view canvas shows them at its CSS size, so that a PICO-8 pixel covers whole
  // device pixels on screen, and so does the ring's, with ringMargin more each way, from as far up and left of the
  // viewport.
  private sizeCanvases(dpr: number): void {
    const { canvas, ring } = this, margin = ringMargin(dpr);
    resize(canvas, devicePixels(this.viewport.getBoundingClientRect(), dpr));
    canvas.style.width = px(canvas.width / dpr);
    canvas.style.height = px(canvas.height / dpr);
    resize(ring, { width: canvas.width + margin, height: canvas.height + margin });
    ring.style.width = px(ring.width / dpr);
    ring.style.height = px(ring.height / dpr);
    ring.style.margin = `${px(-margin / dpr)} 0 0 ${px(-margin / dpr)}`;
    for (const ruler of [this.columnRuler, this.rowRuler]) resize(ruler, devicePixels(ruler.getBoundingClientRect(), dpr));
  }

  private schedule(): void {
    if (!this.frameRequest) this.frameRequest = requestAnimationFrame(() => this.draw());
  }

  // A cell of a row that is not map under the pointer shows no outline and no tag. The viewport is locked wherever the
  // pointer is in it and not over a cell of a row that is map, where a left press does nothing: over a row that is not
  // map, whose cursor alone marks the cell, beside a map narrower than the view and in the room under row 63. The mark
  // follows the pointer while no drag goes on, and the cursors of Space held and of a pan win over it (m5 design 2.2,
  // m5 Calls 13, 20).
  private draw(): void {
    cancelAnimationFrame(this.frameRequest);
    this.frameRequest = 0;
    const input = this.input;
    if (!input || this.element.hidden || this.scale === undefined) return;
    const hovered = this.hovered(), outlined = hovered && isMapRow(input.uses, hovered.y) ? hovered : undefined;
    const pointed = this.pointedCell(), selects = pointed !== undefined && this.onMap(pointed) && isMapRow(input.uses, pointed.y);
    if (this.pointer && !this.drag) this.viewport.classList.toggle('locked', pointed !== undefined && !selects);
    this.drawView(input, outlined);
    this.drawRing(input);
    const { scrollLeft, scrollTop } = this.viewport, size = 8 * this.scale;
    drawRulers(this.columnRuler.getContext('2d')!, this.rowRuler.getContext('2d')!, { size, scrollLeft, scrollTop, dpr: input.dpr }, this.theme.ruler);
    this.showHover(input, outlined);
    this.showMinimap();
  }

  // The view canvas shows the world's device pixels from those at the scroll on. The rows that are not map are dimmed
  // and hatched, under the grid, and the flag filter and the highlight leave them as they are (m5 Calls 13, 14).
  private drawView({ memory, uses, state, flag, dpr }: MapTabInput, hovered: Cell | undefined): void {
    const canvas = this.canvas, context = canvas.getContext('2d')!, cell = 8 * this.level;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    const x = Math.round(this.viewport.scrollLeft * dpr), y = Math.round(this.viewport.scrollTop * dpr);
    const span = cellsInView(x, y, canvas.width, canvas.height, cell);
    if (!this.image || !span) return;
    context.setTransform(1, 0, 0, 1, -x, -y);
    drawCells(context, this.image.canvas, span, cell);
    if (flag !== null) dimCells(context, memory, uses, span, cell, flag);
    this.hatch ??= hatchTile();
    dimRows(context, uses, span, cell, this.hatch);
    if (state.grid) drawGrid(context, span, cell);
    if (state.highlight !== null) highlightCells(context, memory, uses, span, cell, highlighted(state.highlight), this.theme.sameSprite, this.theme.sameSpriteLine);
    if (hovered) drawHover(context, hovered, cell, dpr);
  }

  // The ring's canvas is drawn from the scroll that the view is drawn from, its margin up and left of the viewport. It
  // shows the ring inside the viewport, and over the rulers beside it only what lies left of column 0 or above row 0, so
  // that a ruler shows no ring of a cell that the viewport cuts (m5 Call 18).
  private drawRing({ state, dpr }: MapTabInput): void {
    const ring = this.ring, context = ring.getContext('2d')!, margin = ringMargin(dpr);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, ring.width, ring.height);
    if (!state.selection) return;
    const x = Math.round(this.viewport.scrollLeft * dpr), y = Math.round(this.viewport.scrollTop * dpr);
    const shown = new Path2D();
    shown.rect(margin, margin, ring.width - margin, ring.height - margin);
    shown.rect(0, 0, Math.max(0, margin - x), ring.height);
    shown.rect(0, 0, ring.width, Math.max(0, margin - y));
    context.save();
    context.clip(shown);
    context.setTransform(1, 0, 0, 1, margin - x, margin - y);
    drawSelection(context, state.selection, 8 * this.level, dpr);
    context.restore();
  }

  // The tag stands above the hovered cell, or under it at the top of the view, and inside the viewport.
  private showHover({ memory }: MapTabInput, hovered: Cell | undefined): void {
    const tag = this.tag;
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

  private showMinimap(): void {
    const size = 8 * this.scale!, width = 128 * size, height = MAP_ROWS * size;
    const { scrollLeft: x, scrollTop: y, clientWidth: w, clientHeight: h } = this.viewport;
    const last = (offset: number, extent: number, count: number) => Math.min(count - 1, Math.floor((offset + extent - 1) / size));
    const cells = format(this.strings.visibleCells, Math.floor(x / size), last(x, w, 128), Math.min(MAP_ROWS - 1, Math.floor(y / size)), last(y, h, MAP_ROWS));
    this.minimap.show({ left: x / width, top: y / height, right: (x + w) / width, bottom: (y + h) / height }, cells, format(this.strings.mapSize, MAP_ROWS));
  }

  // The cell under the pointer, while the pointer is over the map in the viewport and neither selects nor pans.
  private hovered(): Cell | undefined {
    if (this.drag || this.spaceHeld) return undefined;
    const cell = this.pointedCell();
    return cell !== undefined && this.onMap(cell) ? cell : undefined;
  }

  // The cell under the pointer while the pointer is in the viewport, which may lie outside the map.
  private pointedCell(): Cell | undefined {
    const pointer = this.pointer;
    if (!pointer) return undefined;
    const box = this.viewport.getBoundingClientRect();
    if (pointer.x < box.left || pointer.x >= box.right || pointer.y < box.top || pointer.y >= box.bottom) return undefined;
    return this.cellAt(pointer.x, pointer.y);
  }

  // The cell under a point of the window, which may lie outside the map.
  private cellAt(x: number, y: number): Cell {
    const viewport = this.viewport, box = viewport.getBoundingClientRect(), size = 8 * (this.scale ?? 1);
    return { x: Math.floor((x - box.left + viewport.scrollLeft) / size), y: Math.floor((y - box.top + viewport.scrollTop) / size) };
  }

  private onMap({ x, y }: Cell): boolean {
    return x >= 0 && x < 128 && y >= 0 && y < MAP_ROWS;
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

  // A left press selects, and a press of the middle button, or of the left one with Space held, pans. A left press on a
  // row that is not map does nothing (m5 Call 13). Shift+click selects the region from where the selection started,
  // inside the run of rows there (m5 Call 12). On macOS a press of the main button with Ctrl held is the secondary
  // click, which starts nothing here: the menu event that follows it opens the menu, as a right-click does.
  private press(event: PointerEvent): void {
    if (!this.input || this.drag || (MAC && event.ctrlKey && event.button === 0)) return;
    const viewport = this.viewport;
    if (event.button === 1 || (event.button === 0 && this.spaceHeld)) {
      viewport.setPointerCapture(event.pointerId);
      this.drag = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
      if (this.spaceHeld) this.spacePanned = true;
      viewport.classList.add('panning');
      this.schedule();
      return;
    }
    const cell = this.cellAt(event.clientX, event.clientY), uses = this.input.uses;
    if (event.button !== 0 || !this.onMap(cell) || !isMapRow(uses, cell.y)) return;
    viewport.setPointerCapture(event.pointerId);
    this.drag = 'select';
    const selection = this.input.state.selection;
    if (!event.shiftKey || !selection) {
      this.select({ anchor: cell, end: cell });
      return;
    }
    const { anchor } = selectionCorners(this.corners, selection);
    this.select({ anchor, end: clampCell(cell, mapRun(uses, anchor.y)) });
  }

  // A right-click outside the selection on a row that is map selects the cell under it first; then the menu opens at the
  // pointer. On a dimmed row it selects nothing, and the menu is that of the row's part (m5 Call 13).
  private rightClick(event: MouseEvent): void {
    event.preventDefault();
    if (!this.input || this.drag) return;
    const cell = this.cellAt(event.clientX, event.clientY), selection = this.input.state.selection;
    const dimmed = this.onMap(cell) && !isMapRow(this.input.uses, cell.y);
    if (this.onMap(cell) && !dimmed && !(selection && rectHolds(selection, cell))) this.select({ anchor: cell, end: cell });
    this.events.menu({ x: event.clientX, y: event.clientY }, dimmed ? partOfMapRow(cell.y) : undefined);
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

  // A selection reaches only as far as the run of rows where the drag started (m5 Call 12).
  private extend(): void {
    if (!this.input || !this.corners || !this.pointer) return;
    const end = clampCell(this.cellAt(this.pointer.x, this.pointer.y), mapRun(this.input.uses, this.corners.anchor.y));
    if (end.x !== this.corners.end.x || end.y !== this.corners.end.y) this.select({ anchor: this.corners.anchor, end });
  }

  private scrolled(): void {
    // A drag reaches the cell that the scroll brings under a pointer that stays put.
    if (this.drag === 'select') this.extend();
    this.schedule();
  }

  // Over the map a plain wheel and the trackpad scroll the view natively, and Ctrl+wheel zooms around the pointer.
  private wheelOverView(event: WheelEvent): void {
    if (!event.ctrlKey) return;
    const box = this.viewport.getBoundingClientRect();
    this.zoomByWheel(event, { x: event.clientX - box.left, y: event.clientY - box.top });
  }

  // Over the rulers and the minimap a plain wheel scrolls the view by its turn, and Ctrl+wheel zooms around the middle.
  private wheelOutside(event: WheelEvent): void {
    if (event.ctrlKey) {
      this.zoomByWheel(event);
      return;
    }
    event.preventDefault();
    const viewport = this.viewport;
    const unit = (page: number) => (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? page : 1);
    viewport.scrollBy(event.deltaX * unit(viewport.clientWidth), event.deltaY * unit(viewport.clientHeight));
  }

  // Each WHEEL_STEP of turn steps the zoom one level, keeping the point of the map at `at` in place, or else the middle.
  private zoomByWheel(event: WheelEvent, at?: { x: number; y: number }): void {
    event.preventDefault();
    // A pan holds the scroll at the scale it started at, so a Ctrl+wheel during one does nothing.
    if (this.scale === undefined || typeof this.drag === 'object') return;
    this.wheel = Math.sign(event.deltaY) === Math.sign(this.wheel) ? this.wheel + event.deltaY : event.deltaY;
    if (Math.abs(this.wheel) < WHEEL_STEP) return;
    const level = this.nextLevel(this.wheel < 0 ? 1 : -1);
    this.wheel = 0;
    this.zoomTo(level, at);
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
    viewport.scrollTop = y * MAP_ROWS * size - viewport.clientHeight / 2;
  }

  // The arrows move the selection and keep its size; with Shift they move the corner opposite the anchor. Either stays
  // in the run of rows where the selection started (m5 Call 12). With nothing selected they select the first cell in
  // view whose row is map.
  private key(event: KeyboardEvent): void {
    const step = ARROW_STEPS[event.key], input = this.input;
    if (!step || !input || this.scale === undefined || this.element.hidden || this.drag || event.defaultPrevented) return;
    // Chromium can give the focus to the viewport itself, a scroller with nothing in it to focus.
    if (event.target !== this.content && event.target !== this.viewport) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const selection = input.state.selection;
    const corners = selection ? selectionCorners(this.corners, selection) : undefined, bound = mapRun(input.uses, corners?.anchor.y);
    const next = !corners ? rectCorners({ ...this.firstInView(input.uses, 8 * this.scale), w: 1, h: 1 })
      : event.shiftKey ? growSelection(corners, step, bound) : moveSelection(corners, step, bound);
    this.select(next);
    // The view follows the block, or with Shift the corner that moved.
    this.bringIntoView(event.shiftKey ? { ...next.end, w: 1, h: 1 } : cornersRect(next));
  }

  // The first cell in view whose row is map: the first whole column, in the first whole row in view that is map; where
  // the view shows no such row whole, the cell of the first whole column and row held to the first run of rows (m5 Call
  // 12).
  private firstInView(uses: PartUses, size: number): Cell {
    const { scrollLeft, scrollTop, clientHeight } = this.viewport;
    const x = Math.min(127, Math.ceil(scrollLeft / size)), top = Math.ceil(scrollTop / size);
    const last = Math.min(MAP_ROWS, Math.floor((scrollTop + clientHeight) / size)) - 1;
    for (let y = top; y <= last; y++) if (isMapRow(uses, y)) return { x, y };
    return clampCell({ x, y: top }, mapRun(uses));
  }

  private select(corners: Corners): void {
    this.corners = corners;
    this.events.select(cornersRect(corners));
  }

  // Scrolls the least that brings cells into view with the ring around them, then on until they are clear of the minimap.
  private bringIntoView(cells: Rect): void {
    if (this.scale === undefined || !this.input) return;
    const { dpr } = this.input, size = 8 * this.scale, margin = ringBands(8 * this.level, dpr).reach / dpr;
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

  // Space held turns a left drag into a pan. The browser presses a focused button when Space comes up, and a middle drag
  // pans without taking the focus from it. So from the moment a Space press and a pan overlap, the keydowns of the press
  // and its keyup are cancelled. Before that, a keydown is cancelled only while the map has the focus, where Space would
  // page the view down, since a press without a pan presses the focused button.
  private space(event: KeyboardEvent): void {
    if (event.key !== ' ') return;
    if (event.type === 'keyup') {
      if (this.spacePanned) event.preventDefault();
      this.spacePanned = false;
      this.holdSpace(false);
      return;
    }
    if (!event.repeat) this.spacePanned = false;
    if (this.element.hidden) return;
    this.holdSpace(true);
    if (typeof this.drag === 'object') this.spacePanned = true;
    if (this.spacePanned || event.target === this.content || event.target === this.viewport) event.preventDefault();
  }

  private holdSpace(held: boolean): void {
    if (this.spaceHeld === held) return;
    this.spaceHeld = held;
    this.viewport.classList.toggle('space', held);
    this.schedule();
  }
}

// Setting the size clears a canvas, even to the same size.
function resize(canvas: HTMLCanvasElement, { width, height }: { width: number; height: number }): void {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
}
