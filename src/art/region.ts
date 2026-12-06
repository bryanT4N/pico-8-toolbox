import { mapTile } from '../cart/memory';
import type { MapClip } from './clip';
import { copySprite, isEmptySprite, isFree, setCell, spriteKey } from './sheet';
import type { World } from './sheet';
import type { ArtDone, ArtStop, Step } from './stops';
import type { Rect } from './target';

const SPRITES = Array.from({ length: 256 }, (_, sprite) => sprite);
const NONE: ReadonlySet<number> = new Set();

const done = (result: ArtDone): Step => ({ kind: 'done', done: result });
const stopped = (stop: ArtStop): Step => ({ kind: 'stopped', stop });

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

// Past column 127 is checked before past the last row of the use's map (Call 11, design 2.8 item 1).
function pastMapEdge(world: World, rect: Rect): ArtStop | undefined {
  const last = world.rows === 64 ? 63 : 31;
  if (rect.x + rect.w > 128) return { kind: 'pastMapEdge', rect, edge: 'column', last };
  if (rect.y + rect.h > world.rows) return { kind: 'pastMapEdge', rect, edge: 'row', last };
  return undefined;
}

// A region over a target under one use, with the target's free sprites and the keys of both read once. Free sprites are
// judged on the target as it was before a replace (design 2.7). empty: the values whose sprite is empty.
interface Bringing {
  clip: MapClip; world: World; rect: Rect; overwritten: number;
  free: readonly boolean[]; keys: readonly string[]; copied: ReadonlyMap<number, string>; empty: ReadonlySet<number>;
}

function bringingOf(clip: MapClip, world: World, rect: Rect, overwritten: number): Bringing {
  return {
    clip, world, rect, overwritten,
    free: SPRITES.map(sprite => isFree(world, sprite)),
    keys: SPRITES.map(sprite => spriteKey(world.memory, sprite)),
    copied: new Map(clip.values.map(value => [value, spriteKey(clip.memory, value)])),
    empty: new Set(clip.values.filter(value => isEmptySprite(clip.memory, value))),
  };
}

// The target's sprite equals the copy's sprite of the value: equal pixels and flags (design 3.1).
const same = (b: Bringing, value: number, sprite: number) => b.keys[sprite] === b.copied.get(value);

// A number that a value may keep or get: from 1 to the last sprite of the use, and had by no other value, also where the
// sprites are equal (Call 11, design 3.5). Never 0, as map draws nothing for a cell of 0 (m4 §3, design 3.4).
const givable = (b: Bringing, had: ReadonlySet<number>, sprite: number) => sprite >= 1 && sprite <= b.world.top && !had.has(sprite);

const freeFor = (b: Bringing, had: ReadonlySet<number>, sprite: number) => givable(b, had, sprite) && b.free[sprite];

// An empty value is never matched as equal: every empty sprite equals it (Call 11, design 2.5).
const equalFor = (b: Bringing, had: ReadonlySet<number>, value: number, sprite: number) =>
  givable(b, had, sprite) && !b.empty.has(value) && same(b, value, sprite);

// A value whose sprite the target has, equal, on the same number keeps the number; an empty one keeps it over an empty
// sprite (Call 11).
const keeps = (b: Bringing, value: number) => givable(b, NONE, value) && same(b, value, value);

// What a target sprite offers a value of the group that lands on it (Call 11).
type Offer = 'free' | 'equal' | 'taken';
const offerOf = (b: Bringing, had: ReadonlySet<number>, value: number, sprite: number): Offer =>
  freeFor(b, had, sprite) ? 'free' : equalFor(b, had, value, sprite) ? 'equal' : 'taken';

// The number a value gets. kept: its own, which the target has equal.
interface Landing { value: number; sprite: number; offer: Offer | 'kept' }

// The values that keep their numbers, and the others, ascending, which go as one group; had: the kept numbers.
interface Group { kept: Landing[]; members: readonly number[]; had: ReadonlySet<number> }

function groupOf(b: Bringing): Group {
  const kept = b.clip.values.filter(value => keeps(b, value));
  return {
    kept: kept.map((value): Landing => ({ value, sprite: value, offer: 'kept' })),
    members: b.clip.values.filter(value => !kept.includes(value)),
    had: new Set(kept),
  };
}

// The group with its lowest value on sprite at: every member keeps its offset in columns and rows from the lowest value,
// so nothing wraps from the last column into the next row (design 2.5). Undefined where a member would land outside the
// 16 × 16 sheet: past either side, or below the last row. No member lies above the lowest value's row, so none can land
// above the first.
function placeAt(b: Bringing, group: Group, at: number): Landing[] | undefined {
  const lowest = group.members[0];
  const landed: Landing[] = [];
  for (const value of group.members) {
    const column = at % 16 + value % 16 - lowest % 16;
    const row = Math.floor(at / 16) + Math.floor(value / 16) - Math.floor(lowest / 16);
    if (column < 0 || column > 15 || row > 15) return undefined;
    const sprite = row * 16 + column;
    landed.push({ value, sprite, offer: offerOf(b, group.had, value, sprite) });
  }
  return landed;
}

