import * as assert from 'assert';
import { makeArtClip } from '../src/art/clip';
import type { MapClip } from '../src/art/clip';
import { clearRegion, pasteRegion } from '../src/art/region';
import { copySprite, setCell, spriteKey } from '../src/art/sheet';
import type { World } from '../src/art/sheet';
import type { ArtDone, Step } from '../src/art/stops';
import type { Rect } from '../src/art/target';
import { blankMemory, mapTile } from '../src/cart/memory';
import { ALL_MAP, ALL_SPRITES } from '../src/cart/parts';
import type { PartUse } from '../src/cart/parts';
import { crowded, doneOf, keeping, OTHER, others, paint, sheet, SPLIT, SPRITES, stopped, W, withCells } from './artHelpers';

type Region = Extract<ArtDone, { kind: 'region' }>;
type Mapping = [number, number][];

// The MapClip of makeArtClip, made where the shared memory is sprites.
function region(memory: Uint8Array, rect: Rect): MapClip {
  const made = makeArtClip('file:///carts/source.p8', 'source.p8', memory, ALL_SPRITES, { tab: 'map', rect });
  return made.kind === 'clip' && made.clip.kind === 'map' ? made.clip : assert.fail('no copy of a region');
}

// The stop of a region on rows of another use (m5 Call 4).
const otherUse = (use: PartUse, parts: number[]) => stopped({ kind: 'otherUse', tab: 'map', use, parts });

// The cells of a rectangle of the map, row by row.
const cellsAt = (memory: Uint8Array, rect: Rect) =>
  Array.from({ length: rect.h }, (_, dy) => Array.from({ length: rect.w }, (_, dx) => mapTile(memory, rect.x + dx, rect.y + dy)));

// The region of one row of cells from cell 0, 0 of a source with these sprites painted with their seeds.
const row = (painted: Record<number, number>, ...cells: number[]) =>
  region(withCells(sheet(painted), { x: 0, y: 0 }, [cells]), { x: 0, y: 0, w: cells.length, h: 1 });

// The source S and its region R of 4 × 2 cells at 4, 6.
const RECT: Rect = { x: 4, y: 6, w: 4, h: 2 };
const S = withCells(sheet({ 3: 1, 32: 2, 33: 3, 48: 4, 49: 5 }), RECT, [[3, 32, 33, 0], [0, 48, 49, 3]]);
const R = region(S, RECT);
const SAME: Mapping = [[3, 3], [32, 32], [33, 33], [48, 48], [49, 49]];
// Regions of S of 2 × 2 and 2 × 4 cells at 5, 6, whose values are 32, 33, 48 and 49.
const SQUARE = region(S, { x: 5, y: 6, w: 2, h: 2 });
const TALL = region(S, { x: 5, y: 6, w: 2, h: 4 });
// The values 5 and 9: one row, four columns apart.
const PAIR = row({ 5: 6, 9: 7 }, 5, 9);

// Each runs an operation and checks that it left the memory of its world, and of the copy, as it was.
function paste(clip: MapClip, world: World, into: { at?: { x: number; y: number }; replace?: boolean; scatter?: boolean } = {}): Step {
  const copied = clip.memory.slice();
  const step = keeping(world, w => pasteRegion(clip, w, into));
  assert.deepEqual(clip.memory, copied, 'the paste wrote the copy');
  return step;
}
const clear = (world: World, rect: Rect) => keeping(world, w => clearRegion(w, rect));

// The paste gave these fields, and its memory is the target with each added sprite copied from its source sprite and
// every cell of the region written from the copy's cell by the mapping, a cell of 0 as 0, and nothing else changed. Each
// value not added already had its sprite there: an equal one, or an empty one for an empty value.
function assertRegion(step: Step, clip: MapClip, target: Uint8Array, fields: Omit<Region, 'kind' | 'memory'>): Region {
  const done = doneOf(step);
  if (done.kind !== 'region') return assert.fail('done as ' + done.kind);
  const { memory, ...rest } = done;
  assert.deepEqual(rest, { kind: 'region', ...fields });
  const after = target.slice();
  for (const [value, to] of done.mapping) {
    if (done.added.includes(to)) copySprite(clip.memory, value, after, to);
    else assert.equal(spriteKey(target, to), spriteKey(clip.memory, value));
  }
  const numbers = new Map(done.mapping);
  for (let dy = 0; dy < clip.rect.h; dy++) {
    for (let dx = 0; dx < clip.rect.w; dx++) {
      const value = mapTile(clip.memory, clip.rect.x + dx, clip.rect.y + dy);
      setCell(after, done.rect.x + dx, done.rect.y + dy, value === 0 ? 0 : numbers.get(value) ?? assert.fail('no number for ' + value));
    }
  }
  assert.deepEqual(memory, after);
  return done;
}

