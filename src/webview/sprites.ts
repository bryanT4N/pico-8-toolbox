import type { Mapping } from '../art/fit';
import type { PartUses } from '../cart/parts';
import type { ImageSelection } from '../view/imageSelect';
import type { PaletteData, Rect, SheetPanel, WebviewStrings } from '../view/protocol';
import type { Cell, Corners, ViewState, ZoomSetting } from '../view/viewState';
import { spriteMoveAllowed } from '../art/moves';
import { FIRST_SHARED_SPRITE, spriteFlags, spritePixel } from '../cart/memory';
import { paletteIndex } from '../cart/palette';
import { isSpritePlace, isSpriteRow, partOfSprite } from '../cart/parts';
import { sameSelection } from '../view/imageSelect';
import { ringBands, ringMargin } from '../view/ring';
import {
  ARROW_STEPS, clampCell, cornersRect, growSelection, holdsSprites, imageLanding, moveSelection, rectCorners, rectHolds, selectionCorners, spriteCell,
  spriteRun,
} from '../view/viewState';
import { imageBody, SHEET, sheetLayout, stackLayout, zoomPercent } from '../view/zoom';
import { clamp, element, MAC, px } from './dom';
import { chequerPattern, DIM, GRID, hatchTile, PixelImage, RING_MIDDLE, scrollBoxIntoView, selectionRing, themeColour } from './draw';
import { ImageEvents, ImagePanel, Picture } from './imagePanel';
import { PaletteEvents, PalettePanel } from './palettePanel';
import { PixelScroller } from './pixelScroller';
import { artTools, ArtTools } from './tools';

// uses are those of the parts of the shared memory, and mapCells the count of the cells of the map that name each sprite,
// from the view data's analysis; palette is the cart's palette, whose current one the sheet and the picture show;
// expanded are the panels under the sheet that the host shows expanded, in the order in which they were expanded; state
// holds the selected cell of the current palette beside the selection of sprites, and the panel shows it; picture is
// the image last chosen in the view, once decoded, image its settings (m5 image Call 3) and mapping how its colours take
// entries of the palette (import fixes brief 1, m6 brief 9); version is that of the show the sheet was drawn from,
// which a move and a drop from the image name; writable is false for a .p8.png, whose sprites do not move and which
// takes no drop.
// showTransparency: the switch of the Palette panel, under which the sheet and the picture in the cart's palette leave
// the transparent colours to the chequered ground (m6 Call 9). presets: the four palette presets, which the panel shows
// (m6 Call 15).
export interface SpriteTabInput {
  memory: Uint8Array;
  uses: PartUses;
  mapCells: readonly number[];
  palette: PaletteData;
  expanded: readonly SheetPanel[];
  state: ViewState['sprites'];
  picture: Picture | undefined;
  image: ViewState['image'];
  mapping: Mapping;
  flag: number | null;
  dpr: number;
  version: number;
  writable: boolean;
  showTransparency: boolean;
  presets: readonly (readonly number[] | null)[];
}

// scroll is in pixels of the sheet. menu opens the menu of the tab at a point of the window, after a right-click has
// selected the sprite under it where the selection did not hold it; part is the part of the shared memory under a
// right-click on a dimmed row. move asks to move the block rect so that its top left lands on sprite to, in the cart at
// version. palette and image have the events of the two panels. room says when the sheet starts or stops showing, as
// the room that the panels leave comes to hold it at zoom 1 or no longer does (m5 palette Call 11), and bodies which
// panels' bodies show, the first layout included, whenever they change (m5 image Call 6).
export interface SpriteTabEvents {
  zoom(zoom: ZoomSetting): void;
  grid(grid: boolean): void;
  flag(flag: number | null): void;
  select(selection: Rect): void;
  scroll(scroll: { x: number; y: number }): void;
  menu(at: { x: number; y: number }, part?: number): void;
  move(rect: Rect, to: number, version: number): void;
  palette: PaletteEvents;
  image: ImageEvents;
  room(shows: boolean): void;
  bodies(shown: readonly SheetPanel[]): void;
}

// A press inside the selection becomes a move once the pointer has gone farther than this, in CSS px, as a drag of the
// sound tools' tiles does (m4 design 4.2, 7.5).
const MOVE_START = 4;
// The block that a move holds shows at 40 %, as the tiles that the sound tools drag do, under a veil of the background
// (m4 design 7.5).
const MOVE_VEIL = 0.6;

// The top left where a held block would land, and whether it can land there.
interface Landing { at: Cell; allowed: boolean }

// A move of the selected block under way: the block, the sprite pressed, where the pointer went down and the version of
// the show it started on; once the pointer has gone MOVE_START px, where the block would land.
interface Move { from: Rect; pressed: Cell; start: { x: number; y: number }; version: number; landing?: Landing }

