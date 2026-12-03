// The grid of the 64 tiles of the SFX and the Music tabs, a function of the room and of the width of a digit of the
// tiles' font alone. The column counts fall in three tiers: those whose tile shows a pattern's row of four channel boxes,
// which needs more room than the SFX graph; those whose tile shows the graph; and the rest. A column count of a higher
// tier beats one of a lower tier, and within a tier the one whose exact tile, the largest within the aspect bounds before
// rounding, has the largest area wins. Each pair of exact areas crosses at most once as a room grows in either
// direction, where whole-pixel areas can cross back and forth. Each body needs a least width and a least height, so as a
// room grows taller the tiles of more columns, which have fewer rows, come to show it first, and as it grows wider those
// of fewer columns do: a tier moves the column count the way the areas do, and a resize changes the column count at most
// once at each boundary. A tile only grows with its room, so the graph or the row of boxes, once shown, stays shown. Two
// rows of two boxes make no tier: a narrow tile of more columns reaches them by height alone, and as a room grew taller
// it would take the place of a wider tile and then give it back. The gap stays fixed for the same reasons, since a gap
// that narrows for small tiles shrinks a tile as its room grows. The tile shown is the largest whole-pixel tile within
// the bounds.
export const SLOT_COUNT = 64;
export const SLOT_COLUMNS = [4, 6, 8] as const;
export const SLOT_GAP = 6;
export const MIN_ASPECT = 1.25;
export const MAX_ASPECT = 2.5;
// The smallest tiles, with their border of 1 px, that show a body: the SFX graph, and a pattern's row of four channel
// boxes, BOXES_TILE_DIGITS digits of the tiles' font and BOXES_TILE_WIDTH px across. media/cart.css shows the graph in a
// tile at least 40 × 39 px inside its border and the row of boxes in one at least 8ch + 29 × 43 px, and must agree with
// these.
export const GRAPH_TILE_WIDTH = 40 + 2;
export const GRAPH_TILE_HEIGHT = 39 + 2;
export const BOXES_TILE_DIGITS = 8;
export const BOXES_TILE_WIDTH = 29 + 2;
export const BOXES_TILE_HEIGHT = 43 + 2;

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

// The layout of a column count: the area of its exact tile, its tile in whole pixels, and the tier of that tile.
function candidate(columns: SlotLayout['columns'], room: Room, { ch }: SlotFont) {
  const rows = Math.ceil(SLOT_COUNT / columns);
  const widest = (room.width - (columns - 1) * SLOT_GAP) / columns;
  const highest = (room.height - (rows - 1) * SLOT_GAP) / rows;
  const exactHeight = Math.max(0, Math.min(highest, widest / MIN_ASPECT));
  const exactWidth = Math.max(0, Math.min(widest, MAX_ASPECT * exactHeight));
  const wholeWidest = Math.floor(widest);
  const height = Math.max(0, Math.min(Math.floor(highest), Math.floor(wholeWidest / MIN_ASPECT)));
  const width = Math.max(0, Math.min(wholeWidest, Math.floor(MAX_ASPECT * height)));
  const boxes = width >= BOXES_TILE_DIGITS * ch + BOXES_TILE_WIDTH && height >= BOXES_TILE_HEIGHT;
  const graph = width >= GRAPH_TILE_WIDTH && height >= GRAPH_TILE_HEIGHT;
  return { columns, rows, width, height, tier: boxes ? 2 : graph ? 1 : 0, area: exactWidth * exactHeight };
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
