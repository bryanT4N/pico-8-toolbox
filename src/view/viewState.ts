import type { PartUses } from '../cart/parts';
import type { Song } from '../analysis/music';
import type { CartAnalysis, SfxState } from '../analysis/usage';
import type { InfoTarget } from './describe';
import type { ImageSelection } from './imageSelect';
import type { MusicSelection, Rect, RevealTarget, SheetPanel, TabId, TextShown } from './protocol';
import { blankSprite, mapTile, spriteFlags } from '../cart/memory';
import { isMapRow, isSpritePlace, isSpriteRow, MAP_ROWS, PART_COUNT, partRun, partsOfMapRows, partsOfSheetRows } from '../cart/parts';
import { songIndexOf } from '../analysis/music';
import { isFontCode } from '../text/generated';
import { isSquares } from './imageSelect';
import { fields, isIndex, musicSelection } from './protocol';
import { MAP_LEVELS, MAX_ZOOM } from './zoom';

// A number is device pixels per PICO-8 pixel, 1 to MAX_ZOOM.
export type ZoomSetting = 'fit' | number;

export type SfxFilter = 'all' | SfxState;

// flag is the flag filter that Sprites and Map share. A map zoom is one of MAP_LEVELS, and null is the level nearest
// 200 %. The scroll of the sprite sheet and of the label counts their pixels, and that of the map counts cells. The
// Sprites tab keeps beside its selection of sprites the selected cell of the current palette, entry, and in latest which
// of the three was made last, the sprites, the cell or the image (m5 palette Call 12, m5 image Call 10). The selected
// sfx run from selection, where a Shift+click or Shift with an arrow starts, to end, which they move; without end the
// selection is the one sfx. picked, which Ctrl+click makes, holds two sfx or more in order and is then the selection,
// with selection the one clicked last. The map's highlight is a sprite or a block of sprites, in columns and rows of the
// sprite sheet, whose cells the map marks. image holds the settings of the image last chosen in the view, with id, the
// id of its choice: the scale set by hand, absent while it is the one found, the switches Snap to the 8-Pixel Grid and
// Show in the Cart's Palette, the zoom, the scroll in source pixels, the origin of the grid, 0–7 each way, and the
// selection, which a new image sets back, but the two switches (m5 image Call 3). text holds the font selected on the
// Text page, by its code (m7 Call 12).
export interface ViewState {
  tab: TabId;
  flag: number | null;
  sprites: { zoom: ZoomSetting; grid: boolean; selection?: Rect; entry?: number; latest: 'sprites' | 'entry' | 'image'; scroll: { x: number; y: number } };
  map: { zoom: number | null; grid: boolean; selection?: Rect; highlight: Rect | null; scroll: { x: number; y: number } };
  sfx: { filter: SfxFilter; selection?: number; end?: number; picked?: number[] };
  music: { selection?: MusicSelection };
  label: { zoom: ZoomSetting; scroll: { x: number; y: number } };
  image: {
    id?: number; scale?: number; snap: boolean; fitted: boolean; zoom: ZoomSetting; scroll: { x: number; y: number }; origin: Cell; selection?: ImageSelection;
  };
  text: { font?: number };
}

const TABS: readonly TabId[] = ['sprites', 'map', 'sfx', 'music', 'label', 'text'];
export const SFX_FILTERS: readonly SfxFilter[] = ['all', 'music', 'instrument', 'unused', 'empty'];

export function defaultViewState(): ViewState {
  return {
    tab: 'sprites',
    flag: null,
    sprites: { zoom: 'fit', grid: true, latest: 'sprites', scroll: { x: 0, y: 0 } },
    map: { zoom: null, grid: false, highlight: null, scroll: { x: 0, y: 0 } },
    sfx: { filter: 'all' },
    music: {},
    label: { zoom: 'fit', scroll: { x: 0, y: 0 } },
    image: { snap: true, fitted: true, zoom: 'fit', scroll: { x: 0, y: 0 }, origin: { x: 0, y: 0 } },
    text: {},
  };
}

