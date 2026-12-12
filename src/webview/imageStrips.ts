import type { Mapping } from '../art/fit';
import type { WebviewStrings } from '../view/protocol';
import { stripEntries } from '../art/fit';
import { colourHex, rgbHex } from '../cart/palette';
import { format } from '../view/describe';
import { element } from './dom';
import { Layer, MARGIN } from './menu';
import { cellTag, firstStop, grid, paintCell, placeTag, roving } from './palettePanel';

// What the strips show: the strip colours of the source picture, in their order, and the cart's current palette, its
// current transparent colours and the mapping, which give each strip colour its entry (m6 Calls 11 and 12).
export interface StripsInput {
  colours: readonly number[];
  palette: readonly number[];
  transparent: readonly boolean[];
  mapping: Mapping;
}

// map sets the entry of a strip colour, by its 24 bits, by hand, or with null takes the one set away. opened says at
// which place of the strip the popup is open, and with undefined that it has closed, however it closed (m6 brief 9).
export interface StripsEvents {
  map(rgb: number, entry: number | null): void;
  opened(at: number | undefined): void;
}

let stripLabels = 0;

// The two strips of an image's colours, the last two rows over its picture, each with its label: a segment of one width
// for each strip colour, the colours of the picture over the colours of the entries that they map to, and the tag of
// the segment under the pointer, which lies in the panel's body (m6 design 3.2). The lower strip is one stop of the Tab
// key, as a group of colour cells is, and each of its segments a button that opens the popup of the 16 current colours,
// a layer as a menu is: a pick there sets the entry of that strip colour by hand, and the button under the colours
// takes it away (m6 brief 9).
export class ImageStrips {
  readonly rows: readonly HTMLElement[];
  readonly tag = element('div', 'htag');
  private readonly upper = element('div', 'istrip');
  private readonly lower = roving(element('div', 'istrip'), Infinity);
  private readonly popup = new Layer(element('div', 'menu spick'));
  private hovered: HTMLElement | undefined;
  // What the strips show now, with the entry of each colour, and the key of what the segments show, so that they are
  // painted again only when that changes, and made again only when the count of colours changes.
  private shown: (StripsInput & { entries: readonly number[]; look: string }) | undefined;

  constructor(private readonly strings: WebviewStrings, private readonly body: HTMLElement, private readonly events: StripsEvents) {
    const label = (words: string, strip: HTMLElement) => {
      const node = element('span', 'glabel', words);
      node.id = `image-strip-${++stripLabels}`;
      strip.setAttribute('role', 'group');
      strip.setAttribute('aria-labelledby', node.id);
      return node;
    };
    this.rows = [label(strings.stripImage, this.upper), this.upper, label(strings.stripMapped, this.lower), this.lower];
    this.tag.hidden = true;
    this.tag.setAttribute('aria-hidden', 'true');
    this.popup.element.setAttribute('role', 'dialog');
    this.popup.closed = () => events.opened(undefined);
    document.body.append(this.popup.element);
  }

  // The upper strip shows the strip colours, each tagged #rrggbb, and the lower one under each the colour of the entry
  // that the mapping gives it, tagged as a cell of the Palette panel is, with the chequered triangle of a cell where
  // that entry is transparent now, tried or by the code, whether Show Transparency is pressed or not (m6 design 3.2,
  // 3.3); one set by hand has a dot, and its tag says so (m6 brief 9). A change of what they show closes the popup,
  // whose colours were those before it.
  show(input: StripsInput): void {
    const { colours, palette, transparent, mapping } = input;
    const entries = stripEntries(colours, palette, mapping), picked = colours.map(colour => mapping.picks.has(colour));
    const look = JSON.stringify([colours, entries, picked, palette, transparent]), last = this.shown;
    if (look === last?.look) return;
    this.popup.close();
    if (last?.colours.length !== colours.length) {
      const lower = colours.map(() => this.pickable());
      firstStop(lower);
      this.upper.replaceChildren(...colours.map(() => this.image()));
      this.lower.replaceChildren(...lower);
    }
    colours.forEach((colour, at) => {
      const upper = this.upper.children[at] as HTMLElement, lower = this.lower.children[at] as HTMLElement, entry = entries[at], value = palette[entry];
      const tag = cellTag(entry, value);
      paintSegment(upper, rgbHex(colour), rgbHex(colour));
      paintSegment(lower, colourHex(value), picked[at] ? format(this.strings.setByHand, tag) : tag);
      lower.classList.toggle('clear', transparent[entry]);
      lower.classList.toggle('picked', picked[at]);
    });
    this.shown = { ...input, entries, look };
    // The tag names what the segment under the pointer shows now.
    if (this.hovered?.isConnected) this.showTag(this.hovered);
    else this.hideTag();
  }

