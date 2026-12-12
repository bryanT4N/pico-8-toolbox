import type { Mapping } from '../art/fit';
import type { WebviewStrings } from '../view/protocol';
import { stripEntries } from '../art/fit';
import { colourHex } from '../cart/palette';
import { clamp, element, px } from './dom';
import { Layer, MARGIN } from './menu';
import { cellTag, firstStop, grid, paintCell, roving } from './palettePanel';

// What the strips show: the strip colours of the source picture, in their order, and the cart's current palette, its
// current transparent colours and the mapping, which give each strip colour its entry (m6 Calls 11 to 13).
export interface StripsInput {
  colours: readonly number[];
  palette: readonly number[];
  transparent: readonly boolean[];
  mapping: Mapping;
}

let stripLabels = 0;

const hexOf = (colour: number) => '#' + colour.toString(16).padStart(6, '0');

// The two strips of an image's colours under the row of tools of Import from Image, each labelled at its left: a
// segment of one width for each strip colour, the colours of the picture over the colours of the entries that they map
// to, and the tag of the segment under the pointer, which lies in the panel's body (m6 design 3.2). In Custom the lower
// strip is one stop of the Tab key, as a group of colour cells is, and each of its segments a button that opens the
// popup of the 16 current colours, a layer as a menu is; a pick there records the entry of that strip colour through
// map (m6 design 3.4, m6 Call 13).
export class ImageStrips {
  readonly element = element('div', 'istrips');
  readonly tag = element('div', 'htag');
  private readonly upper = element('div', 'istrip');
  private readonly lower = roving(element('div', 'istrip'), Infinity);
  private readonly popup = new Layer(element('div', 'menu spick'));
  private hovered: HTMLElement | undefined;
  // What the strips show now, with the entry of each colour, whether the lower segments are buttons, and the key of what
  // the segments show, so that they are painted again only when that changes, and made again only when the buttons or
  // the count of colours change.
  private shown: (StripsInput & { entries: readonly number[]; custom: boolean; look: string }) | undefined;

  constructor(private readonly strings: WebviewStrings, private readonly body: HTMLElement, private readonly map: (rgb: number, entry: number) => void) {
    const label = (words: string, strip: HTMLElement) => {
      const node = element('span', 'slabel', words);
      node.id = `image-strip-${++stripLabels}`;
      strip.setAttribute('role', 'group');
      strip.setAttribute('aria-labelledby', node.id);
      return node;
    };
    this.element.append(label(strings.stripImage, this.upper), this.upper, label(strings.stripMapped, this.lower), this.lower);
    this.tag.hidden = true;
    this.tag.setAttribute('aria-hidden', 'true');
    this.popup.element.setAttribute('role', 'dialog');
    document.body.append(this.popup.element);
  }

  // The upper strip shows the strip colours, each tagged #rrggbb, and the lower one under each the colour of the entry
  // that the mapping gives it, tagged as a cell of the Palette panel is, with the chequered triangle of a cell where
  // that entry is transparent now, tried or by the code, whether Show Transparency is pressed or not (m6 design 3.2,
  // 3.3). In the modes other than Custom the strips are for looking only (m6 design 3.4). A change of what they show
  // closes the popup, whose colours were those before it.
  show(input: StripsInput): void {
    const { colours, palette, transparent, mapping } = input;
    const entries = stripEntries(colours, palette, mapping), custom = mapping.matching === 'custom';
    const look = JSON.stringify([colours, entries, palette, transparent, custom]), last = this.shown;
    if (look === last?.look) return;
    this.popup.close();
    if (last?.colours.length !== colours.length || last.custom !== custom) {
      this.upper.replaceChildren(...colours.map(() => this.segment(element('span', 'sseg'))));
      const lower = colours.map(() => (custom ? this.pickable() : this.segment(element('span', 'sseg'))));
      if (custom) firstStop(lower);
      this.lower.replaceChildren(...lower);
    }
    colours.forEach((colour, at) => {
      const upper = this.upper.children[at] as HTMLElement, lower = this.lower.children[at] as HTMLElement, entry = entries[at], value = palette[entry];
      paintSegment(upper, hexOf(colour), hexOf(colour));
      paintSegment(lower, colourHex(value), cellTag(entry, value));
      lower.classList.toggle('clear', transparent[entry]);
    });
    this.shown = { ...input, entries, custom, look };
    // The tag names what the segment under the pointer shows now.
    if (this.hovered?.isConnected) this.showTag(this.hovered);
    else this.hideTag();
  }

