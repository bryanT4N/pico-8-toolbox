import type { Cell } from '../view/viewState';
import { SLOT_COUNT, slotBody, slotLayout, stepSlot } from '../view/slotLayout';
import { element, px } from './dom';

// The number of digits in the run that gives the width of one.
const DIGITS = 32;

// A press that moves farther than this, in CSS px, drags; a shorter one is a click (design 7.5).
const DRAG_START = 4;

// The tiles that a press drags: slots, in order, which land on consecutive slots. allowed tells from the cart alone
// whether they can land with the first at a slot, a landing past either end of the grid included; drop asks to land
// them there, allowed or not, since the host also checks the code and says why a move is refused (design 7.5).
export interface SlotDrag {
  slots: number[];
  allowed(first: number): boolean;
  drop(first: number): void;
}

// What a grid's tiles answer: a click, with the event for its modifier keys, a right-click at its point in CSS px of
// the window, and a press that starts a drag, with what it drags, or undefined where it drags nothing.
export interface SlotEvents {
  select(slot: number, event: MouseEvent): void;
  context(slot: number, at: { x: number; y: number }): void;
  drag(slot: number): SlotDrag | undefined;
}

// The 64 slots of the SFX or the Music tab: a listbox of tiles, laid out by slotLayout in the room of the pane and in the
// font of a pattern's tile, and placed by the stylesheet at the top of the pane, in the middle across. The grid's
// data-body names the body that slotBody gives its tiles, which the stylesheet shows. The content takes the keys, so the
// tiles stay out of the Tab order, and a click on one, or the release of a press on one, gives the focus back to the
// content, which the press gave to the tile.
// While tiles are dragged they fade, the tiles they would land on show a frame, the ring of a selection with its middle
// band in the accent colour where they can land and in the error colour where they cannot, and the pointer shows which.
// Escape cancels the drag, and so do a lost pointer, a window that loses the focus and a show of another version of the
// cart (cancel). The marks are data attributes, which the tabs leave alone when they fill a tile anew.
export class SlotGrid {
  readonly element = element('div', 'sgrid');
  readonly tiles: HTMLButtonElement[] = [];
  private applied = 8;
  // A hidden run of digits in the font of a pattern's tile, which gives slotLayout the width of a digit and, as its size
  // changes with the editor font, lays the grid out again.
  private readonly digits = element('span', 'digits', '0'.repeat(DIGITS));
  private readonly resize = new ResizeObserver(() => this.layout());
  // The press on a tile, which becomes a drag once it moves far enough unless the tile drags nothing, and the drag with
  // the place among its slots of the one pressed and where the first would land.
  private press: { slot: number; x: number; y: number; pointer: number; drags: boolean } | undefined;
  private dragging: { drag: SlotDrag; grab: number; to?: number } | undefined;
  // Escape is a key that the view acts on during a drag, so it goes no further, as the view's other keys (main.ts).
  private readonly onEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !this.dragging) return;
    event.preventDefault();
    event.stopPropagation();
    this.cancel();
  };
  private readonly onBlur = () => this.cancel();

  constructor(label: string, private readonly pane: HTMLElement, private readonly content: HTMLElement, events: SlotEvents) {
    this.element.setAttribute('role', 'listbox');
    this.element.setAttribute('aria-label', label);
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      const tile = element('button', 'tile');
      tile.tabIndex = -1;
      tile.setAttribute('role', 'option');
      tile.addEventListener('click', event => {
        events.select(slot, event);
        content.focus({ preventScroll: true });
      });
      tile.addEventListener('contextmenu', event => {
        event.preventDefault();
        events.context(slot, { x: event.clientX, y: event.clientY });
      });
      this.tiles.push(tile);
    }
    this.element.append(...this.tiles);
    this.digits.setAttribute('aria-hidden', 'true');
    pane.append(this.digits);
    this.resize.observe(pane);
    this.resize.observe(this.digits);
    this.watchDrags(events);
    addEventListener('blur', this.onBlur);
  }

  // A drag captures the pointer, so that the grid hears it outside the tiles, and the click that the browser sends after
  // a drag goes to the grid rather than to a tile. No click on a tile, which gives the focus back to the content, follows
  // a drag or a press released on another tile, so the release gives it back. A press ends any drag that its release
  // did not end, and a move without the button, after a release that the grid did not hear, ends the press rather than
  // leaving it to the next click.
  private watchDrags(events: SlotEvents): void {
    const grid = this.element;
    grid.addEventListener('pointerdown', event => {
      this.endDrag();
      const slot = this.tiles.indexOf((event.target as Element).closest('.tile') as HTMLButtonElement);
      this.press = event.button === 0 && slot >= 0 ? { slot, x: event.clientX, y: event.clientY, pointer: event.pointerId, drags: true } : undefined;
    });
    grid.addEventListener('pointermove', event => {
      const press = this.press;
      if (!press || event.pointerId !== press.pointer) return;
      if ((event.buttons & 1) === 0) {
        this.endDrag();
        return;
      }
      if (!this.dragging) {
        if (!press.drags || Math.hypot(event.clientX - press.x, event.clientY - press.y) <= DRAG_START) return;
        const drag = events.drag(press.slot);
        if (!drag) {
          press.drags = false;
          return;
        }
        this.dragging = { drag, grab: Math.max(0, drag.slots.indexOf(press.slot)) };
        grid.setPointerCapture(event.pointerId);
        document.addEventListener('keydown', this.onEscape, true);
        for (const slot of drag.slots) this.tiles[slot].dataset.dragged = '';
        document.body.dataset.drag = 'move';
      }
      this.over(event.clientX, event.clientY);
    });
    // A landing before slot 0, which the grid cannot name, asks for nothing, as a release outside the tiles does.
    grid.addEventListener('pointerup', () => {
      const pressed = this.press !== undefined, dragging = this.dragging;
      this.endDrag();
      if (pressed) this.giveFocusBack();
      const to = dragging?.to;
      if (dragging && to !== undefined && to >= 0 && !this.inPlace(dragging.drag.slots, to)) dragging.drag.drop(to);
    });
    grid.addEventListener('pointercancel', () => this.cancel());
    // The browser lets the capture go after every release, by when the release has dropped, so this cancels only a drag
    // whose pointer went otherwise.
    grid.addEventListener('lostpointercapture', () => this.cancel());
  }

  // Ends the press, and the drag that it became where it is, after which the focus goes back to the content, as on a
  // release.
  cancel(): void {
    const dragged = this.dragging !== undefined;
    this.endDrag();
    if (dragged) this.giveFocusBack();
  }

  // Only from a tile, so that a menu that the press opened, as Ctrl+click does on macOS, keeps the focus.
  private giveFocusBack(): void {
    if (this.element.contains(document.activeElement)) this.content.focus({ preventScroll: true });
  }

  // Slots that are a run already starting at to stay where they are.
  private inPlace(slots: readonly number[], to: number): boolean {
    return slots.every((slot, i) => slot === to + i);
  }

  // The tile under the pointer takes the slot that was pressed; the slots land around it, and the frames show on those
  // that the grid has. Over a gap between the tiles the landing stays where it was, and outside the grid there is none.
  private over(x: number, y: number): void {
    const dragging = this.dragging!, { slots } = dragging.drag;
    const slot = this.tiles.indexOf(document.elementFromPoint(x, y)?.closest('.tile') as HTMLButtonElement);
    const box = this.element.getBoundingClientRect();
    if (slot < 0 && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return;
    for (const tile of this.tiles) delete tile.dataset.landing;
    const to = slot < 0 ? undefined : slot - dragging.grab;
    dragging.to = to;
    if (to === undefined || this.inPlace(slots, to)) {
      document.body.dataset.drag = 'move';
      return;
    }
    const landing = dragging.drag.allowed(to) ? 'ok' : 'no';
    for (let p = Math.max(0, to); p < Math.min(SLOT_COUNT, to + slots.length); p++) this.tiles[p].dataset.landing = landing;
    document.body.dataset.drag = landing === 'ok' ? 'move' : 'no';
  }

  // Ends the press, and the drag if it became one.
  private endDrag(): void {
    this.press = undefined;
    if (!this.dragging) return;
    this.dragging = undefined;
    for (const tile of this.tiles) {
      delete tile.dataset.dragged;
      delete tile.dataset.landing;
    }
    delete document.body.dataset.drag;
    document.removeEventListener('keydown', this.onEscape, true);
  }

  get columns(): number {
    return this.applied;
  }

  // The room is the pane inside its padding, measured unrounded: clientWidth and clientHeight round, and a room rounded
  // up could take a tile that the pane has no room for. A hidden pane has no room and keeps its layout.
  layout(): void {
    const box = this.pane.getBoundingClientRect(), padding = getComputedStyle(this.pane);
    const width = box.width - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight);
    const height = box.height - parseFloat(padding.paddingTop) - parseFloat(padding.paddingBottom);
    const ch = this.digits.getBoundingClientRect().width / DIGITS;
    if (width <= 0 || height <= 0 || ch <= 0) return;
    const layout = slotLayout({ width, height }, { ch });
    this.applied = layout.columns;
    Object.assign(this.element.style, {
      gridTemplateColumns: `repeat(${layout.columns}, ${px(layout.width)})`,
      gridAutoRows: px(layout.height),
      gap: px(layout.gap),
    });
    this.element.dataset.columns = String(layout.columns);
    this.element.dataset.body = slotBody(layout, { ch });
  }

  // Left and right step in reading order, and up and down by a row of the grid. A step that would leave the grid gives
  // undefined.
  step(slot: number, step: Cell): number | undefined {
    return stepSlot(slot, step, this.applied);
  }

  dispose(): void {
    this.endDrag();
    removeEventListener('blur', this.onBlur);
    this.resize.disconnect();
  }
}