// A drag of the image's selection onto the sheet under way (m5 image Call 14): the selection pressed in, the source pixel
// pressed and the square of the block under it, where the pointer went down, the version of the show it started on and
// the last place of the pointer; once the pointer has gone MOVE_START px, going, and where the block would land, which
// is nowhere off the sheet.
interface ImageDrag {
  selection: ImageSelection;
  pixel: Cell;
  pressed: Cell;
  start: { x: number; y: number };
  version: number;
  pointer: { x: number; y: number };
  going: boolean;
  landing?: Landing;
}

const BOUNDARY_ROW = FIRST_SHARED_SPRITE >> 4;
// The blue of a light theme is too dark to see on black art, so the boundary over the sheet is PICO-8 blue, with a
// black line under it that shows on light art.
const BOUNDARY = '#29adff';
const BOUNDARY_EDGE = '#000000';

// A pixel of value v shows what entry v of the palette shows (m5 palette Call 20). clear: the transparent colours while
// Show Transparency is pressed, under which a pixel of one of them is left undrawn, as spr() leaves it, for the ground to
// show (m6 Call 9).
function sheetImage(memory: Uint8Array, palette: readonly number[], clear?: readonly boolean[]): HTMLCanvasElement {
  const shown = palette.map(paletteIndex), image = new PixelImage(128, 128);
  for (let sprite = 0; sprite < 256; sprite++) {
    const left = (sprite & 15) * 8, top = (sprite >> 4) * 8;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const value = spritePixel(memory, sprite, x, y);
        if (!clear?.[value]) image.set(left + x, top + y, shown[value]);
      }
    }
  }
  return image.done();
}

