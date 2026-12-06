import * as assert from 'assert';
import { makeArtClip } from '../src/art/clip';
import type { ArtClip, MapClip, SpriteClip } from '../src/art/clip';
import { runArt } from '../src/art/operate';
import type { Answers, ArtAction, ArtOp, ArtOutcome } from '../src/art/operate';
import { clearRegion, pasteRegion } from '../src/art/region';
import { worldOf } from '../src/art/sheet';
import type { Use } from '../src/art/sheet';
import { pasteSprites, replaceSprites } from '../src/art/sprites';
import type { ArtDone, ArtStop, Step } from '../src/art/stops';
import type { ArtTarget, Rect } from '../src/art/target';
import type { SharedRegion } from '../src/cart/cart';
import { blankMemory, SHARED } from '../src/cart/memory';
import { others, sheet, SPRITES, W, withCells } from './artHelpers';

type NotSet = Extract<ArtStop, { kind: 'sharedNotSet' }>;
type Moved = Extract<ArtDone, { kind: 'spritesMoved' }>;

// The SpriteClip and the MapClip of makeArtClip.
function spriteClip(memory: Uint8Array, rect: Rect): SpriteClip {
  const made = makeArtClip('file:///carts/source.p8', 'source.p8', memory, 'sprites', { tab: 'sprites', rect });
  return made.kind === 'clip' && made.clip.kind === 'sprites' ? made.clip : assert.fail('no copy of sprites');
}
function region(memory: Uint8Array, rect: Rect, use: Use = 'sprites'): MapClip {
  const made = makeArtClip('file:///carts/source.p8', 'source.p8', memory, use, { tab: 'map', rect });
  return made.kind === 'clip' && made.clip.kind === 'map' ? made.clip : assert.fail('no copy of a region');
}

// The tree, a 2 × 2 block of sprites 32, 33, 48 and 49, and its sprite 32 alone.
const TREE: Rect = { x: 0, y: 2, w: 2, h: 2 };
const S = sheet({ 32: 1, 33: 2, 48: 3, 49: 4 });
const tree = spriteClip(S, TREE);
const one = spriteClip(S, { x: 0, y: 2, w: 1, h: 1 });
// The region R of 4 × 2 cells at 4, 6, whose values are 3, 32, 33, 48 and 49.
const RECT: Rect = { x: 4, y: 6, w: 4, h: 2 };
const R = region(withCells(sheet({ 3: 1, 32: 2, 33: 3, 48: 4, 49: 5 }), RECT, [[3, 32, 33, 0], [0, 48, 49, 3]]), RECT);

// A target with every sprite of 1–255 painted as another sprite but these.
const fullBut = (...free: number[]) => others(...SPRITES.slice(1).filter(number => !free.includes(number)));
// Every sprite of 1–127 painted and 128–255 zero: room only under the sprites use.
const LOW_FULL = others(...SPRITES.slice(1, 128));
// R's place has a cell of content, and the only free sprites, 1, 2, 4, 5 and 6, cannot hold its group's arrangement.
const CONTENT_NO_PLACE = withCells(fullBut(1, 2, 4, 5, 6), RECT, [[10]]);

// A selection of one sprite on the Sprites tab, and of one cell on the Map tab.
const sprite = (n: number): ArtTarget => ({ tab: 'sprites', rect: { x: n % 16, y: Math.floor(n / 16), w: 1, h: 1 } });
const cell = (x: number, y: number): ArtTarget => ({ tab: 'map', rect: { x, y, w: 1, h: 1 } });

const paste = (clip: ArtClip, at?: ArtTarget): ArtOp => ({ kind: 'paste', clip, at, sameCart: false });
const replace = (clip: ArtClip, at?: ArtTarget): ArtOp => ({ kind: 'replace', clip, at, sameCart: false });
const clear = (target: ArtTarget): ArtOp => ({ kind: 'clear', target });
const move = (rect: Rect, to: number, mapFollows = true): ArtOp => ({ kind: 'move', rect, to, mapFollows });

// runArt with the sprites that calls in code use, none unless given, checking that it left the memory it was given as
// it was.
function run(op: ArtOp, memory: Uint8Array, shared: SharedRegion = 'sprites', answers: Answers = {}, code: number[] = []): ArtOutcome {
  const before = memory.slice();
  const outcome = runArt(op, memory, shared, new Set(code), answers);
  assert.deepEqual(memory, before, 'runArt wrote the memory it was given');
  return outcome;
}

