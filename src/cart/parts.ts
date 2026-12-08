import { FIRST_SHARED_SPRITE } from './memory';

// The shared memory is eight parts, each a row of 16 sprites of the sheet and the same bytes as four rows of the map,
// and each part has a use of its own (m5 design 3.1, m5 Call 1). The view bundles this module, so it imports only from
// ./memory.
export type PartUse = 'sprites' | 'map' | 'other';
// Always PART_COUNT long, part 0 first.
export type PartUses = readonly PartUse[];

export const PART_COUNT = 8;
// The rows of the map, which both tabs always show (m5 design 3.2).
export const MAP_ROWS = 64;

const PART_SPRITES = 16;
const PART_ROWS = 4;
// Rows 0–31 of the map lie in its own memory, and row 32 is the first of the shared memory (cellAddress of memory.ts).
const FIRST_SHARED_ROW = 32;

const PARTS = Array.from({ length: PART_COUNT }, (_, part) => part);
const USES: readonly unknown[] = ['sprites', 'map', 'other'];

const all = (use: PartUse): PartUses => Object.freeze(PARTS.map(() => use));
// A cart that was never set uses its shared memory as sprites (m5 design 3.1).
export const ALL_SPRITES = all('sprites');
export const ALL_MAP = all('map');

export function isPartUse(value: unknown): value is PartUse {
  return USES.includes(value);
}

// What the workspace state holds for a cart, as uses (m5 Call 2): eight uses as they are; 'map', which milestone 4
// stored for a cart whose shared memory is the map, as all map; and anything else, such as nothing for a cart that was
// never set, the 'sprites' or 'undecided' of milestone 4 or a damaged value, as all sprites.
export function usesFrom(stored: unknown): PartUses {
  if (stored === 'map') return ALL_MAP;
  if (Array.isArray(stored) && stored.length === PART_COUNT && stored.every(isPartUse)) return [...stored];
  return ALL_SPRITES;
}

export function partOfSprite(sprite: number): number | undefined {
  return sprite < FIRST_SHARED_SPRITE ? undefined : Math.floor((sprite - FIRST_SHARED_SPRITE) / PART_SPRITES);
}

export function partOfMapRow(row: number): number | undefined {
  return row < FIRST_SHARED_ROW ? undefined : Math.floor((row - FIRST_SHARED_ROW) / PART_ROWS);
}

export function partSprites(part: number): [number, number] {
  const first = FIRST_SHARED_SPRITE + part * PART_SPRITES;
  return [first, first + PART_SPRITES - 1];
}

export function partMapRows(part: number): [number, number] {
  const first = FIRST_SHARED_ROW + part * PART_ROWS;
  return [first, first + PART_ROWS - 1];
}

// What belongs to a tab (m5 Call 3): a sprite below 128 or in a part used as sprites is a place for sprites, a row of
// the sheet is sprites where its 16 sprites are, and a row of the map below 32 or in a part used as map is a row of the
// map.
export function isSpritePlace(uses: PartUses, sprite: number): boolean {
  const part = partOfSprite(sprite);
  return part === undefined || uses[part] === 'sprites';
}

export function isSpriteRow(uses: PartUses, row: number): boolean {
  return isSpritePlace(uses, row * 16);
}

export function isMapRow(uses: PartUses, row: number): boolean {
  const part = partOfMapRow(row);
  return part === undefined || uses[part] === 'map';
}

// The runs of adjacent parts among parts, ascending, each as its first and last part.
function adjacentRuns(parts: readonly number[]): [number, number][] {
  const runs: [number, number][] = [];
  for (const part of [...new Set(parts)].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last[1] === part - 1) last[1] = part;
    else runs.push([part, part]);
  }
  return runs;
}

// Parts as their sprites or as their map rows, adjacent parts as one range.
export function spriteRunsOf(parts: readonly number[]): [number, number][] {
  return adjacentRuns(parts).map(([first, last]) => [partSprites(first)[0], partSprites(last)[1]]);
}

export function mapRowRunsOf(parts: readonly number[]): [number, number][] {
  return adjacentRuns(parts).map(([first, last]) => [partMapRows(first)[0], partMapRows(last)[1]]);
}

// The rows that are map, as runs: rows 0–31, joined by the parts used as map.
export function mapRowRuns(uses: PartUses): [number, number][] {
  const runs: [number, number][] = [[0, FIRST_SHARED_ROW - 1]];
  for (const [first, last] of mapRowRunsOf(PARTS.filter(part => uses[part] === 'map'))) {
    const previous = runs[runs.length - 1];
    if (previous[1] === first - 1) previous[1] = last;
    else runs.push([first, last]);
  }
  return runs;
}

export function withUse(uses: PartUses, parts: readonly number[], use: PartUse): PartUse[] {
  return uses.map((had, part) => (parts.includes(part) ? use : had));
}

// The adjacent parts with the use of this one, as the first and the last.
export function partRun(uses: PartUses, part: number): [number, number] {
  let first = part, last = part;
  while (first > 0 && uses[first - 1] === uses[part]) first--;
  while (last < PART_COUNT - 1 && uses[last + 1] === uses[part]) last++;
  return [first, last];
}

// The use that the parts have in common; undefined where they differ, or for no part.
export function commonUse(uses: PartUses, parts: readonly number[]): PartUse | undefined {
  const found = new Set(parts.map(part => uses[part]));
  return found.size === 1 ? [...found][0] : undefined;
}

// The parts that rows first to last of the sheet (0–15) or of the map (0–63) touch, ascending; none above the shared
// memory.
export function partsOfSheetRows(first: number, last: number): number[] {
  return PARTS.filter(part => {
    const row = partSprites(part)[0] / PART_SPRITES;
    return row >= first && row <= last;
  });
}

export function partsOfMapRows(first: number, last: number): number[] {
  return PARTS.filter(part => {
    const [top, bottom] = partMapRows(part);
    return top <= last && bottom >= first;
  });
}
