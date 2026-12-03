// The grid of the 64 tiles of the SFX and the Music tabs, a function of the room and of the width of a digit of the
// tiles' font alone. The column counts fall in three tiers: those whose tile shows a pattern's row of four channel
// boxes, which needs more room than the SFX graph; those whose tile shows the graph; and the rest. A column count of a
// higher tier beats one of a lower tier, and within a tier the one whose exact tile, the largest within the aspect
// bounds before rounding, has the largest area wins. Each pair of exact areas crosses at most once as a room grows in
// either direction, where whole-pixel areas can cross back and forth. Each body needs a least width and a least height,
// so as a room grows taller the tiles of more columns, which have fewer rows, come to show it first, and as it grows
// wider those of fewer columns do: a tier moves the column count the way the areas do, and a resize changes the column
// count at most once at each boundary, for digits up to 9.1 px wide, far wider than those of the fonts an editor uses
// at 11 px (Consolas 6.05, Courier New 6.6, Verdana 6.99); from 9.13 px a room 1 px wider can take fewer columns (659 →
// 660 × 555). A tile only grows with its room, so the graph or the row of boxes, once shown, stays shown. Two rows of
// two boxes make no tier: a narrow tile of more columns reaches them by height alone, and as a room grew taller it
// would take the place of a wider tile and then give it back. The gap stays fixed for the same reasons, since a gap
// that narrows for small tiles shrinks a tile as its room grows. The tile shown is the largest whole-pixel tile within
// the bounds, and slotBody says which body it shows, for the stylesheet to show it.
export const SLOT_COUNT = 64;
export const SLOT_COLUMNS = [4, 6, 8] as const;
export const SLOT_GAP = 6;
export const MIN_ASPECT = 1.25;
export const MAX_ASPECT = 2.5;
// The smallest tiles that show a body: the SFX graph, and a pattern's row of four channel boxes, BOXES_TILE_DIGITS
// digits of the tiles' font and BOXES_TILE_WIDTH px across. A tile's frame takes no room in it, and media/cart.css gives
// its content a padding of 4 px above and below and 5 px at the sides, from which these sizes follow.
export const GRAPH_TILE_WIDTH = 42;
export const GRAPH_TILE_HEIGHT = 41;
export const BOXES_TILE_DIGITS = 8;
export const BOXES_TILE_WIDTH = 31;
export const BOXES_TILE_HEIGHT = 45;

// CSS px of the pane inside its 12 px padding.
export interface Room { width: number; height: number }

// The width of a digit of the tiles' font in CSS px, which is ch in the container queries of cart.css.
export interface SlotFont { ch: number }

export interface SlotLayout {
  columns: 4 | 6 | 8;
  rows: number;
  width: number;   // the tile, whole CSS px
  height: number;
  gap: number;
}

// The body that a tile of whole CSS px has room for: a pattern's row of four channel boxes, which takes more room than
// the SFX graph, and so leaves room for it too on the SFX tab; the graph; or neither.
export type SlotBody = 'boxes' | 'graph' | 'none';
const TIERS: readonly SlotBody[] = ['none', 'graph', 'boxes'];

export function slotBody(tile: { width: number; height: number }, { ch }: SlotFont): SlotBody {
  if (tile.width >= BOXES_TILE_DIGITS * ch + BOXES_TILE_WIDTH && tile.height >= BOXES_TILE_HEIGHT) return 'boxes';
  return tile.width >= GRAPH_TILE_WIDTH && tile.height >= GRAPH_TILE_HEIGHT ? 'graph' : 'none';
}

// The layout of a column count: the area of its exact tile, its tile in whole pixels, and the tier of that tile.
function candidate(columns: SlotLayout['columns'], room: Room, font: SlotFont) {
  const rows = Math.ceil(SLOT_COUNT / columns);
  const widest = (room.width - (columns - 1) * SLOT_GAP) / columns;
  const highest = (room.height - (rows - 1) * SLOT_GAP) / rows;
  const exactHeight = Math.max(0, Math.min(highest, widest / MIN_ASPECT));
  const exactWidth = Math.max(0, Math.min(widest, MAX_ASPECT * exactHeight));
  const wholeWidest = Math.floor(widest);
  const height = Math.max(0, Math.min(Math.floor(highest), Math.floor(wholeWidest / MIN_ASPECT)));
  const width = Math.max(0, Math.min(wholeWidest, Math.floor(MAX_ASPECT * height)));
  return { columns, rows, width, height, tier: TIERS.indexOf(slotBody({ width, height }, font)), area: exactWidth * exactHeight };
}

type Candidate = ReturnType<typeof candidate>;

// Areas equal but for floating-point error keep the fewer columns, which come first.
const beats = (next: Candidate, best: Candidate) => (next.tier !== best.tier ? next.tier > best.tier : next.area > best.area + 1e-9);

export function slotLayout(room: Room, font: SlotFont): SlotLayout {
  if (!(font.ch > 0)) throw new Error(`the width of a digit is ${font.ch}, not a length`);
  const { columns, rows, width, height } = SLOT_COLUMNS.map(count => candidate(count, room, font)).reduce((best, next) => (beats(next, best) ? next : best));
  return { columns, rows, width, height, gap: SLOT_GAP };
}

export function stepSlot(slot: number, step: { x: number; y: number }, columns: number): number | undefined {
  const next = slot + step.x + step.y * columns;
  return next >= 0 && next < SLOT_COUNT ? next : undefined;
}