// The pane is one column: the sheet's area, or the row that takes its place, then the Palette panel and the panel Import
// from Image (m5 palette Call 11, m5 image Call 6).
export class SpriteTab {
  readonly element = element('div', 'pane sprites');
  private readonly content: HTMLElement;
  private readonly events: SpriteTabEvents;
  private readonly toolbar: ArtTools;
  private readonly scroller: PixelScroller;
  // The sheet's area holds the scroller, the hover outline and its tag, which end at its edges (m5 palette Call 11).
  private readonly area = element('div', 'sheetarea');
  private readonly noRoom = element('div', 'noroom');
  private readonly palette: PalettePanel;
  private readonly imagePanel: ImagePanel;
  private readonly sheetbox = element('div', 'sheetbox');
  private readonly sheet = element('div', 'sheet');
  private readonly canvas = element('canvas');
  // The ring, the veil of a held block and the frame of its landing, over the art and ringMargin device pixels past it
  // on every side, in the padding of the sheet's box, so that the ring is whole at the sheet's edges and the art's
  // canvas, the box of the sheet and every conversion from the pointer stay as they are (m5 Call 18).
  private readonly ring = element('canvas', 'ring');
  private readonly note = element('div', 'bnote');
  private readonly hoverCell = element('div', 'hcell');
  private readonly tag = element('div', 'htag');
  private readonly resize = new ResizeObserver(() => this.layout());
  private readonly onKey = (event: KeyboardEvent) => this.key(event);
  private input: SpriteTabInput | undefined;
  // The sheet's image, kept for the memory, the palette and the transparent colours it was built from.
  private image: { memory: Uint8Array; key: string; canvas: HTMLCanvasElement } | undefined;
  private hatch: HTMLCanvasElement | undefined;
  private corners: Corners | undefined;
  private dragging = false;
  private move: Move | undefined;
  private imageDrag: ImageDrag | undefined;
  // Whether the sheet showed at the last layout, which the room event follows, and the panels whose bodies showed, none
  // before the first, which the bodies event follows.
  private shows = true;
  private bodies: readonly SheetPanel[] = [];
  // Escape ends a move, or a drag from the image, from the press on and does nothing else then, so it neither closes the
  // result nor clears a selection, and goes no further, as the view's other keys (move Call 11, m5 image Call 14;
  // main.ts). The hover and the cursor then follow the pointer again, as after a release.
  private readonly onEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || (!this.move && !this.imageDrag)) return;
    event.preventDefault();
    event.stopPropagation();
    this.endMove(false);
    this.endImageDrag(false);
    this.showHover();
  };
  // A right-click while a block of the image is held, wherever it falls, selects nothing and opens no menu, the
  // browser's neither, as one during a drag on the sheet (m5 image Call 14).
  private readonly onMenu = (event: MouseEvent) => {
    if (!this.imageDrag) return;
    event.preventDefault();
    event.stopPropagation();
  };
  // The last place of the pointer over the sheet, in the coordinates of the window.
  private pointer: { x: number; y: number } | undefined;
  // Whether Shift is held, with which a press selects from the anchor and moves nothing (m5 design 2.2). The pointer's
  // events on the canvas and the keys on the document tell it, and a window that loses the focus takes it as let go, as
  // the map takes Space, so that a Shift released elsewhere does not stay held.
  private shiftHeld = false;
  private readonly onShift = (event: KeyboardEvent) => {
    if (event.key === 'Shift') this.holdShift(event.type === 'keydown');
  };
  private readonly onBlur = () => this.holdShift(false);

  constructor(strings: WebviewStrings, content: HTMLElement, events: SpriteTabEvents) {
    this.content = content;
    this.events = events;

    this.toolbar = artTools(strings, {
      flag: flag => events.flag(flag),
      grid: grid => events.grid(grid),
      zoomOut: () => events.zoom(this.scroller.zoomedOut()),
      zoomIn: () => events.zoom(this.scroller.zoomedIn()),
      fit: () => events.zoom('fit'),
    });
    this.scroller = new PixelScroller(this.sheet, scroll => events.scroll(scroll));
    this.palette = new PalettePanel(strings, content, events.palette);
    this.imagePanel = new ImagePanel(strings, events.image, (event, pixel) => this.grab(event, pixel));

    const columns = element('div', 'colnums', ...Array.from({ length: 16 }, (_, x) => element('span', '', x.toString(16).toUpperCase())));
    const rows = element('div', 'rownums', ...Array.from({ length: 16 }, (_, y) => element('span', y >= BOUNDARY_ROW ? 'sh' : '', String(y * 16))));
    columns.setAttribute('aria-hidden', 'true');
    rows.setAttribute('aria-hidden', 'true');
    this.sheet.append(this.canvas, columns, rows);
    // The ring comes first, so that its static place is the sheet's top left, from which its margins take it out.
    this.ring.setAttribute('aria-hidden', 'true');
    this.sheetbox.append(this.ring, this.sheet);
    // The note states the memory, not the use, which the dimming shows (m5 Call 15).
    this.note.append(element('b', '', strings.boundaryTitle), element('span', '', strings.boundaryShared));
    this.scroller.element.append(this.sheetbox, this.note);
    this.hoverCell.hidden = true;
    this.tag.hidden = true;
    this.tag.setAttribute('aria-hidden', 'true');
    this.area.append(this.scroller.element, this.hoverCell, this.tag);
    this.noRoom.textContent = strings.noRoomForSheet;
    this.noRoom.hidden = true;
    this.element.append(this.area, this.noRoom, this.palette.element, this.imagePanel.element);

    this.canvas.addEventListener('pointerdown', event => {
      this.shiftHeld = event.shiftKey;
      this.press(event);
    });
    // A release drops a block that a move holds; a cancel, or the loss of the pointer, drops nothing.
    const release = (drop: boolean) => {
      this.dragging = false;
      this.endMove(drop);
      this.showHover();
    };
    this.canvas.addEventListener('pointermove', event => {
      const pointer = { x: event.clientX, y: event.clientY };
      this.pointer = pointer;
      this.shiftHeld = event.shiftKey;
      // A release that the canvas did not see, outside the webview, shows as a move with no button down.
      if ((this.dragging || this.move) && event.buttons === 0) release(false);
      else if (this.move) this.moveTo(this.move, pointer);
      else if (this.dragging) this.drag(event);
      else this.showHover();
    });
    this.canvas.addEventListener('pointerup', () => release(true));
    this.canvas.addEventListener('pointercancel', () => release(false));
    this.canvas.addEventListener('lostpointercapture', () => release(false));
    this.canvas.addEventListener('contextmenu', event => this.rightClick(event));
    this.canvas.addEventListener('pointerleave', () => {
      this.pointer = undefined;
      this.showHover();
    });
    // A drag from the image comes to the pane from the picture's viewport, which holds the pointer's capture: a release
    // drops the block, and a cancel or the loss of the pointer drops nothing (m5 image Call 14).
    this.element.addEventListener('pointermove', event => this.carry(event));
    this.element.addEventListener('pointerup', () => this.endImageDrag(true));
    for (const type of ['pointercancel', 'lostpointercapture'] as const) this.element.addEventListener(type, () => this.endImageDrag(false));
    // The sheet does not scroll by itself during a move, but a scroll by the wheel or the keys places the block under the
    // pointer again (move Call 11), and so the block held from the image.
    this.scroller.element.addEventListener('scroll', () => {
      if (this.move?.landing && this.pointer) this.place(this.move, this.pointer);
      else if (this.imageDrag?.going) this.land(this.imageDrag);
      else this.showHover();
    });
    content.addEventListener('keydown', this.onKey);
    document.addEventListener('keydown', this.onEscape, true);
    document.addEventListener('contextmenu', this.onMenu, true);
    document.addEventListener('keydown', this.onShift, true);
    document.addEventListener('keyup', this.onShift, true);
    window.addEventListener('blur', this.onBlur);
    this.resize.observe(content);
  }

  tools(): HTMLElement[] {
    return this.toolbar.elements;
  }

  // A drag from the image ends where its block is no longer the image's selection, as after its panel collapsed in
  // another view of the cart: it has nothing left to drop.
  render(input: SpriteTabInput): void {
    this.input = input;
    const drag = this.imageDrag, selection = input.image.selection;
    if (drag && !(selection && sameSelection(selection, drag.selection))) this.endImageDrag(false);
    this.layout();
  }

  scrollToSelected(): void {
    const selection = this.input?.state.selection;
    if (selection) this.bringIntoView(selection);
  }

  // The tab no longer shows, and so closes the popup of a colour of the image, which lies outside the tab (m6 brief 9).
  hide(): void {
    this.imagePanel.hide();
  }

  // A drag, a move or a block of the image held when the tab goes ends first, as SlotGrid.dispose ends its drag: the
  // canvas, taken out of the page, hears no loss of its pointer, and the page would keep the cursors of a move.
  dispose(): void {
    this.cancelDrag();
    this.resize.disconnect();
    this.content.removeEventListener('keydown', this.onKey);
    document.removeEventListener('keydown', this.onEscape, true);
    document.removeEventListener('contextmenu', this.onMenu, true);
    document.removeEventListener('keydown', this.onShift, true);
    document.removeEventListener('keyup', this.onShift, true);
    window.removeEventListener('blur', this.onBlur);
    this.scroller.dispose();
    this.imagePanel.dispose();
  }

  // Ends a move, or a drag from the image, as Escape ends it, dropping nothing, for a show of another version, whose host
  // would ignore the drop (main.ts, m5 image Call 14). A drag that selects posts nothing and names no version, and goes
  // on.
  cancelMove(): void {
    this.endMove(false);
    this.endImageDrag(false);
  }

  // Ends a drag of any kind for a show of other uses, whose runs of rows may differ and under which a block of the image
  // may land elsewhere (m5 Call 12, m5 image Call 14), and where the sheet stops showing (m5 palette Call 11): a move and
  // a drag from the image drop nothing, and a drag that selects keeps what it has selected so far.
  cancelDrag(): void {
    this.dragging = false;
    this.endMove(false);
    this.endImageDrag(false);
  }

  // stackLayout says which bodies of the panels show, by the pane's height alone, and the sheet has the room that the two
  // header rows and those bodies keep, in which sheetLayout gives its zoom and the height of its area, its numbers taking
  // the padding of its box; where that room does not hold it at zoom 1, the row takes its place. The image's body takes
  // what the pane has left, so that with an image the stack ends at the pane's bottom (m5 palette Call 11, m5 image Call
  // 6). A sheet that stops showing first ends a drag, a move or a drag from the image that it holds, as a show of other
  // uses does, so that no block lands on a sheet that is not shown and the page keeps no cursor of a drag: a hidden
  // canvas has no size by which a release could tell where it drops the block, and no pointer over it (m5 image Call
  // 14). A change of zoom keeps the selection in view.
  // The sheet's area takes its height before the panels under it are shown, so that the popup of a colour of the image,
  // which is placed by where its strip lies, finds the strip where it comes to lie (m6 brief 9). The panels measure
  // what they may cut at their width.
  private layout(): void {
    const input = this.input;
    if (!input || this.element.hidden) return;
    const { state, dpr, picture } = input, { selection } = state;
    const pane = this.element.getBoundingClientRect(), box = getComputedStyle(this.sheetbox);
    const padding = {
      width: parseFloat(box.paddingLeft) + parseFloat(box.paddingRight),
      height: parseFloat(box.paddingTop) + parseFloat(box.paddingBottom),
    };
    const { shown, panels } = stackLayout(pane.height, input.expanded, picture !== undefined);
    const sheet = sheetLayout(pane, panels, padding, state.zoom, dpr);
    if (this.shows && !sheet.shows) {
      this.cancelDrag();
      this.pointer = undefined;
    }
    this.area.hidden = !sheet.shows;
    this.area.style.height = px(sheet.height);
    this.noRoom.hidden = sheet.shows;
    this.palette.show({
      palette: input.palette, expanded: shown.includes('palette'), entry: state.entry, showTransparency: input.showTransparency, presets: input.presets,
    });
    this.palette.fit();
    this.imagePanel.show({
      picture, state: input.image, palette: input.palette.current, transparent: input.palette.transparent, mapping: input.mapping,
      showTransparency: input.showTransparency, shows: shown.includes('image'),
      height: imageBody(pane.height, shown, picture !== undefined, sheet), dpr, draggable: input.writable && sheet.shows,
    });
    if (this.shows !== sheet.shows) {
      this.shows = sheet.shows;
      this.events.room(sheet.shows);
    }
    if (this.bodies.join() !== shown.join()) {
      this.bodies = shown;
      this.events.bodies(shown);
    }
    if (!sheet.shows) return;
    // The scroller fits the sheet in the room that sheetLayout fits it in, and restores a saved scroll only past Fit.
    const room = { width: pane.width - padding.width, height: pane.height - panels - padding.height };
    this.scroller.layout({ zoom: state.zoom, room, size: SHEET, dpr, scroll: state.scroll }, scale => {
      this.toolbar.show({ flag: input.flag, grid: state.grid, zoom: zoomPercent(this.scroller.zoom, dpr), fitting: state.zoom === 'fit' });
      this.draw(input);
      this.canvas.style.width = this.canvas.style.height = px(128 * scale);
      const margin = ringMargin(dpr) / dpr;
      this.ring.style.width = this.ring.style.height = px(128 * scale + 2 * margin);
      this.ring.style.margin = `${px(-margin)} 0 0 ${px(-margin)}`;
      this.sheet.style.setProperty('--cell', px(8 * scale));
    }, selection ? () => this.bringIntoView(selection) : undefined);
    this.placeNote();
    this.showHover();
  }

  // Scrolls the least that brings a block of sprites into view, with the ring around it.
  private bringIntoView({ x, y, w, h }: Rect): void {
    const { scale, zoom, element: scroller } = this.scroller;
    if (!scale || !this.input) return;
    const { dpr } = this.input, size = 8 * scale, margin = ringBands(8 * zoom, dpr).reach / dpr;
    const { offsetLeft, offsetTop } = this.sheet;
    scrollBoxIntoView(scroller, offsetLeft + x * size - margin, offsetTop + y * size - margin, w * size + 2 * margin, h * size + 2 * margin);
  }

  // Each row whose part is not sprites is dimmed and hatched, and the flag filter dims only the places for sprites (m5
  // Call 13). With Show Transparency pressed the sheet lies over the chequered ground, laid from its top left (m6 Call 9).
  private draw({ memory, uses, palette, state, flag, dpr, showTransparency }: SpriteTabInput): void {
    const canvas = this.canvas, size = 128 * this.scroller.zoom, cell = 8 * this.scroller.zoom;
    if (canvas.width !== size) {
      canvas.width = size;
      canvas.height = size;
    }
    const context = canvas.getContext('2d')!;
    context.imageSmoothingEnabled = false;
    const clear = showTransparency ? palette.transparent : undefined, key = `${palette.current.join()}:${clear?.join() ?? ''}`;
    if (this.image?.memory !== memory || this.image.key !== key) this.image = { memory, key, canvas: sheetImage(memory, palette.current, clear) };
    if (clear) {
      context.fillStyle = chequerPattern(context, dpr);
      context.fillRect(0, 0, size, size);
    }
    context.drawImage(this.image.canvas, 0, 0, size, size);
    if (flag !== null) {
      context.fillStyle = DIM;
      for (let sprite = 0; sprite < 256; sprite++) {
        if (isSpritePlace(uses, sprite) && !((spriteFlags(memory, sprite) >> flag) & 1)) context.fillRect((sprite & 15) * cell, (sprite >> 4) * cell, cell, cell);
      }
    }
    for (let row = BOUNDARY_ROW; row < 16; row++) {
      if (isSpriteRow(uses, row)) continue;
      this.hatch ??= hatchTile();
      context.fillStyle = DIM;
      context.fillRect(0, row * cell, size, cell);
      context.fillStyle = context.createPattern(this.hatch, 'repeat')!;
      context.fillRect(0, row * cell, size, cell);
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
    this.drawRing(state.selection, cell, dpr);
  }

  // The ring's canvas is drawn from the art's top left, ringMargin device pixels in. The block that a move holds fades
  // with its ring, and a frame shows where it would land, the ring of a selection with its middle band in the accent
  // colour where it can land and in the error colour where it cannot (m4 design 7.5, m5 Call 18). A block held from the
  // image has the frame alone, with no veil: it is copied, and stays where it is in the picture (m5 image Call 14).
  private drawRing(selection: Rect | undefined, cell: number, dpr: number): void {
    const ring = this.ring, margin = ringMargin(dpr), size = 16 * cell + 2 * margin;
    if (ring.width !== size || ring.height !== size) {
      ring.width = size;
      ring.height = size;
    }
    const context = ring.getContext('2d')!, bands = ringBands(cell, dpr);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, size, size);
    context.setTransform(1, 0, 0, 1, margin, margin);
    const box = ({ x, y, w, h }: Rect) => ({ x: x * cell, y: y * cell, w: w * cell, h: h * cell });
    const frame = ({ at, allowed }: Landing, { w, h }: { w: number; h: number }) =>
      selectionRing(context, box({ ...at, w, h }), bands, allowed ? themeColour('--accent', '#0078d4') : themeColour('--error', '#f85149'));
    if (selection) selectionRing(context, box(selection), bands, RING_MIDDLE);
    const move = this.move, held = this.imageDrag;
    if (move?.landing) {
      const { reach } = bands, from = box(move.from);
      context.globalAlpha = MOVE_VEIL;
      context.fillStyle = themeColour('--bg', '#1f1f1f');
      context.fillRect(from.x - reach, from.y - reach, from.w + 2 * reach, from.h + 2 * reach);
      context.globalAlpha = 1;
      frame(move.landing, move.from);
    } else if (held?.landing) frame(held.landing, held.selection);
  }

  // The container query hides the note in a narrow content; it is also left out where it would make the sheet scroll.
  private placeNote(): void {
    const { note, sheet } = this;
    note.hidden = false;
    note.style.left = px(sheet.offsetLeft + sheet.offsetWidth);
    note.style.top = px(sheet.offsetTop + sheet.offsetHeight / 2);
    note.hidden = note.offsetLeft + note.offsetWidth > this.scroller.element.clientWidth;
  }

  // The column and row under a point of the window, which may lie outside the sheet.
  private cellAt(x: number, y: number): Cell {
    const rect = this.canvas.getBoundingClientRect();
    return { x: Math.floor((x - rect.left) * 16 / rect.width), y: Math.floor((y - rect.top) * 16 / rect.height) };
  }

  // The sprite under the pointer and its box in the sheet's area, while no drag goes on, nor a move that has left its
  // press, nor a drag from the image, and the sprite is in view.
  private hovered(): { sprite: number; left: number; top: number; size: number; area: DOMRect } | undefined {
    if (!this.pointer || !this.input || this.dragging || this.move?.landing || this.imageDrag) return undefined;
    const cell = this.cellAt(this.pointer.x, this.pointer.y);
    if (cell.x < 0 || cell.x > 15 || cell.y < 0 || cell.y > 15) return undefined;
    const area = this.area.getBoundingClientRect(), sheet = this.canvas.getBoundingClientRect(), size = sheet.width / 16;
    const left = sheet.left - area.left + cell.x * size, top = sheet.top - area.top + cell.y * size;
    if (left >= area.width || top >= area.height || left + size <= 0 || top + size <= 0) return undefined;
    return { sprite: cell.y * 16 + cell.x, left, top, size, area };
  }

  // Whether a press on the sprite, without Shift, takes hold of the selection to move it: in a cart that can be written,
  // inside a selection that holds something.
  private grabs(cell: Cell): boolean {
    const input = this.input, selection = input?.state.selection;
    return !!input && !!selection && input.writable && rectHolds(selection, cell) && holdsSprites(selection, input.memory, input.mapCells);
  }

  // A dimmed sprite under the pointer shows no outline and no tag; the cursor alone marks it (m5 Call 13). The canvas is
  // locked over a dimmed sprite, and grab where a press moves the selection. The marks follow the pointer and Shift while
  // nothing is held, and stay as they were at the press through a drag or a move (m5 Call 20).
  private showHover(): void {
    const hovered = this.hovered(), input = this.input;
    const shown = hovered && input && isSpritePlace(input.uses, hovered.sprite) ? hovered : undefined;
    if (hovered && input && !this.move) {
      this.canvas.classList.toggle('locked', !shown);
      this.canvas.classList.toggle('grab', !!shown && !this.shiftHeld && this.grabs(spriteCell(hovered.sprite)));
    }
    this.hoverCell.hidden = !shown;
    this.tag.hidden = !shown;
    if (!shown) return;
    const { sprite, left, top, size, area } = shown;
    // The outline covers the part of the sprite in view, and the tag stays inside the area (m5 palette Call 11).
    const visibleLeft = Math.max(0, left), visibleTop = Math.max(0, top);
    Object.assign(this.hoverCell.style, {
      left: px(visibleLeft),
      top: px(visibleTop),
      width: px(Math.min(area.width, left + size) - visibleLeft),
      height: px(Math.min(area.height, top + size) - visibleTop),
    });
    this.tag.textContent = String(sprite);
    this.tag.style.left = px(clamp(left, 0, area.width - this.tag.getBoundingClientRect().width));
    this.tag.style.top = px(top);
    const cut = area.top - this.tag.getBoundingClientRect().top;
    if (cut > 0) this.tag.style.top = px(top + cut);
  }

  // A hidden tab has no pointer over it to follow.
  private holdShift(held: boolean): void {
    if (this.shiftHeld === held) return;
    this.shiftHeld = held;
    if (!this.element.hidden) this.showHover();
  }

  // A press selects the sprite under it, and a drag from there selects a block. Shift+click selects the block from where
  // the selection started, inside the run of rows there (m5 Call 12). A press on a dimmed sprite does nothing (m5 Call
  // 13). A press that takes hold of the selection (grabs) selects nothing yet: once the pointer has gone MOVE_START px it
  // moves the block, and a release before that selects the sprite pressed (m4 design 4.2). On macOS a press of the main
  // button with Ctrl held is the secondary click, which starts nothing here: the menu event that follows it opens the
  // menu, as a right-click does.
  private press(event: PointerEvent): void {
    if (MAC && event.ctrlKey && event.button === 0) return;
    const cell = this.cellAt(event.clientX, event.clientY);
    const inside = cell.x >= 0 && cell.x < 16 && cell.y >= 0 && cell.y < 16;
    if (event.button !== 0 || !this.input || !inside || !isSpritePlace(this.input.uses, cell.y * 16 + cell.x)) return;
    this.canvas.setPointerCapture(event.pointerId);
    const selection = this.input.state.selection;
    if (!event.shiftKey && selection && this.grabs(cell)) {
      this.move = { from: selection, pressed: cell, start: { x: event.clientX, y: event.clientY }, version: this.input.version };
      return;
    }
    this.dragging = true;
    if (!event.shiftKey || !selection) {
      this.select({ anchor: cell, end: cell });
      return;
    }
    const { anchor } = selectionCorners(this.corners, selection);
    this.select({ anchor, end: clampCell(cell, spriteRun(this.input.uses, anchor.y)) });
  }

  // The block follows the pointer once it has gone MOVE_START px from the press.
  private moveTo(move: Move, pointer: { x: number; y: number }): void {
    if (move.landing || Math.hypot(pointer.x - move.start.x, pointer.y - move.start.y) > MOVE_START) this.place(move, pointer);
  }

  // The block keeps the sprite pressed under the pointer and stays inside the sheet, in the run of rows that holds it
  // (move Call 3, m5 Call 12); whether it can land there is spriteMoveAllowed (move Call 11).
  private place(move: Move, pointer: { x: number; y: number }): void {
    if (!this.input) return;
    const { from, pressed } = move, { top, bottom } = spriteRun(this.input.uses, from.y), cell = this.cellAt(pointer.x, pointer.y);
    const at = { x: clamp(cell.x - (pressed.x - from.x), 0, 16 - from.w), y: clamp(cell.y - (pressed.y - from.y), top, bottom - from.h) };
    move.landing = { at, allowed: spriteMoveAllowed(from, at.y * 16 + at.x) };
    document.body.dataset.drag = move.landing.allowed ? 'move' : 'no';
    this.draw(this.input);
    this.showHover();
  }

  // Ends the move, if any. A drop before the pointer has gone MOVE_START px is a click, which selects the sprite pressed;
  // a drop where the block can land asks to move it there, unless that is its own place (move Call 11). Every other end
  // drops nothing, and the sheet shows the block as it was.
  private endMove(drop: boolean): void {
    const move = this.move;
    if (!move) return;
    this.move = undefined;
    delete document.body.dataset.drag;
    const landing = move.landing;
    if (drop && !landing) this.select({ anchor: move.pressed, end: move.pressed });
    else if (drop && landing?.allowed && (landing.at.x !== move.from.x || landing.at.y !== move.from.y)) {
      this.events.move(move.from, landing.at.y * 16 + landing.at.x, move.version);
    }
    if (this.input) this.draw(this.input);
  }

  // A press of the main button inside the selection of the image where it can be dragged, which the panel hands over:
  // the tab holds it from here on, as it holds a move, with the pointer's capture on the viewport pressed, and keeps the
  // square of the block under the press and the version of the show for the drop (m5 image Call 14).
  private grab(event: PointerEvent, pixel: Cell): void {
    const input = this.input, selection = input?.image.selection;
    if (!input || !selection) return;
    if (event.currentTarget instanceof Element) event.currentTarget.setPointerCapture(event.pointerId);
    const start = { x: event.clientX, y: event.clientY };
    const pressed = { x: Math.floor((pixel.x - selection.x) / 8), y: Math.floor((pixel.y - selection.y) / 8) };
    this.imageDrag = { selection, pixel, pressed, start, version: input.version, pointer: start, going: false };
  }

  // The block goes nowhere until the pointer has gone MOVE_START px from the press, and then follows it. A move with no
  // button down is a release that the page did not see, outside the webview, which drops nothing.
  private carry(event: PointerEvent): void {
    const drag = this.imageDrag;
    if (!drag) return;
    if (event.buttons === 0) {
      this.endImageDrag(false);
      return;
    }
    drag.pointer = { x: event.clientX, y: event.clientY };
    if (drag.going || Math.hypot(drag.pointer.x - drag.start.x, drag.pointer.y - drag.start.y) > MOVE_START) this.land(drag);
  }

  // Over the sheet in view the block lands with its square pressed under the pointer, kept inside the sheet, and off it
  // nowhere (imageLanding). The cursor is the closed hand wherever the pointer is, and no entry over a place of the sheet
  // where the block cannot land (m5 design 2.2, m5 image Call 14).
  private land(drag: ImageDrag): void {
    const input = this.input;
    if (!input) return;
    drag.going = true;
    const { pointer } = drag, area = this.area.getBoundingClientRect();
    const over = pointer.x >= area.left && pointer.x < area.right && pointer.y >= area.top && pointer.y < area.bottom;
    drag.landing = over ? imageLanding(this.cellAt(pointer.x, pointer.y), drag.pressed, drag.selection, input.memory, input.uses, input.mapCells) : undefined;
    document.body.dataset.drag = drag.landing?.allowed === false ? 'no' : 'move';
    this.drawRing(input.state.selection, 8 * this.scroller.zoom, input.dpr);
    this.showHover();
  }

  // Ends a drag from the image, if any. A release before the pointer has gone MOVE_START px is a click, which selects
  // what a press at that pixel selects (m5 image Call 9); a release where the block can land asks to paste it there,
  // from the sprite of the landing's top left, in the cart at the version it started on. Every other end drops nothing,
  // and leaves no frame and no mark of a drag (m5 image Call 14).
  private endImageDrag(drop: boolean): void {
    const drag = this.imageDrag;
    if (!drag) return;
    this.imageDrag = undefined;
    delete document.body.dataset.drag;
    if (drag.landing && this.input) this.drawRing(this.input.state.selection, 8 * this.scroller.zoom, this.input.dpr);
    if (drop && !drag.going) this.imagePanel.selectAt(drag.pixel);
    else if (drop && drag.landing?.allowed) this.events.image.drop(drag.landing.at.y * 16 + drag.landing.at.x, drag.version);
  }

  // A right-click outside the selection selects the sprite under it first; then the menu opens at the pointer. On a
  // dimmed row it selects nothing, and the menu is that of the row's part (m5 Call 13).
  private rightClick(event: MouseEvent): void {
    event.preventDefault();
    if (!this.input || this.dragging || this.move) return;
    const cell = this.cellAt(event.clientX, event.clientY), selection = this.input.state.selection;
    const inside = cell.x >= 0 && cell.x < 16 && cell.y >= 0 && cell.y < 16, sprite = cell.y * 16 + cell.x;
    const dimmed = inside && !isSpritePlace(this.input.uses, sprite);
    if (inside && !dimmed && !(selection && rectHolds(selection, cell))) this.select({ anchor: cell, end: cell });
    this.events.menu({ x: event.clientX, y: event.clientY }, dimmed ? partOfSprite(sprite) : undefined);
  }

  // A block reaches only as far as the run of rows where the drag started (m5 Call 12).
  private drag(event: PointerEvent): void {
    if (!this.input || !this.corners) return;
    const end = clampCell(this.cellAt(event.clientX, event.clientY), spriteRun(this.input.uses, this.corners.anchor.y));
    if (end.x !== this.corners.end.x || end.y !== this.corners.end.y) this.select({ anchor: this.corners.anchor, end });
  }

  // The arrows move the selection and keep its size; with Shift they move the corner opposite the anchor. Either stays
  // in the run of rows where the selection started (m5 Call 12).
  private key(event: KeyboardEvent): void {
    const step = ARROW_STEPS[event.key], input = this.input;
    if (!step || !input || this.element.hidden || event.target !== this.content || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const selection = input.state.selection;
    const corners = selection ? selectionCorners(this.corners, selection) : undefined, bound = spriteRun(input.uses, corners?.anchor.y);
    const next = !corners ? rectCorners({ x: 0, y: 0, w: 1, h: 1 })
      : event.shiftKey ? growSelection(corners, step, bound) : moveSelection(corners, step, bound);
    this.select(next);
    // The view follows the block, or with Shift the corner that moved.
    this.bringIntoView(event.shiftKey ? { ...next.end, w: 1, h: 1 } : cornersRect(next));
  }

  private select(corners: Corners): void {
    this.corners = corners;
    this.events.select(cornersRect(corners));
  }
}
