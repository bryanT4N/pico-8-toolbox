import type { Call, CartCode } from './ls';

// The sprite sheet is 128 × 128 pixels, 16 × 16 sprites of 8 × 8.
const SHEET = 128;
const SPRITE = 8;
const COLUMNS = SHEET / SPRITE;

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

// What a sprite call is known to use: sprites, in ascending order, and whether they are all it uses. They are not when
// a needed argument has no value; such a call counts as not checked (Call 5).
interface Known { sprites: number[]; all: boolean }

// spr draws the rectangle that starts at the corner of sprite n, flr(w * 8) by flr(h * 8) pixels, and sspr the rectangle
// of its first four arguments, each floored (m4 §1, §2). fget and fset name sprite n. mset stores the low 8 bits of its
// floored value in the cell (m4 §3): that value names its sprite there, but 0 leaves the cell empty and names none
// (design 3.4). Undefined for any other call.
function knownSprites(call: Call): Known | undefined {
  switch (call.name) {
    case 'spr': {
      const n = call.args[0]?.value;
      if (n === undefined) return { sprites: [], all: false };
      const first = spriteNumber(n);
      // A sprite outside 0–255 draws nothing (m2 §2) and uses no sprite at any size (design 3.3).
      if (first === undefined) return { sprites: [], all: true };
      // w and h are 1 when left out (m4 §1). Written without a value, they leave the rectangle unknown, but whatever it
      // draws starts at the corner of sprite n (Call 5).
      const [w, h] = [3, 4].map(place => (place < call.args.length ? call.args[place].value : 1));
      if (w === undefined || h === undefined) return { sprites: [first], all: false };
      const sprites = spritesIn((first % COLUMNS) * SPRITE, Math.floor(first / COLUMNS) * SPRITE, Math.floor(w * SPRITE), Math.floor(h * SPRITE));
      return { sprites, all: true };
    }
    case 'sspr': {
      const values = [0, 1, 2, 3].map(place => call.args[place]?.value);
      if (!values.every(hasValue)) return { sprites: [], all: false };
      const [left, top, width, height] = values.map(Math.floor);
      return { sprites: spritesIn(left, top, width, height), all: true };
    }
    case 'fget':
    case 'fset': {
      const n = call.args[0]?.value;
      if (n === undefined) return { sprites: [], all: false };
      const named = spriteNumber(n);
      return { sprites: named === undefined ? [] : [named], all: true };
    }
    case 'mset': {
      const value = call.args[2]?.value;
      if (value === undefined) return { sprites: [], all: false };
      const named = Math.floor(value) & 255;
      return { sprites: named === 0 ? [] : [named], all: true };
    }
    default:
      return undefined;
  }
}

// The sprites that a call is known to draw or name, in ascending order (Call 5, design 3.3). Undefined for a call that
// is not a sprite call, and for one of which no sprite is known; a spr whose sprite is one of 0–255 while its width or
// height has no value is known to use that sprite.
export function spritesOfCall(call: Call): number[] | undefined {
  const known = knownSprites(call);
  return known === undefined || (!known.all && known.sprites.length === 0) ? undefined : known.sprites;
}

// The sprites that the calls of the code are known to use, certain or not, so that a call that may not be PICO-8's
// function still keeps its sprites from being given away (Call 5). None without code.
export function codeSprites(code: CartCode | undefined): ReadonlySet<number> {
  return new Set((code?.calls ?? []).flatMap(call => spritesOfCall(call) ?? []));
}

// The calls, certain or not, whose known sprites hold one of these.
export function callsUsing(code: CartCode | undefined, sprites: ReadonlySet<number>): Call[] {
  return (code?.calls ?? []).filter(call => spritesOfCall(call)?.some(used => sprites.has(used)));
}

// The sprite calls, certain or not, with a needed argument that has no value, whose sprites are therefore not all
// known; a result names them as not checked (Call 5).
export function unreadSpriteCalls(code: CartCode): Call[] {
  return code.calls.filter(call => knownSprites(call)?.all === false);
}
