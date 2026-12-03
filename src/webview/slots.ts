import type { Cell } from '../view/viewState';
import { SLOT_COUNT, slotLayout, stepSlot } from '../view/slotLayout';
import { element, px } from './dom';

// The 64 slots of the SFX or the Music tab: a listbox of tiles, laid out by slotLayout in the room of the pane and
// placed by the stylesheet at the top of the pane, in the middle across. The content takes the keys, so the tiles stay
// out of the Tab order, and a click on one gives the focus back to the content.
export class SlotGrid {
  readonly element = element('div', 'sgrid');
  readonly tiles: HTMLButtonElement[] = [];
  private applied = 8;
  private readonly resize = new ResizeObserver(() => this.layout());

  constructor(label: string, private readonly pane: HTMLElement, content: HTMLElement, select: (slot: number) => void) {
    this.element.setAttribute('role', 'listbox');
    this.element.setAttribute('aria-label', label);
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      const tile = element('button', 'tile');
      tile.tabIndex = -1;
      tile.setAttribute('role', 'option');
      tile.addEventListener('click', () => {
        select(slot);
        content.focus({ preventScroll: true });
      });
      this.tiles.push(tile);
    }
    this.element.append(...this.tiles);
    this.resize.observe(pane);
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
    if (width <= 0 || height <= 0) return;
    const layout = slotLayout({ width, height });
    this.applied = layout.columns;
    Object.assign(this.element.style, {
      gridTemplateColumns: `repeat(${layout.columns}, ${px(layout.width)})`,
      gridAutoRows: px(layout.height),
      gap: px(layout.gap),
    });
    this.element.dataset.columns = String(layout.columns);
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
