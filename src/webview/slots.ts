import type { Cell } from '../view/viewState';
import { SLOT_COUNT, slotBody, slotLayout, stepSlot } from '../view/slotLayout';
import { element, px } from './dom';

// The number of digits in the run that gives the width of one.
const DIGITS = 32;

// What a grid's tiles answer: a click, with the event for its modifier keys, and a right-click at its point in CSS px of
// the window.
export interface SlotEvents {
  select(slot: number, event: MouseEvent): void;
  context(slot: number, at: { x: number; y: number }): void;
}

// The 64 slots of the SFX or the Music tab: a listbox of tiles, laid out by slotLayout in the room of the pane and in the
// font of a pattern's tile, and placed by the stylesheet at the top of the pane, in the middle across. The grid's
// data-body names the body that slotBody gives its tiles, which the stylesheet shows. The content takes the keys, so the
// tiles stay out of the Tab order, and a click on one gives the focus back to the content.
export class SlotGrid {
  readonly element = element('div', 'sgrid');
  readonly tiles: HTMLButtonElement[] = [];
  private applied = 8;
  // A hidden run of digits in the font of a pattern's tile, which gives slotLayout the width of a digit and, as its size
  // changes with the editor font, lays the grid out again.
  private readonly digits = element('span', 'digits', '0'.repeat(DIGITS));
  private readonly resize = new ResizeObserver(() => this.layout());

  constructor(label: string, private readonly pane: HTMLElement, content: HTMLElement, events: SlotEvents) {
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
    this.resize.disconnect();
  }
}
