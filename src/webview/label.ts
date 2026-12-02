import type { LabelData, WebviewStrings } from '../view/protocol';
import type { ViewState, ZoomSetting } from '../view/viewState';
import { format } from '../view/describe';
import { zoomPercent } from '../view/zoom';
import { element, icon, px } from './dom';
import { fromBase64, PixelImage } from './draw';
import { PixelScroller } from './pixelScroller';
import { zoomTools, ZoomTools } from './tools';

// A label that cannot be read shows as a notice, and never comes here.
export interface LabelTabInput {
  label: Exclude<LabelData, { kind: 'unreadable' }>;
  state: ViewState['label'];
  dpr: number;
}

// scroll is in pixels of the label.
export interface LabelTabEvents {
  zoom(zoom: ZoomSetting): void;
  scroll(scroll: { x: number; y: number }): void;
  run(): void;
}

function labelImage(indexes: Uint8Array): HTMLCanvasElement {
  const image = new PixelImage(128, 128);
  for (let i = 0; i < 128 * 128; i++) image.set(i & 127, i >> 7, indexes[i]);
  return image.done();
}

// The label of a .p8, or the whole cart image of a .p8.png, fitted as the sprite sheet is; or, for a cart without a label,
// the steps that take one.
export class LabelTab {
  readonly element = element('div', 'pane label');
  private readonly strings: WebviewStrings;
  private readonly zoomTools: ZoomTools;
  private readonly scroller: PixelScroller;
  private readonly box = element('div', 'labelbox');
  private readonly canvas = element('canvas');
  private readonly caption = element('span', 'labelcap');
  private readonly empty: HTMLElement;
  private readonly resize = new ResizeObserver(() => this.layout());
  private input: LabelTabInput | undefined;
  // What the canvas draws, and the data it was made from.
  private picture: { key: string; image: HTMLCanvasElement | HTMLImageElement } | undefined;

  constructor(strings: WebviewStrings, content: HTMLElement, events: LabelTabEvents) {
    this.strings = strings;
    this.zoomTools = zoomTools(strings, {
      zoomOut: () => events.zoom(this.scroller.zoomedOut()),
      zoomIn: () => events.zoom(this.scroller.zoomedIn()),
      fit: () => events.zoom('fit'),
    });
    this.scroller = new PixelScroller(this.canvas, scroll => events.scroll(scroll));
    this.box.append(this.canvas, this.caption);
    this.scroller.element.append(this.box);

    const steps = [strings.labelStep1, strings.labelStep2, strings.labelStep3]
      .map((step, i) => element('li', 'step', element('span', 'num', String(i + 1)), element('span', '', step)));
    const run = element('button', 'btn', icon('play'), strings.runInPico8);
    run.addEventListener('click', () => events.run());
    this.empty = element('div', 'notice', element('div', 'nframe', icon('camera')), element('h2', 'ntitle', strings.noLabelTitle),
      element('ol', 'steps', ...steps), run, element('p', 'nnote', strings.exportsNeedLabel));
    this.element.append(this.scroller.element, this.empty);
    this.resize.observe(content);
  }

  tools(): HTMLElement[] {
    return [this.zoomTools.element];
  }

  render(input: LabelTabInput): void {
    this.input = input;
    const { label } = input;
    this.scroller.element.hidden = label.kind === 'none';
    this.empty.hidden = label.kind !== 'none';
    if (label.kind === 'indexes' && this.picture?.key !== label.data) {
      this.picture = { key: label.data, image: labelImage(fromBase64(label.data)) };
    } else if (label.kind === 'image' && this.picture?.key !== label.dataUri) {
      const image = new Image();
      // The image of a .p8.png has its size once it has loaded, after the render that showed it.
      image.addEventListener('load', () => this.layout());
      image.src = label.dataUri;
      this.picture = { key: label.dataUri, image };
    }
    this.layout();
  }

  dispose(): void {
    this.resize.disconnect();
    this.scroller.dispose();
  }

  // The fit leaves room for the caption under the picture. A picture without a size yet, an image that has not loaded,
  // shows nothing, and no zoom; the zoom keeps its room in the header, since a header of another height would resize the
  // content, which this layout follows, inside the ResizeObserver callback that may have called it.
  private layout(): void {
    const { input, picture } = this;
    if (!input || input.label.kind === 'none' || !picture || this.element.hidden) return;
    const { image } = picture;
    const size = image instanceof HTMLImageElement ? { width: image.naturalWidth, height: image.naturalHeight } : { width: image.width, height: image.height };
    this.box.hidden = size.width === 0;
    this.zoomTools.element.classList.toggle('waiting', size.width === 0);
    if (size.width === 0) return;
    const { state, dpr } = input;
    this.caption.textContent = format(this.strings.size, size.width, size.height);
    const room = this.scroller.room(this.box);
    room.height -= this.caption.getBoundingClientRect().height + parseFloat(getComputedStyle(this.box).rowGap);
    this.scroller.layout({ zoom: state.zoom, room, size, dpr, scroll: state.scroll }, scale => {
      this.zoomTools.show(zoomPercent(this.scroller.zoom, dpr), state.zoom === 'fit');
      this.draw(image, size.width, size.height);
      this.canvas.style.width = px(size.width * scale);
      this.canvas.style.height = px(size.height * scale);
    });
  }

  private draw(image: CanvasImageSource, width: number, height: number): void {
    const canvas = this.canvas, k = this.scroller.zoom;
    if (canvas.width !== width * k || canvas.height !== height * k) {
      canvas.width = width * k;
      canvas.height = height * k;
    }
    const context = canvas.getContext('2d')!;
    context.imageSmoothingEnabled = false;
    // The low bits of a cart image hold the cart, alpha too, so it is drawn on a clear canvas.
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  }
}
