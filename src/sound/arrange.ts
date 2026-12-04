import { MUSIC, SFX, SFX_SIZE } from '../cart/memory';
import { allChannelsOff, channelSfx, detectSongs, nextPattern, patternAt } from '../analysis/music';
import type { Song } from '../analysis/music';
import { isEmptySfx } from '../analysis/sfx';
import { analyzeSound, isPlaceholder } from '../analysis/usage';
import type { CartCode } from '../code/ls';
import { hasWaveformFlag } from './content';
import { sfxMoves } from './moves';
import { changedEntry, entriesOf } from './playback';
import type { Refusal } from './refusal';
import { codeSlots, freePatterns } from './slots';
import type { CodeSlots } from './slots';

// sfx and patterns map old numbers to new ones, and hold only the slots that moved.
export interface Arranged { memory: Uint8Array; sfx: Map<number, number>; patterns: Map<number, number> }
export type ArrangeResult = { kind: 'done'; arranged: Arranged } | { kind: 'refused'; refusal: Refusal };

// Bit 7 of channel byte 0 is a pattern's loop start and bit 7 of byte 2 its stop flag (m3 §5).
const LOOP_START = 0, STOP = 2, FLAG = 0x80;
// PICO-8 writes an empty pattern as 41 42 43 44 (m3 §7).
const DEFAULT_ROW = [0x41, 0x42, 0x43, 0x44];

const sfxBase = (sfx: number) => SFX + sfx * SFX_SIZE;
const patternBase = (pattern: number) => MUSIC + pattern * 4;

const movedOnly = (map: ReadonlyMap<number, number>) => new Map([...map].filter(([from, to]) => from !== to));

// A channel byte with its sfx number moved, keeping the off bit (6) and the flag bit (7). A placeholder refers to no
// sfx, so it keeps its number (design 3.1).
function moveChannel(byte: number, index: number, sfx: ReadonlyMap<number, number>): number {
  const to = isPlaceholder(byte, index) ? undefined : sfx.get(channelSfx(byte));
  return to === undefined ? byte : (byte & 0xc0) | to;
}

// A note with bit 15 plays the sfx that bits 6–8 number as an instrument, so an instrument can only be 0–7 (m3 §6);
// every caller refuses a move that would take one out first.
function moveInstruments(memory: Uint8Array, sfx: number, moves: ReadonlyMap<number, number>): void {
  for (let n = 0; n < 32; n++) {
    const at = sfxBase(sfx) + n * 2;
    const note = memory[at] | memory[at + 1] << 8;
    if ((note & 0x8000) === 0) continue;
    const instrument = (note >> 6) & 7, to = moves.get(instrument);
    if (to === undefined) continue;
    if (to > 7) throw new RangeError(`instrument ${instrument} cannot move to sfx ${to}`);
    const moved = (note & ~0x1c0) | to << 6;
    memory[at] = moved & 0xff;
    memory[at + 1] = moved >> 8;
  }
}

// Each moved sfx and pattern takes the bytes its source had, and then every pattern and every note follows the sfx
// that moved. An sfx with the waveform flag keeps its bytes wherever it is: they play as samples, and rewriting them
// would change its sound (design 3.3, m3 §6.2).
export function remap(memory: Uint8Array, sfx: ReadonlyMap<number, number>, patterns: ReadonlyMap<number, number>): Uint8Array {
  const out = memory.slice();
  for (const [from, to] of sfx) out.set(memory.subarray(sfxBase(from), sfxBase(from + 1)), sfxBase(to));
  for (const [from, to] of patterns) out.set(memory.subarray(patternBase(from), patternBase(from + 1)), patternBase(to));
  for (let p = 0; p < 64; p++) {
    for (let i = 0; i < 4; i++) out[patternBase(p) + i] = moveChannel(out[patternBase(p) + i], i, sfx);
  }
  for (let s = 0; s < 64; s++) if (!hasWaveformFlag(out, s)) moveInstruments(out, s, sfx);
  return out;
}

