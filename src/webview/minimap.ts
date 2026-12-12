import { MAP_ROWS } from '../cart/parts';
import { clamp, element, px } from './dom';
import { chequerPattern, chequerSquare, devicePixels, DIM } from './draw';

// A part of the map, in fractions of its width and height.
export interface MapPart { left: number; top: number; right: number; bottom: number }

// In a narrow content the minimap takes 1.5 CSS px a cell instead of 2, a caption on two lines and smaller margins. In a
// short view it takes the compact form, 1 CSS px a cell with no caption and less padding.
export interface MinimapForm { narrow: boolean; compact: boolean }

// The whole map, smoothed, with a frame over the part in view. A click or a drag on it centres the view there.
export class Minimap {
  readonly element = element('div', 'minimap');
  private readonly canvas = element('canvas');
  private readonly frame = element('div', 'mmframe');
  private readonly cells = element('span');
  private readonly size = element('span');
  private readonly caption = element('div', 'mmcap', this.cells, this.size);
  // The CSS size of the canvas.
  private width = 0;
  private height = 0;
  // What the canvas was painted from: ground is the side of a square of its chequered ground in device pixels, 0 for none.
  private painted: { image: HTMLCanvasElement; dimmed: string; ground: number } | undefined;
  private dragging = false;

  // centre takes a point of the map in fractions of its width and height.
  constructor(centre: (x: number, y: number) => void) {
    const picture = element('div', 'mmimg', this.canvas, this.frame);
    this.element.append(picture, this.caption);
    const jump = (event: PointerEvent) => {
      const box = this.canvas.getBoundingClientRect();
      centre(clamp((event.clientX - box.left) / box.width, 0, 1), clamp((event.clientY - box.top) / box.height, 0, 1));
    };
    // The minimap is held while it is pressed, which shows the closed hand (m5 Call 20).
    const hold = (held: boolean) => {
      this.dragging = held;
      this.element.classList.toggle('held', held);
    };
    const release = () => hold(false);
    picture.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      picture.setPointerCapture(event.pointerId);
      hold(true);
      jump(event);
    });
    picture.addEventListener('pointermove', event => {
      // A release that the minimap did not see, outside the webview, shows as a move with no button down.
      if (this.dragging && event.buttons === 0) release();
      else if (this.dragging) jump(event);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) picture.addEventListener(type, release);
  }

  // dimmed are the runs of rows that are not map, each its first and last row, which the minimap dims as the view does,
  // without the hatch (m5 Call 13). chequer lays the image over the chequered ground, which it leaves to show where it is
  // transparent, with Show Transparency pressed (m6 Call 9). The canvas is painted again only for another image, other
  // dimmed rows, another ground or another size.
  paint(image: HTMLCanvasElement, dimmed: readonly [number, number][], { narrow, compact }: MinimapForm, dpr: number, chequer: boolean): void {
    this.element.classList.toggle('narrow', narrow);
    this.element.classList.toggle('compact', compact);
    this.caption.hidden = compact;
    const cell = compact ? 1 : narrow ? 1.5 : 2, canvas = this.canvas, rows = dimmed.join(' ');
    this.width = 128 * cell;
    this.height = MAP_ROWS * cell;
    const { width, height } = devicePixels({ width: this.width, height: this.height }, dpr);
    canvas.style.width = px(this.width);
    canvas.style.height = px(this.height);
    const ground = chequer ? chequerSquare(dpr) : 0, painted = this.painted;
    if (painted?.image === image && painted.dimmed === rows && painted.ground === ground && canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    // Chromium 114, which the UI check runs as a stricter bound than the Chromium 122 of VS Code 1.90, overshoots when
    // it shrinks a large canvas at 'high': a map of grey bricks comes out lighter than its lightest brick. 'medium'
    // averages the pixels there, and Chromium 148 shrinks alike at 'medium' and 'high'.
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'medium';
    if (chequer) {
      context.fillStyle = chequerPattern(context, dpr);
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(image, 0, 0, width, height);
    const row = height / MAP_ROWS;
    context.fillStyle = DIM;
    for (const [first, last] of dimmed) context.fillRect(0, first * row, width, (last + 1 - first) * row);
    this.painted = { image, dimmed: rows, ground };
  }

  show(view: MapPart, cells: string, size: string): void {
    const left = clamp(view.left, 0, 1), top = clamp(view.top, 0, 1);
    Object.assign(this.frame.style, {
      left: px(left * this.width),
      top: px(top * this.height),
      width: px((clamp(view.right, 0, 1) - left) * this.width),
      height: px((clamp(view.bottom, 0, 1) - top) * this.height),
    });
    if (this.cells.textContent !== cells) this.cells.textContent = cells;
    if (this.size.textContent !== size) this.size.textContent = size;
  }
}
