import * as assert from 'assert';
import { makeArtClip } from '../src/art/clip';
import type { SpriteClip } from '../src/art/clip';
import { clearSprite, copySprite, isEmptySprite, setCell, spriteKey, worldOf } from '../src/art/sheet';
import type { Use, World } from '../src/art/sheet';
import { clearSprites, pasteSprites, replaceSprites } from '../src/art/sprites';
import type { ArtDone, ArtStop, Step } from '../src/art/stops';
import type { Rect } from '../src/art/target';
import { blankMemory } from '../src/cart/memory';
import { paint, sheet } from './artHelpers';

type Pasted = Extract<ArtDone, { kind: 'sprites' }>;

const SPRITES = Array.from({ length: 256 }, (_, sprite) => sprite);
const TREE: Rect = { x: 0, y: 2, w: 2, h: 2 };
// A seed that paints a sprite equal to no sprite of the copies here.
const OTHER = 9;

const W = (memory: Uint8Array, use: Use = 'sprites', code: number[] = []) => worldOf(memory, use, new Set(code));

function clipOf(memory: Uint8Array, rect: Rect): SpriteClip {
  const made = makeArtClip('file:///carts/source.p8', 'source.p8', memory, 'sprites', { tab: 'sprites', rect });
  return made.kind === 'clip' && made.clip.kind === 'sprites' ? made.clip : assert.fail('no copy of sprites');
}

const S = sheet({ 32: 1, 33: 2, 48: 3, 49: 4 });
const tree = clipOf(S, TREE);
const treeWithout49 = clipOf(sheet({ 32: 1, 33: 2, 48: 3 }), TREE);
// Sprites 120 and 136, one above the other across the start of the shared memory.
const tall = clipOf(sheet({ 120: 5, 136: 6 }), { x: 8, y: 7, w: 1, h: 2 });

// A blank target with each of these sprites painted as another sprite.
function others(...sprites: number[]): Uint8Array {
  const memory = blankMemory();
  for (const sprite of sprites) paint(memory, sprite, OTHER);
  return memory;
}
// A target with every sprite painted as another sprite but these.
const crowded = (...free: number[]) => others(...SPRITES.filter(sprite => !free.includes(sprite)));

// Each runs an operation and checks that it left the memory of its world as it was.
function keeping<T>(world: World, run: (world: World) => T): T {
  const before = world.memory.slice();
  const result = run(world);
  assert.deepEqual(world.memory, before, 'the operation wrote the memory it was given');
  return result;
}
const paste = (clip: SpriteClip, world: World, into: { anchor?: number; sameCart?: boolean; scatter?: boolean } = {}) =>
  keeping(world, w => pasteSprites(clip, w, { sameCart: false, ...into }));
const replace = (clip: SpriteClip, world: World, at: number) => keeping(world, w => replaceSprites(clip, w, at));
const clear = (world: World, rect: Rect) => keeping(world, w => clearSprites(w, rect));

const stopped = (stop: ArtStop): Step => ({ kind: 'stopped', stop });

function doneOf(step: Step | undefined): ArtDone {
  if (step === undefined) return assert.fail('nothing done');
  return step.kind === 'done' ? step.done : assert.fail('stopped: ' + JSON.stringify(step.stop));
}

// The paste gave these fields, and its memory is the target with each added sprite copied from its source sprite and
// nothing else changed, while each reused sprite already equalled its source sprite.
function assertPasted(step: Step, clip: SpriteClip, target: Uint8Array, fields: Omit<Pasted, 'kind' | 'memory'>): Pasted {
  const done = doneOf(step);
  if (done.kind !== 'sprites') return assert.fail('done as ' + done.kind);
  const { memory, ...rest } = done;
  assert.deepEqual(rest, { kind: 'sprites', ...fields });
  const after = target.slice();
  for (const [source, to] of done.mapping) {
    if (done.added.includes(to)) copySprite(clip.memory, source, after, to);
    else assert.equal(spriteKey(target, to), spriteKey(clip.memory, source));
  }
  assert.deepEqual(memory, after);
  return done;
}

