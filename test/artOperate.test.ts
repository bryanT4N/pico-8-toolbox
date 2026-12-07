import * as assert from 'assert';
import { makeArtClip } from '../src/art/clip';
import type { ArtClip, MapClip, SpriteClip } from '../src/art/clip';
import { runArt } from '../src/art/operate';
import type { Answers, ArtAction, ArtOp, ArtOutcome } from '../src/art/operate';
import { clearRegion, pasteRegion } from '../src/art/region';
import { worldOf } from '../src/art/sheet';
import { clearSprites, pasteSprites, replaceSprites } from '../src/art/sprites';
import type { ArtDone, ArtStop, Step } from '../src/art/stops';
import type { ArtTarget, Rect } from '../src/art/target';
import { blankMemory, SHARED } from '../src/cart/memory';
import { ALL_MAP, ALL_SPRITES } from '../src/cart/parts';
import type { PartUses } from '../src/cart/parts';
import { crowded, others, sheet, SPLIT, SPRITES, W, withCells } from './artHelpers';

type Moved = Extract<ArtDone, { kind: 'spritesMoved' }>;

// The SpriteClip and the MapClip of makeArtClip.
function spriteClip(memory: Uint8Array, rect: Rect): SpriteClip {
  const made = makeArtClip('file:///carts/source.p8', 'source.p8', memory, ALL_SPRITES, { tab: 'sprites', rect });
  return made.kind === 'clip' && made.clip.kind === 'sprites' ? made.clip : assert.fail('no copy of sprites');
}
function region(memory: Uint8Array, rect: Rect): MapClip {
  const made = makeArtClip('file:///carts/source.p8', 'source.p8', memory, ALL_SPRITES, { tab: 'map', rect });
  return made.kind === 'clip' && made.clip.kind === 'map' ? made.clip : assert.fail('no copy of a region');
}

// The tree, a 2 × 2 block of sprites 32, 33, 48 and 49, and its sprite 32 alone.
const TREE: Rect = { x: 0, y: 2, w: 2, h: 2 };
const S = sheet({ 32: 1, 33: 2, 48: 3, 49: 4 });
const tree = spriteClip(S, TREE);
const one = spriteClip(S, { x: 0, y: 2, w: 1, h: 1 });
// The region R of 4 × 2 cells at 4, 6, whose values are 3, 32, 33, 48 and 49.
const RECT: Rect = { x: 4, y: 6, w: 4, h: 2 };
const SOURCE = withCells(sheet({ 3: 1, 32: 2, 33: 3, 48: 4, 49: 5 }), RECT, [[3, 32, 33, 0], [0, 48, 49, 3]]);
const R = region(SOURCE, RECT);
// Its 2 × 2 cells at 5, 6.
const SQUARE = region(SOURCE, { x: 5, y: 6, w: 2, h: 2 });

// A target with every sprite of 1–255 painted as another sprite but these.
const fullBut = (...free: number[]) => others(...SPRITES.slice(1).filter(number => !free.includes(number)));
// Every sprite of 1–127 painted and 128–255 zero: room only under all sprites.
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
function run(op: ArtOp, memory: Uint8Array, uses: PartUses = ALL_SPRITES, answers: Answers = {}, code: number[] = []): ArtOutcome {
  const before = memory.slice();
  const outcome = runArt(op, memory, uses, new Set(code), answers);
  assert.deepEqual(memory, before, 'runArt wrote the memory it was given');
  return outcome;
}

// The outcome of a step that the functions of the art layer give in a world.
function done(action: ArtAction, step: Step | undefined): ArtOutcome {
  return step?.kind === 'done' ? { kind: 'done', action, done: step.done } : assert.fail('the expected step is not done');
}
const stopped = (action: ArtAction, stop: ArtStop, options: Answers[] = []): ArtOutcome => ({ kind: 'stopped', action, stop, options });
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

