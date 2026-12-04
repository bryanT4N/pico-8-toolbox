import { MUSIC } from '../cart/memory';

export interface Pattern { channels: number[]; loopStart: boolean; loopEnd: boolean; stop: boolean }

// loopTo is the pattern that the loop end sends playback back to, and null when playback stops; null rather than
// undefined, since the cart view receives the analysis as JSON, which drops a key whose value is undefined.
export interface Song { first: number; last: number; starts: number[]; loopTo: number | null }

export function patternAt(memory: Uint8Array, pattern: number): Pattern {
  const at = MUSIC + pattern * 4;
  return {
    channels: Array.from(memory.subarray(at, at + 4), b => b & 0x7f),
    loopStart: (memory[at] & 0x80) !== 0,
    loopEnd: (memory[at + 1] & 0x80) !== 0,
    stop: (memory[at + 2] & 0x80) !== 0,
  };
}

// PICO-8 turns a channel off by adding 0x40 and keeps the sfx number, which plays again when the channel is
// turned back on. The sfx number is therefore the low 6 bits, whether the channel is on or off.
export function channelOn(channel: number): boolean {
  return (channel & 0x40) === 0;
}

export function channelSfx(channel: number): number {
  return channel & 0x3f;
}

export function allChannelsOff(memory: Uint8Array, pattern: number): boolean {
  return patternAt(memory, pattern).channels.every(c => !channelOn(c));
}

// PICO-8 0.2.7 fills every music row that a cart leaves out with 41 42 43 44.
export function isDefaultPattern(memory: Uint8Array, pattern: number): boolean {
  const at = MUSIC + pattern * 4;
  return memory[at] === 0x41 && memory[at + 1] === 0x42 && memory[at + 2] === 0x43 && memory[at + 3] === 0x44;
}

// In PICO-8 0.2.7 a stop flag wins over a loop end on the same pattern. A loop end jumps back to the nearest
// pattern at or before it with loop start, else to pattern 0. Music stops when it comes to a pattern with no
// channel on or goes past pattern 63.
export function nextPattern(memory: Uint8Array, pattern: number): number | undefined {
  const { stop, loopEnd } = patternAt(memory, pattern);
  if (stop) return undefined;
  if (loopEnd) {
    let target = 0;
    for (let q = pattern; q >= 0; q--) if (patternAt(memory, q).loopStart) { target = q; break; }
    return allChannelsOff(memory, target) ? undefined : target;
  }
  return pattern + 1 > 63 || allChannelsOff(memory, pattern + 1) ? undefined : pattern + 1;
}

// A loop end can jump back before the pattern that playback started at. Each start therefore gives the span
// from the lowest to the highest pattern that playback from it reaches, and overlapping spans become one
// song, including a span that lies wholly inside another.
export function detectSongs(memory: Uint8Array): Song[] {
  const ranges: Song[] = [];
  for (let s = 0; s < 64; s++) {
    if (allChannelsOff(memory, s)) continue;
    if (s > 0) {
      const before = patternAt(memory, s - 1);
      if (!allChannelsOff(memory, s - 1) && !before.stop && !before.loopEnd) continue;
    }
    const seen = new Set<number>();
    let p: number | undefined = s;
    while (p !== undefined && !seen.has(p)) { seen.add(p); p = nextPattern(memory, p); }
    // Playback that does not stop comes back to a pattern it has played, the one that its loop end sends it to.
    ranges.push({ first: Math.min(...seen), last: Math.max(...seen), starts: [s], loopTo: p ?? null });
  }
  ranges.sort((a, b) => a.first - b.first);
  const songs: Song[] = [];
  for (const r of ranges) {
    const last = songs[songs.length - 1];
    if (last && r.first <= last.last) {
      last.last = Math.max(last.last, r.last);
      last.starts = [...last.starts, ...r.starts].sort((a, b) => a - b);
      last.loopTo ??= r.loopTo;
    } else songs.push({ ...r, starts: [...r.starts] });
  }
  return songs;
}

// The index of the song that a pattern belongs to, or -1 when it belongs to none.
export function songIndexOf(songs: readonly Song[], pattern: number): number {
  return songs.findIndex(s => s.first <= pattern && pattern <= s.last);
}

// A free pattern on the cart alone: exactly 41 42 43 44, whose flag bits are therefore clear, outside every song's
// range, even a default row that a loop jumps over (Call 3 without its literals, design 3.2). A song move checks this
// alone; freePatterns adds the music literals.
export function freeOnCart(memory: Uint8Array, songs: readonly Song[], pattern: number): boolean {
  return isDefaultPattern(memory, pattern) && songIndexOf(songs, pattern) < 0;
}