function isOneOf<T>(options: readonly T[], value: unknown): value is T {
  return options.includes(value as T);
}

function isInteger(value: unknown): value is number {
  return Number.isInteger(value);
}

function isZoom(value: unknown): value is number {
  return isInteger(value) && value >= 1 && value <= MAX_ZOOM;
}

// The scale of an image is 1 to 16 (m5 image Call 4).
function isScale(value: unknown): value is number {
  return isInteger(value) && value >= 1 && value <= 16;
}

// A selection of an image whose x and y are whole numbers from 0, which the picture alone bounds, and whose w and h are
// counts of squares (m5 image Call 9).
function imageSelection(value: unknown): ImageSelection | undefined {
  const { x, y, w, h } = fields(value);
  return isInteger(x) && x >= 0 && isInteger(y) && y >= 0 && isSquares(w) && isSquares(h) ? { x, y, w, h } : undefined;
}

function rectIn(value: unknown, columns: number, rows: number): Rect | undefined {
  const { x, y, w, h } = fields(value);
  if (!isIndex(x, columns) || !isIndex(y, rows) || !isInteger(w) || !isInteger(h)) return undefined;
  return w >= 1 && h >= 1 && x + w <= columns && y + h <= rows ? { x, y, w, h } : undefined;
}

function scrollOffset(value: unknown): { x: number; y: number } {
  const { x, y } = fields(value);
  const offset = (part: unknown) => (typeof part === 'number' && Number.isFinite(part) ? Math.max(0, part) : 0);
  return { x: offset(x), y: offset(y) };
}

// VS Code gives back whatever state the webview saved, which may be in the shape of an older version or damaged.
export function parseViewState(saved: unknown): ViewState {
  const state = fields(saved);
  const sprites = fields(state.sprites), map = fields(state.map), sfx = fields(state.sfx), label = fields(state.label), image = fields(state.image);
  const parsed = defaultViewState();
  if (isOneOf(TABS, state.tab)) parsed.tab = state.tab;
  if (isIndex(state.flag, 8)) parsed.flag = state.flag;

  if (isZoom(sprites.zoom)) parsed.sprites.zoom = sprites.zoom;
  if (typeof sprites.grid === 'boolean') parsed.sprites.grid = sprites.grid;
  const spriteSelection = rectIn(sprites.selection, 16, 16);
  if (spriteSelection) parsed.sprites.selection = spriteSelection;
  if (isIndex(sprites.entry, 16)) parsed.sprites.entry = sprites.entry;
  if (sprites.latest === 'entry' || sprites.latest === 'image') parsed.sprites.latest = sprites.latest;
  parsed.sprites.scroll = scrollOffset(sprites.scroll);

  if (isOneOf(MAP_LEVELS, map.zoom)) parsed.map.zoom = map.zoom;
  if (typeof map.grid === 'boolean') parsed.map.grid = map.grid;
  const mapSelection = rectIn(map.selection, 128, MAP_ROWS);
  if (mapSelection) parsed.map.selection = mapSelection;
  parsed.map.highlight = rectIn(map.highlight, 16, 16) ?? null;
  parsed.map.scroll = scrollOffset(map.scroll);

  if (isOneOf(SFX_FILTERS, sfx.filter)) parsed.sfx.filter = sfx.filter;
  if (isIndex(sfx.selection, 64)) {
    parsed.sfx.selection = sfx.selection;
    const picked = sfx.picked;
    if (Array.isArray(picked) && picked.length >= 2 && picked.every(n => isIndex(n, 64)) && new Set(picked).size === picked.length && picked.includes(sfx.selection)) {
      parsed.sfx.picked = [...picked].sort((a, b) => a - b);
    } else if (isIndex(sfx.end, 64)) {
      parsed.sfx.end = sfx.end;
    }
  }
  const selection = musicSelection(fields(state.music).selection);
  if (selection) parsed.music.selection = selection;

  if (isZoom(label.zoom)) parsed.label.zoom = label.zoom;
  parsed.label.scroll = scrollOffset(label.scroll);

  if (isInteger(image.id)) parsed.image.id = image.id;
  if (isScale(image.scale)) parsed.image.scale = image.scale;
  if (typeof image.snap === 'boolean') parsed.image.snap = image.snap;
  if (typeof image.fitted === 'boolean') parsed.image.fitted = image.fitted;
  if (isZoom(image.zoom)) parsed.image.zoom = image.zoom;
  parsed.image.scroll = scrollOffset(image.scroll);
  const origin = fields(image.origin);
  if (isIndex(origin.x, 8) && isIndex(origin.y, 8)) parsed.image.origin = { x: origin.x, y: origin.y };
  const imageSelected = imageSelection(image.selection);
  if (imageSelected) parsed.image.selection = imageSelected;

  const font = fields(state.text).font;
  if (isFontCode(font)) parsed.text.font = font;
  return parsed;
}

