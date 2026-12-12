import type { Pixels } from '../art/fit';
import { BOTTOM, LEFT, outlineOf, RIGHT, TOP } from '../art/outline';
import { element, px } from './dom';
import { RING_EDGE, RING_MIDDLE } from './draw';

// A dash is this many CSS px long, and the dashes move on by 1 CSS px each STEP_MS, so that they come round after STEPS
// steps (m6 brief 9).
const DASH = 4, STEPS = 2 * DASH, STEP_MS = 80;

// The pixels of the picture that show, from left, top up to right, bottom, at zoom device pixels a pixel.
export interface OutlineView { left: number; top: number; right: number; bottom: number; zoom: number; dpr: number }

// The stripes of the dashes, white and black by turns along x + y, in a tile that repeats after period device pixels.
function stripes(context: CanvasRenderingContext2D, period: number): CanvasPattern {
  const tile = element('canvas');
  tile.width = tile.height = period;
  const drawn = tile.getContext('2d')!;
  for (const [colour, half] of [[RING_MIDDLE, 0], [RING_EDGE, period / 2]] as const) {
    drawn.fillStyle = colour;
    for (let y = 0; y < period; y++) for (let i = 0; i < period / 2; i++) drawn.fillRect((half + i - y + period) % period, y, 1, 1);
  }
  return context.createPattern(tile, 'repeat')!;
}

// A moving dashed line just inside the edge of the pixels of a picture that take one colour of its strip, in the two
// colours of the selection's ring (m6 brief 9). It lies on a canvas of its own over the part of the picture that shows,
// whose element goes before the ring in the box of the picture. The line is worked out once for what shows, as a mask,
// and each step draws the stripes a little further on through it, so that a step takes as long for a thousand edges as
// for one. With the motion of VS Code reduced the dashes stand still.
export class PixelOutline {
  readonly element = element('canvas', 'outline');
  private readonly mask = element('canvas');
  // The sides outlined of each pixel of the picture, kept for the picture and the place in its strip; and what the mask
  // was made for, with the period of the dashes and how far the top left of the mask lies along them, in device pixels.
  private sides: { source: Pixels; at: number; of: Uint8Array } | undefined;
  private laid: { view: OutlineView; stripes: CanvasPattern; period: number; from: number } | undefined;
  private phase = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    this.element.setAttribute('aria-hidden', 'true');
    this.element.hidden = true;
  }

  // Outlines the pixels of source that take the colour at the place at of its strip, where they show.
  show(source: Pixels, strip: readonly number[], at: number, view: OutlineView): void {
    const known = this.sides?.source === source && this.sides.at === at, last = this.laid?.view;
    if (known && last && (Object.keys(view) as (keyof OutlineView)[]).every(key => view[key] === last[key])) return;
    if (!known) this.sides = { source, at, of: outlineOf(source, strip, at) };
    this.lay(source, this.sides!.of, view);
    this.paint();
    if (!document.body.classList.contains('vscode-reduce-motion')) {
      this.timer ??= setInterval(() => {
        this.phase = (this.phase + 1) % STEPS;
        this.paint();
      }, STEP_MS);
    }
  }

  // Nothing is outlined, and nothing is kept nor runs until the next show.
  end(): void {
    clearInterval(this.timer);
    this.timer = this.sides = this.laid = undefined;
    this.phase = 0;
    this.element.hidden = true;
    this.element.width = this.mask.width = 0;
  }

  // The canvas takes its static place at the picture's top left, as the ring does, and margins bring it to the part
  // that shows. The line is one CSS px wide in whole device pixels, or as wide as a pixel of the picture where that is
  // less.
  private lay({ width: across }: Pixels, sides: Uint8Array, view: OutlineView): void {
    const { left, top, right, bottom, zoom, dpr } = view, width = (right - left) * zoom, height = (bottom - top) * zoom;
    const period = 2 * Math.round(DASH * dpr), context = this.element.getContext('2d')!;
    this.laid = { view, stripes: this.laid?.period === period ? this.laid.stripes : stripes(context, period), period, from: (left + top) * zoom };
    this.element.hidden = width <= 0 || height <= 0;
    if (this.element.hidden) return;
    const { style } = this.element;
    style.margin = `${px(top * zoom / dpr)} 0 0 ${px(left * zoom / dpr)}`;
    style.width = px(width / dpr);
    style.height = px(height / dpr);
    this.element.width = this.mask.width = width;
    this.element.height = this.mask.height = height;
    const image = new ImageData(width, height), drawn = new Uint32Array(image.data.buffer), line = Math.min(zoom, Math.max(1, Math.round(dpr)));
    const fill = (from: number, w: number, h: number) => {
      for (let row = 0; row < h; row++) drawn.fill(0xffffffff, from + row * width, from + row * width + w);
    };
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const side = sides[y * across + x];
        if (side === 0) continue;
        const from = ((y - top) * width + x - left) * zoom;
        if (side & TOP) fill(from, zoom, line);
        if (side & BOTTOM) fill(from + (zoom - line) * width, zoom, line);
        if (side & LEFT) fill(from, line, zoom);
        if (side & RIGHT) fill(from + zoom - line, line, zoom);
      }
    }
    this.mask.getContext('2d')!.putImageData(image, 0, 0);
  }

  // The stripes, moved on by the phase, over the whole canvas, and then left only where the mask is. They lie by the
  // pixels of the picture and not by the canvas, so that a scroll moves the dashes with the picture.
  private paint(): void {
    if (!this.laid || this.element.hidden) return;
    const { stripes, period, from } = this.laid, { width, height } = this.element, context = this.element.getContext('2d')!;
    const shift = (from + Math.round(this.phase * period / STEPS)) % period;
    context.globalCompositeOperation = 'copy';
    context.setTransform(1, 0, 0, 1, -shift, 0);
    context.fillStyle = stripes;
    context.fillRect(shift, 0, width, height);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalCompositeOperation = 'destination-in';
    context.drawImage(this.mask, 0, 0);
  }
}
