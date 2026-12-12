import type { Mapping, Matching, Pixels } from '../art/fit';
import type { ImageGrid, ImageSelection } from '../view/imageSelect';
import type { WebviewStrings } from '../view/protocol';
import type { Cell, ViewState, ZoomSetting } from '../view/viewState';
import { entryOf, fitPixels, OPAQUE_FROM } from '../art/fit';
import { mostScale } from '../art/picture';
import { stripOf } from '../art/strip';
import { colourHex, paletteIndex } from '../cart/palette';
import { format } from '../view/describe';
import { dragImage, firstSquare, originOf, sameSelection, stepImage } from '../view/imageSelect';
import { ringBands, ringMargin } from '../view/ring';
import { ARROW_STEPS } from '../view/viewState';
import { mostZoom, zoomPercent } from '../view/zoom';
import { clamp, element, MAC, overflows, px } from './dom';
import { GRID, PixelImage, RING_MIDDLE, scrollBoxIntoView, scrollToOffset, selectionRing } from './draw';
import { MARGIN } from './menu';
import { cellTag, grid, paintCell } from './palettePanel';
import { Pan, wheelSteps } from './pan';
import { PixelScroller } from './pixelScroller';
import { panelFrame, PanelFrame } from './sheetPanel';
import { iconButton, zoomTools, ZoomTools } from './tools';

// The image last chosen in the view, decoded (m5 image Calls 3 and 4): the id of its choice, the file's name, the file
// as decoded, the scale found for it, the scale shown and the source picture at that scale.
export interface Picture { id: number; name: string; file: Pixels; found: number; scale: number; source: Pixels }

// toggle asks the host to expand or collapse the panel, and choose to open the dialog of Choose Image… (m5 image Calls 3
// and 6). The tools change the settings of the image: scale sets the scale by hand, undefined for the one found, snap
// and fitted press or release the two switches, zoom sets the zoom, and scroll saves the scroll, in source pixels (m5
// image Calls 4, 7 and 8). select selects in the picture, with the grid's origin that the selection brings (m5 image
// Call 9). menu opens the menu of the picture at a point of the window, after a right-click has selected what it
// selects (m5 image Call 10). drop asks to paste the selection onto the sheet from sprite to, in the cart at version,
// which the Sprites tab calls at a release where the block can land (m5 image Call 14). matching opens the menu of
// Colour Mapping from its button (import fixes brief 1), and map records in Custom the entry of a strip colour, by its 24
// bits (m6 design 3.4, m6 Call 13).
export interface ImageEvents {
  toggle(): void;
  choose(): void;
  scale(k: number | undefined): void;
  snap(on: boolean): void;
  fitted(on: boolean): void;
  matching(button: HTMLButtonElement): void;
  map(rgb: number, entry: number): void;
  zoom(zoom: ZoomSetting): void;
  scroll(scroll: { x: number; y: number }): void;
  select(selection: ImageSelection, origin: Cell): void;
  menu(at: { x: number; y: number }): void;
  drop(to: number, version: number): void;
}

// picture is the image, once decoded, and state its settings; palette is the cart's current palette, transparent its
// current transparent colours, and mapping how the colours of the picture's strip take its entries (import fixes brief
// 1, m6 Calls 10 to 13); showTransparency is the switch of the Palette panel (m6 Call 9); shows and height are those of
// the body, which the tab lays out (m5 image Call 6); draggable says that a selection can be dragged onto the sheet, in
// a cart that can be written while the sheet shows (m5 image Call 14).
export interface ImagePanelInput {
  picture: Picture | undefined;
  state: ViewState['image'];
  palette: readonly number[];
  transparent: readonly boolean[];
  mapping: Mapping;
  showTransparency: boolean;
  shows: boolean;
  height: number;
  dpr: number;
  draggable: boolean;
}

// The padding of the picture in the viewport, which holds the ring's margin, ringMargin device pixels, at every pixel
// ratio from 2/3 up; under that ratio the padding is the margin (m5 image Call 8).
const PADDING = 6;

// The source point, in source pixels, that the next change of zoom keeps at a point of the viewport, in CSS px from its
// top left.
interface Anchor { x: number; y: number; at: { x: number; y: number } }

let scaleGroups = 0, stripLabels = 0;

// The names of the modes of Colour Mapping: those of the two rules are the same in every language (import fixes brief 1,
// m6 Call 13).
const matchingNames = (strings: WebviewStrings): Record<Matching, string> => ({ pico8: 'PICO-8', ciede2000: 'CIEDE2000', custom: strings.matchCustom });

// The strip of each source picture, worked out once for it: a step of the scale gives another source picture, with a
// strip of its own (m6 Call 11).
const strips = new WeakMap<Pixels, number[]>();

export function pictureStrip(source: Pixels): number[] {
  let strip = strips.get(source);
  if (!strip) {
    strip = stripOf(source);
    strips.set(source, strip);
  }
  return strip;
}

// The entry of each colour of a picture's strip, under the palette by the mapping (m6 Call 12).
const stripEntries = (strip: readonly number[], palette: readonly number[], mapping: Mapping) => strip.map(colour => entryOf(colour, palette, mapping));

const hexOf = (colour: number) => '#' + colour.toString(16).padStart(6, '0');

// The steps that make the row of tools narrower, in this order, while it overflows, as Shell.fit makes the tools of a
// tab narrower: the label of the scale goes, which stays the name of its group, then the separator, and last the level
// of the zoom, whose buttons and Fit stay (import fixes brief 1).
const ROW_STEPS = ['i-label', 'i-sep', 'i-level'] as const;