describe('running an operation on sprites or map under the uses of the shared memory', () => {
  it('runs under all sprites and where every part is map', () => {
    const blank = blankMemory();
    assert.deepEqual(run(paste(tree, sprite(115)), blank, ALL_MAP), stopped('paste', { kind: 'otherUse', tab: 'sprites', use: 'map', parts: [0] }));
    assert.deepEqual(run(paste(tree, sprite(115)), blank, ALL_SPRITES),
      done('paste', pasteSprites(tree, W(blank), { anchor: 115, sameCart: false })));
    // Where every part is map, a target with no room in 1–127 stops for want of a place, and without one by one it has no
    // button.
    assert.deepEqual(run(paste(tree), LOW_FULL, ALL_MAP), stopped('paste', { kind: 'noPlace', w: 2, h: 2, free: 0, scatter: false }));
  });

  // Only sprites 200, 201, 216 and 217 are free, all in the shared memory (m5 design 3.1).
  it('pastes into the shared memory under all sprites, finds no place where every part is map, and asks nothing about the uses', () => {
    const target = crowded(200, 201, 216, 217);
    const asSprites = run(paste(tree), target, ALL_SPRITES);
    assert.deepEqual(asSprites, done('paste', pasteSprites(tree, W(target), { sameCart: false })));
    assert.deepEqual(fieldsOf(asSprites),
      { kind: 'sprites', at: 200, w: 2, h: 2, mapping: [[32, 200], [33, 201], [48, 216], [49, 217]], added: [200, 201, 216, 217], reused: [] });
    assert.deepEqual(run(paste(tree), target, ALL_MAP), stopped('paste', { kind: 'noPlace', w: 2, h: 2, free: 0, scatter: false }));
  });

  // Rows 47 and 48 lie in part 3, of the map, and in part 4, of sprites.
  it('runs under the uses of the parts', () => {
    assert.deepEqual(run(paste(SQUARE, cell(0, 47)), blankMemory(), SPLIT), stopped('paste', { kind: 'otherUse', tab: 'map', use: 'sprites', parts: [4] }));
  });

  it('asks one question at a time and goes on with the answers', () => {
    assert.deepEqual(run(paste(R), CONTENT_NO_PLACE),
      stopped('paste', { kind: 'cellsHaveContent', rect: RECT, cells: 1 }, [{ replace: true }]));
    assert.deepEqual(run(paste(R), CONTENT_NO_PLACE, ALL_SPRITES, { replace: true }),
      stopped('replace', { kind: 'noGroupPlace', need: 5, free: 5, scatter: true }, [{ replace: true, scatter: true }]));
    assert.deepEqual(run(paste(R), CONTENT_NO_PLACE, ALL_SPRITES, { replace: true, scatter: true }),
      done('replace', pasteRegion(R, W(CONTENT_NO_PLACE), { replace: true, scatter: true })));
  });

  it('a paste answered with replace is a replace from then on', () => {
    const asked: Answers[] = [{}, { replace: true }, { replace: true, scatter: true }];
    const outcomes = asked.map(answers => run(paste(R), CONTENT_NO_PLACE, ALL_SPRITES, answers));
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
    assert.deepEqual(run(replace(R, cell(4, 6)), CONTENT_NO_PLACE, ALL_SPRITES, { scatter: true }),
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
    // A call uses sprite 32, so the copy of sprite 32 goes on 1.
    const blank = blankMemory();
    const outcome = run(paste(one), blank, ALL_SPRITES, {}, [32]);
    assert.deepEqual(outcome, done('paste', pasteSprites(one, worldOf(blank, ALL_SPRITES, new Set([32])), { sameCart: false })));
    assert.deepEqual(fieldsOf(outcome), { kind: 'sprites', at: 1, w: 1, h: 1, mapping: [[32, 1]], added: [1], reused: [] });
  });

  it('does nothing for a clear of nothing', () => {
    const blank = blankMemory();
    for (const uses of [ALL_SPRITES, ALL_MAP]) {
      assert.deepEqual(run(clear({ tab: 'sprites', rect: { x: 4, y: 4, w: 2, h: 2 } }), blank, uses), NOTHING);
      assert.deepEqual(run(clear({ tab: 'map', rect: { x: 20, y: 20, w: 3, h: 3 } }), blank, uses), NOTHING);
    }
  });

  it('clears under all sprites and under all map', () => {
    // Byte 0x1000 is cell 0, 32, which names sprite 9 only where every part is map (m4 §3).
    const target = sheet({ 9: 1 });
    target[SHARED] = 9;
    const cleared = [ALL_SPRITES, ALL_MAP].map(uses => {
      const outcome = run(clear(sprite(9)), target, uses);
      assert.deepEqual(outcome, done('clear', clearSprites(W(target, uses), sprite(9).rect)));
      return fieldsOf(outcome);
    });
    assert.deepEqual(cleared, [
      { kind: 'spritesCleared', rect: sprite(9).rect, sprites: [9], cells: 0 },
      { kind: 'spritesCleared', rect: sprite(9).rect, sprites: [9], cells: 1 },
    ]);
    // Cells of rows 0–31 are the same map whatever the uses of the parts.
    const cells = withCells(blankMemory(), { x: 2, y: 3 }, [[5, 6]]);
    const rect = { x: 2, y: 3, w: 2, h: 1 };
    for (const uses of [ALL_SPRITES, ALL_MAP]) {
      assert.deepEqual(run(clear({ tab: 'map', rect }), cells, uses), done('clear', clearRegion(W(cells, uses), rect)));
    }
  });

  it('moves under all sprites', () => {
    assert.deepEqual(run(move(TREE, 36), S, ALL_SPRITES), moved({ memory: treeAt36(), rect: TREE, to: 36, swapped: false, cells: 0, followed: true }));
  });
});
