import type { CodeRegion } from '../cart/cart';
import type { Call, CallName, CartCode } from './ls';

// The calls that reach the shared memory, each with the argument, counted from 0, that says where: the sprite of spr,
// fget and fset, the y of sspr on the sprite sheet, and the row of map, mget and mset. PICO-8 0.2.7 floors these
// arguments, so -0.5 is -1 and 127.9 is 127. Off the 128 × 64 map, mget gives 0 and mset changes nothing (m2 findings
// §2), so their column, argument 0, must also be on the map when it has a value. Whether map and sspr reach the memory
// with their other arguments out of range is unmeasured, so those arguments do not count.
const REACHES: Partial<Record<CallName, { arg: number; low: number; high: number; region: CodeRegion; column?: true }>> = {
  spr: { arg: 0, low: 128, high: 255, region: 'sprites' },
  fget: { arg: 0, low: 128, high: 255, region: 'sprites' },
  fset: { arg: 0, low: 128, high: 255, region: 'sprites' },
  sspr: { arg: 1, low: 64, high: 127, region: 'sprites' },
  map: { arg: 1, low: 32, high: 63, region: 'map' },
  mget: { arg: 1, low: 32, high: 63, region: 'map', column: true },
  mset: { arg: 1, low: 32, high: 63, region: 'map', column: true },
};

function floorsInto(value: number, low: number, high: number): boolean {
  const at = Math.floor(value);
  return at >= low && at <= high;
}

function regionOf(call: Call): CodeRegion | undefined {
  const reach = REACHES[call.name];
  if (reach === undefined) return undefined;
  const value = call.args[reach.arg]?.value;
  if (value === undefined || !floorsInto(value, reach.low, reach.high)) return undefined;
  const column = reach.column ? call.args[0]?.value : undefined;
  return column === undefined || floorsInto(column, 0, 127) ? reach.region : undefined;
}

// Only a certain call with a value shows a use: an uncertain one may not be PICO-8's function, and an argument without a
// value may be anywhere. Code that shows both uses, or neither, decides nothing.
export function sharedFromCode(calls: readonly Call[]): CodeRegion | undefined {
  const regions = new Set<CodeRegion>();
  for (const call of calls) {
    const region = call.certain ? regionOf(call) : undefined;
    if (region !== undefined) regions.add(region);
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