describe('pasting, replacing and clearing sprites under one use', () => {
  it('keeps its place where the place is free', () => {
    const target = blankMemory();
    const done = assertPasted(paste(tree, W(target)), tree, target,
      { at: 32, w: 2, h: 2, mapping: [[32, 32], [33, 33], [48, 48], [49, 49]], added: [32, 33, 48, 49], reused: [] });
    for (const sprite of [32, 33, 48, 49]) assert.equal(spriteKey(done.memory, sprite), spriteKey(S, sprite));
  });

  it('finds an equal block, at its own place first, else at the lowest', () => {
    const twice = sheet({ 40: 1, 41: 2, 56: 3, 57: 4, 100: 1, 101: 2, 116: 3, 117: 4 });
    const done = assertPasted(paste(tree, W(twice)), tree, twice,
      { at: 40, w: 2, h: 2, mapping: [[32, 40], [33, 41], [48, 56], [49, 57]], added: [], reused: [40, 41, 56, 57] });
    assert.deepEqual(done.memory, twice);
    const thrice = sheet({ 32: 1, 33: 2, 48: 3, 49: 4, 40: 1, 41: 2, 56: 3, 57: 4, 100: 1, 101: 2, 116: 3, 117: 4 });
    assertPasted(paste(tree, W(thrice)), tree, thrice,
      { at: 32, w: 2, h: 2, mapping: [[32, 32], [33, 33], [48, 48], [49, 49]], added: [], reused: [32, 33, 48, 49] });
    const belowOwn = sheet({ 1: 1, 2: 2, 17: 3, 18: 4, 32: 1, 33: 2, 48: 3, 49: 4 });
    assertPasted(paste(tree, W(belowOwn)), tree, belowOwn,
      { at: 32, w: 2, h: 2, mapping: [[32, 32], [33, 33], [48, 48], [49, 49]], added: [], reused: [32, 33, 48, 49] });
    // A cell names 40 and code holds 41: sprites in use that are equal are still an equal block.
    const used = sheet({ 40: 1, 41: 2, 56: 3, 57: 4 });
    setCell(used, 5, 5, 40);
    assertPasted(paste(tree, W(used, 'sprites', [41])), tree, used,
      { at: 40, w: 2, h: 2, mapping: [[32, 40], [33, 41], [48, 56], [49, 57]], added: [], reused: [40, 41, 56, 57] });
  });

  it('goes to the lowest place that fits when its own place is taken', () => {
    const target = others(32);
    assertPasted(paste(tree, W(target)), tree, target,
      { at: 1, w: 2, h: 2, mapping: [[32, 1], [33, 2], [48, 17], [49, 18]], added: [1, 2, 17, 18], reused: [] });
  });

  it('leaves the empty sprites of the rectangle out', () => {
    const target = others(32, 18);
    const done = assertPasted(paste(treeWithout49, W(target)), treeWithout49, target,
      { at: 1, w: 2, h: 2, mapping: [[32, 1], [33, 2], [48, 17]], added: [1, 2, 17], reused: [] });
    assert.equal(spriteKey(done.memory, 18), spriteKey(target, 18));
  });

  it('uses a place whose sprites are partly equal already', () => {
    const target = sheet({ 33: 2 });
    assertPasted(paste(tree, W(target)), tree, target,
      { at: 32, w: 2, h: 2, mapping: [[32, 32], [33, 33], [48, 48], [49, 49]], added: [32, 48, 49], reused: [33] });
  });

  it('never wraps past the last column or the last row', () => {
    // 15, 16, 31 and 32 would hold a 2 × 2 block only by wrapping from column 15 into the next row.
    assert.deepEqual(paste(tree, W(crowded(15, 16, 31, 32))),
      stopped({ kind: 'noPlace', w: 2, h: 2, free: 4, largest: { w: 1, h: 2, at: 15 }, scatter: true }));
    assert.deepEqual(paste(tree, W(crowded(254, 255))),
      stopped({ kind: 'noPlace', w: 2, h: 2, free: 2, largest: { w: 2, h: 1, at: 254 }, scatter: false }));
    const none = paste(tree, W(crowded()));
    assert.deepEqual(none, stopped({ kind: 'noPlace', w: 2, h: 2, free: 0, scatter: false }));
    assert.ok(none.kind === 'stopped' && !('largest' in none.stop), 'a stop with no free sprite has no largest');

    // From sprite 240, in the last row, a 2 × 2 block passes the bottom of the sheet, also where its lower row is empty.
    const blank = blankMemory();
    assert.deepEqual(paste(tree, W(blank), { anchor: 240 }), stopped({ kind: 'pastSheet', at: 240, w: 2, h: 2 }));
    const topRowOnly = clipOf(sheet({ 32: 1, 33: 2 }), TREE);
    assert.deepEqual(paste(topRowOnly, W(blank), { anchor: 240 }), stopped({ kind: 'pastSheet', at: 240, w: 2, h: 2 }));
  });

  it('takes a selected free sprite as the top left', () => {
    const blank = blankMemory();
    assertPasted(paste(tree, W(blank), { anchor: 100 }), tree, blank,
      { at: 100, w: 2, h: 2, mapping: [[32, 100], [33, 101], [48, 116], [49, 117]], added: [100, 101, 116, 117], reused: [] });
    assert.deepEqual(paste(tree, W(others(101)), { anchor: 100 }), stopped({ kind: 'anchorTaken', at: 100, w: 2, h: 2, taken: [101] }));
    assert.deepEqual(paste(tree, W(blank), { anchor: 47 }), stopped({ kind: 'pastSheet', at: 47, w: 2, h: 2 }));
    const kept = { at: 32, w: 2, h: 2, mapping: [[32, 32], [33, 33], [48, 48], [49, 49]] as [number, number][], added: [32, 33, 48, 49], reused: [] };
    const painted = others(100);
    assertPasted(paste(tree, W(painted), { anchor: 100 }), tree, painted, kept);
    const named = blankMemory();
    setCell(named, 3, 3, 100);
    assertPasted(paste(tree, W(named), { anchor: 100 }), tree, named, kept);
    assertPasted(paste(tree, W(blank, 'sprites', [100]), { anchor: 100 }), tree, blank, kept);
  });

  it('under the map use keeps out of sprites 128–255', () => {
    const blank = blankMemory();
    assertPasted(paste(tall, W(blank)), tall, blank, { at: 120, w: 1, h: 2, mapping: [[120, 120], [136, 136]], added: [120, 136], reused: [] });
    assertPasted(paste(tall, W(blank, 'map')), tall, blank, { at: 1, w: 1, h: 2, mapping: [[120, 1], [136, 17]], added: [1, 17], reused: [] });
    assert.deepEqual(paste(tree, W(blank, 'map'), { anchor: 115 }), stopped({ kind: 'sharedIsMap' }));
    assert.deepEqual(paste(tree, W(blank, 'map'), { anchor: 130 }), stopped({ kind: 'sharedIsMap' }));
    for (const use of ['map', 'sprites'] as const) {
      assert.deepEqual(paste(tree, W(blank, use), { anchor: 143 }), stopped({ kind: 'pastSheet', at: 143, w: 2, h: 2 }));
    }
    // Cell 8, 32 is the first pixels of sprite 130: with content there, 130 is no selected place (Call 10).
    const content = blankMemory();
    setCell(content, 8, 32, 7);
    assertPasted(paste(tree, W(content, 'map'), { anchor: 130 }), tree, content,
      { at: 32, w: 2, h: 2, mapping: [[32, 32], [33, 33], [48, 48], [49, 49]], added: [32, 33, 48, 49], reused: [] });
    // An equal block in 128–255 is map rows under the map use and is not reused there (design 3.5).
    const high = sheet({ 160: 1, 161: 2, 176: 3, 177: 4 });
    paint(high, 32, OTHER);
    assertPasted(paste(tree, W(high, 'map')), tree, high,
      { at: 1, w: 2, h: 2, mapping: [[32, 1], [33, 2], [48, 17], [49, 18]], added: [1, 2, 17, 18], reused: [] });
    assertPasted(paste(tree, W(high)), tree, high,
      { at: 160, w: 2, h: 2, mapping: [[32, 160], [33, 161], [48, 176], [49, 177]], added: [], reused: [160, 161, 176, 177] });
  });

  it('places one by one into the lowest free sprites once agreed', () => {
    const target = crowded(15, 16, 31, 32);
    const done = assertPasted(paste(tree, W(target), { scatter: true }), tree, target,
      { w: 2, h: 2, mapping: [[32, 15], [33, 16], [48, 31], [49, 32]], added: [15, 16, 31, 32], reused: [] });
    assert.deepEqual([done.at, done.w, done.h], [undefined, 2, 2]);
  });

  it('offers no one by one where free sprites are short', () => {
    const target = crowded(15, 16, 31);
    const stop = stopped({ kind: 'noPlace', w: 2, h: 2, free: 3, largest: { w: 1, h: 2, at: 15 }, scatter: false });
    assert.deepEqual(paste(tree, W(target)), stop);
    assert.deepEqual(paste(tree, W(target), { scatter: true }), stop);
  });

  it('stops a single sprite when no sprite is free', () => {
    const one = clipOf(S, { x: 0, y: 2, w: 1, h: 1 });
    assert.deepEqual(paste(one, W(crowded())), stopped({ kind: 'noFreeSprite' }));
    assert.deepEqual(paste(one, W(crowded()), { scatter: true }), stopped({ kind: 'noFreeSprite' }));
  });

  it('pastes a copy into its own cart beside the original', () => {
    assertPasted(paste(tree, W(S), { sameCart: true }), tree, S,
      { at: 1, w: 2, h: 2, mapping: [[32, 1], [33, 2], [48, 17], [49, 18]], added: [1, 2, 17, 18], reused: [] });
    assertPasted(paste(tree, W(S)), tree, S,
      { at: 32, w: 2, h: 2, mapping: [[32, 32], [33, 33], [48, 48], [49, 49]], added: [], reused: [32, 33, 48, 49] });
  });

  it('puts sprite 0 only over an equal sprite 0', () => {
    const pair = clipOf(sheet({ 0: 5, 1: 6 }), { x: 0, y: 0, w: 2, h: 1 });
    const blank = blankMemory();
    assertPasted(paste(pair, W(blank)), pair, blank, { at: 1, w: 2, h: 1, mapping: [[0, 1], [1, 2]], added: [1, 2], reused: [] });
    const zero = sheet({ 0: 5 });
    assertPasted(paste(pair, W(zero)), pair, zero, { at: 0, w: 2, h: 1, mapping: [[0, 0], [1, 1]], added: [1], reused: [0] });
  });

  it('a sprite that a call or a map cell uses is no place', () => {
    const fields = { at: 3, w: 2, h: 2, mapping: [[32, 3], [33, 4], [48, 19], [49, 20]] as [number, number][], added: [3, 4, 19, 20], reused: [] };
    const target = others(32);
    assertPasted(paste(tree, W(target, 'sprites', [2])), tree, target, fields);
    const named = others(32);
    setCell(named, 10, 10, 2);
    assertPasted(paste(tree, W(named)), tree, named, fields);
  });

  it('replaces the rectangle with the copy, empty sprites too', () => {
    // The flags differ at 32 and 49 only. Of the cells, two hold 32, one holds the cleared 49, and every other one is 0,
    // which names no sprite.
    const target = blankMemory();
    paint(target, 32, OTHER, 1);
    paint(target, 33, OTHER);
    paint(target, 48, OTHER);
    paint(target, 49, OTHER, 4);
    setCell(target, 1, 1, 32);
    setCell(target, 2, 31, 32);
    setCell(target, 3, 3, 49);
    const done = doneOf(replace(treeWithout49, W(target), 32));
    const { memory, ...fields } = done;
    assert.deepEqual(fields, { kind: 'spritesReplaced', at: 32, w: 2, h: 2, cleared: [49], changed: [32, 33, 48], flags: 2, cells: 3 });
    const after = target.slice();
    for (const sprite of [32, 33, 48]) copySprite(treeWithout49.memory, sprite, after, sprite);
    clearSprite(after, 49);
    assert.deepEqual(memory, after);
    assert.equal(isEmptySprite(memory, 49), true);

    // Every cell of a blank map is 0, which names no sprite, not even a changed sprite 0 (Call 20).
    const zero = clipOf(sheet({ 0: 5 }), { x: 0, y: 0, w: 1, h: 1 });
    const { memory: overZero, ...zeroFields } = doneOf(replace(zero, W(blankMemory()), 0));
    assert.deepEqual(zeroFields, { kind: 'spritesReplaced', at: 0, w: 1, h: 1, cleared: [], changed: [0], flags: 0, cells: 0 });
    assert.deepEqual(overZero, sheet({ 0: 5 }));
  });

  it('answers a replace that changes nothing as an equal block', () => {
    const target = S.slice();
    assertPasted(replace(tree, W(target), 32), tree, target,
      { at: 32, w: 2, h: 2, mapping: [[32, 32], [33, 33], [48, 48], [49, 49]], added: [], reused: [32, 33, 48, 49] });
  });

  it('refuses a replace past the sheet, or into sprites 128–255 under the map use', () => {
    assert.deepEqual(replace(tree, W(blankMemory()), 47), stopped({ kind: 'pastSheet', at: 47, w: 2, h: 2 }));
    // From 127, in the last column, the block passes the sheet and its lower row lies in 128–255: the sheet comes first.
    assert.deepEqual(replace(tree, W(blankMemory(), 'map'), 127), stopped({ kind: 'pastSheet', at: 127, w: 2, h: 2 }));
    assert.deepEqual(replace(tree, W(blankMemory()), 240), stopped({ kind: 'pastSheet', at: 240, w: 2, h: 2 }));
    assert.deepEqual(replace(tall, W(blankMemory(), 'map'), 120), stopped({ kind: 'sharedIsMap' }));
    const lowerEqual = sheet({ 136: 6 });
    const { memory, ...fields } = doneOf(replace(tall, W(lowerEqual, 'map'), 120));
    assert.deepEqual(fields, { kind: 'spritesReplaced', at: 120, w: 1, h: 2, cleared: [], changed: [120], flags: 0, cells: 0 });
    const after = lowerEqual.slice();
    copySprite(tall.memory, 120, after, 120);
    assert.deepEqual(memory, after);
  });

  it('clears the sprites that have content and counts their cells', () => {
    const target = sheet({ 32: 1, 33: 2, 48: 3 });
    setCell(target, 0, 0, 33);
    const rect = { x: 0, y: 2, w: 3, h: 2 };
    const { memory, ...fields } = doneOf(clear(W(target), rect));
    assert.deepEqual(fields, { kind: 'spritesCleared', rect, sprites: [32, 33, 48], cells: 1 });
    const after = target.slice();
    for (const sprite of [32, 33, 48]) clearSprite(after, sprite);
    assert.deepEqual(memory, after);
    assert.equal(clear(W(target), { x: 4, y: 4, w: 2, h: 2 }), undefined);

    // Cell 0, 32 is the first pixels of sprite 128.
    const shared = sheet({ 112: 1 });
    setCell(shared, 0, 32, 5);
    const across = { x: 0, y: 7, w: 1, h: 2 };
    assert.deepEqual(clear(W(shared, 'map'), across), stopped({ kind: 'sharedIsMap' }));
    const { memory: cleared, ...asSprites } = doneOf(clear(W(shared), across));
    assert.deepEqual(asSprites, { kind: 'spritesCleared', rect: across, sprites: [112, 128], cells: 0 });
    assert.deepEqual(cleared, blankMemory());
  });
});
