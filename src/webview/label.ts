import type { LabelData, WebviewStrings } from '../view/protocol';
import { fromBase64, paintScaled, PixelImage, zoomSelect } from './draw';

const LABEL_ZOOMS: readonly number[] = [2, 3, 4];

function labelImage(indexes: Uint8Array): HTMLCanvasElement {
  const image = new PixelImage(128, 128);
  for (let i = 0; i < 128 * 128; i++) image.set(i & 127, i >> 7, indexes[i]);
  return image.done();
}

export class LabelTab {
  readonly element = document.createElement('div');
  private readonly controls = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly image = document.createElement('img');
  private readonly message = document.createElement('p');
  private source: { data: string; canvas: HTMLCanvasElement } | undefined;
  private zoom: number;

  constructor(strings: WebviewStrings, initial: { zoom: number }, events: { zoom(zoom: number): void }) {
    this.zoom = initial.zoom;
    this.controls.className = 'controls';
    this.controls.append(zoomSelect(LABEL_ZOOMS, initial.zoom, strings.zoom, events.zoom));
    this.image.alt = '';
    this.image.addEventListener('load', () => this.fitImage());
    this.message.className = 'message';
    this.message.textContent = strings.noLabel;
    const scroll = document.createElement('div');
    scroll.className = 'scroll';
    scroll.append(this.canvas, this.image, this.message);
    this.element.className = 'tab label';
    this.element.append(this.controls, scroll);
  }

  render(input: { label: LabelData; zoom: number }): void {
    const { label, zoom } = input;
    this.zoom = zoom;
    this.controls.hidden = label.kind !== 'indexes' && label.kind !== 'image';
    this.canvas.hidden = label.kind !== 'indexes';
    this.image.hidden = label.kind !== 'image';
    this.message.hidden = label.kind !== 'none';
    if (label.kind === 'indexes') {
      if (this.source?.data !== label.data) this.source = { data: label.data, canvas: labelImage(fromBase64(label.data)) };
      paintScaled(this.canvas, this.source.canvas, zoom);
    } else if (label.kind === 'image') {
      if (this.image.getAttribute('src') !== label.dataUri) this.image.src = label.dataUri;
      this.fitImage();
    }
  }

  private fitImage(): void {
    if (this.image.naturalWidth > 0) this.image.width = this.image.naturalWidth * this.zoom;
  }
}