// The outcome of a step that the functions of one use give.
function done(action: ArtAction, step: Step | undefined): ArtOutcome {
  return step?.kind === 'done' ? { kind: 'done', action, done: step.done } : assert.fail('the expected step is not done');
}
const stopped = (action: ArtAction, stop: ArtStop, options: Answers[] = []): ArtOutcome => ({ kind: 'stopped', action, stop, options });
const notSet = (reason: Exclude<NotSet['reason'], 'rowsShared'>, uses: Use[]): ArtStop => ({ kind: 'sharedNotSet', reason, uses });
const rowsShared = (rows: [number, number], uses: Use[]): ArtStop => ({ kind: 'sharedNotSet', reason: 'rowsShared', rows, uses });
const NOTHING: ArtOutcome = { kind: 'nothing' };

// The outcome of a move that is done, with every field of the move written out.
const moved = (fields: Omit<Moved, 'kind'>): ArtOutcome => ({ kind: 'done', action: 'move', done: { kind: 'spritesMoved', ...fields } });
// S after the tree moved to 36, whose empty sprites went to 32, 33, 48 and 49.
const treeAt36 = () => sheet({ 36: 1, 37: 2, 52: 3, 53: 4 });

// What an outcome did, without its memory.
function fieldsOf(outcome: ArtOutcome): object {
  if (outcome.kind !== 'done') return assert.fail('not done: ' + JSON.stringify(outcome));
  const { memory, ...fields } = outcome.done;
  return fields;
}

