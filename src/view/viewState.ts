import type { SharedRegion } from '../cart/cart';
import type { CartAnalysis, SfxState } from '../analysis/usage';
import type { InfoTarget } from './describe';
import type { MusicSelection, Rect, RevealTarget, TabId } from './protocol';
import { blankSprite, FIRST_SHARED_SPRITE, spriteFlags } from '../cart/memory';
import { MAP_LEVELS, MAX_ZOOM } from './zoom';

// A number is device pixels per PICO-8 pixel, 1 to MAX_ZOOM.
export type ZoomSetting = 'fit' | number;

export type SfxFilter = 'all' | SfxState;

// flag is the flag filter that Sprites and Map share. A map zoom is one of MAP_LEVELS, and null is the level nearest
// 200 %. The scroll of the sprite sheet and of the label counts their pixels, and that of the map counts cells.
export interface ViewState {
  tab: TabId;
  flag: number | null;
  sprites: { zoom: ZoomSetting; grid: boolean; selection?: Rect; scroll: { x: number; y: number } };
  map: { zoom: number | null; grid: boolean; selection?: Rect; highlight: number | null; scroll: { x: number; y: number } };
  sfx: { filter: SfxFilter; selection?: number };
  music: { selection?: MusicSelection };
  label: { zoom: ZoomSetting; scroll: { x: number; y: number } };
}

const TABS: readonly TabId[] = ['sprites', 'map', 'sfx', 'music', 'label'];
const FILTERS: readonly SfxFilter[] = ['all', 'music', 'instrument', 'unused', 'empty'];

