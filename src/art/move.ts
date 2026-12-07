import { mapTile } from '../cart/memory';
import { mapRowRuns } from '../cart/parts';
import { movedPieces, movesSpriteZero, spriteMoves } from './moves';
import { copySprite, isEmptySprite, partsOf, setCell, spritesOfRect } from './sheet';
import type { World } from './sheet';
import { done, otherUse, stopped } from './stops';
import type { Step } from './stops';
import type { Rect } from './target';

// Moves the block so that its top left lands on sprite to, under the uses of the parts (design 4.2). Sprite 0 never moves
// under any use, so that stop comes before the uses are looked at (move Call 4). A move that takes a sprite from or to a
// part that is not sprites stops (move Call 5, m5 Call 4). A RangeError where the move has no pieces, which the view
// never asks for (move Call 3).
export function moveSprites(world: World, rect: Rect, to: number, mapFollows: boolean): Step {
  const pieces = movedPieces(rect, to);
  if (pieces === undefined || pieces.length === 0) throw new RangeError(`no move takes the block at column ${rect.x}, row ${rect.y} to sprite ${to}`);
  if (movesSpriteZero(pieces)) return stopped({ kind: 'spriteZero' });
  // Every sprite of both places moves, so the old numbers are all the numbers that the move reaches.
  const moves = spriteMoves(pieces);
  const other = otherUse(world.uses, 'sprites', partsOf(moves.keys()));
  if (other !== undefined) return stopped(other);
  // Each sprite is copied from the given memory, which still holds both blocks as they were.
  const memory = world.memory.slice();
  for (const [from, at] of moves) copySprite(world.memory, from, memory, at);
  // The cells of the rows that are map that name a moved sprite are counted, and take its new number unless the cart's
  // switch is off (move Call 6, m5 Call 7). No cell of 0 counts: it is an empty cell (m4 §3), and sprite 0 never moves.
  let cells = 0;
  for (const [first, last] of mapRowRuns(world.uses)) {
    for (let y = first; y <= last; y++) {
      for (let x = 0; x < 128; x++) {
        const at = moves.get(mapTile(world.memory, x, y));
        if (at === undefined) continue;
        cells++;
        if (mapFollows) setCell(memory, x, y, at);
      }
    }
  }
  // Where the places are apart, the block pushed aside goes the other way by the block's own step; where they overlap it
  // goes by the block's width or height, which is more than the step (move Call 1).
  const [block, pushed] = pieces;
  const apart = pushed.dx === -block.dx && pushed.dy === -block.dy;
  const swapped = apart && spritesOfRect(pushed.rect).some(sprite => !isEmptySprite(world.memory, sprite));
  return done({ kind: 'spritesMoved', memory, rect, to, swapped, cells, followed: mapFollows });
}