// Whether the last part of a row that shows ends past the row's padding, which the scroll width of the row leaves out.
function overrun(row: HTMLElement): boolean {
  const box = row.getBoundingClientRect(), last = row.lastElementChild?.getBoundingClientRect().right ?? 0;
  return box.width > 0 && last > box.right - parseFloat(getComputedStyle(row).paddingRight) + 0.5;
}

// The grid of the squares over the source picture shown, from the origin of the settings (m5 image Call 9).
const gridOf = ({ source }: Picture, { origin }: ViewState['image']): ImageGrid => ({ origin, size: source });

const covers = ({ x, y, w, h }: ImageSelection, pixel: Cell) => pixel.x >= x && pixel.x < x + 8 * w && pixel.y >= y && pixel.y < y + 8 * h;

// The panel Import from Image under the Palette panel (m5 design 5.1, 7.1): a header row with the title, the file's name
// once its picture shows and Choose Image… while the body shows, and a body that holds a line while no image is chosen,
// and with one the row of tools over the viewport, a PixelScroller of the source picture, which pans and zooms as the
// map does, and in which the pointer and the arrows select squares of the picture (m5 image Calls 7 to 9). grab takes
// each press of the main button inside a selection that can be dragged, with the source pixel pressed: the Sprites tab
// holds the drag of the selection onto the sheet from that press on (m5 image Call 14).
export class ImagePanel {
  readonly element: HTMLElement;
  readonly head: HTMLElement;
  readonly body: HTMLElement;
  private readonly frame: PanelFrame;
  private readonly name = element('span', 'pfile');
  private readonly choose: HTMLButtonElement;
  private readonly empty: HTMLElement;
  private readonly tools = element('div', 'itools');
  // The stepper of the scale: its buttons to the next smaller value, 1/(k + 1), and to the next larger, 1/(k − 1), its
  // value and the word after it.
  private readonly smaller: HTMLButtonElement;
  private readonly larger: HTMLButtonElement;
  private readonly value = element('span', 'ival');
  private readonly auto: HTMLElement;
  private readonly snapButton: HTMLButtonElement;
  private readonly paletteButton: HTMLButtonElement;
  private readonly matchingButton = element('button', 'tbtn');
  // The names of the modes in the button of Colour Mapping, which lays them in one cell, those not in force unseen but
  // keeping their room: the button has the width of the widest name in the view's font whichever it shows, so that
  // nothing after it moves when the mode changes and the steps of the row depend on its width alone (import fixes Ruling
  // 2).
  private readonly names: Record<Matching, string>;
  private readonly modeNames: Map<Matching, HTMLElement>;
  // The two strips under the tools, each labelled at its left: a segment of one width for each strip colour, the colours
  // of the picture over the colours that they map to, and the tag of the segment under the pointer (m6 design 3.2). In
  // Custom the lower segments are buttons, each of which opens the popup of the 16 current colours, with the segment and
  // the index of its colour while it is open (m6 design 3.4). The strips as last shown: their colours and the entries of
  // those, whether the lower segments are buttons, and what the segments show, so that they are painted again only when
  // that changes, and made again only when the buttons or the count of colours change.
  private readonly strips = element('div', 'istrips');
  private readonly upper = element('div', 'istrip');
  private readonly lower = element('div', 'istrip');
  private readonly stripTag = element('div', 'htag');
  private hovered: HTMLElement | undefined;
  private stripsShown: { colours: readonly number[]; entries: readonly number[]; custom: boolean; look: string } | undefined;
  private readonly popup = element('div', 'menu spick');
  private picking: { segment: HTMLButtonElement; at: number } | undefined;
  // A press anywhere but in the popup and on its segment closes the popup and changes nothing; one on the segment is left
  // to its click, which closes the popup too (m6 design 3.4).
  private readonly outside = (event: PointerEvent) => {
    const target = event.target as Node | null;
    if (!this.popup.contains(target) && !this.picking?.segment.contains(target)) this.closePick(false);
  };
  private readonly zoom: ZoomTools;
  private readonly scroller: PixelScroller;
  private readonly box = element('div', 'ibox');
  private readonly canvas = element('canvas');
  // The ring of the selection, over the picture and ringMargin device pixels past it on every side, in the padding of the
  // box, so that the picture's canvas and every conversion from the pointer stay as they are (m5 Call 18).
  private readonly ring = element('canvas', 'ring');
  private readonly pan: Pan;
  private readonly wheelStep = wheelSteps();
  private input: ImagePanelInput | undefined;
  private anchor: Anchor | undefined;
  // The source pixel pressed of a drag that selects; whether a press has been handed to the tab, until its release, which
  // the panel then leaves alone with the moves before it (m5 image Call 14); the last place of the pointer in the
  // viewport, in the coordinates of the window; and whether the next layout brings the selection into view, as after an
  // arrow.
  private selecting: Cell | undefined;
  private handed = false;
  private pointer: { x: number; y: number } | undefined;
  private follow = false;
  // The id and the scale of the picture that the viewport last laid out, none before the first.
  private laidOut: { id: number; scale: number } | undefined;
  // The source picture fitted to a palette, kept for the picture, the entries of its strip colours, the palette, the
  // transparent colours and Show Transparency it was made from, so that the fit is made again only when one of them
  // changes (m5 image Call 5, m6 Calls 9 and 12), and in its own colours, kept for the picture; and what the canvas shows.
  private fitted: { source: Pixels; key: string; image: HTMLCanvasElement } | undefined;
  private own: { source: Pixels; image: HTMLCanvasElement } | undefined;
  private drawn: { image: HTMLCanvasElement; zoom: number; origin: Cell } | undefined;

