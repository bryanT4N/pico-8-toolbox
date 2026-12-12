import type { Rect } from '../view/protocol';
import type { RingBands } from '../view/ring';
import { PALETTE } from '../cart/memory';

// The grid lines and the dimming of what the flag filter leaves out, over pixel art.
export const GRID = 'rgba(255,255,255,0.1)';
export const DIM = 'rgba(0,0,0,0.66)';
// The edges and the middle band of a selection ring, the same in every theme (m5 Call 18).
export const RING_EDGE = '#000000';
export const RING_MIDDLE = '#ffffff';

export class PixelImage {
  readonly canvas = document.createElement('canvas');
  private readonly image: ImageData;

  constructor(readonly width: number, readonly height: number, background?: number) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.image = new ImageData(width, height);
    if (background !== undefined) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) this.set(x, y, background);
  }

  set(x: number, y: number, colour: number): void {
    const rgb = PALETTE[colour];
    const at = 4 * (y * this.width + x);
    const data = this.image.data;
    data[at] = rgb >> 16;
    data[at + 1] = (rgb >> 8) & 0xff;
    data[at + 2] = rgb & 0xff;
    data[at + 3] = 0xff;
  }

  done(): HTMLCanvasElement {
    this.canvas.getContext('2d')!.putImageData(this.image, 0, 0);
    return this.canvas;
  }
}

// Diagonal lines 1 device pixel wide over the dimmed rows, a dark one and a light one in every 6, so that the hatching
// shows on light art and on black art alike.
export function hatchTile(): HTMLCanvasElement {
  const period = 6;
  const image = new ImageData(period, period);
  for (let y = 0; y < period; y++) {
    for (let x = 0; x < period; x++) {
      const phase = (x + y) % period;
      if (phase === 0) image.data.set([0, 0, 0, Math.round(0.55 * 255)], 4 * (y * period + x));
      else if (phase === period / 2) image.data.set([255, 255, 255, Math.round(0.12 * 255)], 4 * (y * period + x));
    }
  }
  const tile = document.createElement('canvas');
  tile.width = tile.height = period;
  tile.getContext('2d')!.putImageData(image, 0, 0);
  return tile;
}

// The chequered ground of the transparent colours, the one under the picture of an image in media/cart.css: squares of
// 8 CSS px, round(8·dpr) device pixels, of two greys, the lighter at the top left (m6 Call 9). preview.ts lays the same
// ground under the hover's picture.
const CHEQUER_SQUARE = 8;
const CHEQUER = ['#a0a0a0', '#808080'];
let chequerTile: HTMLCanvasElement | undefined;

// The side of a square of the ground in device pixels.
export const chequerSquare = (dpr: number) => Math.max(1, Math.round(CHEQUER_SQUARE * dpr));

// The ground as a pattern of the context, laid from the origin of the context's coordinates, so that it moves with what
// is drawn from there.
export function chequerPattern(context: CanvasRenderingContext2D, dpr: number): CanvasPattern {
  const square = chequerSquare(dpr);
  if (chequerTile?.width !== 2 * square) {
    chequerTile = document.createElement('canvas');
    chequerTile.width = chequerTile.height = 2 * square;
    const paint = chequerTile.getContext('2d')!;
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 2; x++) {
        paint.fillStyle = CHEQUER[(x + y) % 2];
        paint.fillRect(x * square, y * square, square, square);
      }
    }
  }
  return context.createPattern(chequerTile, 'repeat')!;
}

export function themeColour(variable: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(variable).trim() || fallback;
}

// A frame of the given thickness just inside the box.
export function frame(context: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, thickness: number): void {
  context.fillRect(x, y, w, thickness);
  context.fillRect(x, y + h - thickness, w, thickness);
  context.fillRect(x, y + thickness, thickness, h - 2 * thickness);
  context.fillRect(x + w - thickness, y + thickness, thickness, h - 2 * thickness);
}

// The width in device pixels of the edge of the map's highlight at k device pixels per PICO-8 pixel.
export const ringWidth = (k: number) => (k <= 1 ? 1 : 2);

