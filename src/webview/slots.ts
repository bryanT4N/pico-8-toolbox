import type { Cell } from '../view/viewState';
import { SLOT_COUNT, slotBody, slotLayout, stepSlot } from '../view/slotLayout';
import { element, px } from './dom';

// The number of digits in the run that gives the width of one.
const DIGITS = 32;

// A press that moves farther than this, in CSS px, drags; a shorter one is a click (design 7.5).
const DRAG_START = 4;

// The tiles that a press drags: slots, in order, which land on consecutive slots. allowed tells from the cart alone
// whether they can land with the first at a slot; drop asks to land them there, allowed or not, since the host also
// checks the code and says why a move is refused (design 7.5).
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
// While tiles are dragged they fade, the tiles they would land on show a frame, of the accent colour where they can land
// and of the error colour where they cannot, and the pointer shows which; Escape ends the drag where it is.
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
    this.endDrag();
    this.content.focus({ preventScroll: true });
  };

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
  }

  // A drag captures the pointer, so that the grid hears it outside the tiles, and the click that the browser sends after
  // a drag goes to the grid rather than to a tile. No click on a tile, which gives the focus back to the content, follows
  // a drag or a press released on another tile, so the release gives it back. A move without the button, after a
  // release that the grid did not hear, ends the press rather than leaving it to the next click, and leaves the focus
  // where it is.
  private watchDrags(events: SlotEvents): void {
    const grid = this.element;
    grid.addEventListener('pointerdown', event => {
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
      }
      this.over(event.clientX, event.clientY);
    });
    // A landing before slot 0, which the grid cannot name, asks for nothing, as a release outside the tiles does.
    grid.addEventListener('pointerup', () => {
      const pressed = this.press !== undefined, dragging = this.dragging;
      this.endDrag();
      if (pressed) this.content.focus({ preventScroll: true });
      const to = dragging?.to;
      if (dragging && to !== undefined && to >= 0 && !this.inPlace(dragging.drag.slots, to)) dragging.drag.drop(to);
    });
    grid.addEventListener('pointercancel', () => this.endDrag());
  }

  // Slots that are a run already starting at to stay where they are.
  private inPlace(slots: readonly number[], to: number): boolean {
    return slots.every((slot, i) => slot === to + i);
  }

  // The tile under the pointer takes the slot that was pressed; the slots land around it, as far as the grid goes. The
  // dragged tiles fade again at each move, since a show during the drag fills the tiles anew.
  private over(x: number, y: number): void {
    const dragging = this.dragging!, { slots } = dragging.drag;
    for (const tile of this.tiles) tile.classList.remove('drop-ok', 'drop-no');
    for (const slot of slots) this.tiles[slot].classList.add('dragged');
    const slot = this.tiles.indexOf(document.elementFromPoint(x, y)?.closest('.tile') as HTMLButtonElement);
    const to = slot < 0 ? undefined : slot - dragging.grab;
    dragging.to = to;
    if (to === undefined || this.inPlace(slots, to)) {
      document.body.dataset.drag = 'move';
      return;
    }
    const n = slots.length;
    const ok = to >= 0 && to + n <= SLOT_COUNT && dragging.drag.allowed(to);
    for (let p = Math.max(0, to); p < Math.min(SLOT_COUNT, to + n); p++) this.tiles[p].classList.add(ok ? 'drop-ok' : 'drop-no');
    document.body.dataset.drag = ok ? 'move' : 'no';
  }

  // Ends the press, and the drag if it became one.
  private endDrag(): void {
    this.press = undefined;
    if (!this.dragging) return;
    this.dragging = undefined;
    for (const tile of this.tiles) tile.classList.remove('dragged', 'drop-ok', 'drop-no');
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
    this.resize.disconnect();
  }
}
