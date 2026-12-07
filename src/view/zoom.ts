import type { ZoomSetting } from './viewState';
import { MAP_ROWS } from '../cart/parts';

// A zoom counts device pixels per PICO-8 pixel, so that from 1 up each PICO-8 pixel covers whole device pixels. An
// area is in CSS pixels, each of them dpr device pixels.
export const MAP_LEVELS: readonly number[] = [0.5, 1, 2, 3, 4, 6, 8];

// The most device pixels per PICO-8 pixel of the sprite sheet and the label, at Fit too.
export const MAX_ZOOM = 16;

// The sprite sheet, in PICO-8 pixels.
export const SHEET = { width: 128, height: 128 };

type Size = { width: number; height: number };

// The sheet as the Sprites tab shows it: whether it shows, at which zoom, and the height of its area in CSS px.
export interface SheetLayout { shows: boolean; zoom: number; height: number }

export function fitZoom(area: Size, content: Size, dpr: number): number {
  return Math.max(1, Math.min(MAX_ZOOM, Math.floor(Math.min(area.width * dpr / content.width, area.height * dpr / content.height))));
}

// The sheet in the room that the panels under it leave (m5 palette Call 11). pane is the Sprites pane, panels the
// heights of their header rows and expanded bodies, and padding that of the sheet's box, all in CSS px. The sheet shows
// where the room, less the padding, holds it at zoom 1, and Fit is the largest whole zoom at which it fits there. The
// area is as high as the box at the zoom shown, or as the room where the box is higher, and then scrolls inside itself;
// where the sheet does not show, the area takes no room.
export function sheetLayout(pane: Size, panels: number, padding: Size, zoom: ZoomSetting, dpr: number): SheetLayout {
  const room = pane.height - panels, inside = { width: pane.width - padding.width, height: room - padding.height };
  const shows = Math.min(inside.width * dpr / SHEET.width, inside.height * dpr / SHEET.height) >= 1;
  const shown = zoom === 'fit' ? fitZoom(inside, SHEET, dpr) : zoom;
  return { shows, zoom: shown, height: shows ? Math.min(padding.height + SHEET.height * shown / dpr, room) : 0 };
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
