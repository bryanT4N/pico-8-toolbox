import type { Call, CartCode } from '../code/ls';
import { freeOnCart } from '../analysis/music';
import type { SoundAnalysis } from '../analysis/usage';

export type SlotCall = 'sfx' | 'music';

// Slot numbers in ascending order, each once.
export const ascending = (numbers: Iterable<number>) => [...new Set(numbers)].sort((a, b) => a - b);

// The slots from first to last, none when last comes before first.
export const span = (first: number, last: number) => Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);

// Floors the value first, then maps it to a slot (Call 4, m3 §2):
//   sfx:   -1, -2 → none; ≤ -3 → 0; ≥ 64 → 63.
//   music: -1 → none;      ≤ -2 → 0; ≥ 64 → 63.
export function slotOfValue(name: SlotCall, value: number): number | undefined {
  const floored = Math.floor(value);
  if (name === 'sfx') {
    if (floored === -1 || floored === -2) return undefined;
    if (floored <= -3) return 0;
    if (floored >= 64) return 63;
    return floored;
  } else {
    if (floored === -1) return undefined;
    if (floored <= -2) return 0;
    if (floored >= 64) return 63;
    return floored;
  }
}

// The slot that the literal of an sfx or music call reaches, certain or not (Call 4); undefined for any other call, for
// an argument 0 without a value and for a value that reaches no slot.
export function slotOfCall(call: Call): number | undefined {
  if (call.name !== 'sfx' && call.name !== 'music') return undefined;
  const value = call.args[0]?.value;
  return value === undefined ? undefined : slotOfValue(call.name, value);
}

export interface CodeSlots { sfx: ReadonlySet<number>; patterns: ReadonlySet<number> }

// Returns the sfx and music pattern slots reached by literals in the code (Call 4).
// Certain and uncertain calls count alike. Returns empty sets for undefined code.
export function codeSlots(code: CartCode | undefined): CodeSlots {
  const sfx = new Set<number>();
  const patterns = new Set<number>();
  for (const call of code?.calls ?? []) {
    const slot = slotOfCall(call);
    if (slot === undefined) continue;
    if (call.name === 'sfx') sfx.add(slot);
    else patterns.add(slot);
  }
  return { sfx, patterns };
}

// A free sfx is one whose state is 'empty' and that no sfx literal reaches (Call 3).
// Returns 64 entries, one per sfx slot.
export function freeSfx(sound: SoundAnalysis, code: CodeSlots): boolean[] {
  return sound.sfx.map((usage, s) => usage.state === 'empty' && !code.sfx.has(s));
}

// A free pattern meets three conditions (Call 3):
//   - it is exactly 41 42 43 44 with no flag;
//   - it lies outside every song's range;
//   - no music literal reaches it.
// Returns 64 entries, one per pattern slot.
export function freePatterns(memory: Uint8Array, sound: SoundAnalysis, code: CodeSlots): boolean[] {
  return Array.from({ length: 64 }, (_, p) => freeOnCart(memory, sound.songs, p) && !code.patterns.has(p));
}