// The three bands of the ring lie outside the box, which is in the context's coordinates, so that the art in it shows
// as it is; nothing clamps them, since the canvas of the ring has room for them past the art (m5 Call 18). middle is the
// colour of the middle band: white for a selection, the accent or the error colour for the frame of a landing.
export function selectionRing(context: CanvasRenderingContext2D, box: Rect, { edge, middle: width, reach }: RingBands, middle: string): void {
  context.fillStyle = RING_EDGE;
  frame(context, box.x - reach, box.y - reach, box.w + 2 * reach, box.h + 2 * reach, reach);
  context.fillStyle = middle;
  frame(context, box.x - edge - width, box.y - edge - width, box.w + 2 * (edge + width), box.h + 2 * (edge + width), width);
}

// The whole device pixels that a box of CSS px holds, so that a canvas of this size has no more pixels than its box.
export function devicePixels(box: { width: number; height: number }, dpr: number): { width: number; height: number } {
  return { width: Math.floor(box.width * dpr), height: Math.floor(box.height * dpr) };
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// The bytes that fromBase64 reads back, as the view sends the pixels of a block of the image (m5 image Calls 12 and 14).
// String.fromCharCode takes them in runs, since a call takes a limited number of arguments and a block can have 64 KB.
const BASE64_RUN = 0x2000;

export function toBase64(bytes: Uint8Array | Uint8ClampedArray): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += BASE64_RUN) binary += String.fromCharCode(...bytes.subarray(at, at + BASE64_RUN));
  return btoa(binary);
}

// Chromium 114, which the UI check runs as a stricter bound than the Chromium 122 of VS Code 1.90, floors a scroll offset
// to the grid of device pixels, where Chromium 148 rounds it to the nearest device pixel. A zoom or a rebuilt view that
// keeps a point in place reads the scroll back, and would move up and left there by up to a device pixel each time. The
// offset is rounded here and set a quarter of a device pixel past the grid, which both flooring and rounding bring back
// to the same device pixel.
export function scrollToOffset(scroll: HTMLElement, left: number, top: number, dpr: number): void {
  const onGrid = (offset: number) => (Math.round(offset * dpr) + 0.25) / dpr;
  scroll.scrollLeft = onGrid(left);
  scroll.scrollTop = onGrid(top);
}

// left and top are in the content coordinates of the scroll box, where its padding starts at 0.
export function scrollBoxIntoView(scroll: HTMLElement, left: number, top: number, width: number, height: number): void {
  if (left < scroll.scrollLeft) scroll.scrollLeft = left;
  else if (left + width > scroll.scrollLeft + scroll.clientWidth) scroll.scrollLeft = left + width - scroll.clientWidth;
  if (top < scroll.scrollTop) scroll.scrollTop = top;
  else if (top + height > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = top + height - scroll.clientHeight;
}

const SCROLL_SAVE_MS = 200;

// Saves the scroll of a scroller in units of unit() CSS px, which gives none before the first layout. A scroll is saved
// once it has been still for SCROLL_SAVE_MS, with the offsets read at its scroll event, since a scroller that a switch
// of tab has hidden by the time of the save reads 0.
export class ScrollSaver {
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly scroller: HTMLElement, private readonly unit: () => number | undefined,
    private readonly save: (scroll: { x: number; y: number }) => void) {
    scroller.addEventListener('scroll', () => {
      const scroll = this.read();
      if (!scroll) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => save(scroll), SCROLL_SAVE_MS);
    });
  }

  // A new unit changes what the offsets mean, and a layout that leaves them as they were brings no scroll event.
  saveNow(): void {
    const scroll = this.read();
    if (!scroll) return;
    clearTimeout(this.timer);
    this.save(scroll);
  }

  dispose(): void {
    clearTimeout(this.timer);
  }

  private read(): { x: number; y: number } | undefined {
    const size = this.unit();
    return size === undefined ? undefined : { x: this.scroller.scrollLeft / size, y: this.scroller.scrollTop / size };
  }
}
