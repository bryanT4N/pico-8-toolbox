import type { SharedRegion } from '../cart/cart';
import type { Rect, WebviewStrings } from '../view/protocol';
import type { ZoomSetting } from '../view/viewState';
import { FIRST_SHARED_SPRITE, spriteFlags, spritePixel } from '../cart/memory';
import { format } from '../view/describe';
import { outline, paintScaled, PixelImage, scrollBoxIntoView, themeColour, zoomSelect } from './draw';

const SPRITE_ZOOMS: readonly number[] = [2, 3, 4, 6, 8];
const DEFAULT_ZOOM = 4;

const zoomOf = (zoom: ZoomSetting) => (zoom === 'fit' ? DEFAULT_ZOOM : zoom);

// The shared sprites are map rows 32–63 when the shared region is the map.
export function spriteSelectable(sprite: number, shared: SharedRegion): boolean {
  return shared !== 'map' || sprite < FIRST_SHARED_SPRITE;
}

export interface SpriteTabInput {
  memory: Uint8Array;
  shared: SharedRegion;
  selection: Rect | undefined;
  zoom: ZoomSetting;
}

export interface SpriteTabEvents {
  zoom(zoom: number): void;
  select(selection: Rect): void;
}

function sheetImage(memory: Uint8Array, showFlags: boolean): HTMLCanvasElement {
  const image = new PixelImage(128, 128);
  for (let sprite = 0; sprite < 256; sprite++) {
    const left = (sprite & 15) * 8, top = (sprite >> 4) * 8;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) image.set(left + x, top + y, spritePixel(memory, sprite, x, y));
    if (!showFlags) continue;
    const flags = spriteFlags(memory, sprite);
    for (let i = 0; i < 8; i++) image.set(left + i, top + 7, (flags >> i) & 1 ? 8 + i : 0);
  }
  return image.done();
}

export class SpriteTab {
  readonly element = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly scroll = document.createElement('div');
  private readonly hover = document.createElement('span');
  private input: SpriteTabInput | undefined;
  private showFlags = false;
  private sheet: { memory: Uint8Array; showFlags: boolean; canvas: HTMLCanvasElement } | undefined;

  constructor(strings: WebviewStrings, initial: { zoom: ZoomSetting }, events: SpriteTabEvents) {
    const flags = document.createElement('input');
    flags.type = 'checkbox';
    flags.addEventListener('change', () => {
      this.showFlags = flags.checked;
      if (this.input) this.render(this.input);
    });
    const flagsLabel = document.createElement('label');
    flagsLabel.append(flags, ' ' + strings.flags);

    const controls = document.createElement('div');
    controls.className = 'controls';
    this.hover.className = 'hover';
    controls.append(zoomSelect(SPRITE_ZOOMS, zoomOf(initial.zoom), strings.zoom, events.zoom), flagsLabel, this.hover);

    this.scroll.className = 'scroll';
    this.scroll.append(this.canvas);
    this.element.className = 'pane sprites';
    this.element.append(controls, this.scroll);

    this.canvas.addEventListener('mousemove', e => {
      const sprite = this.spriteAt(e);
      this.hover.textContent = sprite === undefined ? '' : format(strings.sprite, sprite);
    });
    this.canvas.addEventListener('mouseleave', () => { this.hover.textContent = ''; });
    this.canvas.addEventListener('click', e => {
      const sprite = this.spriteAt(e);
      if (sprite !== undefined && this.input && spriteSelectable(sprite, this.input.shared)) events.select({ x: sprite % 16, y: sprite >> 4, w: 1, h: 1 });
    });
  }

  tools(): HTMLElement[] {
    return [];
  }

  render(input: SpriteTabInput): void {
    this.input = input;
    if (!this.sheet || this.sheet.memory !== input.memory || this.sheet.showFlags !== this.showFlags) {
      this.sheet = { memory: input.memory, showFlags: this.showFlags, canvas: sheetImage(input.memory, this.showFlags) };
    }
    const zoom = zoomOf(input.zoom), cell = 8 * zoom, size = 128 * zoom;
    const context = paintScaled(this.canvas, this.sheet.canvas, zoom);
    if (zoom >= 3) {
      context.fillStyle = 'rgba(128, 128, 128, 0.5)';
      for (let k = 1; k < 16; k++) {
        context.fillRect(k * cell, 0, 1, size);
        context.fillRect(0, k * cell, size, 1);
      }
    }
    if (input.shared === 'map') {
      context.globalAlpha = 0.75;
      context.fillStyle = themeColour('--vscode-editor-background', '#1f1f1f');
      const top = (FIRST_SHARED_SPRITE >> 4) * cell;
      context.fillRect(0, top, size, size - top);
      context.globalAlpha = 1;
    }
    const selection = input.selection;
    if (selection) outline(context, selection.x * cell, selection.y * cell, selection.w * cell, selection.h * cell);
  }

  scrollToSelected(): void {
    const input = this.input;
    if (!input?.selection) return;
    const { x, y, w, h } = input.selection;
    const cell = 8 * zoomOf(input.zoom);
    const { offsetLeft, offsetTop } = this.canvas;
    scrollBoxIntoView(this.scroll, offsetLeft + x * cell, offsetTop + y * cell, w * cell, h * cell);
  }

  dispose(): void {}

  private spriteAt(e: MouseEvent): number | undefined {
    if (!this.input) return undefined;
    const rect = this.canvas.getBoundingClientRect();
    const zoom = zoomOf(this.input.zoom);
    const column = Math.floor((e.clientX - rect.left) / (8 * zoom));
    const row = Math.floor((e.clientY - rect.top) / (8 * zoom));
    return column >= 0 && column < 16 && row >= 0 && row < 16 ? row * 16 + column : undefined;
  }
}
