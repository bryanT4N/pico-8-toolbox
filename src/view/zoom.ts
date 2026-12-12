import type { SheetPanel } from './protocol';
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

// most is MAX_ZOOM unless a picture allows less (mostZoom).
export function fitZoom(area: Size, content: Size, dpr: number, most = MAX_ZOOM): number {
  return Math.max(1, Math.min(most, Math.floor(Math.min(area.width * dpr / content.width, area.height * dpr / content.height))));
}

// The picture of an image shows on one canvas, so past 128 pixels a side its zoom goes only as far as its longer side
// has 2048 device pixels or fewer, and to 1 at least (m5 image Call 8).
export function mostZoom(picture: Size): number {
  return Math.max(1, Math.min(MAX_ZOOM, Math.floor(2048 / Math.max(picture.width, picture.height))));
}

// The sheet in the room that the panels under it leave (m5 palette Call 11). pane is the Sprites pane, panels what their
// header rows and the bodies that show keep from it (stackLayout), and padding that of the sheet's box, all in CSS px.
// The sheet shows where the room, less the padding, holds it at zoom 1, and Fit is the largest whole zoom at which it
// fits there. The area is as high as the box at the zoom shown, or as the room where the box is higher, and then scrolls
// inside itself; where the sheet does not show, the area takes no room.
export function sheetLayout(pane: Size, panels: number, padding: Size, zoom: ZoomSetting, dpr: number): SheetLayout {
  const room = pane.height - panels, inside = { width: pane.width - padding.width, height: room - padding.height };
  const shows = Math.min(inside.width * dpr / SHEET.width, inside.height * dpr / SHEET.height) >= 1;
  const shown = zoom === 'fit' ? fitZoom(inside, SHEET, dpr) : zoom;
  return { shows, zoom: shown, height: shows ? Math.min(padding.height + SHEET.height * shown / dpr, room) : 0 };
}

// The heights of the stack of the Sprites tab, in CSS px (m5 image Call 6): a header row of each panel, the body of
// Palette, the line of the image's body while no image is chosen, and the row that stands in the sheet's place where it
// has no room.
export const PANEL_HEAD = 22, PALETTE_BODY = 174, IMAGE_LINE = 24, NO_ROOM_ROW = 24;

// The rows over the picture of an image, its tools and the two strips of its colours, with the room under them, as
// media/cart.css lays them (m6 brief 9).
export const IMAGE_ROWS = 107;

// The least that the image's body keeps from the sheet with an image: the rows, and the picture at the height that m5
// design 7.1 gives it, 200 px or 30 % of the pane less a row of tools of 30 px, so that the rows take no room from it
// (m6 brief 9).
export const imageLeast = (pane: number) => Math.max(200, 0.3 * pane) - 30 + IMAGE_ROWS;

// shown: the panels whose bodies show, Palette before the image. panels: what sheetLayout takes from the pane, the two
// header rows and what the shown bodies keep.
export interface StackLayout { shown: SheetPanel[]; panels: number }

// What a body keeps from the sheet.
const kept = (panel: SheetPanel, pane: number, image: boolean) => (panel === 'palette' ? PALETTE_BODY : image ? imageLeast(pane) : IMAGE_LINE);

// The bodies of the expanded panels show where the two header rows, the row of the sheet and what those bodies keep fit
// the pane; else the body of the panel expanded last, the last in expanded, shows alone, and the other panel shows its
// header row alone (m5 design 7.1, m5 image Call 6). This says which bodies show before any of them is laid out, so it
// goes by the heights above, which the stylesheet gives the rows and the bodies, and not by those of the page.
export function stackLayout(pane: number, expanded: readonly SheetPanel[], image: boolean): StackLayout {
  const keeps = (panels: readonly SheetPanel[]) => panels.reduce((sum, panel) => sum + kept(panel, pane, image), 2 * PANEL_HEAD);
  const last = expanded.at(-1);
  const both = keeps(expanded) + NO_ROOM_ROW <= pane;
  const shown = (['palette', 'image'] as const).filter(panel => (both ? expanded.includes(panel) : panel === last));
  return { shown, panels: keeps(shown) };
}

// The height of the image's body: 0 where it does not show, its line without an image, and with one all that the pane
// has left under the sheet's area, or the row in its place, the header rows and the body of Palette, where it shows. That
// is at least what the body keeps wherever both bodies show (m5 design 7.1, m5 image Call 6).
export function imageBody(pane: number, shown: readonly SheetPanel[], image: boolean, sheet: SheetLayout): number {
  if (!shown.includes('image')) return 0;
  if (!image) return IMAGE_LINE;
  return pane - (sheet.shows ? sheet.height : NO_ROOM_ROW) - 2 * PANEL_HEAD - (shown.includes('palette') ? PALETTE_BODY : 0);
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
