import type { CodeRegion } from '../cart/cart';
import { FIRST_SHARED_SPRITE } from '../cart/memory';
import type { Call, CartCode } from './ls';
import { spritesOfCall } from './spriteCalls';

// PICO-8 0.2.7 floors the arguments of spr, map, mget and mset and the y of sspr, so -0.5 is -1 and 127.9 is 127
// (m2 §2, m4 §2).
function floorsInto(value: number, low: number, high: number): boolean {
  const at = Math.floor(value);
  return at >= low && at <= high;
}

// A call shows sprites 128–255 when the sprites it draws or names hold one (design 3.5). Where its rectangle is not
// known, an sspr shows them by its y alone, in their rows 64–127 of the sheet, and an spr by its sprite alone, 128–255,
// at whose corner any rectangle it draws starts (Call 5).
function showsSprites(call: Call): boolean {
  const sprites = spritesOfCall(call);
  if (sprites !== undefined) return sprites.some(sprite => sprite >= FIRST_SHARED_SPRITE);
  if (call.name === 'sspr') {
    const y = call.args[1]?.value;
    return y !== undefined && floorsInto(y, 64, 127);
  }
  if (call.name === 'spr') {
    const n = call.args[0]?.value;
    return n !== undefined && floorsInto(n, FIRST_SHARED_SPRITE, 255);
  }
  return false;
}

// map, mget and mset reach map rows 32–63 by their row, argument 1. Off the 128 × 64 map, mget gives 0 and mset changes
// nothing (m2 findings §2), so their column, argument 0, must also be on the map when it has a value. Whether map reads
// cells off the map is unmeasured, so its column does not count, and a row off the map shows nothing. A map from a row
// of 0–31 reaches row 32 when its height, argument 5, takes it there (design 3.5).
function showsMap(call: Call): boolean {
  if (call.name !== 'map' && call.name !== 'mget' && call.name !== 'mset') return false;
  const row = call.args[1]?.value;
  if (row === undefined) return false;
  if (floorsInto(row, 32, 63)) {
    const column = call.name === 'map' ? undefined : call.args[0]?.value;
    return column === undefined || floorsInto(column, 0, 127);
  }
  const height = call.name === 'map' ? call.args[5]?.value : undefined;
  return height !== undefined && floorsInto(row, 0, 31) && Math.floor(row) + Math.floor(height) > 32;
}

// Only a certain call shows a use, by arguments with a value: an uncertain one may not be PICO-8's function, and an
// argument without a value may be anywhere. Code that shows both uses, or neither, decides nothing, and so does one call
// that shows both.
export function sharedFromCode(calls: readonly Call[]): CodeRegion | undefined {
  const regions = new Set<CodeRegion>();
  for (const call of calls) {
    if (!call.certain) continue;
    if (showsSprites(call)) regions.add('sprites');
    if (showsMap(call)) regions.add('map');
  }
  return regions.size === 1 ? [...regions][0] : undefined;
}

// The decision for an answer of PICO-8-LS, after the last one. Code cut by a syntax error keeps the last decision, since
// a cart being typed into is cut and whole by turns. A missing include leaves the calls of the other files to decide. No
// answer, as without PICO-8-LS, and a cart that PICO-8-LS cannot read decide nothing.
export function decideShared(code: CartCode | undefined, last: CodeRegion | undefined): CodeRegion | undefined {
  if (code === undefined || code.incomplete.some(entry => entry.kind === 'not-read')) return undefined;
  if (code.incomplete.some(entry => entry.kind === 'syntax-error')) return last;
  return sharedFromCode(code.calls);
}