// The selected sfx in order: the picked ones, the run from selection to end, or the one.
export function selectedSfx({ selection, end, picked }: ViewState['sfx']): number[] {
  if (selection === undefined) return [];
  if (picked) return [...picked];
  const first = Math.min(selection, end ?? selection), last = Math.max(selection, end ?? selection);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

// Selects sfx given in any order: consecutive ones as a run from the first, which a Shift+click extends from there, and
// others as picked; none selects nothing.
export function selectSfx(sfx: ViewState['sfx'], numbers: readonly number[]): void {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  delete sfx.selection;
  delete sfx.end;
  delete sfx.picked;
  if (sorted.length === 0) return;
  sfx.selection = sorted[0];
  if (sorted.length === 1) return;
  if (sorted[sorted.length - 1] - sorted[0] + 1 === sorted.length) sfx.end = sorted[sorted.length - 1];
  else sfx.picked = sorted;
}

// How a click or an arrow selects an sfx: alone, as the end of a run from where the selection started (Shift), or added
// to the selection or taken out of it (Ctrl, ⌘ on macOS; design 7.2). With nothing selected, each selects the sfx alone.
// An sfx added to picked ones is where a Shift+click then runs from.
export type SfxClick = 'one' | 'extend' | 'toggle';

export function clickSfx(sfx: ViewState['sfx'], n: number, how: SfxClick): void {
  if (sfx.selection === undefined || how === 'one') {
    selectSfx(sfx, [n]);
  } else if (how === 'extend') {
    delete sfx.picked;
    if (n === sfx.selection) delete sfx.end;
    else sfx.end = n;
  } else {
    const now = new Set(selectedSfx(sfx));
    if (now.has(n)) now.delete(n);
    else now.add(n);
    selectSfx(sfx, [...now]);
    if (sfx.picked && now.has(n)) sfx.selection = n;
  }
}

// The songs that a selection names: one, several, or none for a pattern.
export function selectedSongs(selection: MusicSelection | undefined): number[] {
  return selection?.kind === 'song' ? [selection.song] : selection?.kind === 'songs' ? selection.songs : [];
}

// Ctrl+click on a song adds it to the selected songs or takes it out, and a selected pattern stands for its song (design
// 7.2). Two songs or more are a selection of songs, one is a song, and none is no selection.
export function toggleSong(music: ViewState['music'], song: number, songs: readonly Song[]): void {
  const selection = music.selection;
  const chosen = new Set(selection?.kind === 'pattern' ? [songIndexOf(songs, selection.pattern)].filter(k => k >= 0) : selectedSongs(selection));
  if (chosen.has(song)) chosen.delete(song);
  else chosen.add(song);
  const list = [...chosen].sort((a, b) => a - b);
  music.selection = list.length === 0 ? undefined : list.length === 1 ? { kind: 'song', song: list[0] } : { kind: 'songs', songs: list };
}

// What is there for the info bar of the Sprites tab to show beside the sprites, as the tab last told of the bodies that
// show: a cell while the body of Palette shows, and the image while a picture is decoded and its body shows. One whose
// body has no room keeps its selection, and is neither shown nor acted on (m5 image Calls 6 and 10).
export interface ShownThere { palette: boolean; image: boolean }

// What the info bar of the Sprites tab shows: the image where it is the latest and there, whether it has a selection or
// not; else the selection made last, of sprites or of a cell of the current palette; else the first there is of the
// sprites', the cell's and the image's; and undefined where none is. While a result stands in the bar, it is what shows
// again once the result is closed (m5 palette Call 12, m5 image Call 10).
export function shownSelection({ sprites, image }: ViewState, there: ShownThere): 'sprites' | 'entry' | 'image' | undefined {
  const { selection, latest } = sprites, cell = there.palette && sprites.entry !== undefined;
  if (latest === 'image' && there.image) return 'image';
  if (latest === 'sprites' && selection !== undefined) return 'sprites';
  if (latest === 'entry' && cell) return 'entry';
  if (selection !== undefined) return 'sprites';
  if (cell) return 'entry';
  return there.image && image.selection !== undefined ? 'image' : undefined;
}

// The operations of the Sprites tab that act on what the info bar shows; Paste, Paste and Replace and Select All belong
// to the tab (m5 palette Call 12).
export type ShownOperation = 'copy' | 'copyToCart' | 'clear' | 'move';

// Sprites have all four, a cell of the palette has none, and a selection of the image has Copy alone (m5 design 7.2).
const SPRITE_OPERATIONS: readonly ShownOperation[] = ['copy', 'copyToCart', 'clear', 'move'];
const IMAGE_OPERATIONS: readonly ShownOperation[] = ['copy'];

// What such an operation acts on: the selection that the info bar shows, where a selection of its kind has the
// operation, and undefined where it has none, so that while the bar shows a cell, or the image, the keys post nothing
// and the items of the menu are grey, though sprites are selected. The image shown with nothing selected has nothing to
// copy. The keys and the menu ask this and nothing else (m5 palette Call 12, m5 image Call 10).
export function operand(state: ViewState, there: ShownThere, operation: ShownOperation): 'sprites' | 'image' | undefined {
  switch (shownSelection(state, there)) {
    case 'sprites': return SPRITE_OPERATIONS.includes(operation) ? 'sprites' : undefined;
    case 'image': return state.image.selection !== undefined && IMAGE_OPERATIONS.includes(operation) ? 'image' : undefined;
    default: return undefined;
  }
}

// What Escape does on the Sprites tab while no result shows: it clears the selection that the info bar shows, and
// something else shows. The image shown, with a selection or without, leaves the sprites the latest, so that the bar
// then shows the sprites' selection, else the cell, else nothing, in that fixed order, and one Escape never does nothing
// while the bar shows the image. A cell cleared makes the sprites the latest where the cell was the latest; where the
// image was, its body without room, the image stays the latest and shows again once its body has room. false: the bar
// shows none of the three, and nothing changed (m5 design 7.2, m5 palette Call 12, m5 image Call 10).
export function clearShown(state: ViewState, there: ShownThere): boolean {
  const { sprites } = state;
  switch (shownSelection(state, there)) {
    case 'sprites':
      sprites.selection = undefined;
      return true;
    case 'entry':
      delete sprites.entry;
      if (sprites.latest === 'entry') sprites.latest = 'sprites';
      return true;
    case 'image':
      delete state.image.selection;
      sprites.latest = 'sprites';
      return true;
    default:
      return false;
  }
}

// Whether rows first to last of the sheet hold a row that is not sprites, which the Sprites tab dims (m5 Call 13).
function holdsDimmedRow(uses: PartUses, first: number, last = first): boolean {
  for (let row = first; row <= last; row++) if (!isSpriteRow(uses, row)) return true;
  return false;
}

// Whether rows first to last of the map hold a row that is not map, which the Map tab dims (m5 Call 13).
function holdsRowNotMap(uses: PartUses, first: number, last: number): boolean {
  return partsOfMapRows(first, last).some(part => uses[part] !== 'map');
}

// A sprite as its column and row on the sheet and as a block of one, whether a rectangle holds a cell, of sprites on the
// sheet or of the map, and whether the map's highlight is one sprite alone.
export const spriteCell = (sprite: number): Cell => ({ x: sprite & 15, y: sprite >> 4 });
export const spriteRect = (sprite: number): Rect => ({ ...spriteCell(sprite), w: 1, h: 1 });

export function rectHolds({ x, y, w, h }: Rect, cell: Cell): boolean {
  return cell.x >= x && cell.x < x + w && cell.y >= y && cell.y < y + h;
}

export function highlightsOnly(highlight: Rect | null, sprite: number): boolean {
  return highlight !== null && highlight.w === 1 && highlight.h === 1 && rectHolds(highlight, spriteCell(sprite));
}

// Whether the highlight marks the cells of a sprite: one of its block but sprite 0, whose cells map() leaves empty.
export const highlights = (highlight: Rect, sprite: number) => sprite !== 0 && rectHolds(highlight, spriteCell(sprite));

// The highlight lasts while the cells selected hold one that it marks, and ends with a selection of others, as the person
// has then gone on to something else.
export function dropPassedHighlight(map: ViewState['map'], memory: Uint8Array): void {
  const { highlight, selection } = map;
  if (highlight === null || selection === undefined) return;
  const { x, y, w, h } = selection;
  for (let row = y; row < y + h; row++) {
    for (let column = x; column < x + w; column++) if (highlights(highlight, mapTile(memory, column, row))) return;
  }
  map.highlight = null;
}

// A sprite that holds nothing has no pixel and no flag, and no cell of the map names it; a cell of 0 names none.
const holdsNothing = (sprite: number, memory: Uint8Array, mapCells: readonly number[]) =>
  blankSprite(memory, sprite) && spriteFlags(memory, sprite) === 0 && (sprite === 0 || mapCells[sprite] === 0);

// Whether a block of sprites holds something that a move would take along.
export function holdsSprites({ x, y, w, h }: Rect, memory: Uint8Array, mapCells: readonly number[]): boolean {
  return Array.from({ length: w * h }, (_, i) => (y + Math.floor(i / w)) * 16 + x + i % w).some(sprite => !holdsNothing(sprite, memory, mapCells));
}

// A column and a row: of sprites on the sheet, or of cells on the map.
export type Cell = { x: number; y: number };

// The columns, and the rows from top up to bottom, which is not included, that a selection may cover: the run of rows of
// the sheet or of the map between two dimmed parts where the selection started (m5 Call 12).
export type Bound = { columns: number; top: number; bottom: number };

// anchor is where a drag or a selection started; end is the corner that a drag or Shift with an arrow moves.
export interface Corners { anchor: Cell; end: Cell }

export const ARROW_STEPS: { readonly [key: string]: Cell | undefined } = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

// The run that holds row: the rows of a tab between two dimmed parts, open being whether a row is the tab's (m5 Call 12).
// With no row, or one in a dimmed part, it is the first run from the top, which starts at row 0, as rows 0–7 of the
// sheet and rows 0–31 of the map hold no part of the shared memory.
function runOf(columns: number, open: (y: number) => boolean, row?: number): Bound {
  let top = row !== undefined && open(row) ? row : 0, bottom = top + 1;
  while (open(top - 1)) top--;
  while (open(bottom)) bottom++;
  return { columns, top, bottom };
}

export function spriteRun(uses: PartUses, row?: number): Bound {
  return runOf(16, y => y >= 0 && y < 16 && !holdsDimmedRow(uses, y), row);
}

export function mapRun(uses: PartUses, row?: number): Bound {
  return runOf(128, y => y >= 0 && y < MAP_ROWS && isMapRow(uses, y), row);
}

// The rows of a block of sprites that a result selects, held to its run as every selection is (m5 Call 12): a paste can
// place a block whose empty sprites lie in a dimmed part. They are the rows of the block in the run of its first row that
// is not dimmed, and none where every row of the block is.
export function blockInRun(rect: Rect, uses: PartUses): Rect | undefined {
  let first = rect.y;
  while (first < rect.y + rect.h && holdsDimmedRow(uses, first)) first++;
  if (first === rect.y + rect.h) return undefined;
  const { bottom } = spriteRun(uses, first);
  return { ...rect, y: first, h: Math.min(rect.y + rect.h, bottom) - first };
}

// Where a block of w × h squares from the image lands with its square pressed under cell of the sheet, kept inside the
// sheet, and whether it can land there: every sprite of the landing is a place for sprites under uses, is not sprite
// 0, has no pixel and no flag, and is named by no cell of the map, whose count for each sprite mapCells gives (m5 design
// 5.6, m4 design 3.2). The uses in code are the host's to refuse, and so is a block that is empty under the palette (m5
// image Call 14). undefined: cell is not on the sheet.
export function imageLanding(cell: Cell, pressed: Cell, block: { w: number; h: number }, memory: Uint8Array, uses: PartUses,
  mapCells: readonly number[]): { at: Cell; allowed: boolean } | undefined {
  if (cell.x < 0 || cell.x > 15 || cell.y < 0 || cell.y > 15) return undefined;
  const { w, h } = block, at = { x: Math.max(0, Math.min(16 - w, cell.x - pressed.x)), y: Math.max(0, Math.min(16 - h, cell.y - pressed.y)) };
  const free = (sprite: number) => sprite !== 0 && isSpritePlace(uses, sprite) && holdsNothing(sprite, memory, mapCells);
  return { at, allowed: Array.from({ length: w * h }, (_, i) => (at.y + Math.floor(i / w)) * 16 + at.x + i % w).every(free) };
}

// The parts that the options of the shared memory act on (m5 Call 11, m5 design 3.3): under a right-click on a dimmed
// row, clicked, the run of adjacent parts with its use; else the whole parts that the selection of the tab touches;
// else, with nothing selected or a selection outside the shared memory, all eight.
export function settingScope(tab: 'sprites' | 'map', selection: Rect | undefined, clicked: number | undefined, uses: PartUses): number[] {
  const parts = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, i) => first + i);
  if (clicked !== undefined) return parts(...partRun(uses, clicked));
  const touched = selection === undefined ? [] : (tab === 'sprites' ? partsOfSheetRows : partsOfMapRows)(selection.y, selection.y + selection.h - 1);
  return touched.length > 0 ? touched : parts(0, PART_COUNT - 1);
}

