// The grid of the 64 tiles of the SFX and the Music tabs, a function of the room alone. A column count whose tile shows
// the SFX graph beats one whose tile does not, and among those of the same kind the one whose exact tile, the largest
// within the aspect bounds before rounding, has the largest area wins. Each pair of exact areas crosses at most once as
// a room grows in either direction, where whole-pixel areas can cross back and forth. As a room grows taller the tiles
// of more columns, which have fewer rows, come to show the graph first, and as it grows wider those of fewer columns
// do, so the graph moves the column count the way the areas do, and a resize changes the column count at most once at
// each boundary. A tile only grows with its room, so a graph once shown stays shown. The gap stays fixed for the same
// reasons, since a gap that narrows for small tiles shrinks a tile as its room grows. The tile shown is the largest
// whole-pixel tile within the bounds.
export const SLOT_COUNT = 64;
export const SLOT_COLUMNS = [4, 6, 8] as const;
export const SLOT_GAP = 6;
export const MIN_ASPECT = 1.25;
export const MAX_ASPECT = 2.5;
// The smallest tile, with its border of 1 px, that shows the SFX graph. media/cart.css shows the graph in a tile at least
// 40 × 39 px inside its border and must agree with these.
export const GRAPH_TILE_WIDTH = 40 + 2;
export const GRAPH_TILE_HEIGHT = 39 + 2;

// CSS px of the pane inside its 12 px padding.
export interface Room { width: number; height: number }

export interface SlotLayout {
  columns: 4 | 6 | 8;
  rows: number;
  width: number;   // the tile, whole CSS px
  height: number;
  gap: number;
}

// The layout of a column count: the area of its exact tile, and its tile in whole pixels.
function candidate(columns: SlotLayout['columns'], room: Room) {
  const rows = Math.ceil(SLOT_COUNT / columns);
  const widest = (room.width - (columns - 1) * SLOT_GAP) / columns;
  const highest = (room.height - (rows - 1) * SLOT_GAP) / rows;
  const exactHeight = Math.max(0, Math.min(highest, widest / MIN_ASPECT));
  const exactWidth = Math.max(0, Math.min(widest, MAX_ASPECT * exactHeight));
  const wholeWidest = Math.floor(widest);
  const height = Math.max(0, Math.min(Math.floor(highest), Math.floor(wholeWidest / MIN_ASPECT)));
  const width = Math.max(0, Math.min(wholeWidest, Math.floor(MAX_ASPECT * height)));
  const graph = width >= GRAPH_TILE_WIDTH && height >= GRAPH_TILE_HEIGHT;
  return { columns, rows, width, height, graph, area: exactWidth * exactHeight };
}

type Candidate = ReturnType<typeof candidate>;

// Areas equal but for floating-point error keep the fewer columns, which come first.
const beats = (next: Candidate, best: Candidate) => (next.graph !== best.graph ? next.graph : next.area > best.area + 1e-9);

export function slotLayout(room: Room): SlotLayout {
  const { columns, rows, width, height } = SLOT_COLUMNS.map(count => candidate(count, room)).reduce((best, next) => (beats(next, best) ? next : best));
  return { columns, rows, width, height, gap: SLOT_GAP };
}

export function stepSlot(slot: number, step: { x: number; y: number }, columns: number): number | undefined {
  const next = slot + step.x + step.y * columns;
  return next >= 0 && next < SLOT_COUNT ? next : undefined;
}