// A place fits the group when every member lands inside the sheet, as every place does, on a number it may get, and
// there on a free sprite or, for a non-empty member, an equal one (Call 11).
const fits = (landed: readonly Landing[]) => landed.every(({ offer }) => offer === 'free' || offer === 'equal');

const isEqualGroup = (landed: readonly Landing[]) => landed.every(({ offer }) => offer === 'equal');

function firstPlace(b: Bringing, group: Group, ats: readonly number[], test: (landed: readonly Landing[]) => boolean): Landing[] | undefined {
  for (const at of ats) {
    const landed = placeAt(b, group, at);
    if (landed !== undefined && test(landed)) return landed;
  }
  return undefined;
}

// The steps of placing the group (Call 11): on an equal group, else at its own place, else at the lowest place. Places
// are counted by the lowest value, which never lands on sprite 0, so the count starts from sprite 1. Its own place is
// never an equal group, as a value equal on its own number keeps it.
const equalGroup = (b: Bringing, group: Group) => firstPlace(b, group, SPRITES, isEqualGroup);
const ownPlace = (b: Bringing, group: Group) => firstPlace(b, group, [group.members[0]], fits);
const lowestPlace = (b: Bringing, group: Group) => firstPlace(b, group, SPRITES, fits);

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
const equalElsewhere = (b: Bringing): Choice => (value, had) => {
  const sprite = SPRITES.find(sprite => equalFor(b, had, value, sprite));
  return sprite === undefined ? undefined : { value, sprite, offer: 'equal' };
};
const ownNumber = (b: Bringing): Choice => (value, had) =>
  freeFor(b, had, value) ? { value, sprite: value, offer: 'free' } : undefined;
const lowestFree = (b: Bringing): Choice => (value, had) => {
  const sprite = SPRITES.find(sprite => freeFor(b, had, sprite));
  return sprite === undefined ? undefined : { value, sprite, offer: 'free' };
};

// No place keeps the arrangement (Call 11). need: the values that the first pass leaves, which each need a free sprite;
// free: the free sprites that no value has. One by one is offered when free is at least need, and runs once agreed.
// Each pass takes the group's values in ascending order, as the group lists them (Call 11). Three passes keep more
// numbers than one pass per value.
function oneByOne(b: Bringing, group: Group, scatter: boolean): Step {
  const had = new Set(group.had);
  const landed = [...group.kept];
  const need = pass(group.members, had, landed, equalElsewhere(b));
  const free = SPRITES.filter(sprite => freeFor(b, had, sprite)).length;
  const offered = free >= need.length;
  if (!offered || !scatter) return stopped({ kind: 'noGroupPlace', need: need.length, free, scatter: offered });
  pass(pass(need, had, landed, ownNumber(b)), had, landed, lowestFree(b));
  return brought(b, landed, true);
}

const ascending = (numbers: number[]) => numbers.sort((x, y) => x - y);

// Writes the copy's sprite of each non-empty value that got a free sprite, and every cell of the region by the numbers,
// a cell of 0 as 0 (m4 §3). A non-empty value that keeps its number or gets an equal sprite is reused. An empty value is
// in neither list: nothing is written for it (Call 11).
function brought(b: Bringing, landed: readonly Landing[], scattered: boolean): Step {
  const { clip, rect } = b;
  const memory = b.world.memory.slice();
  const added: number[] = [], reused: number[] = [];
  for (const { value, sprite, offer } of landed) {
    if (b.empty.has(value)) continue;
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
  return done({ kind: 'region', memory, rect, mapping, added: ascending(added), reused: ascending(reused), overwritten: b.overwritten, scattered });
}

// Pastes a region with the sprites its cells use (design 2.5, 2.7). The stops come in the order of design 2.8: the edge,
// the content, unless a replace was agreed, then the arrangement. The values that the target has equal on the same
// numbers keep them; the others go as one group at the first place of the steps, else one by one once agreed.
export function pasteRegion(clip: MapClip, world: World, into: { at?: { x: number; y: number }; replace?: boolean; scatter?: boolean }): Step {
  const rect = placeOf(clip, into.at);
  const edge = pastMapEdge(world, rect);
  if (edge !== undefined) return stopped(edge);
  const overwritten = cellsWithContent(world, rect);
  if (overwritten > 0 && into.replace !== true) return stopped({ kind: 'cellsHaveContent', rect, cells: overwritten });
  const b = bringingOf(clip, world, rect, overwritten);
  const group = groupOf(b);
  const place = group.members.length === 0 ? [] : equalGroup(b, group) ?? ownPlace(b, group) ?? lowestPlace(b, group);
  return place !== undefined ? brought(b, [...group.kept, ...place], false) : oneByOne(b, group, into.scatter === true);
}

// Writes 0 to every cell of the rectangle (design 4.1); with no cell of content it does nothing (Call 13). cells: those
// that had content. The rectangle lies in the rows of the use's map: a view selects only the rows it shows, and the host
// ignores a map target outside them, so no stop is built here.
export function clearRegion(world: World, rect: Rect): Step | undefined {
  const cells = cellsWithContent(world, rect);
  if (cells === 0) return undefined;
  const memory = world.memory.slice();
  for (const { dx, dy } of offsetsOf(rect)) setCell(memory, rect.x + dx, rect.y + dy, 0);
  return done({ kind: 'regionCleared', memory, rect, cells });
}
