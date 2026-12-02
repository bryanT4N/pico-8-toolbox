import type { Cell } from '../view/viewState';
import { element } from './dom';

export const SLOT_COUNT = 64;

// The 64 slots of the SFX or the Music tab: a listbox of tiles, which the stylesheet lays out 8 × 8, 4 × 16 or 16 × 4 to
// fill the content. The content takes the keys, so the tiles stay out of the Tab order, and a click on one gives the
// focus back to the content.
export class SlotGrid {
  readonly element = element('div', 'sgrid');
  readonly tiles: HTMLButtonElement[] = [];

  constructor(label: string, content: HTMLElement, select: (slot: number) => void) {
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
  }

  // Left and right step in reading order, and up and down by a row of the grid as the stylesheet lays it out. A step
  // that would leave the grid gives undefined.
  step(slot: number, step: Cell): number | undefined {
    const columns = getComputedStyle(this.element).gridTemplateColumns.split(' ').length;
    const next = slot + step.x + step.y * columns;
    return next >= 0 && next < SLOT_COUNT ? next : undefined;
  }
}
