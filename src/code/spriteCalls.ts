import type { Call, CallName, CartCode } from './ls';

// The sprite sheet is 128 × 128 pixels, 16 × 16 sprites of 8 × 8.
const SHEET = 128;
const SPRITE = 8;
const COLUMNS = SHEET / SPRITE;

const SPRITE_CALLS: ReadonlySet<CallName> = new Set<CallName>(['spr', 'sspr', 'fget', 'fset', 'mset']);

const hasValue = (value: number | undefined): value is number => value !== undefined;

// The sprites whose cells a pixel rectangle touches, in ascending order. Pixels outside the sheet are not drawn and do
// not wrap, so the rectangle is cut to the sheet, and a width or height below 1 touches nothing (m4 §1, §2).
function spritesIn(left: number, top: number, width: number, height: number): number[] {
  const x0 = Math.max(0, left), x1 = Math.min(SHEET, left + width);
  const y0 = Math.max(0, top), y1 = Math.min(SHEET, top + height);
  const sprites: number[] = [];
  if (x1 <= x0 || y1 <= y0) return sprites;
  for (let row = Math.floor(y0 / SPRITE); row <= Math.floor((y1 - 1) / SPRITE); row++) {
    for (let column = Math.floor(x0 / SPRITE); column <= Math.floor((x1 - 1) / SPRITE); column++) sprites.push(row * COLUMNS + column);
  }
  return sprites;
}

// A sprite number is floored, and one outside 0–255 names no sprite (m2 §2).
function spriteNumber(value: number): number | undefined {
  const floored = Math.floor(value);
  return floored >= 0 && floored <= 255 ? floored : undefined;
}

// The sprites that a call draws or names, in ascending order (Call 5, design 3.3). spr draws the rectangle that starts
// at the corner of sprite n, flr(w * 8) by flr(h * 8) pixels, and sspr the rectangle of its first four arguments, each
// floored (m4 §1, §2). fget and fset name sprite n. mset stores the low 8 bits of its floored value, a sprite that map
// then draws (m4 §3). Undefined for any other call, and for a call whose needed argument has no value: its sprites are
// not known.
export function spritesOfCall(call: Call): number[] | undefined {
  switch (call.name) {
    case 'spr': {
      const n = call.args[0]?.value;
      // w and h are 1 when left out (m4 §1); written without a value, they leave the sprites unknown (Call 5).
      const [w, h] = [3, 4].map(place => (place < call.args.length ? call.args[place].value : 1));
      if (n === undefined || w === undefined || h === undefined) return undefined;
      const first = spriteNumber(n);
      if (first === undefined) return [];
      return spritesIn((first % COLUMNS) * SPRITE, Math.floor(first / COLUMNS) * SPRITE, Math.floor(w * SPRITE), Math.floor(h * SPRITE));
    }
    case 'sspr': {
      const values = [0, 1, 2, 3].map(place => call.args[place]?.value);
      if (!values.every(hasValue)) return undefined;
      const [left, top, width, height] = values.map(Math.floor);
      return spritesIn(left, top, width, height);
    }
    case 'fget':
    case 'fset': {
      const n = call.args[0]?.value;
      if (n === undefined) return undefined;
      const named = spriteNumber(n);
      return named === undefined ? [] : [named];
    }
    case 'mset': {
      const value = call.args[2]?.value;
      return value === undefined ? undefined : [Math.floor(value) & 255];
    }
    default:
      return undefined;
  }
}

// The sprites that the calls of the code use, certain or not, so that a call that may not be PICO-8's function still
// keeps its sprites from being given away (Call 5). None without code.
export function codeSprites(code: CartCode | undefined): ReadonlySet<number> {
  return new Set((code?.calls ?? []).flatMap(call => spritesOfCall(call) ?? []));
}

// The calls, certain or not, whose sprites hold one of these.
export function callsUsing(code: CartCode | undefined, sprites: ReadonlySet<number>): Call[] {
  return (code?.calls ?? []).filter(call => spritesOfCall(call)?.some(used => sprites.has(used)));
}

// The sprite calls, certain or not, whose sprites are not known because a needed argument has no value; a result names
// them as not checked (Call 5).
export function unreadSpriteCalls(code: CartCode): Call[] {
  return code.calls.filter(call => SPRITE_CALLS.has(call.name) && spritesOfCall(call) === undefined);
}
