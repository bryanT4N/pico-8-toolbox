import { mapTile } from '../cart/memory';
import { isSpritePlace, MAP_ROWS, partsOfMapRows } from '../cart/parts';
import type { MapClip } from './clip';
import { copySprite, isEmptySprite, isFree, setCell, spriteKey } from './sheet';
import type { World } from './sheet';
import { done, otherUse, stopped } from './stops';
import type { ArtDone, ArtStop, Step } from './stops';
import type { Rect } from './target';

type RegionDone = Extract<ArtDone, { kind: 'region' }>;

const SPRITES = Array.from({ length: 256 }, (_, sprite) => sprite);
const NONE: ReadonlySet<number> = new Set();

// The offsets of the cells of a rectangle of the map from its top left, row by row.
function offsetsOf(rect: Rect): { dx: number; dy: number }[] {
  const offsets: { dx: number; dy: number }[] = [];
  for (let dy = 0; dy < rect.h; dy++) for (let dx = 0; dx < rect.w; dx++) offsets.push({ dx, dy });
  return offsets;
}

// A cell of 0 is empty (m4 §3).
function cellsWithContent(world: World, rect: Rect): number {
  return offsetsOf(rect).filter(({ dx, dy }) => mapTile(world.memory, rect.x + dx, rect.y + dy) !== 0).length;
}

// The region goes to the given cell, the top left of the selection when the paste was asked on the Map tab, else to its
// own coordinates (Call 11, design 2.5).
function placeOf(clip: MapClip, at: { x: number; y: number } | undefined): Rect {
  const { x, y } = at ?? clip.rect;
  return { x, y, w: clip.rect.w, h: clip.rect.h };
}

// Past column 127 is checked before past row 63, the last row of the map under every use (Call 11, design 2.8 item 1,
// m5 Call 5).
function pastMapEdge(rect: Rect): ArtStop | undefined {
  if (rect.x + rect.w > 128) return { kind: 'pastMapEdge', rect, edge: 'column' };
  if (rect.y + rect.h > MAP_ROWS) return { kind: 'pastMapEdge', rect, edge: 'row' };
  return undefined;
}

// The sprites of a region's values over a target under the uses of its parts, with the target's free sprites and the
// keys of both read once. Free sprites are judged on the target as it was before a replace (design 2.7). empty: the
// values whose sprite is empty.
interface Placing {
  clip: MapClip; world: World;
  free: readonly boolean[]; keys: readonly string[]; copied: ReadonlyMap<number, string>; empty: ReadonlySet<number>;
}

function placingOf(clip: MapClip, world: World): Placing {
  return {
    clip, world,
    free: SPRITES.map(sprite => isFree(world, sprite)),
    keys: SPRITES.map(sprite => spriteKey(world.memory, sprite)),
    copied: new Map(clip.values.map(value => [value, spriteKey(clip.memory, value)])),
    empty: new Set(clip.values.filter(value => isEmptySprite(clip.memory, value))),
  };
}

// The target's sprite equals the copy's sprite of the value: equal pixels and flags (design 3.1).
const same = (placing: Placing, value: number, sprite: number) => placing.keys[sprite] === placing.copied.get(value);

// A number that a value may keep or get: a place for sprites from 1 on, had by no other value, also where the sprites are
// equal (Call 11, m5 Call 7). Never 0, as map draws nothing for a cell of 0 (m4 §3, design 3.4).
const givable = (placing: Placing, had: ReadonlySet<number>, sprite: number) =>
  sprite >= 1 && isSpritePlace(placing.world.uses, sprite) && !had.has(sprite);

const freeFor = (placing: Placing, had: ReadonlySet<number>, sprite: number) => givable(placing, had, sprite) && placing.free[sprite];

// An empty value is never matched as equal: every empty sprite equals it (Call 11, design 2.5).
const equalFor = (placing: Placing, had: ReadonlySet<number>, value: number, sprite: number) =>
  givable(placing, had, sprite) && !placing.empty.has(value) && same(placing, value, sprite);

// A value whose sprite the target has, equal, on the same number keeps the number; an empty one keeps it over an empty
// sprite (Call 11).
const keeps = (placing: Placing, value: number) => givable(placing, NONE, value) && same(placing, value, value);

// What a target sprite offers a value of the group that lands on it (Call 11).
type Offer = 'free' | 'equal' | 'taken';
const offerOf = (placing: Placing, had: ReadonlySet<number>, value: number, sprite: number): Offer =>
  freeFor(placing, had, sprite) ? 'free' : equalFor(placing, had, value, sprite) ? 'equal' : 'taken';

