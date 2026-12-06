import * as assert from 'assert';
import { moveSprites } from '../src/art/move';
import { movedPieces, movesSpriteZero, spriteMoveAllowed, spriteMoves } from '../src/art/moves';
import type { MovedPiece } from '../src/art/moves';
import { spriteKey } from '../src/art/sheet';
import type { Use } from '../src/art/sheet';
import type { ArtDone, Step } from '../src/art/stops';
import type { Rect } from '../src/art/target';
import { blankMemory, mapTile, MUSIC } from '../src/cart/memory';
import { doneOf, keeping, paint, sheet, stopped, W, withCells } from './artHelpers';
import { firstDiff, randomOf, span } from './helpers';
import type { Random } from './helpers';

type Moved = Extract<ArtDone, { kind: 'spritesMoved' }>;

const USES: Use[] = ['sprites', 'map'];
const SEED = 0x6d6f7665;

// T, the block of sprites 32, 33, 48 and 49.
const T: Rect = { x: 0, y: 2, w: 2, h: 2 };
const S = sheet({ 32: 1, 33: 2, 48: 3, 49: 4 });

// The moves whose pieces hold sprite 0: a block that holds it, one that lands on it and one that pushes it aside.
const ZERO_PAIR: Rect = { x: 0, y: 0, w: 2, h: 1 };
const LANDS_ON_ZERO: Rect = { x: 1, y: 0, w: 1, h: 1 };
const PUSHES_ZERO: Rect = { x: 1, y: 0, w: 2, h: 1 };
const ZERO_MOVES: [Rect, number][] = [[ZERO_PAIR, 5], [LANDS_ON_ZERO, 0], [PUSHES_ZERO, 0]];

const piecesOf = (rect: Rect, to: number): MovedPiece[] => movedPieces(rect, to) ?? assert.fail(`no pieces for ${JSON.stringify(rect)} to ${to}`);

// Every sprite that the move of the block to to carries, old number and new.
const movesOf = (rect: Rect, to: number) => [...spriteMoves(piecesOf(rect, to))];

// Runs a move and checks that it left the memory of its world as it was.
const move = (memory: Uint8Array, use: Use, rect: Rect, to: number, mapFollows = true) =>
  keeping(W(memory, use), world => moveSprites(world, rect, to, mapFollows));

function movedOf(step: Step): Moved {
  const done = doneOf(step);
  return done.kind === 'spritesMoved' ? done : assert.fail('done as ' + done.kind);
}

// What a move did, without its memory.
function fieldsOf(step: Step): Omit<Moved, 'memory'> {
  const { memory, ...fields } = movedOf(step);
  return fields;
}

const sprite = (x: number, y: number) => y * 16 + x;

// The sprites of a rectangle of the sheet in reading order.
const spritesIn = (rect: Rect) => span(rect.y, rect.y + rect.h - 1).flatMap(y => span(rect.x, rect.x + rect.w - 1).map(x => sprite(x, y)));

// The move as move Call 1 has it, read from the two places alone: the block's sprites land on its new place in their
// order, and the sprites of the new place that are not the block's go, in reading order, to the places that the block
// leaves.
function expectedMoves(rect: Rect, to: number): Map<number, number> {
  const from = spritesIn(rect), at = spritesIn({ ...rect, x: to % 16, y: Math.floor(to / 16) });
  const pushed = at.filter(number => !from.includes(number)), left = from.filter(number => !at.includes(number));
  return new Map([...from.map((number, i): [number, number] => [number, at[i]]), ...pushed.map((number, i): [number, number] => [number, left[i]])]);
}

// The values of the cells of the first rows of the map, row by row.
const cellsOf = (memory: Uint8Array, rows: number) => span(0, rows - 1).flatMap(y => span(0, 127).map(x => mapTile(memory, x, y)));

// A blank cart's memory with every byte of the sprites, the map and the flags random.
function randomMemory({ below }: Random): Uint8Array {
  const memory = blankMemory();
  for (let address = 0; address < MUSIC; address++) memory[address] = below(256);
  return memory;
}

