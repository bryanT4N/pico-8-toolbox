import type { CartCode } from '../code/ls';
import { isDefaultPattern } from '../analysis/music';
import type { SoundAnalysis } from '../analysis/usage';

export type SlotCall = 'sfx' | 'music';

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

export interface CodeSlots { sfx: ReadonlySet<number>; patterns: ReadonlySet<number> }

// Returns the sfx and music pattern slots reached by literals in the code (Call 4).
// Certain and uncertain calls count alike. Returns empty sets for undefined code.
export function codeSlots(code: CartCode | undefined): CodeSlots {
  if (code === undefined) return { sfx: new Set(), patterns: new Set() };
  const sfx = new Set<number>();
  const patterns = new Set<number>();
  for (const call of code.calls) {
    if (call.name !== 'sfx' && call.name !== 'music') continue;
    const arg0 = call.args[0];
    if (arg0 === undefined || arg0.value === undefined) continue;
    const slot = slotOfValue(call.name, arg0.value);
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
  // isDefaultPattern checks the exact bytes 0x41 0x42 0x43 0x44, whose high bits (flag bits) are all 0,
  // so a true result already implies no flag.
  return Array.from({ length: 64 }, (_, p) =>
    isDefaultPattern(memory, p)
    && !sound.songs.some(s => s.first <= p && p <= s.last)
    && !code.patterns.has(p));
}
