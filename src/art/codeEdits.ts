import type { CodeEdit } from '../code/codeEdit';
import type { Call, CartCode } from '../code/ls';
import { sheetRect, SPRITE_SIDE, spritesOfCall } from '../code/spriteCalls';
import { spriteMoves } from './moves';
import type { MovedPiece } from './moves';

// The literals that a move of sprites rewrites in code, as decimal integers, in certain and uncertain calls alike (move
// Call 7, design 5). A call is touched when the sprites it is known to use hold a sprite of a piece. fget, fset and,
// while the map follows the move, mset take the new number of the sprite they name; while it does not, mset is left as
// written (move Call 6). A spr or an sspr changes only where the rectangle it draws from lies wholly inside one piece,
// so that it draws the same picture after: spr takes the new number of its sprite, and sx and sy of sspr go by eight
// pixels for each column and row that the piece goes, each only where the piece goes that way. Any other touched spr or
// sspr is partial (move Call 8): its rectangle does not move as a whole, since it holds sprites that stay, lies across
// both pieces or is cut by the sheet's edge. A spr whose width or height has no value has no rectangle and is neither,
// since it counts as not checked.
// edits: in the order of the calls, and for an sspr sx before sy. partial: in the order of the calls. left: while mset
// is false, the mset calls whose third argument names a moved sprite; else empty.
export function renumberSpriteCalls(code: CartCode, pieces: readonly MovedPiece[], mset: boolean): { edits: CodeEdit[]; partial: Call[]; left: Call[] } {
  const moves = spriteMoves(pieces);
  const edits: CodeEdit[] = [], partial: Call[] = [], left: Call[] = [];
  for (const call of code.calls) {
    const sprites = spritesOfCall(call);
    if (!sprites?.some(sprite => moves.has(sprite))) continue;
    const rewrite = (place: number, value: number) => edits.push({ file: call.file, range: call.args[place].range, text: String(value) });
    // The first sprite that a call uses is the one it names, and for a spr the one at the corner it draws from.
    const renumber = (place: number) => rewrite(place, moves.get(sprites[0])!);
    if (call.name === 'fget' || call.name === 'fset') {
      renumber(0);
      continue;
    }
    if (call.name === 'mset') {
      if (mset) renumber(2);
      else left.push(call);
      continue;
    }
    const rect = sheetRect(call);
    // A spr whose width or height has no value.
    if (rect === undefined) continue;
    // The piece whose pixels hold the rectangle's four edges. The pieces lie inside the sheet, so a rectangle that the
    // sheet's edge cuts lies in none.
    const piece = pieces.find(({ rect: { x, y, w, h } }) => rect.left >= x * SPRITE_SIDE && rect.top >= y * SPRITE_SIDE
      && rect.left + rect.width <= (x + w) * SPRITE_SIDE && rect.top + rect.height <= (y + h) * SPRITE_SIDE);
    if (piece === undefined) partial.push(call);
    else if (call.name === 'spr') renumber(0);
    else {
      if (piece.dx !== 0) rewrite(0, rect.left + piece.dx * SPRITE_SIDE);
      if (piece.dy !== 0) rewrite(1, rect.top + piece.dy * SPRITE_SIDE);
    }
  }
  return { edits, partial, left };
}