// The number a value gets. kept: its own, which the target has equal.
interface Landing { value: number; sprite: number; offer: Offer | 'kept' }

// The values that keep their numbers, and the others, ascending, which go as one group; had: the kept numbers.
interface Group { kept: Landing[]; members: readonly number[]; had: ReadonlySet<number> }

function groupOf(placing: Placing): Group {
  const kept = placing.clip.values.filter(value => keeps(placing, value));
  return {
    kept: kept.map((value): Landing => ({ value, sprite: value, offer: 'kept' })),
    members: placing.clip.values.filter(value => !kept.includes(value)),
    had: new Set(kept),
  };
}

// The group with its lowest value on sprite at: every member keeps its offset in columns and rows from the lowest value,
// so nothing wraps from the last column into the next row (design 2.5). Undefined where a member would land outside the
// 16 × 16 sheet: past either side, or below the last row. No member lies above the lowest value's row, so none can land
// above the first.
function placeAt(placing: Placing, group: Group, at: number): Landing[] | undefined {
  const lowest = group.members[0];
  const landed: Landing[] = [];
  for (const value of group.members) {
    const column = at % 16 + value % 16 - lowest % 16;
    const row = Math.floor(at / 16) + Math.floor(value / 16) - Math.floor(lowest / 16);
    if (column < 0 || column > 15 || row > 15) return undefined;
    const sprite = row * 16 + column;
    landed.push({ value, sprite, offer: offerOf(placing, group.had, value, sprite) });
  }
  return landed;
}

// A place fits the group when every member lands inside the sheet, as every place does, on a number it may get, and
// there on a free sprite or, for a non-empty member, an equal one (Call 11).
const fits = (landed: readonly Landing[]) => landed.every(({ offer }) => offer === 'free' || offer === 'equal');

const isEqualGroup = (landed: readonly Landing[]) => landed.every(({ offer }) => offer === 'equal');

function firstPlace(placing: Placing, group: Group, ats: readonly number[], test: (landed: readonly Landing[]) => boolean): Landing[] | undefined {
  for (const at of ats) {
    const landed = placeAt(placing, group, at);
    if (landed !== undefined && test(landed)) return landed;
  }
  return undefined;
}

// The steps of placing the group (Call 11): on an equal group, else at its own place, else at the lowest place. Places
// are counted by the lowest value, which never lands on sprite 0, so the count starts from sprite 1. Its own place is
// never an equal group, as a value equal on its own number keeps it.
const equalGroup = (placing: Placing, group: Group) => firstPlace(placing, group, SPRITES, isEqualGroup);
const ownPlace = (placing: Placing, group: Group) => firstPlace(placing, group, [group.members[0]], fits);
const lowestPlace = (placing: Placing, group: Group) => firstPlace(placing, group, SPRITES, fits);

// A pass of one by one: the number it finds for a value, given the numbers that values have.
type Choice = (value: number, had: ReadonlySet<number>) => Landing | undefined;

// Takes the values in the order given and records in had each number it gives, so that no later value gets it. Returns
// the values it found no number for.
function pass(values: readonly number[], had: Set<number>, landed: Landing[], choose: Choice): number[] {
  const left: number[] = [];
  for (const value of values) {
    const landing = choose(value, had);
    if (landing === undefined) {
      left.push(value);
    } else {
      landed.push(landing);
      had.add(landing.sprite);
    }
  }
  return left;
}

// The three passes of one by one (Call 11): an equal sprite elsewhere, then the value's own number where it is free,
// then the lowest free sprite.
const equalElsewhere = (placing: Placing): Choice => (value, had) => {
  const sprite = SPRITES.find(sprite => equalFor(placing, had, value, sprite));
  return sprite === undefined ? undefined : { value, sprite, offer: 'equal' };
};
const ownNumber = (placing: Placing): Choice => (value, had) =>
  freeFor(placing, had, value) ? { value, sprite: value, offer: 'free' } : undefined;
const lowestFree = (placing: Placing): Choice => (value, had) => {
  const sprite = SPRITES.find(sprite => freeFor(placing, had, sprite));
  return sprite === undefined ? undefined : { value, sprite, offer: 'free' };
};

