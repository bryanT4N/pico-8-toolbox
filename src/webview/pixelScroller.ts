import type { ZoomSetting } from '../view/viewState';
import { fitZoom, MAX_ZOOM } from '../view/zoom';
import { element } from './dom';
import { scrollToOffset } from './draw';

type Point = { x: number; y: number };
type Size = { width: number; height: number };

// As on the map, the scroll is saved once it has been still this long.
const SCROLL_SAVE_MS = 200;

export interface PixelScrollerInput {
  zoom: ZoomSetting;
  // The room for the picture in CSS pixels, and its size in PICO-8 pixels.
  room: Size;
  size: Size;
  dpr: number;
  // The saved scroll, in PICO-8 pixels.
  scroll: Point;
}

// A picture of PICO-8 pixels in a scroller, as the Sprites and the Label tabs show theirs. The zoom counts device pixels
// a PICO-8 pixel: at Fit the largest whole number at which the picture fits its room, else the number set, past which
// the scroller scrolls. The scroll is saved in PICO-8 pixels, which keep their place through a change of zoom or of
// devicePixelRatio.
export class PixelScroller {
  readonly element = element('div', 'scroller');
  // Device pixels per PICO-8 pixel, as shown.
  zoom = 1;
  // CSS pixels per PICO-8 pixel at the last layout, and none before the first.
  scale: number | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  // picture is the element in the scroller that the picture fills.
  constructor(private readonly picture: HTMLElement, save: (scroll: Point) => void) {
    this.element.addEventListener('scroll', () => {
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => {
        if (this.scale) save({ x: this.element.scrollLeft / this.scale, y: this.element.scrollTop / this.scale });
      }, SCROLL_SAVE_MS);
    });
  }

  zoomedOut(): number {
    return Math.max(1, this.zoom - 1);
  }

  zoomedIn(): number {
    return Math.min(MAX_ZOOM, this.zoom + 1);
  }

  // The room of the scroller less the padding of box, which holds the picture.
  room(box: HTMLElement): Size {
    const padding = getComputedStyle(box);
    return {
      width: this.element.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight),
      height: this.element.clientHeight - parseFloat(padding.paddingTop) - parseFloat(padding.paddingBottom),
    };
  }

  // resize sizes the picture at the new scale, in CSS pixels per PICO-8 pixel. A change of zoom calls keep, which brings
  // what it keeps into view, or without it keeps the point of the picture in the middle of the view.
  layout(input: PixelScrollerInput, resize: (scale: number) => void, keep?: () => void): void {
    const { element: scroller, picture } = this;
    this.zoom = input.zoom === 'fit' ? fitZoom(input.room, input.size, input.dpr) : input.zoom;
    const scale = this.zoom / input.dpr, before = this.scale;
    const middle = before !== undefined && before !== scale ? {
      x: (scroller.scrollLeft + scroller.clientWidth / 2 - picture.offsetLeft) / before,
      y: (scroller.scrollTop + scroller.clientHeight / 2 - picture.offsetTop) / before,
    } : undefined;
    this.scale = scale;
    resize(scale);
    if (before === undefined && input.zoom !== 'fit') {
      // VS Code builds the view again when its tab is shown again, and the view opens where the picture was scrolled.
      scrollToOffset(scroller, input.scroll.x * scale, input.scroll.y * scale, input.dpr);
    } else if (middle && keep) {
      keep();
    } else if (middle) {
      const left = picture.offsetLeft + middle.x * scale - scroller.clientWidth / 2;
      const top = picture.offsetTop + middle.y * scale - scroller.clientHeight / 2;
      scrollToOffset(scroller, left, top, input.dpr);
    }
  }

  dispose(): void {
    clearTimeout(this.saveTimer);
  }
}