// Writes the song's patterns from source into target from pattern to on, with their sfx numbers moved as sfx says. A
// loop end that stops the music in the source, or sends it back to pattern 0, the song's own first pattern, would
// search other patterns at the new place; the stop flag on that pattern, or a loop start on the placed first pattern,
// keeps the song playing as it did (Call 9, m3 §4).
export function placeSong(target: Uint8Array, source: Uint8Array, song: Song, to: number, sfx: ReadonlyMap<number, number>): Uint8Array {
  const out = target.slice();
  const placed = (p: number) => patternBase(to + p - song.first);
  for (let p = song.first; p <= song.last; p++) {
    for (let i = 0; i < 4; i++) out[placed(p) + i] = moveChannel(source[patternBase(p) + i], i, sfx);
  }
  for (let p = song.first; p <= song.last; p++) {
    const { loopEnd, stop } = patternAt(source, p);
    // A pattern with no channel on never plays, and a stop wins over a loop end (m3 §4).
    if (!loopEnd || stop || allChannelsOff(source, p)) continue;
    const next = nextPattern(source, p);
    if (next === undefined) out[placed(p) + STOP] |= FLAG;
    else if (next === 0 && to !== 0) out[patternBase(to) + LOOP_START] |= FLAG;
  }
  return out;
}

function defaultRows(memory: Uint8Array, first: number, last: number): Uint8Array {
  const out = memory.slice();
  for (let p = first; p <= last; p++) out.set(DEFAULT_ROW, patternBase(p));
  return out;
}

function songAt(songs: readonly Song[], index: number): Song {
  const song = songs[index];
  if (song === undefined) throw new RangeError(`no song ${index}`);
  return song;
}

// Every entry, each song start and each music literal, must play the same after the edit from where the edit took it
// (design 3.4).
function checked(before: Uint8Array, songs: readonly Song[], after: Uint8Array, sfx: Map<number, number>,
  patterns: Map<number, number>, code: CartCode | undefined): ArrangeResult {
  const entry = changedEntry(before, after, entriesOf(before, songs, code), p => patterns.get(p) ?? p);
  if (entry !== undefined) return { kind: 'refused', refusal: { kind: 'playsDifferently', action: 'move', entry } };
  return { kind: 'done', arranged: { memory: after, sfx, patterns } };
}

// Moves the selected sfx, in order, to start at to (design 4.1). An instrument may not leave 0–7, whether it is dragged
// or pushed aside, since a note can only number 0–7 (design 3.3).
export function moveSfx(memory: Uint8Array, selected: readonly number[], to: number, code: CartCode | undefined): ArrangeResult {
  if (to < 0) throw new RangeError(`no sfx ${to}`);
  if (to + selected.length > 64) return { kind: 'refused', refusal: { kind: 'pastEnd', action: 'move', what: 'sfx' } };
  const sound = analyzeSound(memory);
  const moves = sfxMoves(selected, to);
  for (const [from, at] of moves) {
    const usedBy = sound.sfx[from].usedAsInstrumentBy;
    if (at > 7 && usedBy.length > 0) return { kind: 'refused', refusal: { kind: 'instrumentLeaves', sfx: from, usedBy } };
  }
  const sfx = movedOnly(moves);
  return checked(memory, sound.songs, remap(memory, sfx, new Map()), sfx, new Map(), code);
}

// Moves the song, an index into the analysis's songs, so that its first pattern lands on to. The patterns it lands on
// must be free on the cart or its own (design 4.3), as a drag checks.
export function moveSong(memory: Uint8Array, song: number, to: number, code: CartCode | undefined): ArrangeResult {
  if (to < 0) throw new RangeError(`no pattern ${to}`);
  const sound = analyzeSound(memory);
  const moving = songAt(sound.songs, song);
  const own = (p: number) => moving.first <= p && p <= moving.last;
  const length = moving.last - moving.first + 1;
  if (to + length > 64) return { kind: 'refused', refusal: { kind: 'pastEnd', action: 'move', what: 'pattern' } };
  if (to === moving.first) return { kind: 'done', arranged: { memory: memory.slice(), sfx: new Map(), patterns: new Map() } };
  // Free on the cart alone: a music literal that reaches a landing pattern is an entry, so the playback check refuses
  // the move when the literal would play differently, and its refusal names the call, where "not free" would name a
  // pattern that the view shows empty (design 3.4, 7.5).
  const free = freePatterns(memory, sound, codeSlots(undefined));
  const taken: number[] = [];
  for (let p = to; p < to + length; p++) if (!free[p] && !own(p)) taken.push(p);
  if (taken.length > 0) return { kind: 'refused', refusal: { kind: 'patternsTaken', patterns: [taken[0], taken[taken.length - 1]] } };
  const patterns = new Map<number, number>();
  for (let p = moving.first; p <= moving.last; p++) patterns.set(p, to + p - moving.first);
  const after = placeSong(defaultRows(memory, moving.first, moving.last), memory, moving, to, new Map());
  return checked(memory, sound.songs, after, new Map(), patterns, code);
}