  constructor(private readonly strings: WebviewStrings, private readonly events: ImageEvents, private readonly grab: (event: PointerEvent, pixel: Cell) => void) {
    this.frame = panelFrame(strings.importFromImage, () => events.toggle(), this.name);
    this.element = this.frame.element;
    this.element.classList.add('image');
    this.head = this.frame.head;
    this.body = this.frame.body;
    this.choose = element('button', 'lbtn', strings.chooseImage);
    this.choose.addEventListener('click', () => events.choose());
    this.frame.controls.append(this.choose);
    this.empty = element('div', 'pempty', strings.imageFormats);

    // A step sets the scale by hand, or clears it where the step comes back to the scale found (m5 image Call 4).
    const step = (by: number) => () => {
      const picture = this.input?.picture;
      if (picture) events.scale(picture.scale + by === picture.found ? undefined : picture.scale + by);
    };
    this.smaller = iconButton('zoomOut', '', step(1));
    this.larger = iconButton('zoomIn', '', step(-1));
    this.auto = element('span', 'iauto', strings.scaleAuto);
    const label = element('span', 'glabel', strings.scale);
    label.id = `image-scale-${++scaleGroups}`;
    const scale = element('div', 'group', label, this.smaller, this.value, this.auto, this.larger);
    scale.setAttribute('role', 'group');
    scale.setAttribute('aria-labelledby', label.id);
    this.snapButton = iconButton('snap', strings.snapToGrid, () => {
      if (this.input) events.snap(!this.input.state.snap);
    });
    this.paletteButton = iconButton('swatch', strings.showInPalette, () => {
      if (this.input) events.fitted(!this.input.state.fitted);
    });
    this.names = matchingNames(strings);
    this.modeNames = new Map((Object.keys(this.names) as Matching[]).map(mode => [mode, element('span', '', this.names[mode])] as const));
    this.matchingButton.append(element('span', 'mnames', ...this.modeNames.values()));
    this.matchingButton.setAttribute('aria-haspopup', 'menu');
    this.matchingButton.setAttribute('aria-expanded', 'false');
    this.matchingButton.addEventListener('click', () => events.matching(this.matchingButton));
    this.zoom = zoomTools(strings, {
      zoomOut: () => this.zoomTo(this.scroller.zoomedOut()),
      zoomIn: () => this.zoomTo(this.scroller.zoomedIn()),
      fit: () => events.zoom('fit'),
    });
    this.tools.append(scale, element('div', 'vsep'), this.snapButton, this.paletteButton, this.matchingButton, this.zoom.element);

    this.scroller = new PixelScroller(this.canvas, scroll => events.scroll(scroll));
    // The ring comes first, so that its static place is the picture's top left, from which its margins take it out.
    this.ring.setAttribute('aria-hidden', 'true');
    this.box.append(this.ring, this.canvas);
    this.scroller.element.append(this.box);
    const stripLabel = (words: string, strip: HTMLElement) => {
      const label = element('span', 'slabel', words);
      label.id = `image-strip-${++stripLabels}`;
      strip.setAttribute('role', 'group');
      strip.setAttribute('aria-labelledby', label.id);
      return label;
    };
    this.strips.append(stripLabel(strings.stripImage, this.upper), this.upper, stripLabel(strings.stripMapped, this.lower), this.lower);
    this.stripTag.hidden = true;
    this.stripTag.setAttribute('aria-hidden', 'true');
    this.body.append(this.empty, this.tools, this.strips, this.scroller.element, this.stripTag);
    // The popup lies over the view, as the menus do. It takes the focus from a click on its padding, so that the click
    // keeps it open, and closes unchanged on Escape, which goes no further, and when the focus leaves it but for its
    // segment (m6 design 3.4).
    this.popup.hidden = true;
    this.popup.tabIndex = -1;
    this.popup.setAttribute('role', 'dialog');
    this.popup.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      this.closePick(true);
    });
    this.popup.addEventListener('focusout', event => {
      const next = event.relatedTarget as Node | null;
      if (!this.popup.contains(next) && !this.picking?.segment.contains(next)) this.closePick(false);
    });
    document.body.append(this.popup);

    const viewport = this.scroller.element;
    // The viewport is a stop of the Tab key, where Space would page it down, and, being focusable, takes the focus at a
    // press, so that the arrows then act on the picture (m5 image Call 9).
    viewport.tabIndex = 0;
    this.pan = new Pan({
      viewport,
      shown: () => viewport.closest('[hidden]') === null,
      takesSpace: target => target === viewport,
      // The viewport's classes are all that the pan changes here.
      changed: () => undefined,
    });
    viewport.addEventListener('pointerdown', event => this.press(event));
    viewport.addEventListener('pointermove', event => this.move(event));
    // A release, a cancel or the loss of the pointer ends a drag that selects or a pan, and what the panel kept of a press
    // handed to the tab.
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) viewport.addEventListener(type, () => this.release());
    viewport.addEventListener('contextmenu', event => this.rightClick(event));
    viewport.addEventListener('pointerleave', () => { this.pointer = undefined; });
    viewport.addEventListener('scroll', () => this.scrolled());
    viewport.addEventListener('keydown', event => this.key(event));
    viewport.addEventListener('wheel', event => this.wheel(event), { passive: false });
  }

  // The name keeps its words in data-text, and is measured after each show, which the tab makes each time it lays itself
  // out, as at a new width or a new font. Without an image there are no strips (m6 design 3.2), and a body that does not
  // show closes the popup. An open popup follows its segment, which a new size of the view moves.
  show(input: ImagePanelInput): void {
    this.input = input;
    const { picture, shows, height } = input;
    this.frame.show(shows);
    this.choose.hidden = !shows;
    this.name.hidden = picture === undefined;
    this.name.textContent = picture?.name ?? '';
    this.name.dataset.text = picture?.name ?? '';
    this.body.style.height = px(height);
    this.empty.hidden = picture !== undefined;
    this.tools.hidden = picture === undefined;
    this.strips.hidden = picture === undefined;
    this.scroller.element.hidden = picture === undefined;
    if (shows && picture) this.layout(picture, input);
    else {
      this.closePick(false);
      this.hideStripTag();
    }
    this.fit();
    this.placePick();
  }

  // The listeners of the scroller, of the pan and of an open popup outlive the panel's elements, and the popup lies
  // outside them.
  dispose(): void {
    this.closePick(false);
    this.popup.remove();
    this.scroller.dispose();
    this.pan.dispose();
  }

  // The file's name ends in an ellipsis where the header row is too narrow for it, and has its words as its tooltip only
  // then, as a line of the info bar (m5 image Call 7). The row of tools takes the steps that it needs to fit.
  private fit(): void {
    if (overflows(this.name)) this.name.title = this.name.dataset.text ?? '';
    else this.name.removeAttribute('title');
    this.tools.classList.remove(...ROW_STEPS);
    for (const step of ROW_STEPS) {
      if (!overrun(this.tools)) break;
      this.tools.classList.add(step);
    }
  }

  // The source picture at the zoom set or at Fit, the largest whole zoom at which it fits the viewport inside its
  // padding, either held to mostZoom of the picture, and the level reads the zoom that shows (m5 image Call 8). A change
  // of zoom keeps the source point that its anchor names under its point of the viewport, and else the middle.
  // A picture larger than the viewport scrolls at Fit as well, so a view built again and a new image open where the
  // settings of their id have the picture scrolled, at any zoom: a new image at its top left, since its settings are set
  // back (m5 image Call 3). That scroll is read before the layout, whose change of scale saves the scroll it keeps.
  // A step of the scale keeps the point of the image under the middle of the viewport, as a change of zoom keeps its
  // pixel: the middle in source pixels of the scale before, times that scale over the new one (m5 image Ruling 14).
  // The ring, cheap to draw, is drawn anew at each layout, on a canvas of the picture's size and ringMargin more on every
  // side. After an arrow the selection comes into view, and the marks of the cursor follow what the layout changed under
  // the pointer.
  private layout(picture: Picture, input: ImagePanelInput): void {
    const { state, mapping, dpr } = input;
    const { source } = picture, anchor = this.anchor, last = this.laidOut, same = picture.id === last?.id;
    const opens = same ? undefined : state.scroll, middle = same && picture.scale !== last.scale ? this.middle(last.scale / picture.scale) : undefined;
    this.anchor = undefined;
    this.laidOut = { id: picture.id, scale: picture.scale };
    this.showTools(picture, state, mapping.matching);
    this.showStrips(source, input);
    this.box.style.padding = px(Math.max(PADDING, ringMargin(dpr) / dpr));
    const room = this.scroller.room(this.box);
    this.scroller.layout({ zoom: state.zoom, room, size: source, dpr, scroll: state.scroll, most: mostZoom(source) }, scale => {
      this.zoom.show(zoomPercent(this.scroller.zoom, dpr), state.zoom === 'fit');
      this.draw(source, input);
      this.canvas.style.width = px(source.width * scale);
      this.canvas.style.height = px(source.height * scale);
      this.drawRing(source, state.selection, dpr);
      const margin = ringMargin(dpr) / dpr;
      this.ring.style.width = px(source.width * scale + 2 * margin);
      this.ring.style.height = px(source.height * scale + 2 * margin);
      this.ring.style.margin = `${px(-margin)} 0 0 ${px(-margin)}`;
    }, anchor && (() => this.keep(anchor, dpr)));
    const viewport = this.scroller.element, scale = this.scroller.scale!;
    if (opens) scrollToOffset(viewport, opens.x * scale, opens.y * scale, dpr);
    else if (middle) {
      scrollToOffset(viewport, this.canvas.offsetLeft + middle.x * scale - viewport.clientWidth / 2, this.canvas.offsetTop + middle.y * scale - viewport.clientHeight / 2, dpr);
    }
    if (this.follow && state.selection) this.bringIntoView(state.selection, dpr);
    this.follow = false;
    this.mark();
  }

  // The point of the picture at the middle of the viewport, in source pixels, times by; none before the first layout.
  private middle(by: number): { x: number; y: number } | undefined {
    const scale = this.scroller.scale, viewport = this.scroller.element, canvas = this.canvas;
    if (scale === undefined) return undefined;
    return {
      x: (viewport.scrollLeft + viewport.clientWidth / 2 - canvas.offsetLeft) / scale * by,
      y: (viewport.scrollTop + viewport.clientHeight / 2 - canvas.offsetTop) / scale * by,
    };
  }

  // The stepper shows 1/k, with auto after it while k is the scale found and its tooltip for a scale other than 1. Its
  // buttons step k by one, from 1 to mostScale of the image, each labelled with the value that a press gives (m5 image
  // Call 4). auto keeps its room where it does not show, so that the button after it stays under the pointer. The button
  // of Colour Mapping shows the name of the mode in force, and its tooltip and its name say what it chooses (import fixes
  // brief 1, m6 Call 13).
  private showTools({ file, found, scale: k }: Picture, { snap, fitted }: ViewState['image'], matching: Matching): void {
    const strings = this.strings, value = (n: number) => format(strings.scaleValue, n);
    this.value.textContent = value(k);
    if (k === 1) this.value.removeAttribute('title');
    else this.value.title = format(strings.scaleTip, k);
    this.auto.classList.toggle('off', k !== found);
    stepTo(this.smaller, k < mostScale(file) ? value(k + 1) : undefined, strings.scale);
    stepTo(this.larger, k > 1 ? value(k - 1) : undefined, strings.scale);
    this.snapButton.setAttribute('aria-pressed', String(snap));
    this.paletteButton.setAttribute('aria-pressed', String(fitted));
    for (const [mode, name] of this.modeNames) name.classList.toggle('off', mode !== matching);
    this.matchingButton.title = format(strings.colourMapping, this.names[matching]);
    this.matchingButton.setAttribute('aria-label', this.matchingButton.title);
  }

  // The strips of the whole source picture (m6 design 3.2, 3.3): the upper one its strip colours, in their order, each
  // tagged #rrggbb, and under each the colour of the entry that the mapping gives it, tagged as a cell of the Palette
  // panel is, with the chequered triangle of a cell where that entry is transparent now, tried or by the code, whether
  // Show Transparency is pressed or not. In Custom a lower segment is a button that opens the popup; in the other modes
  // the strip is for looking only (m6 design 3.4). A change of what they show closes the popup, whose colours were
  // those before it, and gives the focus back to the segment where the popup had it.
  private showStrips(source: Pixels, { palette, transparent, mapping }: ImagePanelInput): void {
    const colours = pictureStrip(source), entries = stripEntries(colours, palette, mapping), custom = mapping.matching === 'custom';
    const look = JSON.stringify([colours, entries, palette, transparent, custom]), made = this.stripsShown;
    if (look === made?.look) return;
    this.closePick(true);
    if (made?.colours.length !== colours.length || made.custom !== custom) {
      this.upper.replaceChildren(...colours.map(() => this.segment(element('span', 'sseg'))));
      this.lower.replaceChildren(...colours.map((_, at) => (custom ? this.pickable(at) : this.segment(element('span', 'sseg')))));
    }
    colours.forEach((colour, at) => {
      const upper = this.upper.children[at] as HTMLElement, lower = this.lower.children[at] as HTMLElement, entry = entries[at], value = palette[entry];
      paintSegment(upper, hexOf(colour), hexOf(colour));
      paintSegment(lower, colourHex(value), cellTag(entry, value));
      lower.classList.toggle('clear', transparent[entry]);
    });
    this.stripsShown = { colours, entries, custom, look };
    // The tag names what the segment under the pointer shows now.
    if (this.hovered?.isConnected) this.showStripTag(this.hovered);
    else this.hideStripTag();
  }

  // A segment shows its tag while the pointer is over it. One that is not a button is an image for a screen reader,
  // named by its tag.
  private segment<T extends HTMLElement>(segment: T): T {
    if (!(segment instanceof HTMLButtonElement)) segment.setAttribute('role', 'img');
    segment.addEventListener('pointerenter', () => this.showStripTag(segment));
    segment.addEventListener('pointerleave', () => this.hideStripTag());
    return segment;
  }

  // A segment of the lower strip in Custom: a click opens the popup for the strip colour at, and a second click closes
  // it (m6 design 3.4).
  private pickable(at: number): HTMLButtonElement {
    const segment = this.segment(element('button', 'sseg'));
    segment.setAttribute('aria-haspopup', 'dialog');
    segment.setAttribute('aria-expanded', 'false');
    segment.addEventListener('click', () => (this.picking?.segment === segment ? this.closePick(true) : this.openPick(segment, at)));
    return segment;
  }

  // The tag lies above a segment of the upper strip and under one of the lower strip, so that it covers neither strip,
  // and inside the body at the sides, as the tag of a cell of the Palette panel lies (m5 palette Call 16).
  private showStripTag(segment: HTMLElement): void {
    const tag = this.stripTag, under = segment.parentElement === this.lower;
    this.hovered = segment;
    tag.textContent = segment.dataset.tag ?? '';
    tag.hidden = false;
    const body = this.body.getBoundingClientRect(), box = segment.getBoundingClientRect();
    tag.classList.toggle('under', under);
    tag.style.top = px((under ? box.bottom : box.top) - body.top);
    tag.style.left = px(clamp(box.left - body.left, 0, body.width - tag.getBoundingClientRect().width));
  }

  private hideStripTag(): void {
    this.hovered = undefined;
    this.stripTag.hidden = true;
  }

  // The popup of the 16 current colours, 8 × 2 as the grids of the Palette panel, each transparent one with its triangle,
  // for the strip colour at; its segment has the ring of a selected cell while it is open, and the focus goes to the
  // entry in force. A pick records that entry for the strip colour and closes the popup (m6 design 3.4, m6 Call 13).
  private openPick(segment: HTMLButtonElement, at: number): void {
    const input = this.input, shown = this.stripsShown;
    if (!input || !shown) return;
    this.closePick(false);
    this.picking = { segment, at };
    segment.setAttribute('aria-expanded', 'true');
    const rgb = shown.colours[at];
    const cells = input.palette.map((value, entry) => {
      const cell = paintCell(element('button', input.transparent[entry] ? 'pcell clear' : 'pcell'), entry, value, this.strings);
      cell.addEventListener('click', () => {
        this.closePick(true);
        this.events.map(rgb, entry);
      });
      return cell;
    });
    this.popup.setAttribute('aria-label', segment.dataset.tag ?? '');
    this.popup.replaceChildren(grid(cells));
    this.popup.hidden = false;
    this.placePick();
    document.addEventListener('pointerdown', this.outside, true);
    cells[shown.entries[at]].focus({ preventScroll: true });
  }

  // The popup lies under its segment, their left edges together, or over the strips where the window has no room under
  // it, and MARGIN px inside the window either way (m6 design 3.4).
  private placePick(): void {
    const picking = this.picking;
    if (!picking) return;
    const style = this.popup.style;
    style.left = style.top = '0px';
    const { width, height } = this.popup.getBoundingClientRect(), from = picking.segment.getBoundingClientRect(), strips = this.strips.getBoundingClientRect();
    const top = from.bottom + MARGIN + height + MARGIN <= innerHeight ? from.bottom + MARGIN : strips.top - MARGIN - height;
    style.left = px(Math.round(clamp(from.left, MARGIN, innerWidth - width - MARGIN)));
    style.top = px(Math.round(clamp(top, MARGIN, innerHeight - height - MARGIN)));
  }

  // Closes the popup, if open, unchanged; back gives the focus to its segment where the popup had it.
  private closePick(back: boolean): void {
    const picking = this.picking;
    if (!picking) return;
    this.picking = undefined;
    const focused = this.popup.contains(document.activeElement);
    this.popup.hidden = true;
    picking.segment.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', this.outside, true);
    if (back && focused && picking.segment.isConnected) picking.segment.focus({ preventScroll: true });
  }

  // A plain wheel and the trackpad scroll the viewport natively, and Ctrl+wheel steps the zoom around the pointer, as on
  // the map (m5 image Call 8).
  private wheel(event: WheelEvent): void {
    if (!event.ctrlKey) return;
    event.preventDefault();
    // A pan holds the scroll at the scale it started at, so a Ctrl+wheel during one does nothing.
    if (this.scroller.scale === undefined || this.pan.panning) return;
    const step = this.wheelStep(event);
    if (step === 0) return;
    const box = this.scroller.element.getBoundingClientRect();
    this.zoomTo(step > 0 ? this.scroller.zoomedIn() : this.scroller.zoomedOut(), { x: event.clientX - box.left, y: event.clientY - box.top });
  }

  // A zoom other than the one shown is set, so that zoom in at the most that the picture allows rewrites no zoom saved
  // above it (m5 image Call 8). Given a point of the viewport, the pointer of a Ctrl+wheel, the source point there keeps
  // its place.
  private zoomTo(zoom: number, at?: { x: number; y: number }): void {
    const scale = this.scroller.scale, viewport = this.scroller.element, canvas = this.canvas;
    if (scale === undefined || zoom === this.scroller.zoom) return;
    this.anchor = at && { x: (viewport.scrollLeft + at.x - canvas.offsetLeft) / scale, y: (viewport.scrollTop + at.y - canvas.offsetTop) / scale, at };
    this.events.zoom(zoom);
  }

  // The source point of the anchor goes back under its point of the viewport, at the scale that the layout has just set.
  private keep({ x, y, at }: Anchor, dpr: number): void {
    const scale = this.scroller.scale!, canvas = this.canvas;
    scrollToOffset(this.scroller.element, canvas.offsetLeft + x * scale - at.x, canvas.offsetTop + y * scale - at.y, dpr);
  }

  // A press selects the square under it, or without Snap the squares from the pixel under it, and a drag the squares
  // from there to the pointer; a press for which dragImage gives nothing does nothing at all (m5 image Call 9). A press
  // of the main button inside a selection that can be dragged goes to the tab, which holds it from then on: the panel
  // does nothing with it, nor with the moves and the release after it, and no longer knows where the pointer is (m5
  // image Call 14). A press of the middle button, or of the main one with Space held, pans. On macOS a press of the main
  // button with Ctrl held is the secondary click, which starts nothing here, as on the sheet and on the map: the menu
  // event that follows it is the right-click.
  private press(event: PointerEvent): void {
    const input = this.input, picture = input?.picture;
    if (!input || !picture || this.selecting || this.handed || this.pan.panning || (MAC && event.ctrlKey && event.button === 0)) return;
    if (this.pan.press(event) || event.button !== 0) return;
    const pixel = this.pixelAt({ x: event.clientX, y: event.clientY }, picture), { selection, snap } = input.state;
    if (input.draggable && selection && covers(selection, pixel)) {
      this.handed = true;
      this.pointer = undefined;
      this.grab(event, pixel);
      return;
    }
    if (!dragImage(pixel, pixel, gridOf(picture, input.state), snap)) return;
    this.scroller.element.setPointerCapture(event.pointerId);
    this.selecting = pixel;
    this.selectAt(pixel);
  }

  // A release that the viewport did not see, outside the webview, shows as a move with no button down.
  private move(event: PointerEvent): void {
    if (this.handed) {
      if (event.buttons === 0) this.release();
      return;
    }
    this.pointer = { x: event.clientX, y: event.clientY };
    if (this.pan.move(event)) return;
    if (this.selecting && event.buttons === 0) this.release();
    else if (this.selecting) this.extend();
    else this.mark();
  }

  private release(): void {
    if (this.handed) {
      this.handed = false;
      return;
    }
    if (this.pan.release()) return;
    this.selecting = undefined;
    this.mark();
  }

  // A right-click outside the selection first selects what a press there selects, which is nothing where a press does
  // nothing; inside it, it keeps the selection. The menu of the picture then opens at the pointer, with the focus on the
  // viewport, as a press gives it, so that the arrows act on the picture once the menu closes (m5 image Calls 9 and 10).
  // One during a drag that selects, a press handed to the tab or a pan selects nothing and opens nothing, and the
  // browser's own menu stays shut either way, as on the sheet and the map.
  private rightClick(event: MouseEvent): void {
    event.preventDefault();
    const input = this.input, picture = input?.picture;
    if (!input || !picture || this.selecting || this.handed || this.pan.panning) return;
    const pixel = this.pixelAt({ x: event.clientX, y: event.clientY }, picture), selection = input.state.selection;
    this.scroller.element.focus({ preventScroll: true });
    if (!(selection && covers(selection, pixel))) this.selectAt(pixel);
    this.events.menu({ x: event.clientX, y: event.clientY });
  }

  // A scroll under a pointer that stays put, as by the wheel, brings another pixel under it, which a drag reaches and the
  // marks follow.
  private scrolled(): void {
    if (this.selecting) this.extend();
    else this.mark();
  }

  // The squares from the press to the pointer, selected anew only where they change.
  private extend(): void {
    const input = this.input, picture = input?.picture, from = this.selecting, pointer = this.pointer;
    if (!input || !picture || !from || !pointer) return;
    const selection = dragImage(from, this.pixelAt(pointer, picture), gridOf(picture, input.state), input.state.snap), now = input.state.selection;
    if (selection && !(now && sameSelection(now, selection))) this.events.select(selection, originOf(selection));
  }

  // What a press at a source pixel selects outside a selection, which a release before the pointer has gone 4 px from a
  // press handed to the tab selects as well (m5 image Calls 9 and 14).
  selectAt(pixel: Cell): void {
    const input = this.input, picture = input?.picture;
    if (!input || !picture) return;
    const selection = dragImage(pixel, pixel, gridOf(picture, input.state), input.state.snap);
    if (selection) this.events.select(selection, originOf(selection));
  }

  // The source pixel under a point of the window, which may lie off the picture.
  private pixelAt({ x, y }: { x: number; y: number }, { source }: Picture): Cell {
    const box = this.canvas.getBoundingClientRect();
    return { x: Math.floor((x - box.left) * source.width / box.width), y: Math.floor((y - box.top) * source.height / box.height) };
  }

  // The cursor says what a press would do (m5 design 2.2, m5 image Call 9). The viewport is locked wherever the pointer
  // is in it and a press there selects nothing, off the picture as on a square that does not lie wholly inside it, and
  // marked grab over a selection that can be dragged, also with Shift held, which has no part in a press here. The marks
  // follow the pointer while nothing is held, and stay as they were at the press through a drag, a press handed to the
  // tab or a pan, as those of the sheet and the map do (m5 Call 20).
  private mark(): void {
    const input = this.input, picture = input?.picture, pointer = this.pointer, viewport = this.scroller.element;
    if (!input || !picture || !pointer || this.selecting || this.handed || this.pan.panning) return;
    const pixel = this.pixelAt(pointer, picture), { selection, snap } = input.state;
    viewport.classList.toggle('locked', !dragImage(pixel, pixel, gridOf(picture, input.state), snap));
    viewport.classList.toggle('grab', input.draggable && !!selection && covers(selection, pixel));
  }

  // The arrows alone and with Shift alone move the selection or change its size by stepImage, and with nothing selected
  // select the first whole square in view, else the first of the picture; the viewport takes them, so that a picture
  // zoomed past Fit does not scroll as well, and brings the selection into view, as the sheet does. Every other key goes
  // on to the document, Alt with an arrow among them, as a grid of the Palette panel lets it go (m5 image Calls 9 and 10).
  // While a press handed to the tab is held, they leave the selection alone, so that the block the tab carries stays the
  // one it was pressed in.
  private key(event: KeyboardEvent): void {
    const step = ARROW_STEPS[event.key], input = this.input, picture = input?.picture;
    if (!step || !input || !picture || event.altKey || event.ctrlKey || event.metaKey || this.selecting || this.handed || this.pan.panning) return;
    event.preventDefault();
    event.stopPropagation();
    const grid = gridOf(picture, input.state), { selection, snap } = input.state;
    const next = selection ? stepImage(selection, step, grid, snap, event.shiftKey) : firstSquare(grid, this.inView(picture)) ?? firstSquare(grid, { x: 0, y: 0 });
    if (!next) return;
    this.follow = true;
    this.events.select(next, originOf(next));
  }

  // The source pixel nearest the top left of the view, from 0, 0 on: a square that it cuts short comes into view whole
  // once it is selected.
  private inView({ source }: Picture): Cell {
    const view = this.scroller.element.getBoundingClientRect(), box = this.canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.round((view.left - box.left) * source.width / box.width)),
      y: Math.max(0, Math.round((view.top - box.top) * source.height / box.height)),
    };
  }

  // Scrolls the least that brings a selection into view with its ring around it.
  private bringIntoView({ x, y, w, h }: ImageSelection, dpr: number): void {
    const scale = this.scroller.scale, canvas = this.canvas;
    if (scale === undefined) return;
    const margin = ringBands(8 * this.scroller.zoom, dpr).reach / dpr;
    scrollBoxIntoView(this.scroller.element, canvas.offsetLeft + x * scale - margin, canvas.offsetTop + y * scale - margin, 8 * w * scale + 2 * margin, 8 * h * scale + 2 * margin);
  }

  // zoom device pixels a source pixel: the picture fitted to the palette as an import gives it, or in its own colours with
  // their alpha, either over the chequered ground of the box where it is transparent; and a line on every eighth source
  // pixel from the grid's origin, none on the picture's edge, drawn as the sheet's grid where a source pixel has 2 device
  // pixels or more (m5 image Call 8, import fixes brief 1). A layout that changes none of these, as one for a selection,
  // leaves the canvas as it is.
  private draw(source: Pixels, input: ImagePanelInput): void {
    const { fitted, origin } = input.state;
    const image = fitted ? this.fittedImage(source, input) : this.ownImage(source), drawn = this.drawn;
    const canvas = this.canvas, zoom = this.scroller.zoom, width = source.width * zoom, height = source.height * zoom;
    if (drawn?.image === image && drawn.zoom === zoom && drawn.origin.x === origin.x && drawn.origin.y === origin.y) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const context = canvas.getContext('2d')!;
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    if (zoom >= 2) {
      context.fillStyle = GRID;
      for (let x = origin.x || 8; x < source.width; x += 8) context.fillRect(x * zoom, 0, 1, height);
      for (let y = origin.y || 8; y < source.height; y += 8) context.fillRect(0, y * zoom, width, 1);
    }
    this.drawn = { image, zoom, origin: { ...origin } };
  }

  // The ring's canvas is drawn from the picture's top left, ringMargin device pixels in, with the bands of a square of 8
  // source pixels at the zoom, as the sheet's ring has those of a sprite (m5 Call 18, m5 image Call 9).
  private drawRing(source: Pixels, selection: ImageSelection | undefined, dpr: number): void {
    const ring = this.ring, zoom = this.scroller.zoom, margin = ringMargin(dpr), square = 8 * zoom;
    const width = source.width * zoom + 2 * margin, height = source.height * zoom + 2 * margin;
    if (ring.width !== width || ring.height !== height) {
      ring.width = width;
      ring.height = height;
    }
    const context = ring.getContext('2d')!;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, height);
    if (!selection) return;
    context.setTransform(1, 0, 0, 1, margin, margin);
    selectionRing(context, { x: selection.x * zoom, y: selection.y * zoom, w: selection.w * square, h: selection.h * square }, ringBands(square, dpr), RING_MIDDLE);
  }

  // The picture as an import gives it: each pixel fitted to the palette through the picture's strip by the mapping
  // shows what its entry shows, opaque (m5 design 5.5, m5 image Call 8, import fixes brief 1, m6 Calls 11 and 12). A
  // pixel of an alpha under 128 takes the lowest transparent colour, else colour 0 (m6 Call 10). With Show Transparency
  // released the source's alpha decides: such a pixel shows nothing, so that the chequered ground shows there as it
  // does under the picture in its own colours. With it pressed the entry alone decides, as spr() draws: a pixel whose
  // entry is transparent shows nothing, an opaque one fitted to a transparent colour among them, and where no colour is
  // transparent a transparent pixel shows colour 0 (m6 Call 9).
  private fittedImage(source: Pixels, { palette, transparent, mapping, showTransparency }: ImagePanelInput): HTMLCanvasElement {
    const strip = pictureStrip(source), entries = stripEntries(strip, palette, mapping);
    const key = `${entries.join()}:${palette.join()}:${transparent.join()}:${showTransparency}`;
    if (this.fitted?.source !== source || this.fitted.key !== key) {
      const { values, clear } = fitPixels(source, palette, { mapping, strip, transparent });
      const shown = palette.map(paletteIndex), image = new PixelImage(source.width, source.height);
      for (let i = 0; i < values.length; i++) {
        if (showTransparency ? !transparent[values[i]] : clear[i] === 0) image.set(i % source.width, Math.floor(i / source.width), shown[values[i]]);
      }
      this.fitted = { source, key, image: image.done() };
    }
    return this.fitted.image;
  }

  // The picture in its own colours, with their alpha (m5 image Call 8).
  private ownImage(source: Pixels): HTMLCanvasElement {
    if (this.own?.source !== source) {
      const image = element('canvas');
      image.width = source.width;
      image.height = source.height;
      image.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(source.data), source.width, source.height), 0, 0);
      this.own = { source, image };
    }
    return this.own.image;
  }
}

// A segment of a strip shows a colour and keeps its tag, which names it for a screen reader as well.
function paintSegment(segment: HTMLElement, background: string, tag: string): void {
  segment.style.background = background;
  segment.dataset.tag = tag;
  segment.setAttribute('aria-label', tag);
}

// A button of the stepper is labelled with the value that a press gives; where it has none it is disabled, has no
// tooltip and is named by its group.
function stepTo(button: HTMLButtonElement, value: string | undefined, group: string): void {
  button.disabled = value === undefined;
  button.setAttribute('aria-label', value ?? group);
  if (value === undefined) button.removeAttribute('title');
  else button.title = value;
}
