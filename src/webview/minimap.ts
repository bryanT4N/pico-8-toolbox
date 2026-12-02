import { clamp, element, px } from './dom';

// A part of the map, in fractions of its width and height.
export interface MapPart { left: number; top: number; right: number; bottom: number }

// The compact form, for a short view, has no caption and less padding.
export type MinimapForm = 'wide' | 'narrow' | 'compact';

// CSS px a map cell.
const CELL: Record<MinimapForm, number> = { wide: 2, narrow: 1.5, compact: 1 };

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
  private painted: HTMLCanvasElement | undefined;
  private dragging = false;

  // centre takes a point of the map in fractions of its width and height.
  constructor(centre: (x: number, y: number) => void) {
    const picture = element('div', 'mmimg', this.canvas, this.frame);
    this.element.append(picture, this.caption);
    const jump = (event: PointerEvent) => {
      const box = this.canvas.getBoundingClientRect();
      centre(clamp((event.clientX - box.left) / box.width, 0, 1), clamp((event.clientY - box.top) / box.height, 0, 1));
    };
    const release = () => { this.dragging = false; };
    picture.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      picture.setPointerCapture(event.pointerId);
      this.dragging = true;
      jump(event);
    });
    picture.addEventListener('pointermove', event => {
      // A release that the minimap did not see, outside the webview, shows as a move with no button down.
      if (this.dragging && event.buttons === 0) release();
      else if (this.dragging) jump(event);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) picture.addEventListener(type, release);
  }

  // The canvas is painted again only for another image or size.
  paint(image: HTMLCanvasElement, rows: number, form: MinimapForm, dpr: number): void {
    this.element.classList.toggle('compact', form === 'compact');
    this.caption.hidden = form === 'compact';
    const cell = CELL[form], canvas = this.canvas, width = Math.round(128 * cell * dpr), height = Math.round(rows * cell * dpr);
    this.width = 128 * cell;
    this.height = rows * cell;
    canvas.style.width = px(this.width);
    canvas.style.height = px(this.height);
    if (this.painted === image && canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    this.painted = image;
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
