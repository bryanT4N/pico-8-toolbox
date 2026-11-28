import { PALETTE } from '../cart/memory';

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

export function paintScaled(target: HTMLCanvasElement, source: HTMLCanvasElement, zoom: number): CanvasRenderingContext2D {
  const width = Math.round(source.width * zoom);
  const height = Math.round(source.height * zoom);
  if (target.width !== width) target.width = width;
  if (target.height !== height) target.height = height;
  const context = target.getContext('2d')!;
  context.imageSmoothingEnabled = false;
  context.clearRect(0, 0, width, height);
  context.drawImage(source, 0, 0, width, height);
  return context;
}

export function themeColour(variable: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(variable).trim() || fallback;
}

export function outline(context: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  context.strokeStyle = themeColour('--vscode-focusBorder', '#007fd4');
  context.lineWidth = 2;
  context.strokeRect(x + 1, y + 1, size - 2, size - 2);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// left and top are in the content coordinates of the scroll box, where its padding starts at 0.
export function scrollBoxIntoView(scroll: HTMLElement, left: number, top: number, width: number, height: number): void {
  if (left < scroll.scrollLeft) scroll.scrollLeft = left;
  else if (left + width > scroll.scrollLeft + scroll.clientWidth) scroll.scrollLeft = left + width - scroll.clientWidth;
  if (top < scroll.scrollTop) scroll.scrollTop = top;
  else if (top + height > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = top + height - scroll.clientHeight;
}

export function format(template: string, ...values: (string | number)[]): string {
  return template.replace(/\{(\d+)\}/g, (match, index: string) => (Number(index) < values.length ? String(values[Number(index)]) : match));
}

export function zoomSelect(zooms: readonly number[], value: number, label: string, onChange: (zoom: number) => void): HTMLElement {
  const wrapper = document.createElement('label');
  const select = document.createElement('select');
  for (const zoom of zooms) select.add(new Option(`${zoom}×`, String(zoom), false, zoom === value));
  select.addEventListener('change', () => onChange(Number(select.value)));
  wrapper.append(label + ' ', select);
  return wrapper;
}