// A block of up to 8 × 8 sprites inside the sheet, so that some moves keep to sprites 0–127, and a target that keeps it
// inside: anywhere, along its own row or along its own column, where the two places can overlap.
function randomMove({ below }: Random): { rect: Rect; to: number } {
  const x = below(16), y = below(16);
  const rect = { x, y, w: 1 + below(Math.min(8, 16 - x)), h: 1 + below(Math.min(8, 16 - y)) };
  const tx = below(17 - rect.w), ty = below(17 - rect.h);
  return { rect, to: [sprite(tx, ty), sprite(tx, y), sprite(x, ty)][below(3)] };
}

describe('moving a block of sprites under one use', () => {
  it('gives the two pieces of a move', () => {
    assert.deepEqual(movedPieces(T, 36), [{ rect: T, dx: 4, dy: 0 }, { rect: { x: 4, y: 2, w: 2, h: 2 }, dx: -4, dy: 0 }]);
    assert.deepEqual(movesOf(T, 36), [[32, 36], [33, 37], [48, 52], [49, 53], [36, 32], [37, 33], [52, 48], [53, 49]]);
    // Side by side and corner to corner the two places are apart, and the block swaps with the one that stood there.
    assert.deepEqual(movedPieces(T, 34), [{ rect: T, dx: 2, dy: 0 }, { rect: { x: 2, y: 2, w: 2, h: 2 }, dx: -2, dy: 0 }]);
    assert.deepEqual(movedPieces(T, 66), [{ rect: T, dx: 2, dy: 2 }, { rect: { x: 2, y: 4, w: 2, h: 2 }, dx: -2, dy: -2 }]);
    // From 46 the block ends on column 15, and from 224 on row 15.
    assert.deepEqual(movedPieces(T, 46), [{ rect: T, dx: 14, dy: 0 }, { rect: { x: 14, y: 2, w: 2, h: 2 }, dx: -14, dy: 0 }]);
    assert.deepEqual(movedPieces(T, 224), [{ rect: T, dx: 0, dy: 12 }, { rect: { x: 0, y: 14, w: 2, h: 2 }, dx: 0, dy: -12 }]);
    // Where the places overlap, the sprites between the far edges go to the block's other end.
    const pair = { x: 0, y: 2, w: 2, h: 1 };
    assert.deepEqual(movedPieces(pair, 33), [{ rect: pair, dx: 1, dy: 0 }, { rect: { x: 2, y: 2, w: 1, h: 1 }, dx: -2, dy: 0 }]);
    assert.deepEqual(movesOf(pair, 33), [[32, 33], [33, 34], [34, 32]]);
    assert.deepEqual(movesOf({ x: 1, y: 2, w: 2, h: 1 }, 32), [[33, 32], [34, 33], [32, 34]]);
    assert.deepEqual(movesOf({ x: 0, y: 2, w: 1, h: 2 }, 48), [[32, 48], [48, 64], [64, 32]]);
    assert.deepEqual(movesOf({ x: 0, y: 3, w: 1, h: 2 }, 32), [[48, 32], [64, 48], [32, 64]]);
    assert.deepEqual(movesOf(T, 33), [[32, 33], [33, 34], [48, 49], [49, 50], [34, 32], [50, 48]]);
    // The block's own place.
    assert.deepEqual(movedPieces(T, 32), []);
    assert.deepEqual(movesOf(T, 32), []);
    // 49 overlaps T's place in both directions; from 47 the block passes column 15, and from 240 row 15.
    for (const to of [49, 47, 240]) assert.equal(movedPieces(T, to), undefined, `T to ${to}`);
  });

  it('allows a move only where sprite 0 stays', () => {
    for (const to of [36, 46, 224, 32]) assert.equal(spriteMoveAllowed(T, to), true, `T to ${to}`);
    const refused: [Rect, number][] = [[T, 49], [T, 47], [ZERO_PAIR, 5], [ZERO_PAIR, 0], [LANDS_ON_ZERO, 0], [PUSHES_ZERO, 0]];
    for (const [rect, to] of refused) assert.equal(spriteMoveAllowed(rect, to), false, `${JSON.stringify(rect)} to ${to}`);
    for (const [rect, to] of ZERO_MOVES) assert.equal(movesSpriteZero(piecesOf(rect, to)), true, `${JSON.stringify(rect)} to ${to}`);
    assert.equal(movesSpriteZero(piecesOf(T, 36)), false);
  });

  it('moves pixels and flags and loses no sprite', () => {
    const memory = blankMemory();
    paint(memory, 32, 1, 1);
    paint(memory, 33, 2, 2);
    paint(memory, 48, 3, 4);
    paint(memory, 49, 4, 8);
    paint(memory, 36, 5, 0x80);
    const step = move(memory, 'sprites', T, 36);
    const after = movedOf(step).memory;
    const moves: [number, number][] = [[32, 36], [33, 37], [48, 52], [49, 53], [36, 32], [37, 33], [52, 48], [53, 49]];
    for (const [from, to] of moves) assert.equal(spriteKey(after, to), spriteKey(memory, from), `sprite ${from} at ${to}`);
    // T lands on 36 and the sprite of 36 on 32; 37, 52 and 53 were empty, and so are 33, 48 and 49 now.
    const expected = blankMemory();
    paint(expected, 36, 1, 1);
    paint(expected, 37, 2, 2);
    paint(expected, 52, 3, 4);
    paint(expected, 53, 4, 8);
    paint(expected, 32, 5, 0x80);
    const diff = firstDiff(after, expected);
    assert.equal(diff, undefined, diff);
    assert.deepEqual(fieldsOf(step), { kind: 'spritesMoved', rect: T, to: 36, swapped: true, cells: 0, followed: true });
  });

  it('a move and the move back give the first memory, for 300 random moves', function () {
    this.timeout(60000);
    const random = randomOf(SEED);
    let doneAsMap = 0, sharedIsMap = 0;
    for (let n = 0; n < 300;) {
      const memory = randomMemory(random);
      const { rect, to } = randomMove(random);
      const from = sprite(rect.x, rect.y);
      if (to === from || !spriteMoveAllowed(rect, to)) continue;
      const moves = expectedMoves(rect, to);
      const reachesShared = [...moves].some(([old, now]) => old >= 128 || now >= 128);
      for (const use of USES) {
        // The map's rows under the use: 0–31, or 0–63 where rows 32–63 are the shared memory (m4 §3).
        const rows = use === 'map' ? 64 : 32, before = cellsOf(memory, rows);
        for (const mapFollows of [true, false]) {
          const where = `move ${n}, ${JSON.stringify(rect)} to ${to} under the ${use} use, switch ${mapFollows ? 'on' : 'off'}`;
          const step = move(memory, use, rect, to, mapFollows);
          if (use === 'map' && reachesShared) {
            assert.deepEqual(step, stopped({ kind: 'sharedIsMap' }), where);
            continue;
          }
          const done = movedOf(step);
          for (const [old, now] of moves) assert.equal(spriteKey(done.memory, now), spriteKey(memory, old), `${where}: sprite ${old} at ${now}`);
          // While the switch is on, every cell that named a moved sprite names its new number; no other cell changes.
          assert.deepEqual(cellsOf(done.memory, rows), before.map(value => (mapFollows ? moves.get(value) ?? value : value)), where);
          assert.deepEqual([done.cells, done.followed], [before.filter(value => moves.has(value)).length, mapFollows], where);
          const back = move(done.memory, use, { ...rect, x: to % 16, y: Math.floor(to / 16) }, from, mapFollows);
          const diff = firstDiff(movedOf(back).memory, memory);
          assert.equal(diff, undefined, `${where}, moved back: ${diff}`);
        }
      }
      if (reachesShared) sharedIsMap++;
      else doneAsMap++;
      n++;
    }
    assert.ok(sharedIsMap > 0 && doneAsMap > 0, `under the map use ${doneAsMap} moves were done and ${sharedIsMap} stopped`);
  });

  it('the cells of both pieces follow', () => {
    // Cell 7, 40 is the shared memory: a map cell under the map use, and a byte of sprite 161 under the sprites use.
    const memory = withCells(withCells(blankMemory(), { x: 5, y: 6 }, [[32, 49, 36, 0]]), { x: 7, y: 40 }, [[33]]);
    const row = (after: Uint8Array) => span(5, 8).map(x => mapTile(after, x, 6));
    const asSprites = move(memory, 'sprites', T, 36);
    assert.deepEqual(row(movedOf(asSprites).memory), [36, 53, 32, 0]);
    assert.equal(mapTile(movedOf(asSprites).memory, 7, 40), 33);
    assert.deepEqual(fieldsOf(asSprites), { kind: 'spritesMoved', rect: T, to: 36, swapped: false, cells: 3, followed: true });
    const asMap = move(memory, 'map', T, 36);
    assert.deepEqual(row(movedOf(asMap).memory), [36, 53, 32, 0]);
    assert.equal(mapTile(movedOf(asMap).memory, 7, 40), 37);
    assert.deepEqual(fieldsOf(asMap), { kind: 'spritesMoved', rect: T, to: 36, swapped: false, cells: 4, followed: true });
  });

  it('leaves the map alone while the switch is off', () => {
    const memory = withCells(blankMemory(), { x: 5, y: 6 }, [[32, 49, 36, 0]]);
    const step = move(memory, 'sprites', T, 36, false);
    // The sprites of both places are empty, so no byte changes.
    assert.deepEqual(movedOf(step).memory, memory);
    assert.deepEqual(fieldsOf(step), { kind: 'spritesMoved', rect: T, to: 36, swapped: false, cells: 3, followed: false });
  });

  it('says swapped only where the new place held content and the places are apart', () => {
    const swapped = (memory: Uint8Array, to: number) => movedOf(move(memory, 'sprites', T, to)).swapped;
    assert.equal(swapped(sheet({ 32: 1, 33: 2, 48: 3, 49: 4, 36: 5 }), 36), true);
    assert.equal(swapped(S, 36), false);
    assert.equal(swapped(sheet({ 32: 1, 33: 2, 48: 3, 49: 4, 34: 5 }), 33), false);
  });

  it('stops for sprite 0', () => {
    const memory = sheet({ 0: 1, 1: 2, 2: 3, 5: 4, 128: 5 });
    // Sprite 0 against sprite 128 also reaches the shared memory under the map use: sprite 0 stops it first.
    const moves: [Rect, number][] = [...ZERO_MOVES, [{ x: 0, y: 0, w: 1, h: 1 }, 128]];
    for (const use of USES) {
      for (const [rect, to] of moves) {
        assert.deepEqual(move(memory, use, rect, to), stopped({ kind: 'spriteZero' }), `${JSON.stringify(rect)} to ${to} under the ${use} use`);
      }
    }
  });

  it('under the map use keeps out of sprites 128–255', () => {
    const memory = sheet({ 112: 1, 128: 2 });
    for (const [rect, to] of [[{ x: 0, y: 7, w: 1, h: 1 }, 128], [{ x: 0, y: 8, w: 1, h: 1 }, 112]] as [Rect, number][]) {
      assert.deepEqual(move(memory, 'map', rect, to), stopped({ kind: 'sharedIsMap' }));
      // Under the sprites use 112 and 128 swap.
      const diff = firstDiff(movedOf(move(memory, 'sprites', rect, to)).memory, sheet({ 112: 2, 128: 1 }));
      assert.equal(diff, undefined, `${JSON.stringify(rect)} to ${to}: ${diff}`);
    }
  });

  it('throws for a move that has no pieces', () => {
    for (const to of [49, 47, 32]) assert.throws(() => moveSprites(W(S), T, to, true), RangeError, `T to ${to}`);
  });
});