  // The strips no longer show, as without an image or with the body collapsed.
  hide(): void {
    this.popup.close();
    this.hideTag();
  }

  // An open popup lies over the two strips, its left edge at that of its segment, and so never over the picture, which
  // shows the pixels that a pick changes (m6 brief 9). It is placed again at each show of the panel, at which the
  // segment may have moved.
  place(): void {
    const segment = this.popup.opener;
    if (!segment) return;
    const left = segment.getBoundingClientRect().left, { top } = this.upper.getBoundingClientRect();
    this.popup.place((_, height) => ({ left, top: top - MARGIN - height }));
  }

  // The popup lies outside the panel's elements, and its listener of presses outlives them while it is open.
  dispose(): void {
    this.popup.close();
    this.popup.element.remove();
  }

  // A segment shows its tag while the pointer is over it.
  private segment<T extends HTMLElement>(segment: T): T {
    segment.addEventListener('pointerenter', () => this.showTag(segment));
    segment.addEventListener('pointerleave', () => this.hideTag());
    return segment;
  }

  // A segment of the upper strip is an image for a screen reader, named by its tag.
  private image(): HTMLElement {
    const segment = this.segment(element('span', 'sseg'));
    segment.setAttribute('role', 'img');
    return segment;
  }

  // A segment of the lower strip: a click opens the popup for its strip colour, and a second click closes it (m6 design
  // 3.4).
  private pickable(): HTMLButtonElement {
    const segment = this.segment(element('button', 'sseg'));
    segment.setAttribute('aria-haspopup', 'dialog');
    segment.setAttribute('aria-expanded', 'false');
    segment.addEventListener('click', () => (this.popup.opener === segment ? this.popup.close() : this.openPick(segment)));
    return segment;
  }

  // The popup of the 16 current colours, 8 × 2 as a grid of the Palette panel, each transparent one with its triangle,
  // for the strip colour of segment, which has the ring of a selected cell while it is open, as the entry in force has;
  // the focus goes to that entry. A click on any colour, the one in force among them, sets it by hand, and Reset to
  // Automatic, which a colour without one has no use for, takes it away; either closes the popup (m6 brief 9).
  private openPick(segment: HTMLButtonElement): void {
    const shown = this.shown, at = Array.from(this.lower.children).indexOf(segment);
    if (!shown || at < 0) return;
    const rgb = shown.colours[at];
    const closes = (button: HTMLButtonElement, entry: number | null) => button.addEventListener('click', () => {
      this.popup.close();
      this.events.map(rgb, entry);
    });
    const cells = shown.palette.map((value, entry) => {
      const cell = paintCell(element('button', shown.transparent[entry] ? 'pcell clear' : 'pcell'), entry, value, this.strings);
      cell.setAttribute('aria-pressed', String(entry === shown.entries[at]));
      closes(cell, entry);
      return cell;
    });
    const reset = element('button', 'sreset', this.strings.resetToAutomatic);
    reset.disabled = !shown.mapping.picks.has(rgb);
    closes(reset, null);
    this.popup.element.setAttribute('aria-label', segment.dataset.tag ?? '');
    this.popup.element.replaceChildren(grid(cells), reset);
    this.popup.showFrom(segment, segment);
    this.place();
    cells[shown.entries[at]].focus({ preventScroll: true });
    this.events.opened(at);
  }

  private showTag(segment: HTMLElement): void {
    this.hovered = segment;
    placeTag(this.tag, this.body, segment, segment.parentElement === this.lower);
  }

  private hideTag(): void {
    this.hovered = undefined;
    this.tag.hidden = true;
  }
}

// A segment shows a colour and keeps its tag, which names it for a screen reader as well.
function paintSegment(segment: HTMLElement, background: string, tag: string): void {
  segment.style.background = background;
  segment.dataset.tag = tag;
  segment.setAttribute('aria-label', tag);
}