// Swaps the song with its neighbour other (design 4.3). The two songs and the patterns between them make one run, which
// then holds the later song, the patterns between, and the earlier song, in that order and at the same length.
export function swapSongs(memory: Uint8Array, song: number, other: number, code: CartCode | undefined): ArrangeResult {
  if (Math.abs(song - other) !== 1) throw new RangeError(`songs ${song} and ${other} are not neighbours`);
  const songs = detectSongs(memory);
  const earlier = songAt(songs, Math.min(song, other)), later = songAt(songs, Math.max(song, other));
  const laterTo = earlier.first;
  const betweenTo = laterTo + later.last - later.first + 1;
  const earlierTo = betweenTo + later.first - earlier.last - 1;
  const patterns = new Map<number, number>();
  for (let p = later.first; p <= later.last; p++) patterns.set(p, laterTo + p - later.first);
  for (let p = earlier.last + 1; p < later.first; p++) patterns.set(p, betweenTo + p - earlier.last - 1);
  for (let p = earlier.first; p <= earlier.last; p++) patterns.set(p, earlierTo + p - earlier.first);

  let after = defaultRows(memory, earlier.first, later.last);
  // Every pattern that plays belongs to a song, so those between the two have no channel on and move as they are.
  for (let p = earlier.last + 1; p < later.first; p++) {
    after.set(memory.subarray(patternBase(p), patternBase(p + 1)), patternBase(betweenTo + p - earlier.last - 1));
  }
  after = placeSong(after, memory, later, laterTo, new Map());
  after = placeSong(after, memory, earlier, earlierTo, new Map());
  return checked(memory, songs, after, new Map(), movedOnly(patterns), code);
}

// Writes each sfx as PICO-8 writes an empty one, 00 10 00 00 with zero notes (design 4.2, m3 §7). An sfx that is
// empty already keeps its bytes: a blank sfx 0 reads at speed 1, and speed 16 would change the length of any pattern
// that plays it (design 6.1, Call 15).
export function clearSfx(memory: Uint8Array, sfx: readonly number[]): Uint8Array {
  const out = memory.slice();
  for (const s of sfx) {
    if (isEmptySfx(memory, s)) continue;
    out.fill(0, sfxBase(s), sfxBase(s + 1));
    out[sfxBase(s) + 65] = 16;
  }
  return out;
}

// Writes the default row over the song's patterns (design 4.4); song is an index into the analysis's songs.
export function deleteSong(memory: Uint8Array, song: number): Uint8Array {
  const { first, last } = songAt(detectSongs(memory), song);
  return defaultRows(memory, first, last);
}

// The candidates that nothing uses once a song is gone (Call 14, design 4.4): no pattern, on or muted, and no literal
// reaches them, and no sfx that stays uses them as an instrument. An instrument that stays keeps its own instruments in
// turn, so the set shrinks until it holds. Empty sfx are left out, as there is nothing in them to clear.
export function orphans(after: Uint8Array, candidates: readonly number[], code: CodeSlots): number[] {
  const { sfx } = analyzeSound(after);
  const left = new Set(candidates.filter(s =>
    sfx[s].patterns.length === 0 && sfx[s].mutedPatterns.length === 0 && !code.sfx.has(s)));
  for (let shrunk = true; shrunk;) {
    shrunk = false;
    for (const s of left) {
      if (sfx[s].usedAsInstrumentBy.some(user => !left.has(user))) {
        left.delete(s);
        shrunk = true;
      }
    }
  }
  return [...left].filter(s => !isEmptySfx(after, s)).sort((a, b) => a - b);
}