export function clampCell({ x, y }: Cell, { columns, top, bottom }: Bound): Cell {
  return { x: Math.max(0, Math.min(columns - 1, x)), y: Math.max(top, Math.min(bottom - 1, y)) };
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
  const dy = Math.max(bound.top, Math.min(bound.bottom - h, y + step.y)) - y;
  return { anchor: { x: anchor.x + dx, y: anchor.y + dy }, end: { x: end.x + dx, y: end.y + dy } };
}

export function growSelection({ anchor, end }: Corners, step: Cell, bound: Bound): Corners {
  return { anchor, end: clampCell({ x: end.x + step.x, y: end.y + step.y }, bound) };
}

// A link in the info bar or a hover in code opens the tab it names and selects its sprite or block, sfx, song or pattern
// there, or the group of sfx that a link to one of them names; a link to the map highlights every cell of a sprite or of
// a block of sprites, or selects a region, and the map then shows the one without the other. Sprites that it selects are
// the latest selection of their tab (m5 palette Call 12).
export function openTarget(state: ViewState, target: InfoTarget | RevealTarget): void {
  state.tab = target.tab;
  switch (target.tab) {
    case 'sprites': {
      const size = 'w' in target ? { w: target.w ?? 1, h: target.h ?? 1 } : { w: 1, h: 1 };
      state.sprites.selection = { x: target.sprite % 16, y: target.sprite >> 4, ...size };
      state.sprites.latest = 'sprites';
      break;
    }
    case 'map':
      state.map.selection = 'region' in target ? target.region : undefined;
      state.map.highlight = 'region' in target ? null : target.highlight;
      break;
    case 'sfx':
      selectSfx(state.sfx, 'all' in target && target.all ? target.all : [target.sfx]);
      break;
    case 'music':
      state.music.selection = target.selection;
      break;
  }
}

