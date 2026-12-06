import type { Rect } from './target';

// A move as the view's drag and the host both read it, in numbers of the sheet alone. The webview bundles this file to
// draw the frame of a drag, so it imports nothing at run time and states what it needs of the sheet here: 16 columns and
// 16 rows of sprites, numbered row by row from sprite 0 at the top left (design 2.4).
const SIDE = 16;
const spriteAt = (x: number, y: number) => y * SIDE + x;

// A block that keeps its shape, and the columns and rows it goes by.
export interface MovedPiece { rect: Rect; dx: number; dy: number }

// The block first, then the block it pushes aside (move Call 1). Where the new place lies apart from the old one, the
// block that stood there goes the other way to the old place: a swap. Where the two overlap along a row or a column,
// the sprites between the block's far edge and its new far edge go to its other end, by its width or height. []: to is
// the block's own place. undefined: the block would pass the sheet, or overlap its own place in both directions, where
// what it pushes aside is not one block (move Call 3). rect lies inside the sheet; to is a whole number from 0 on, and
// any past 255 lies past the sheet.
export function movedPieces(rect: Rect, to: number): MovedPiece[] | undefined {
  const x = to % SIDE, y = Math.floor(to / SIDE), dx = x - rect.x, dy = y - rect.y;
  if (dx === 0 && dy === 0) return [];
  if (x + rect.w > SIDE || y + rect.h > SIDE) return undefined;
  const block = { rect, dx, dy };
  if (Math.abs(dx) >= rect.w || Math.abs(dy) >= rect.h) return [block, { rect: { ...rect, x, y }, dx: rect.x - x, dy: rect.y - y }];
  if (dy === 0) {
    const between = { ...rect, x: dx > 0 ? rect.x + rect.w : x, w: Math.abs(dx) };
    return [block, { rect: between, dx: -Math.sign(dx) * rect.w, dy: 0 }];
  }
  if (dx === 0) {
    const between = { ...rect, y: dy > 0 ? rect.y + rect.h : y, h: Math.abs(dy) };
    return [block, { rect: between, dx: 0, dy: -Math.sign(dy) * rect.h }];
  }
  return undefined;
}

// Every sprite of the pieces, old number to new: the block's row by row, then those of the block it pushes aside.
export function spriteMoves(pieces: readonly MovedPiece[]): Map<number, number> {
  const moves = new Map<number, number>();
  for (const { rect, dx, dy } of pieces) {
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      for (let x = rect.x; x < rect.x + rect.w; x++) moves.set(spriteAt(x, y), spriteAt(x + dx, y + dy));
    }
  }
  return moves;
}

// Sprite 0 is the first of the sheet, so a rectangle inside the sheet holds it only as its top left.
const holdsSpriteZero = (rect: Rect) => spriteAt(rect.x, rect.y) === 0;

// A piece holds sprite 0, which never moves: map draws nothing for a cell of 0 (move Call 4, design 3.4).
export function movesSpriteZero(pieces: readonly MovedPiece[]): boolean {
  return pieces.some(({ rect }) => holdsSpriteZero(rect));
}

// Where a drag may land (move Call 11): the block does not hold sprite 0, its pieces exist and none of them holds
// sprite 0. The block's own place is allowed, and a release there moves nothing.
export function spriteMoveAllowed(rect: Rect, to: number): boolean {
  const pieces = movedPieces(rect, to);
  return !holdsSpriteZero(rect) && pieces !== undefined && !movesSpriteZero(pieces);
}
