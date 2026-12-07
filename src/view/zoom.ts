import { MAP_ROWS } from '../cart/parts';

// A zoom counts device pixels per PICO-8 pixel, so that from 1 up each PICO-8 pixel covers whole device pixels. An
// area is in CSS pixels, each of them dpr device pixels.
export const MAP_LEVELS: readonly number[] = [0.5, 1, 2, 3, 4, 6, 8];

// The most device pixels per PICO-8 pixel of the sprite sheet and the label, at Fit too.
export const MAX_ZOOM = 16;

type Size = { width: number; height: number };

export function fitZoom(area: Size, content: Size, dpr: number): number {
  return Math.max(1, Math.min(MAX_ZOOM, Math.floor(Math.min(area.width * dpr / content.width, area.height * dpr / content.height))));
}

// Fit fits every row of the map under every use, so that the level it gives does not change with the uses (m5 Call 22).
export function mapFitLevel(area: Size, dpr: number): number {
  const fits = (level: number) => 1024 * level / dpr <= area.width && MAP_ROWS * 8 * level / dpr <= area.height;
  return MAP_LEVELS.filter(fits).pop() ?? MAP_LEVELS[0];
}

export function nearestLevel(levels: readonly number[], value: number): number {
  return levels.reduce((nearest, level) => (Math.abs(level - value) < Math.abs(nearest - value) ? level : nearest));
}

export function zoomPercent(k: number, dpr: number): string {
  return Math.round(k / dpr * 100) + '%';
}