// New uses of the parts of the shared memory or fewer songs can leave a saved selection on something the cart no longer
// shows, and describe would read past the end of the analysis. The sfx are checked by the same rule: of a selection of
// several, those the analysis has stay selected. A selection of sprites, and the map's highlight, which is a block of
// the sheet, go where they hold a row whose part is not sprites, and a selection of cells where it holds a row that is
// not map (m5 Call 12); these read the uses alone. Only the sfx and the songs are checked against the analysis, so only
// they wait, while their section cannot be read, for a show in which it can. The selected cell of the current palette
// goes with its panel, once the cart shows the panel collapsed; where the cell was the latest selection the sprites
// are then, and where the image was, it stays the latest, so that the bar keeps showing it (m5 palette Call 12, m5
// image Call 10). The selection in the image goes with its panel too, and the image is then no longer the latest (m5
// image Call 10). A font stays selected while the text that the cart shows has it, so that a font removed is not
// selected again when another takes its code (m7 Call 12).
export function dropStaleSelections(
  state: ViewState, { sound }: CartAnalysis, uses: PartUses, expanded: readonly SheetPanel[], text: TextShown | undefined,
): void {
  const { sprites, map, sfx, music, image } = state;
  if (state.text.font !== undefined && !text?.fonts.some(font => font.code === state.text.font)) delete state.text.font;
  if (sprites.entry !== undefined && !expanded.includes('palette')) {
    delete sprites.entry;
    if (sprites.latest === 'entry') sprites.latest = 'sprites';
  }
  if (!expanded.includes('image')) {
    delete image.selection;
    if (sprites.latest === 'image') sprites.latest = 'sprites';
  }
  const selected = selectedSfx(sfx);
  if (sound && selected.some(n => n >= sound.sfx.length)) {
    const last = sfx.selection;
    selectSfx(sfx, selected.filter(n => n < sound.sfx.length));
    if (sfx.picked && last !== undefined && sfx.picked.includes(last)) sfx.selection = last;
  }
  if (music.selection?.kind === 'song' && sound && music.selection.song >= sound.songs.length) music.selection = undefined;
  if (music.selection?.kind === 'songs' && sound && music.selection.songs.some(song => song >= sound.songs.length)) music.selection = undefined;
  if (map.selection && holdsRowNotMap(uses, map.selection.y, map.selection.y + map.selection.h - 1)) map.selection = undefined;
  const dimmed = ({ y, h }: Rect) => holdsDimmedRow(uses, y, y + h - 1);
  if (sprites.selection && dimmed(sprites.selection)) sprites.selection = undefined;
  if (map.highlight && dimmed(map.highlight)) map.highlight = null;
}

export interface TabCounts { sprites?: number; sfx?: number; music?: number }

// The Sprites tab counts the places for sprites with a pixel or a flag (m5 Call 3). A section that cannot be read has
// no count.
export function tabCounts(memory: Uint8Array, { graphics, sound }: CartAnalysis, uses: PartUses): TabCounts {
  let sprites = 0;
  for (let sprite = 0; sprite < 256; sprite++) {
    if (isSpritePlace(uses, sprite) && (spriteFlags(memory, sprite) !== 0 || !blankSprite(memory, sprite))) sprites++;
  }
  return {
    sprites: graphics ? sprites : undefined,
    sfx: sound?.sfx.filter(usage => usage.state !== 'empty').length,
    music: sound?.songs.length,
  };
}
