import { channelOn, channelSfx, nextPattern, patternAt, allChannelsOff } from '../analysis/music';
import { sfxKey } from './content';
import { slotOfValue } from './slots';
import type { Song } from '../analysis/music';
import type { Call, CartCode } from '../code/ls';

export interface Playthrough { steps: string[]; loopTo: number | null }

// song: first pattern of the song that this entry starts (design 3.4).
export interface Entry { pattern: number; song?: number; call?: Call }

// The content fingerprint of one pattern: four tab-separated values, each 'off' or the sfxKey of the sfx
// that the channel plays. Using sfxKey makes the step invariant to sfx renumbering.
function stepOf(memory: Uint8Array, pattern: number): string {
  const { channels } = patternAt(memory, pattern);
  return channels.map(c => channelOn(c) ? sfxKey(memory, channelSfx(c)) : 'off').join('\t');
}

// Follows nextPattern from the starting pattern until the music stops or revisits a pattern already played.
// loopTo is the index (into steps) of the pattern where the loop goes back; null when the music stops.
// nextPattern does not check the starting pattern itself, so an all-off starting pattern has 0 steps (m3 §4).
export function playFrom(memory: Uint8Array, pattern: number): Playthrough {
  if (allChannelsOff(memory, pattern)) return { steps: [], loopTo: null };
  const steps: string[] = [];
  const visited = new Map<number, number>(); // pattern → index in steps
  let p: number | undefined = pattern;
  while (p !== undefined && !visited.has(p)) {
    visited.set(p, steps.length);
    steps.push(stepOf(memory, p));
    p = nextPattern(memory, p);
  }
  return { steps, loopTo: p !== undefined ? (visited.get(p) as number) : null };
}

// Lists the song starts (one entry per Song.starts entry, in Song.starts order, songs in array order),
// then the slot of every music call that has a value, in the order the calls appear.
// music(-1) gives slotOfValue undefined and is omitted (m3 §2).
export function entriesOf(
  _memory: Uint8Array,
  songs: readonly Song[],
  code: CartCode | undefined,
): Entry[] {
  const entries: Entry[] = [];
  for (const song of songs) {
    for (const start of song.starts) {
      entries.push({ pattern: start, song: song.first });
    }
  }
  if (code !== undefined) {
    for (const call of code.calls) {
      if (call.name !== 'music') continue;
      const arg0 = call.args[0];
      if (arg0 === undefined || arg0.value === undefined) continue;
      const slot = slotOfValue('music', arg0.value);
      if (slot === undefined) continue;
      entries.push({ pattern: slot, call });
    }
  }
  return entries;
}

function playthroughsEqual(a: Playthrough, b: Playthrough): boolean {
  if (a.loopTo !== b.loopTo) return false;
  if (a.steps.length !== b.steps.length) return false;
  return a.steps.every((s, i) => s === b.steps[i]);
}

// Returns the first entry whose playthrough differs between before and after.
// to maps a before-pattern to the corresponding after-pattern; an entry whose to returns undefined is skipped
// (the edit moved it to a slot that is out of scope). When to is omitted, the same pattern is compared.
export function changedEntry(
  before: Uint8Array,
  after: Uint8Array,
  entries: readonly Entry[],
  to?: (pattern: number) => number | undefined,
): Entry | undefined {
  for (const e of entries) {
    const dest = to ? to(e.pattern) : e.pattern;
    if (dest === undefined) continue;
    if (!playthroughsEqual(playFrom(before, e.pattern), playFrom(after, dest))) return e;
  }
  return undefined;
}
