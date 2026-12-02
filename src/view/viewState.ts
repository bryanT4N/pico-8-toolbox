import type { SfxState } from '../analysis/usage';
import type { MusicSelection, Rect, TabId } from './protocol';
import { MAP_LEVELS } from './zoom';

// A number is device pixels per PICO-8 pixel, 1–16.
export type ZoomSetting = 'fit' | number;

export type SfxFilter = 'all' | SfxState;

// flag is the flag filter that Sprites and Map share. A map zoom is one of MAP_LEVELS, and null is the level nearest
// 200 %; the map scroll counts cells.
export interface ViewState {
  tab: TabId;
  flag: number | null;
  sprites: { zoom: ZoomSetting; grid: boolean; selection?: Rect };
  map: { zoom: number | null; grid: boolean; selection?: Rect; highlight: number | null; scroll: { x: number; y: number } };
  sfx: { filter: SfxFilter; selection?: number };
  music: { selection?: MusicSelection };
  label: { zoom: ZoomSetting };
}

const TABS: readonly TabId[] = ['sprites', 'map', 'sfx', 'music', 'label'];
const FILTERS: readonly SfxFilter[] = ['all', 'music', 'instrument', 'unused', 'empty'];

export function defaultViewState(): ViewState {
  return {
    tab: 'sprites',
    flag: null,
    sprites: { zoom: 'fit', grid: true },
    map: { zoom: null, grid: false, highlight: null, scroll: { x: 0, y: 0 } },
    sfx: { filter: 'all' },
    music: {},
    label: { zoom: 'fit' },
  };
}

type Fields = { [field: string]: unknown };

function fields(value: unknown): Fields {
  return typeof value === 'object' && value !== null ? value as Fields : {};
}

function isOneOf<T>(options: readonly T[], value: unknown): value is T {
  return options.includes(value as T);
}

function isInteger(value: unknown): value is number {
  return Number.isInteger(value);
}

function isIndex(value: unknown, count: number): value is number {
  return isInteger(value) && value >= 0 && value < count;
}

function isZoom(value: unknown): value is number {
  return isInteger(value) && value >= 1 && value <= 16;
}

function rectIn(value: unknown, columns: number, rows: number): Rect | undefined {
  const { x, y, w, h } = fields(value);
  if (!isIndex(x, columns) || !isIndex(y, rows) || !isInteger(w) || !isInteger(h)) return undefined;
  return w >= 1 && h >= 1 && x + w <= columns && y + h <= rows ? { x, y, w, h } : undefined;
}

function musicSelection(value: unknown): MusicSelection | undefined {
  const { kind, song, pattern } = fields(value);
  if (kind === 'song' && isIndex(song, 64)) return { kind, song };
  if (kind === 'pattern' && isIndex(pattern, 64)) return { kind, pattern };
  return undefined;
}

function scrollCells(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
}

// VS Code gives back whatever state the webview saved, which may be in the shape of an older version or damaged.
export function parseViewState(saved: unknown): ViewState {
  const state = fields(saved);
  const sprites = fields(state.sprites), map = fields(state.map), sfx = fields(state.sfx), label = fields(state.label);
  const parsed = defaultViewState();
  if (isOneOf(TABS, state.tab)) parsed.tab = state.tab;
  if (isIndex(state.flag, 8)) parsed.flag = state.flag;

  if (isZoom(sprites.zoom)) parsed.sprites.zoom = sprites.zoom;
  if (typeof sprites.grid === 'boolean') parsed.sprites.grid = sprites.grid;
  const spriteSelection = rectIn(sprites.selection, 16, 16);
  if (spriteSelection) parsed.sprites.selection = spriteSelection;

  if (isOneOf(MAP_LEVELS, map.zoom)) parsed.map.zoom = map.zoom;
  if (typeof map.grid === 'boolean') parsed.map.grid = map.grid;
  const mapSelection = rectIn(map.selection, 128, 64);
  if (mapSelection) parsed.map.selection = mapSelection;
  if (isIndex(map.highlight, 256)) parsed.map.highlight = map.highlight;
  const scroll = fields(map.scroll);
  parsed.map.scroll = { x: scrollCells(scroll.x), y: scrollCells(scroll.y) };

  if (isOneOf(FILTERS, sfx.filter)) parsed.sfx.filter = sfx.filter;
  if (isIndex(sfx.selection, 64)) parsed.sfx.selection = sfx.selection;
  const selection = musicSelection(fields(state.music).selection);
  if (selection) parsed.music.selection = selection;

  if (isZoom(label.zoom)) parsed.label.zoom = label.zoom;
  return parsed;
}