export function defaultViewState(): ViewState {
  return {
    tab: 'sprites',
    flag: null,
    sprites: { zoom: 'fit', grid: true, scroll: { x: 0, y: 0 } },
    map: { zoom: null, grid: false, highlight: null, scroll: { x: 0, y: 0 } },
    sfx: { filter: 'all' },
    music: {},
    label: { zoom: 'fit', scroll: { x: 0, y: 0 } },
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
  return isInteger(value) && value >= 1 && value <= MAX_ZOOM;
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

function scrollOffset(value: unknown): { x: number; y: number } {
  const { x, y } = fields(value);
  const offset = (part: unknown) => (typeof part === 'number' && Number.isFinite(part) ? Math.max(0, part) : 0);
  return { x: offset(x), y: offset(y) };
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
  parsed.sprites.scroll = scrollOffset(sprites.scroll);

  if (isOneOf(MAP_LEVELS, map.zoom)) parsed.map.zoom = map.zoom;
  if (typeof map.grid === 'boolean') parsed.map.grid = map.grid;
  const mapSelection = rectIn(map.selection, 128, 64);
  if (mapSelection) parsed.map.selection = mapSelection;
  if (isIndex(map.highlight, 256)) parsed.map.highlight = map.highlight;
  parsed.map.scroll = scrollOffset(map.scroll);

  if (isOneOf(FILTERS, sfx.filter)) parsed.sfx.filter = sfx.filter;
  if (isIndex(sfx.selection, 64)) parsed.sfx.selection = sfx.selection;
  const selection = musicSelection(fields(state.music).selection);
  if (selection) parsed.music.selection = selection;

  if (isZoom(label.zoom)) parsed.label.zoom = label.zoom;
  parsed.label.scroll = scrollOffset(label.scroll);
  return parsed;
}

// The shared sprites are map rows 32–63 when the shared region is the map.
export function spriteSelectable(sprite: number, shared: SharedRegion): boolean {
  return shared !== 'map' || sprite < FIRST_SHARED_SPRITE;
}

// A column and a row: of sprites on the sheet, or of cells on the map.
export type Cell = { x: number; y: number };

// The columns and rows that a selection may cover.
export type Bound = { columns: number; rows: number };

// anchor is where a drag or a selection started; end is the corner that a drag or Shift with an arrow moves.
export interface Corners { anchor: Cell; end: Cell }

export const ARROW_STEPS: { readonly [key: string]: Cell | undefined } = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

export function spriteBound(shared: SharedRegion): Bound {
  return { columns: 16, rows: spriteSelectable(FIRST_SHARED_SPRITE, shared) ? 16 : FIRST_SHARED_SPRITE >> 4 };
}

export function clampCell({ x, y }: Cell, { columns, rows }: Bound): Cell {
  return { x: Math.max(0, Math.min(columns - 1, x)), y: Math.max(0, Math.min(rows - 1, y)) };
}

export function cornersRect({ anchor, end }: Corners): Rect {
  return { x: Math.min(anchor.x, end.x), y: Math.min(anchor.y, end.y), w: Math.abs(end.x - anchor.x) + 1, h: Math.abs(end.y - anchor.y) + 1 };
}

// A selection made elsewhere, such as by a link or a saved state, has its anchor at the top left.
export function rectCorners({ x, y, w, h }: Rect): Corners {
  return { anchor: { x, y }, end: { x: x + w - 1, y: y + h - 1 } };
}

// The last selection a tab made keeps its anchor while it is still the selection; one made elsewhere since then is
// anchored at its top left.
export function selectionCorners(last: Corners | undefined, selection: Rect): Corners {
  if (!last) return rectCorners(selection);
  const { x, y, w, h } = cornersRect(last);
  return x === selection.x && y === selection.y && w === selection.w && h === selection.h ? last : rectCorners(selection);
}

export function moveSelection({ anchor, end }: Corners, step: Cell, bound: Bound): Corners {
  const { x, y, w, h } = cornersRect({ anchor, end });
  const dx = Math.max(0, Math.min(bound.columns - w, x + step.x)) - x;
  const dy = Math.max(0, Math.min(bound.rows - h, y + step.y)) - y;
  return { anchor: { x: anchor.x + dx, y: anchor.y + dy }, end: { x: end.x + dx, y: end.y + dy } };
}

export function growSelection({ anchor, end }: Corners, step: Cell, bound: Bound): Corners {
  return { anchor, end: clampCell({ x: end.x + step.x, y: end.y + step.y }, bound) };
}

// A link in the info line or a hover in code opens the tab it names and selects its sprite, sfx, song or pattern there;
// a link to the map highlights every cell of a sprite.
export function openTarget(state: ViewState, target: InfoTarget | RevealTarget): void {
  state.tab = target.tab;
  switch (target.tab) {
    case 'sprites':
      state.sprites.selection = { x: target.sprite % 16, y: target.sprite >> 4, w: 1, h: 1 };
      break;
    case 'map':
      state.map.highlight = target.highlight;
      break;
    case 'sfx':
      state.sfx.selection = target.sfx;
      break;
    case 'music':
      state.music.selection = 'pattern' in target ? { kind: 'pattern', pattern: target.pattern } : target.selection;
      break;
  }
}

// A new setting of the shared region, a shorter map or fewer songs can leave a saved selection on something the cart
// no longer shows, and describe would read past the end of the analysis. A section that cannot be read has no analysis
// to check its selections against, and keeps them.
export function dropStaleSelections(state: ViewState, { graphics, sound }: CartAnalysis, shared: SharedRegion): void {
  const { sprites, map, music } = state;
  if (music.selection?.kind === 'song' && sound && music.selection.song >= sound.songs.length) music.selection = undefined;
  if (map.selection && graphics && map.selection.y + map.selection.h > graphics.mapRows) map.selection = undefined;
  if (shared !== 'map') return;
  if (sprites.selection && sprites.selection.y + sprites.selection.h > FIRST_SHARED_SPRITE >> 4) sprites.selection = undefined;
  if (map.highlight !== null && !spriteSelectable(map.highlight, shared)) map.highlight = null;
}

export interface TabCounts { sprites?: number; sfx?: number; music?: number }

// A section that cannot be read has no count.
export function tabCounts(memory: Uint8Array, { graphics, sound }: CartAnalysis, shared: SharedRegion): TabCounts {
  let sprites = 0;
  for (let sprite = 0; sprite < 256; sprite++) {
    if (spriteSelectable(sprite, shared) && (spriteFlags(memory, sprite) !== 0 || !blankSprite(memory, sprite))) sprites++;
  }
  return {
    sprites: graphics ? sprites : undefined,
    sfx: sound?.sfx.filter(usage => usage.state !== 'empty').length,
    music: sound?.songs.length,
  };
}
