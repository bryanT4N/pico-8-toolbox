// The grid of the 64 tiles of the SFX and the Music tabs, a function of the room alone. The column count is the one
// whose exact tile, the largest within the aspect bounds before rounding, has the largest area: each pair of exact
// areas crosses at most once as a room grows in either direction, so a resize changes the column count at most once at
// each boundary, where whole-pixel areas can cross back and forth. The gap stays fixed for the same reason, since a gap
// that narrows for small tiles shrinks a tile as its room grows. The tile shown is then the largest whole-pixel tile
// within the bounds.
export const SLOT_COUNT = 64;
export const SLOT_COLUMNS = [4, 6, 8] as const;
export const SLOT_GAP = 6;
export const MIN_ASPECT = 1.25;
export const MAX_ASPECT = 2.5;

// CSS px of the pane inside its 12 px padding.
export interface Room { width: number; height: number }

export interface SlotLayout {
  columns: 4 | 6 | 8;
  rows: number;
  width: number;   // the tile, whole CSS px
  height: number;
  gap: number;
}

function candidate(columns: SlotLayout['columns'], room: Room) {
  const rows = Math.ceil(SLOT_COUNT / columns);
  const widest = (room.width - (columns - 1) * SLOT_GAP) / columns;
  const highest = (room.height - (rows - 1) * SLOT_GAP) / rows;
  const height = Math.max(0, Math.min(highest, widest / MIN_ASPECT));
  const width = Math.max(0, Math.min(widest, MAX_ASPECT * height));
  return { columns, rows, widest, highest, area: width * height };
}

export function slotLayout(room: Room): SlotLayout {
  // Areas equal but for floating-point error keep the fewer columns.
  const best = SLOT_COLUMNS.map(columns => candidate(columns, room)).reduce((most, next) => (next.area > most.area + 1e-9 ? next : most));
  const widest = Math.floor(best.widest);
  const height = Math.max(0, Math.min(Math.floor(best.highest), Math.floor(widest / MIN_ASPECT)));
  const width = Math.max(0, Math.min(widest, Math.floor(MAX_ASPECT * height)));
  return { columns: best.columns, rows: best.rows, width, height, gap: SLOT_GAP };
}

export function stepSlot(slot: number, step: { x: number; y: number }, columns: number): number | undefined {
  const next = slot + step.x + step.y * columns;
  return next >= 0 && next < SLOT_COUNT ? next : undefined;
}
