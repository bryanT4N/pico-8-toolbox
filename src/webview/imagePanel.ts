import type { Pixels } from '../art/fit';
import type { WebviewStrings } from '../view/protocol';
import type { ViewState } from '../view/viewState';
import { fitPixels } from '../art/fit';
import { paletteIndex } from '../cart/palette';
import { ringMargin } from '../view/ring';
import { element, overflows, px } from './dom';
import { PixelImage } from './draw';
import { PixelScroller } from './pixelScroller';
import { panelFrame, PanelFrame } from './sheetPanel';

// The image last chosen in the view, decoded (m5 image Calls 3 and 4): the id of its choice, the file's name, the file
// as decoded, the scale found for it, the scale shown and the source picture at that scale.
export interface Picture { id: number; name: string; file: Pixels; found: number; scale: number; source: Pixels }

// toggle asks the host to expand or collapse the panel, and choose to open the dialog of Choose Image… (m5 image Calls 3
// and 6).
export interface ImageEvents {
  toggle(): void;
  choose(): void;
}

// picture is the image, once decoded, and state its settings; palette is the cart's current palette; shows and height
// are those of the body, which the tab lays out (m5 image Call 6); draggable says that a selection can be dragged onto
// the sheet, in a cart that can be written while the sheet shows (m5 image Call 14).
export interface ImagePanelInput {
  picture: Picture | undefined;
  state: ViewState['image'];
  palette: readonly number[];
  shows: boolean;
  height: number;
  dpr: number;
  draggable: boolean;
}

// The padding of the picture in the viewport, which holds the ring's margin, ringMargin device pixels, at every pixel
// ratio from 2/3 up; under that ratio the padding is the margin (m5 image Call 8).
const PADDING = 6;

// The panel Import from Image under the Palette panel (m5 design 5.1, 7.1): a header row with the title, the file's name
// once its picture shows and Choose Image… while the body shows, and a body that holds a line while no image is chosen,
// and with one a row for the tools over the viewport, a PixelScroller of the source picture at Fit (m5 image Calls 7
// and 8).
export class ImagePanel {
  readonly element: HTMLElement;
  readonly head: HTMLElement;
  readonly body: HTMLElement;
  private readonly frame: PanelFrame;
  private readonly name = element('span', 'pfile');
  private readonly choose: HTMLButtonElement;
  private readonly empty: HTMLElement;
  private readonly tools = element('div', 'itools');
  private readonly scroller: PixelScroller;
  private readonly box = element('div', 'ibox');
  private readonly canvas = element('canvas');
  // The source picture fitted to a palette, kept for the picture and the palette it was made from, so that the fit is made
  // again only when either changes (m5 image Call 5), and the fitted picture that the canvas holds.
  private fitted: { source: Pixels; palette: string; image: HTMLCanvasElement } | undefined;
  private drawn: HTMLCanvasElement | undefined;

  constructor(strings: WebviewStrings, events: ImageEvents) {
    this.frame = panelFrame(strings.importFromImage, () => events.toggle(), this.name);
    this.element = this.frame.element;
    this.element.classList.add('image');
    this.head = this.frame.head;
    this.body = this.frame.body;
    this.choose = element('button', 'lbtn', strings.chooseImage);
    this.choose.addEventListener('click', () => events.choose());
    this.frame.controls.append(this.choose);
    this.empty = element('div', 'pempty', strings.imageFormats);
    // The picture shows at Fit, and its scroll is not saved.
    this.scroller = new PixelScroller(this.canvas, () => undefined);
    this.box.append(this.canvas);
    this.scroller.element.append(this.box);
    this.body.append(this.empty, this.tools, this.scroller.element);
  }

  // The name keeps its words in data-text, and is measured after each show, which the tab makes each time it lays itself
  // out, as at a new width or a new font.
  show(input: ImagePanelInput): void {
    const { picture, shows, height } = input;
    this.frame.show(shows);
    this.choose.hidden = !shows;
    this.name.hidden = picture === undefined;
    this.name.textContent = picture?.name ?? '';
    this.name.dataset.text = picture?.name ?? '';
    this.body.style.height = px(height);
    this.empty.hidden = picture !== undefined;
    this.tools.hidden = picture === undefined;
    this.scroller.element.hidden = picture === undefined;
    if (shows && picture) this.layout(picture, input);
    this.fit();
  }

  // The scroller's listeners outlive the panel's elements.
  dispose(): void {
    this.scroller.dispose();
  }

  // The file's name ends in an ellipsis where the header row is too narrow for it, and has its words as its tooltip only
  // then, as a line of the info bar (m5 image Call 7).
  private fit(): void {
    if (overflows(this.name)) this.name.title = this.name.dataset.text ?? '';
    else this.name.removeAttribute('title');
  }

  // The source picture at Fit, the largest whole zoom at which it fits the viewport inside its padding (m5 image Call 8).
  private layout({ source }: Picture, { state, palette, dpr }: ImagePanelInput): void {
    this.box.style.padding = px(Math.max(PADDING, ringMargin(dpr) / dpr));
    this.scroller.layout({ zoom: 'fit', room: this.scroller.room(this.box), size: source, dpr, scroll: state.scroll }, scale => {
      this.draw(source, palette);
      this.canvas.style.width = px(source.width * scale);
      this.canvas.style.height = px(source.height * scale);
    });
  }

  // zoom device pixels a source pixel, each the colour that its entry shows. A layout that changes neither the fitted
  // picture nor the zoom, as one for a selection, leaves the canvas as it is.
  private draw(source: Pixels, palette: readonly number[]): void {
    const image = this.fittedImage(source, palette), canvas = this.canvas, k = this.scroller.zoom, width = source.width * k, height = source.height * k;
    if (this.drawn === image && canvas.width === width && canvas.height === height) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const context = canvas.getContext('2d')!;
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0, width, height);
    this.drawn = image;
  }

  // The picture as an import gives it: each pixel fitted to the palette shows what its entry shows, a transparent one
  // what entry 0 shows, opaque everywhere (m5 design 5.5, m5 image Call 8).
  private fittedImage(source: Pixels, palette: readonly number[]): HTMLCanvasElement {
    const key = palette.join();
    if (this.fitted?.source !== source || this.fitted.palette !== key) {
      const { values } = fitPixels(source, palette), shown = palette.map(paletteIndex), image = new PixelImage(source.width, source.height);
      for (let i = 0; i < values.length; i++) image.set(i % source.width, Math.floor(i / source.width), shown[values[i]]);
      this.fitted = { source, palette: key, image: image.done() };
    }
    return this.fitted.image;
  }
}