describe('pasting, replacing and clearing a map region under the uses of the parts', () => {
  it('puts the region at the selected cell, else at its own coordinates', () => {
    const blank = blankMemory();
    const fields = { mapping: SAME, added: [3, 32, 33, 48, 49], reused: [], overwritten: 0, scattered: false };
    assertRegion(paste(R, W(blank)), R, blank, { rect: { x: 4, y: 6, w: 4, h: 2 }, ...fields });
    const moved = { x: 10, y: 2, w: 4, h: 2 };
    const done = assertRegion(paste(R, W(blank), { at: { x: 10, y: 2 } }), R, blank, { rect: moved, ...fields });
    assert.deepEqual(cellsAt(done.memory, moved), [[3, 32, 33, 0], [0, 48, 49, 3]]);
  });

  it('stops where the region would lie on rows that are not map', () => {
    // Cell 0, 31 has content as well, which is asked about only after the rows (m5 Call 5).
    const content = withCells(blankMemory(), { x: 0, y: 31 }, [[1]]);
    assert.deepEqual(paste(SQUARE, W(content), { at: { x: 0, y: 31 } }), otherUse('sprites', [0]));
    const blank = blankMemory();
    assert.deepEqual(paste(SQUARE, W(blank, SPLIT), { at: { x: 0, y: 47 } }), otherUse('sprites', [4]));
    // Rows 58–61 lie in part 6, of sprites, and in part 7, of other data: the lower part names the stop.
    assert.deepEqual(paste(TALL, W(blank, SPLIT), { at: { x: 0, y: 58 } }), otherUse('sprites', [6]));
    // Where every row is map, the region lies across row 31.
    const fields = { mapping: SAME, added: [3, 32, 33, 48, 49], reused: [], overwritten: 0, scattered: false };
    const across = { x: 0, y: 31, w: 4, h: 2 };
    const done = assertRegion(paste(R, W(blank, ALL_MAP), { at: { x: 0, y: 31 } }), R, blank, { rect: across, ...fields });
    assert.deepEqual(cellsAt(done.memory, across), [[3, 32, 33, 0], [0, 48, 49, 3]]);
  });

  it('the edge of the map is row 63 under every use', () => {
    const blank = blankMemory();
    for (const uses of [ALL_SPRITES, ALL_MAP]) {
      assert.deepEqual(paste(SQUARE, W(blank, uses), { at: { x: 0, y: 63 } }), stopped({ kind: 'pastMapEdge', rect: { x: 0, y: 63, w: 2, h: 2 }, edge: 'row' }));
      assert.deepEqual(paste(SQUARE, W(blank, uses), { at: { x: 127, y: 63 } }),
        stopped({ kind: 'pastMapEdge', rect: { x: 127, y: 63, w: 2, h: 2 }, edge: 'column' }));
    }
    // Cell 126, 31 has content as well, which is asked about only after the edge.
    const content = withCells(blankMemory(), { x: 126, y: 31 }, [[1]]);
    assert.deepEqual(paste(R, W(content), { at: { x: 126, y: 31 } }), stopped({ kind: 'pastMapEdge', rect: { x: 126, y: 31, w: 4, h: 2 }, edge: 'column' }));
    // A region may end on column 127 and on the last of the rows that are map.
    const fields = { mapping: SAME, added: [3, 32, 33, 48, 49], reused: [], overwritten: 0, scattered: false };
    assertRegion(paste(R, W(blank), { at: { x: 124, y: 30 } }), R, blank, { rect: { x: 124, y: 30, w: 4, h: 2 }, ...fields });
    assertRegion(paste(R, W(blank, ALL_MAP), { at: { x: 124, y: 62 } }), R, blank, { rect: { x: 124, y: 62, w: 4, h: 2 }, ...fields });
  });

  it('stops before cells that have content, and replaces them once agreed', () => {
    // Cells 7, 6 and 4, 7, where the copy has 0, and cell 5, 6 name sprites of the target.
    const target = withCells(sheet({ 10: OTHER, 11: OTHER, 12: OTHER }), RECT, [[0, 12, 0, 10], [11, 0, 0, 0]]);
    assert.deepEqual(paste(R, W(target)), stopped({ kind: 'cellsHaveContent', rect: RECT, cells: 3 }));
    const done = assertRegion(paste(R, W(target), { replace: true }), R, target,
      { rect: RECT, mapping: SAME, added: [3, 32, 33, 48, 49], reused: [], overwritten: 3, scattered: false });
    assert.deepEqual(cellsAt(done.memory, RECT), [[3, 32, 33, 0], [0, 48, 49, 3]]);
    for (const sprite of [10, 11, 12]) assert.equal(spriteKey(done.memory, sprite), spriteKey(target, sprite));

    // The arrangement is asked about only after the content.
    const full = withCells(crowded(), RECT, [[0, 0, 0, 10]]);
    assert.deepEqual(paste(R, W(full)), stopped({ kind: 'cellsHaveContent', rect: RECT, cells: 1 }));
    assert.deepEqual(paste(R, W(full), { replace: true }), stopped({ kind: 'noGroupPlace', need: 5, free: 0, scatter: false }));
  });

  it('leaves value 0 as 0 and writes every other cell by the mapping', () => {
    // With 3 taken the group goes to 4, so 32 → 33 while 33 → 34, and 48 → 49 while 49 → 50: each cell is written from
    // the copy's cell, never from a cell already written.
    const mapping: Mapping = [[3, 4], [32, 33], [33, 34], [48, 49], [49, 50]];
    const fields = { rect: RECT, mapping, added: [4, 33, 34, 49, 50], reused: [], scattered: false };
    const target = others(3);
    const done = assertRegion(paste(R, W(target)), R, target, { ...fields, overwritten: 0 });
    assert.deepEqual(cellsAt(done.memory, RECT), [[4, 33, 34, 0], [0, 49, 50, 4]]);
    // Over cells that all have content, the copy's cells of 0 write 0.
    const full = withCells(others(3), RECT, [[3, 3, 3, 3], [3, 3, 3, 3]]);
    const replaced = assertRegion(paste(R, W(full), { replace: true }), R, full, { ...fields, overwritten: 8 });
    assert.deepEqual(cellsAt(replaced.memory, RECT), [[4, 33, 34, 0], [0, 49, 50, 4]]);
  });

  it('keeps the numbers of sprites that are equal on their own numbers', () => {
    const target = sheet({ 3: 1, 32: 2 });
    assertRegion(paste(R, W(target)), R, target,
      { rect: RECT, mapping: SAME, added: [33, 48, 49], reused: [3, 32], overwritten: 0, scattered: false });
    // With 49 taken the others move, and 3 and 32 still keep their numbers.
    const taken = sheet({ 3: 1, 32: 2, 49: OTHER });
    assertRegion(paste(R, W(taken)), R, taken, {
      rect: RECT, mapping: [[3, 3], [32, 32], [33, 1], [48, 16], [49, 17]], added: [1, 16, 17], reused: [3, 32], overwritten: 0, scattered: false,
    });
  });

  it('moves the other sprites as one group that keeps its columns and rows', () => {
    const target = others(...SPRITES.slice(0, 64));
    const done = assertRegion(paste(R, W(target)), R, target, {
      rect: RECT, mapping: [[3, 67], [32, 96], [33, 97], [48, 112], [49, 113]], added: [67, 96, 97, 112, 113], reused: [], overwritten: 0, scattered: false,
    });
    assert.deepEqual(cellsAt(done.memory, RECT), [[67, 96, 97, 0], [0, 112, 113, 67]]);
  });

  it('uses an equal group that the target has elsewhere', () => {
    const mapping: Mapping = [[3, 67], [32, 96], [33, 97], [48, 112], [49, 113]];
    const fields = { rect: RECT, mapping, added: [], reused: [67, 96, 97, 112, 113], overwritten: 0, scattered: false };
    const target = others(...SPRITES.slice(0, 64));
    for (const [source, to] of mapping) copySprite(S, source, target, to);
    assertRegion(paste(R, W(target)), R, target, fields);
    // An equal group comes before the region's own place, which is free here.
    const ownFree = blankMemory();
    for (const [source, to] of mapping) copySprite(S, source, ownFree, to);
    assertRegion(paste(R, W(ownFree)), R, ownFree, fields);
    // Of two equal groups the lower is taken: the other lies four columns to the right.
    const twice = ownFree.slice();
    for (const [source, to] of mapping) copySprite(S, source, twice, to + 4);
    assertRegion(paste(R, W(twice)), R, twice, fields);
    // reused is ascending, though the kept 49 lands before the equal group at 35.
    const kept49 = blankMemory();
    for (const [source, to] of [[3, 35], [32, 64], [33, 65], [48, 80], [49, 49]]) copySprite(S, source, kept49, to);
    assertRegion(paste(R, W(kept49)), R, kept49, {
      rect: RECT, mapping: [[3, 35], [32, 64], [33, 65], [48, 80], [49, 49]], added: [], reused: [35, 49, 64, 65, 80], overwritten: 0, scattered: false,
    });

    // Every member of an equal group is equal: one equal sprite elsewhere leaves the group on its own place.
    const one = blankMemory();
    copySprite(S, 33, one, 97);
    assertRegion(paste(R, W(one)), R, one, { rect: RECT, mapping: SAME, added: [3, 32, 33, 48, 49], reused: [], overwritten: 0, scattered: false });
    // Every member of an equal group is non-empty: with the copy's 49 at 65, the pair of 49 and an empty 50 still goes to
    // the lowest free place, not to 65 and 66.
    const withEmpty = row({ 49: 6 }, 49, 50);
    const at65 = others(50);
    copySprite(withEmpty.memory, 49, at65, 65);
    assertRegion(paste(withEmpty, W(at65)), withEmpty, at65,
      { rect: withEmpty.rect, mapping: [[49, 1], [50, 2]], added: [1], reused: [], overwritten: 0, scattered: false });

    // No value goes on sprite 0, so an equal pair on 0 and 1 is not used.
    const pair = row({ 5: 6, 6: 7 }, 5, 6);
    const onZero = sheet({ 0: 6, 1: 7 });
    assertRegion(paste(pair, W(onZero)), pair, onZero,
      { rect: pair.rect, mapping: [[5, 5], [6, 6]], added: [5, 6], reused: [], overwritten: 0, scattered: false });
  });

  it('never moves a group so that a member wraps or leaves the sheet', () => {
    // 16 and 31 are one row, columns 0 and 15.
    const ends = row({ 16: 6, 31: 7 }, 16, 31);
    const fields = { rect: ends.rect, mapping: [[16, 32], [31, 47]] as Mapping, added: [32, 47], reused: [], overwritten: 0, scattered: false };
    const rowOne = others(...SPRITES.slice(16, 32));
    assertRegion(paste(ends, W(rowOne)), ends, rowOne, fields);
    // With 17 free as well, a pair that wrapped from column 15 into the next row would find 2 and 17.
    const but17 = others(...SPRITES.slice(16, 32).filter(sprite => sprite !== 17));
    assertRegion(paste(ends, W(but17)), ends, but17, fields);
    // 17 lies four columns left of 5 and one row down: with its lowest value on 1, 2 or 3 the group would leave the
    // sheet on the left.
    const slant = row({ 5: 6, 17: 7 }, 5, 17);
    const fiveTaken = others(5);
    assertRegion(paste(slant, W(fiveTaken)), slant, fiveTaken,
      { rect: slant.rect, mapping: [[5, 4], [17, 16]], added: [4, 16], reused: [], overwritten: 0, scattered: false });
  });

  it('stops when no place keeps the arrangement', () => {
    assert.deepEqual(paste(PAIR, W(crowded(9, 20))), stopped({ kind: 'noGroupPlace', need: 2, free: 2, scatter: true }));
  });

  it('places the sprites one by one in three passes', () => {
    const target = crowded(9, 20);
    assertRegion(paste(PAIR, W(target), { scatter: true }), PAIR, target,
      { rect: PAIR.rect, mapping: [[5, 20], [9, 9]], added: [9, 20], reused: [], overwritten: 0, scattered: true });
    // added is ascending, though 9 lands on 9 before 5 lands on 2.
    const low = crowded(2, 9);
    assertRegion(paste(PAIR, W(low), { scatter: true }), PAIR, low,
      { rect: PAIR.rect, mapping: [[5, 2], [9, 9]], added: [2, 9], reused: [], overwritten: 0, scattered: true });
    // An equal of the copy's 5 at 40.
    const equal = crowded(9, 20);
    paint(equal, 40, 6);
    assert.deepEqual(paste(PAIR, W(equal)), stopped({ kind: 'noGroupPlace', need: 1, free: 2, scatter: true }));
    assertRegion(paste(PAIR, W(equal), { scatter: true }), PAIR, equal,
      { rect: PAIR.rect, mapping: [[5, 40], [9, 9]], added: [9], reused: [40], overwritten: 0, scattered: true });
    // An equal of the copy's 5 at 0 serves no value.
    const onZero = crowded(9, 20);
    paint(onZero, 0, 6);
    assert.deepEqual(paste(PAIR, W(onZero)), stopped({ kind: 'noGroupPlace', need: 2, free: 2, scatter: true }));
    assertRegion(paste(PAIR, W(onZero), { scatter: true }), PAIR, onZero,
      { rect: PAIR.rect, mapping: [[5, 20], [9, 9]], added: [9, 20], reused: [], overwritten: 0, scattered: true });
  });

  it('offers no one by one where free sprites are short', () => {
    const stop = stopped({ kind: 'noGroupPlace', need: 2, free: 1, scatter: false });
    assert.deepEqual(paste(PAIR, W(crowded(9))), stop);
    assert.deepEqual(paste(PAIR, W(crowded(9)), { scatter: true }), stop);
  });

  it('keeps different values on different numbers', () => {
    // The copy's 7 and 8 are equal sprites.
    const twins = row({ 7: 6, 8: 6 }, 7, 8);
    const rect = twins.rect;
    const first = crowded(60, 61);
    paint(first, 40, 6);
    assertRegion(paste(twins, W(first)), twins, first,
      { rect, mapping: [[7, 60], [8, 61]], added: [60, 61], reused: [], overwritten: 0, scattered: false });
    const atSeven = blankMemory();
    paint(atSeven, 7, 6);
    paint(atSeven, 8, OTHER);
    assertRegion(paste(twins, W(atSeven)), twins, atSeven,
      { rect, mapping: [[7, 7], [8, 1]], added: [1], reused: [7], overwritten: 0, scattered: false });
    const short = crowded(60);
    paint(short, 40, 6);
    assert.deepEqual(paste(twins, W(short)), stopped({ kind: 'noGroupPlace', need: 1, free: 1, scatter: true }));
    assertRegion(paste(twins, W(short), { scatter: true }), twins, short,
      { rect, mapping: [[7, 40], [8, 60]], added: [60], reused: [40], overwritten: 0, scattered: true });

    // An empty sprite that keeps its number on a free sprite holds it from the other values, and from the count of free
    // sprites.
    const withEmpty = row({ 5: 6 }, 5, 50);
    const free50 = crowded(50, 51);
    assertRegion(paste(withEmpty, W(free50)), withEmpty, free50,
      { rect: withEmpty.rect, mapping: [[5, 51], [50, 50]], added: [51], reused: [], overwritten: 0, scattered: false });
    const three = row({ 5: 6, 9: 7 }, 5, 9, 50);
    assert.deepEqual(paste(three, W(crowded(9, 50))), stopped({ kind: 'noGroupPlace', need: 2, free: 1, scatter: false }));
  });

  it('keeps the number of an empty sprite that cells name over an empty sprite, else gives it a free one', () => {
    // The copy's 49 is painted and its 50 is empty.
    const pair = row({ 49: 6 }, 49, 50);
    const { rect } = pair;
    const blank = blankMemory();
    const kept = { rect, mapping: [[49, 49], [50, 50]] as Mapping, added: [49], reused: [], overwritten: 0, scattered: false };
    assertRegion(paste(pair, W(blank)), pair, blank, kept);
    assertRegion(paste(pair, W(blank, ALL_SPRITES, [50])), pair, blank, kept);
    const taken = others(50);
    assertRegion(paste(pair, W(taken)), pair, taken,
      { rect, mapping: [[49, 1], [50, 2]], added: [1], reused: [], overwritten: 0, scattered: false });
    // 2 is empty but code uses it: no free sprite for 50, and never matched as equal.
    assertRegion(paste(pair, W(taken, ALL_SPRITES, [2])), pair, taken,
      { rect, mapping: [[49, 3], [50, 4]], added: [3], reused: [], overwritten: 0, scattered: false });
  });

  it('where every part is map neither keeps nor gives sprites 128–255', () => {
    const painted = row({ 200: 6 }, 200);
    const { rect } = painted;
    const blank = blankMemory();
    assertRegion(paste(painted, W(blank)), painted, blank,
      { rect, mapping: [[200, 200]], added: [200], reused: [], overwritten: 0, scattered: false });
    assertRegion(paste(painted, W(blank, ALL_MAP)), painted, blank,
      { rect, mapping: [[200, 1]], added: [1], reused: [], overwritten: 0, scattered: false });
    // Map rows 32–63 that hold the bytes of the copy's 200 are no sprite equal to it.
    const bytes = sheet({ 200: 6 });
    assertRegion(paste(painted, W(bytes, ALL_MAP)), painted, bytes,
      { rect, mapping: [[200, 1]], added: [1], reused: [], overwritten: 0, scattered: false });
    // Nor does an empty 200 keep its number over the empty bytes there.
    const empty = row({}, 200);
    assertRegion(paste(empty, W(blank)), empty, blank,
      { rect, mapping: [[200, 200]], added: [], reused: [], overwritten: 0, scattered: false });
    assertRegion(paste(empty, W(blank, ALL_MAP)), empty, blank,
      { rect, mapping: [[200, 1]], added: [], reused: [], overwritten: 0, scattered: false });
  });

  it('gives a value only a number that is a place for sprites', () => {
    // Sprites 1–127 hold other pixels, so the copy's 5 cannot keep its number; 128–191 are map rows under SPLIT.
    const five = row({ 5: 6 }, 5);
    const low = others(...SPRITES.slice(1, 128));
    assertRegion(paste(five, W(low, SPLIT)), five, low, { rect: five.rect, mapping: [[5, 192]], added: [192], reused: [], overwritten: 0, scattered: false });
  });

  it('judges free sprites on the target as it was before a replace', () => {
    // 60 is empty, and only the cells 4, 6 and 7, 6 of the region's place name it; 1–59 are taken.
    const target = withCells(others(...SPRITES.slice(1, 60)), RECT, [[60, 0, 0, 60]]);
    assertRegion(paste(R, W(target), { replace: true }), R, target, {
      rect: RECT, mapping: [[3, 61], [32, 90], [33, 91], [48, 106], [49, 107]], added: [61, 90, 91, 106, 107], reused: [], overwritten: 2, scattered: false,
    });
  });

  it('clears a region and counts the cells that had content', () => {
    // Cell 8, 6 lies outside the region and keeps its value.
    const target = withCells(blankMemory(), RECT, [[3, 0, 0, 5, 7], [0, 0, 9, 0]]);
    const { memory, ...fields } = doneOf(clear(W(target), RECT));
    assert.deepEqual(fields, { kind: 'regionCleared', rect: RECT, cells: 3 });
    assert.deepEqual(memory, withCells(target.slice(), RECT, [[0, 0, 0, 0], [0, 0, 0, 0]]));
    assert.equal(mapTile(memory, 8, 6), 7);
    assert.equal(clear(W(target), { x: 20, y: 20, w: 3, h: 3 }), undefined);

    // Where every part is map, row 32 is cells in the shared memory.
    const shared = withCells(blankMemory(), { x: 0, y: 31 }, [[0, 4], [5, 0]]);
    const across = { x: 0, y: 31, w: 2, h: 2 };
    const { memory: cleared, ...sharedFields } = doneOf(clear(W(shared, ALL_MAP), across));
    assert.deepEqual(sharedFields, { kind: 'regionCleared', rect: across, cells: 2 });
    assert.deepEqual(cleared, blankMemory());
  });

  it('stops a clear where the rectangle holds a row that is not map', () => {
    // Under all sprites row 32 is the bytes of sprites 128–143, though only cell 0, 31 has content (m5 Call 4).
    const content = withCells(blankMemory(), { x: 0, y: 31 }, [[1]]);
    assert.deepEqual(clear(W(content), { x: 0, y: 31, w: 2, h: 2 }), otherUse('sprites', [0]));
    // Under SPLIT rows 46–49 lie in part 3, of the map, and in part 4, of sprites.
    const cells = withCells(blankMemory(), { x: 0, y: 46 }, [[1], [2], [3], [4]]);
    assert.deepEqual(clear(W(cells, SPLIT), { x: 0, y: 46, w: 1, h: 4 }), otherUse('sprites', [4]));
    // The rows come before the cells: a rectangle with no content stops as well. Rows 58–63 lie in parts 6, of sprites,
    // and 7, of other data, and the lower part names the stop.
    assert.deepEqual(clear(W(blankMemory(), SPLIT), { x: 0, y: 58, w: 3, h: 6 }), otherUse('sprites', [6]));
    assert.deepEqual(clear(W(blankMemory(), SPLIT), { x: 0, y: 60, w: 3, h: 4 }), otherUse('other', [7]));
  });
});