describe('running an operation on sprites or map under the use of the shared memory', () => {
  it('runs under the setting', () => {
    const blank = blankMemory();
    assert.deepEqual(run(paste(tree, sprite(115)), blank, 'map'), stopped('paste', { kind: 'sharedIsMap' }));
    assert.deepEqual(run(paste(tree, sprite(115)), blank, 'sprites'),
      done('paste', pasteSprites(tree, W(blank), { anchor: 115, sameCart: false })));
    // Set to map, a target with no room in 1–127 stops for want of a place, and without one by one it has no button.
    assert.deepEqual(run(paste(tree), LOW_FULL, 'map'), stopped('paste', { kind: 'noPlace', w: 2, h: 2, free: 0, scatter: false }));
  });

  it('not set: runs when both uses write the same bytes and report the same', () => {
    const blank = blankMemory();
    assert.deepEqual(run(paste(R), blank, 'undecided'), done('paste', pasteRegion(R, W(blank), {})));
  });

  it('not set: asks when only the sprites use has room', () => {
    const noRoomLow = stopped('paste', notSet('noRoomLow', ['sprites']), [{ use: 'sprites' }]);
    assert.deepEqual(run(paste(tree), LOW_FULL, 'undecided'), noRoomLow);
    // The map use stops as well without a free sprite for one sprite, and without a place for a region's group.
    assert.deepEqual(run(paste(one), LOW_FULL, 'undecided'), noRoomLow);
    assert.deepEqual(run(paste(R), LOW_FULL, 'undecided'), noRoomLow);
    // Cells name an empty sprite 200, which keeps its number under the sprites use only, while sprite 5 goes on 60, the
    // one free sprite of 1–127 (Call 11).
    const withEmpty = region(withCells(sheet({ 5: 6 }), { x: 0, y: 0 }, [[5, 200]]), { x: 0, y: 0, w: 2, h: 1 });
    const free60 = others(...SPRITES.slice(1, 128).filter(number => number !== 60));
    assert.deepEqual(run(paste(withEmpty), free60, 'undecided'), noRoomLow);
  });

  it('not set: asks when the selected place is in sprites 128–255', () => {
    assert.deepEqual(run(paste(tree, sprite(130)), blankMemory(), 'undecided'),
      stopped('paste', notSet('spritesShared', ['sprites']), [{ use: 'sprites' }]));
  });

  it('not set: asks when a replace or a clear changes sprites 128–255', () => {
    // From 120 the tree replaces 120, 121, 136 and 137; the map use stops at 136 and 137.
    assert.deepEqual(run(replace(tree, sprite(120)), blankMemory(), 'undecided'),
      stopped('replace', notSet('spritesShared', ['sprites']), [{ use: 'sprites' }]));
    assert.deepEqual(run(clear(sprite(130)), sheet({ 130: 1 }), 'undecided'),
      stopped('clear', notSet('spritesShared', ['sprites']), [{ use: 'sprites' }]));
  });

  it('not set: asks when the region reaches rows 32–63', () => {
    assert.deepEqual(run(paste(R, cell(0, 31)), blankMemory(), 'undecided'),
      stopped('paste', rowsShared([32, 32], ['map']), [{ use: 'map' }]));
    assert.deepEqual(run(replace(R, cell(0, 31)), blankMemory(), 'undecided'),
      stopped('replace', rowsShared([32, 32], ['map']), [{ use: 'map' }]));
    // Under the map use cell 0, 31 has content, a question of its own: no use completes without it, so no button.
    const content = withCells(blankMemory(), { x: 0, y: 31 }, [[7]]);
    assert.deepEqual(run(paste(R, cell(0, 31)), content, 'undecided'), stopped('paste', rowsShared([32, 32], [])));
    // A region copied from rows 40–41 of a cart that uses the shared memory as map goes to its own rows.
    const low = region(withCells(sheet({ 3: 1, 5: 2 }), { x: 4, y: 40 }, [[3, 5], [5, 3]]), { x: 4, y: 40, w: 2, h: 2 }, 'map');
    assert.deepEqual(run(paste(low), blankMemory(), 'undecided'),
      stopped('paste', rowsShared([40, 41], ['map']), [{ use: 'map' }]));
  });

  it('not set: asks when both uses complete with different results', () => {
    // Byte 0x1000 is cell 0, 32, which names sprite 9 under the map use only (m4 §3).
    const target = blankMemory();
    target[SHARED] = 9;
    const nine = spriteClip(sheet({ 9: 5 }), { x: 9, y: 0, w: 1, h: 1 });
    assert.deepEqual(run(paste(nine), target, 'undecided'),
      stopped('paste', notSet('differ', ['sprites', 'map']), [{ use: 'sprites' }, { use: 'map' }]));
  });

  it('not set: asks with the reason differ when the one use that completes does so for another cause', () => {
    // Cell 0, 32 names sprite 50, so 50 is free under the sprites use only.
    const free50 = withCells(others(...SPRITES.slice(1, 128).filter(number => number !== 50)), { x: 0, y: 32 }, [[50]]);
    // The sprites use puts sprite 32 on 50, in 1–127, while the map use has no free sprite.
    assert.deepEqual(run(paste(one), free50, 'undecided'), stopped('paste', notSet('differ', ['sprites']), [{ use: 'sprites' }]));
    // At the selected 50 the block finds 51 taken; under the map use 50 is no selected place, and the block keeps its own.
    const taken51 = withCells(others(51), { x: 0, y: 32 }, [[50]]);
    assert.deepEqual(run(paste(tree, sprite(50)), taken51, 'undecided'), stopped('paste', notSet('differ', ['map']), [{ use: 'map' }]));
  });

  it('not set: asks for the arrangement first when both uses stop there', () => {
    const target = fullBut(130, 140, 150, 160);
    assert.deepEqual(run(paste(tree), target, 'undecided'),
      stopped('paste', { kind: 'noPlace', w: 2, h: 2, free: 4, largest: { w: 1, h: 1, at: 130 }, scatter: true }, [{ scatter: true }]));
    assert.deepEqual(run(paste(tree), target, 'undecided', { scatter: true }),
      stopped('paste', notSet('noRoomLow', ['sprites']), [{ scatter: true, use: 'sprites' }]));
  });

  it('not set: gives the stop of the sprites use when both stop otherwise', () => {
    assert.deepEqual(run(paste(R, cell(126, 31)), blankMemory(), 'undecided'),
      stopped('paste', { kind: 'pastMapEdge', rect: { x: 126, y: 31, w: 4, h: 2 }, edge: 'column', last: 31 }));
  });

  it('runs under the use of an answer', () => {
    const outcome = run(paste(tree), LOW_FULL, 'undecided', { use: 'sprites' });
    assert.deepEqual(outcome, done('paste', pasteSprites(tree, W(LOW_FULL), { sameCart: false })));
    assert.deepEqual(fieldsOf(outcome),
      { kind: 'sprites', at: 128, w: 2, h: 2, mapping: [[32, 128], [33, 129], [48, 144], [49, 145]], added: [128, 129, 144, 145], reused: [] });
  });

  it('asks one question at a time and goes on with the answers', () => {
    assert.deepEqual(run(paste(R), CONTENT_NO_PLACE),
      stopped('paste', { kind: 'cellsHaveContent', rect: RECT, cells: 1 }, [{ replace: true }]));
    assert.deepEqual(run(paste(R), CONTENT_NO_PLACE, 'sprites', { replace: true }),
      stopped('replace', { kind: 'noGroupPlace', need: 5, free: 5, scatter: true }, [{ replace: true, scatter: true }]));
    assert.deepEqual(run(paste(R), CONTENT_NO_PLACE, 'sprites', { replace: true, scatter: true }),
      done('replace', pasteRegion(R, W(CONTENT_NO_PLACE), { replace: true, scatter: true })));
    // Content found after a use was named, as where cell 1, 32 was written before the button was used, keeps the use.
    const reaching = withCells(blankMemory(), { x: 1, y: 32 }, [[7]]);
    assert.deepEqual(run(paste(R, cell(0, 31)), reaching, 'map', { use: 'map' }),
      stopped('paste', { kind: 'cellsHaveContent', rect: { x: 0, y: 31, w: 4, h: 2 }, cells: 1 }, [{ use: 'map', replace: true }]));
  });

  it('a paste answered with replace is a replace from then on', () => {
    const asked: Answers[] = [{}, { replace: true }, { replace: true, scatter: true }];
    const outcomes = asked.map(answers => run(paste(R), CONTENT_NO_PLACE, 'sprites', answers));
    assert.deepEqual(outcomes.map(outcome => outcome.kind === 'nothing' ? outcome.kind : outcome.action), ['paste', 'replace', 'replace']);
  });

  it('a replace needs a place on the tab of what it replaces', () => {
    const blank = blankMemory();
    for (const at of [undefined, cell(0, 0)]) {
      assert.deepEqual(run(replace(tree, at), blank), stopped('replace', { kind: 'replaceNeedsSprites' }));
    }
    for (const at of [undefined, sprite(0)]) {
      assert.deepEqual(run(replace(R, at), blank), stopped('replace', { kind: 'replaceNeedsCells' }));
    }
    assert.deepEqual(run(replace(tree, sprite(100)), blank), done('replace', replaceSprites(tree, W(blank), 100)));
  });

  it('replaces a region where it was asked, content or not', () => {
    const fields = { kind: 'region', rect: { x: 10, y: 2, w: 4, h: 2 }, mapping: [[3, 3], [32, 32], [33, 33], [48, 48], [49, 49]],
      added: [3, 32, 33, 48, 49], reused: [], scattered: false };
    const blank = blankMemory();
    const overEmpty = run(replace(R, cell(10, 2)), blank);
    assert.deepEqual(overEmpty, done('replace', pasteRegion(R, W(blank), { at: { x: 10, y: 2 }, replace: true })));
    assert.deepEqual(fieldsOf(overEmpty), { ...fields, overwritten: 0 });
    const content = withCells(blankMemory(), { x: 10, y: 2 }, [[7, 7]]);
    const overContent = run(replace(R, cell(10, 2)), content);
    assert.deepEqual(overContent, done('replace', pasteRegion(R, W(content), { at: { x: 10, y: 2 }, replace: true })));
    assert.deepEqual(fieldsOf(overContent), { ...fields, overwritten: 2 });
    // Over content and with no place for its group's arrangement, a replace asks only about the arrangement, and goes on
    // with one by one.
    assert.deepEqual(run(replace(R, cell(4, 6)), CONTENT_NO_PLACE),
      stopped('replace', { kind: 'noGroupPlace', need: 5, free: 5, scatter: true }, [{ scatter: true }]));
    assert.deepEqual(run(replace(R, cell(4, 6)), CONTENT_NO_PLACE, 'sprites', { scatter: true }),
      done('replace', pasteRegion(R, W(CONTENT_NO_PLACE), { at: { x: 4, y: 6 }, replace: true, scatter: true })));
  });

  it('takes a selection as a place only on the tab of the copy', () => {
    const blank = blankMemory();
    // Cell 4, 6 is where sprite 100 would be, and sprite 42 is where cell 10, 2 would be.
    assert.deepEqual(run(paste(tree, cell(4, 6)), blank), done('paste', pasteSprites(tree, W(blank), { sameCart: false })));
    assert.deepEqual(run(paste(R, sprite(42)), blank), done('paste', pasteRegion(R, W(blank), {})));
    assert.deepEqual(run(paste(tree, sprite(100)), blank), done('paste', pasteSprites(tree, W(blank), { anchor: 100, sameCart: false })));
    assert.deepEqual(run(paste(R, cell(10, 2)), blank), done('paste', pasteRegion(R, W(blank), { at: { x: 10, y: 2 } })));
  });

  it('pastes into its own cart as a second copy', () => {
    assert.deepEqual(run({ kind: 'paste', clip: tree, sameCart: true }, S), done('paste', pasteSprites(tree, W(S), { sameCart: true })));
    assert.deepEqual(run(paste(tree), S), done('paste', pasteSprites(tree, W(S), { sameCart: false })));
  });

  it('gives no sprite that a call in code uses', () => {
    // A call uses sprite 32, so the copy of sprite 32 goes on 1, under the setting and under both uses alike.
    const blank = blankMemory();
    for (const shared of ['sprites', 'undecided'] as const) {
      const outcome = run(paste(one), blank, shared, {}, [32]);
      assert.deepEqual(outcome, done('paste', pasteSprites(one, worldOf(blank, 'sprites', new Set([32])), { sameCart: false })));
      assert.deepEqual(fieldsOf(outcome), { kind: 'sprites', at: 1, w: 1, h: 1, mapping: [[32, 1]], added: [1], reused: [] });
    }
  });

  it('does nothing for a clear of nothing', () => {
    const blank = blankMemory();
    for (const shared of ['sprites', 'map', 'undecided'] as const) {
      assert.deepEqual(run(clear({ tab: 'sprites', rect: { x: 4, y: 4, w: 2, h: 2 } }), blank, shared), NOTHING);
      assert.deepEqual(run(clear({ tab: 'map', rect: { x: 20, y: 20, w: 3, h: 3 } }), blank, shared), NOTHING);
    }
  });

  it('clears under both uses', () => {
    // Byte 0x1000 is cell 0, 32, which names sprite 9 under the map use only (m4 §3).
    const target = sheet({ 9: 1 });
    target[SHARED] = 9;
    assert.deepEqual(run(clear(sprite(9)), target, 'undecided'),
      stopped('clear', notSet('differ', ['sprites', 'map']), [{ use: 'sprites' }, { use: 'map' }]));
    // Cells of rows 0–31 are the same map under both uses.
    const cells = withCells(blankMemory(), { x: 2, y: 3 }, [[5, 6]]);
    const rect = { x: 2, y: 3, w: 2, h: 1 };
    assert.deepEqual(run(clear({ tab: 'map', rect }), cells, 'undecided'), done('clear', clearRegion(W(cells), rect)));
  });

  it('moves under the setting', () => {
    assert.deepEqual(run(move(TREE, 36), S, 'sprites'), moved({ memory: treeAt36(), rect: TREE, to: 36, swapped: false, cells: 0, followed: true }));
  });

  it('not set: moves when both uses give the same', () => {
    // The shared memory is 0, which names no sprite under the map use, and cells of rows 0–31 are the same map under both.
    const named = withCells(S.slice(), { x: 3, y: 4 }, [[32, 49]]);
    assert.deepEqual(run(move(TREE, 36), named, 'undecided'),
      moved({ memory: withCells(treeAt36(), { x: 3, y: 4 }, [[36, 53]]), rect: TREE, to: 36, swapped: false, cells: 2, followed: true }));
  });

  it('not set: asks when a byte of the shared memory equals a moved number', () => {
    // Byte 0x1000 is cell 0, 32, which names sprite 32 under the map use only (m4 §3).
    const target = S.slice();
    target[SHARED] = 32;
    const differ = stopped('move', notSet('differ', ['sprites', 'map']), [{ use: 'sprites' }, { use: 'map' }]);
    assert.deepEqual(run(move(TREE, 36), target, 'undecided'), differ);
    // With the switch off both uses write the same bytes, but only the map use counts the cell it leaves.
    assert.deepEqual(run(move(TREE, 36, false), target, 'undecided'), differ);
    // Under the map use cell 0, 32 follows the sprite to 36.
    const after = treeAt36();
    after[SHARED] = 36;
    assert.deepEqual(run(move(TREE, 36), target, 'undecided', { use: 'map' }),
      moved({ memory: after, rect: TREE, to: 36, swapped: false, cells: 1, followed: true }));
  });

  it('not set: asks when the move reaches sprites 128–255', () => {
    assert.deepEqual(run(move({ x: 0, y: 7, w: 1, h: 1 }, 128), sheet({ 112: 1 }), 'undecided'),
      stopped('move', notSet('spritesShared', ['sprites']), [{ use: 'sprites' }]));
  });

  it('not set: gives the stop of sprite 0', () => {
    assert.deepEqual(run(move({ x: 0, y: 0, w: 2, h: 1 }, 5), sheet({ 0: 1, 1: 2 }), 'undecided'), stopped('move', { kind: 'spriteZero' }));
  });
});