// No place keeps the arrangement (Call 11). need: the values that the first pass leaves, which each need a free sprite;
// free: the free sprites that no value has. One by one is offered when free is at least need, and runs once agreed: it
// gives the number of every value. Each pass takes the group's values in ascending order, as the group lists them
// (Call 11). Three passes keep more numbers than one pass per value.
function oneByOne(placing: Placing, group: Group, scatter: boolean): { landed: Landing[] } | { stop: ArtStop } {
  const had = new Set(group.had);
  const landed = [...group.kept];
  const need = pass(group.members, had, landed, equalElsewhere(placing));
  const free = SPRITES.filter(sprite => freeFor(placing, had, sprite)).length;
  const offered = free >= need.length;
  if (!offered || !scatter) return { stop: { kind: 'noGroupPlace', need: need.length, free, scatter: offered } };
  pass(pass(need, had, landed, ownNumber(placing)), had, landed, lowestFree(placing));
  return { landed };
}

const ascending = (numbers: number[]) => numbers.sort((x, y) => x - y);

// Writes the copy's sprite of each non-empty value that got a free sprite, and every cell of the region's place by the
// numbers, a cell of 0 as 0 (m4 §3), and gives the result with its other fields. A non-empty value that keeps its number
// or gets an equal sprite is reused. An empty value is in neither list: nothing is written for it (Call 11).
function writeSpritesAndCells(placing: Placing, landed: readonly Landing[], fields: Pick<RegionDone, 'rect' | 'overwritten' | 'scattered'>): Step {
  const { clip } = placing, { rect } = fields;
  const memory = placing.world.memory.slice();
  const added: number[] = [], reused: number[] = [];
  for (const { value, sprite, offer } of landed) {
    if (placing.empty.has(value)) continue;
    if (offer === 'free') {
      copySprite(clip.memory, value, memory, sprite);
      added.push(sprite);
    } else {
      reused.push(sprite);
    }
  }
  const numbers = new Map(landed.map(({ value, sprite }) => [value, sprite]));
  for (const { dx, dy } of offsetsOf(rect)) {
    const value = mapTile(clip.memory, clip.rect.x + dx, clip.rect.y + dy);
    setCell(memory, rect.x + dx, rect.y + dy, value === 0 ? 0 : numbers.get(value)!);
  }
  const mapping = [...numbers].sort(([x], [y]) => x - y);
  return done({ kind: 'region', memory, ...fields, mapping, added: ascending(added), reused: ascending(reused) });
}

// Pastes a region with the sprites its cells use (design 2.5, 2.7). The stops come in the order of design 2.8 and m5
// Call 5: the edge, the rows that are not map, the content, unless a replace was agreed, then the arrangement. The
// values that the target has equal on the same numbers keep them; the others go as one group at the first place of the
// steps, else one by one once agreed.
export function pasteRegion(clip: MapClip, world: World, into: { at?: { x: number; y: number }; replace?: boolean; scatter?: boolean }): Step {
  const rect = placeOf(clip, into.at);
  const edge = pastMapEdge(rect);
  if (edge !== undefined) return stopped(edge);
  const other = otherUse(world.uses, 'map', partsOfMapRows(rect.y, rect.y + rect.h - 1));
  if (other !== undefined) return stopped(other);
  const overwritten = cellsWithContent(world, rect);
  if (overwritten > 0 && into.replace !== true) return stopped({ kind: 'cellsHaveContent', rect, cells: overwritten });
  const placing = placingOf(clip, world);
  const group = groupOf(placing);
  const place = group.members.length === 0 ? [] : equalGroup(placing, group) ?? ownPlace(placing, group) ?? lowestPlace(placing, group);
  if (place !== undefined) return writeSpritesAndCells(placing, [...group.kept, ...place], { rect, overwritten, scattered: false });
  const byOne = oneByOne(placing, group, into.scatter === true);
  return 'stop' in byOne ? stopped(byOne.stop) : writeSpritesAndCells(placing, byOne.landed, { rect, overwritten, scattered: true });
}

// Writes 0 to every cell of the rectangle (design 4.1); with no cell of content it does nothing (Call 13). cells: those
// that had content. A rectangle that holds a row that is not map, whose bytes are sprites or other data, stops before
// its cells are counted, as a clear of sprites stops for its sprites (m5 Call 4); the host ignores such a target before
// it comes here (m5 Call 8).
export function clearRegion(world: World, rect: Rect): Step | undefined {
  const other = otherUse(world.uses, 'map', partsOfMapRows(rect.y, rect.y + rect.h - 1));
  if (other !== undefined) return stopped(other);
  const cells = cellsWithContent(world, rect);
  if (cells === 0) return undefined;
  const memory = world.memory.slice();
  for (const { dx, dy } of offsetsOf(rect)) setCell(memory, rect.x + dx, rect.y + dy, 0);
  return done({ kind: 'regionCleared', memory, rect, cells });
}