  // The strips no longer show, as without an image or with the body collapsed.
  hide(): void {
    this.popup.close();
    this.hideTag();
  }

  // An open popup lies under its segment, their left edges together, or over the strips where the window has no room
  // under it (m6 design 3.4). It is placed again at each show of the panel, at which the segment may have moved.
  place(): void {
    const segment = this.popup.opener;
    if (!segment) return;
    const from = segment.getBoundingClientRect(), band = this.element.getBoundingClientRect();
    this.popup.place((_, height) => ({ left: from.left, top: from.bottom + MARGIN + height + MARGIN <= innerHeight ? from.bottom + MARGIN : band.top - MARGIN - height }));
  }

  // The popup lies outside the panel's elements, and its listener of presses outlives them while it is open.
  dispose(): void {
    this.popup.close();
    this.popup.element.remove();
  }

  // A segment shows its tag while the pointer is over it. One that is not a button is an image for a screen reader,
  // named by its tag.
  private segment<T extends HTMLElement>(segment: T): T {
    if (!(segment instanceof HTMLButtonElement)) segment.setAttribute('role', 'img');
    segment.addEventListener('pointerenter', () => this.showTag(segment));
    segment.addEventListener('pointerleave', () => this.hideTag());
    return segment;
  }

  // A segment of the lower strip in Custom: a click opens the popup for its strip colour, and a second click closes it
  // (m6 design 3.4).
  private pickable(): HTMLButtonElement {
    const segment = this.segment(element('button', 'sseg'));
    segment.setAttribute('aria-haspopup', 'dialog');
    segment.setAttribute('aria-expanded', 'false');
    segment.addEventListener('click', () => (this.popup.opener === segment ? this.popup.close() : this.openPick(segment)));
    return segment;
  }

  // The popup of the 16 current colours, 8 × 2 as a grid of the Palette panel, each transparent one with its triangle,
  // for the strip colour of segment, which has the ring of a selected cell while it is open; the focus goes to the entry
  // in force. A pick records that entry for the strip colour and closes the popup (m6 design 3.4, m6 Call 13).
  private openPick(segment: HTMLButtonElement): void {
    const shown = this.shown, at = Array.from(this.lower.children).indexOf(segment);
    if (!shown || at < 0) return;
    const rgb = shown.colours[at];
    const cells = shown.palette.map((value, entry) => {
      const cell = paintCell(element('button', shown.transparent[entry] ? 'pcell clear' : 'pcell'), entry, value, this.strings);
      cell.addEventListener('click', () => {
        this.popup.close();
        this.map(rgb, entry);
      });
      return cell;
    });
    this.popup.element.setAttribute('aria-label', segment.dataset.tag ?? '');
    this.popup.element.replaceChildren(grid(cells));
    this.popup.showFrom(segment, segment);
    this.place();
    cells[shown.entries[at]].focus({ preventScroll: true });
  }

  // The tag lies above a segment of the upper strip and under one of the lower strip, so that it covers neither strip,
  // and inside the body at the sides, as the tag of a cell of the Palette panel lies (m5 palette Call 16).
  private showTag(segment: HTMLElement): void {
    const tag = this.tag, under = segment.parentElement === this.lower;
    this.hovered = segment;
    tag.textContent = segment.dataset.tag ?? '';
    tag.hidden = false;
    const body = this.body.getBoundingClientRect(), box = segment.getBoundingClientRect();
    tag.classList.toggle('under', under);
    tag.style.top = px((under ? box.bottom : box.top) - body.top);
    tag.style.left = px(clamp(box.left - body.left, 0, body.width - tag.getBoundingClientRect().width));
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
