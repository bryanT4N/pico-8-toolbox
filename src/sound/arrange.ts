import { patternBase, sfxBase } from '../cart/memory';
import { allChannelsOff, channelSfx, detectSongs, freeOnCart, nextPattern, patternAt } from '../analysis/music';
import type { Song } from '../analysis/music';
import { isEmptySfx } from '../analysis/sfx';
import { analyzeSound, isPlaceholder } from '../analysis/usage';
import type { CartCode } from '../code/ls';
import { hasWaveformFlag } from './content';
import { instrumentLeaving, sfxMoves } from './moves';
import { changedEntry, entriesOf } from './playback';
import type { Refusal } from './refusal';
import { codeSlots, freeSfx } from './slots';
import type { CodeSlots } from './slots';

// sfx and patterns map old numbers to new ones, and hold only the slots that moved.
export interface Arranged { memory: Uint8Array; sfx: Map<number, number>; patterns: Map<number, number> }
export type ArrangeResult = { kind: 'done'; arranged: Arranged } | { kind: 'refused'; refusal: Refusal };

// Bit 7 of channel byte 0 is a pattern's loop start and bit 7 of byte 2 its stop flag (m3 §5).
const LOOP_START = 0, STOP = 2, FLAG = 0x80;
// PICO-8 writes an empty pattern as 41 42 43 44 (m3 §7).
const DEFAULT_ROW = [0x41, 0x42, 0x43, 0x44];

const movedOnly = (map: ReadonlyMap<number, number>) => new Map([...map].filter(([from, to]) => from !== to));

// A channel byte with its sfx number moved, keeping the off bit (6) and the flag bit (7). A placeholder refers to no
// sfx, so it keeps its number (design 3.1).
function moveChannel(byte: number, index: number, sfx: ReadonlyMap<number, number>): number {
  const to = isPlaceholder(byte, index) ? undefined : sfx.get(channelSfx(byte));
  return to === undefined ? byte : (byte & 0xc0) | to;
}

// A note with bit 15 plays the sfx that bits 6–8 number as an instrument, so an instrument can only be 0–7 (m3 §6);
// every caller keeps instruments there: a move that would take one out is refused first, and a paste places them there.
export function moveInstruments(memory: Uint8Array, sfx: number, moves: ReadonlyMap<number, number>): void {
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

// The map completed to a permutation of the slots it touches, as remap says.
function whole(map: ReadonlyMap<number, number>, what: string): Map<number, number> {
  const targets = new Set(map.values());
  if (targets.size < map.size) throw new RangeError(`two ${what} slots move to one`);
  for (const slot of [...map.keys(), ...targets]) {
    if (!Number.isInteger(slot) || slot < 0 || slot > 63) throw new RangeError(`no ${what} slot ${slot}`);
  }
  const vacated = [...map.keys()].filter(slot => !targets.has(slot)).sort((a, b) => a - b);
  const taken = [...targets].filter(slot => !map.has(slot)).sort((a, b) => a - b);
  const result = new Map(map);
  taken.forEach((slot, i) => result.set(slot, vacated[i]));
  return result;
}

// Each moved sfx and pattern takes the bytes its source had, and then every pattern and every note follows the sfx
// that moved. A map may give only part of a permutation: the slots that it moves something onto without moving them
// go, in ascending order, to the slots that it vacates, in ascending order, so {3→40} swaps 3 and 40 and no bytes are
// lost or left behind. A map that moves two slots to one, or reaches outside 0–63, throws. An sfx with the waveform
// flag keeps its bytes wherever it is: they play as samples, and rewriting them would change its sound (design 3.3,
// m3 §6.2).
export function remap(memory: Uint8Array, sfx: ReadonlyMap<number, number>, patterns: ReadonlyMap<number, number>): Uint8Array {
  const sfxMap = whole(sfx, 'sfx'), patternMap = whole(patterns, 'pattern');
  const out = memory.slice();
  for (const [from, to] of sfxMap) out.set(memory.subarray(sfxBase(from), sfxBase(from + 1)), sfxBase(to));
  for (const [from, to] of patternMap) out.set(memory.subarray(patternBase(from), patternBase(from + 1)), patternBase(to));
  for (let p = 0; p < 64; p++) {
    for (let i = 0; i < 4; i++) out[patternBase(p) + i] = moveChannel(out[patternBase(p) + i], i, sfxMap);
  }
  for (let s = 0; s < 64; s++) if (!hasWaveformFlag(out, s)) moveInstruments(out, s, sfxMap);
  return out;
}

// Writes the song's patterns from source into target from pattern to on, with their sfx numbers moved as sfx says. A
// loop end that stops the music in the source, or sends it back to pattern 0, the song's own first pattern, would
// search other patterns at the new place; the stop flag on that pattern, or a loop start on the placed first pattern,
// keeps the song playing as it did (Call 9, m3 §4), and so does the stop flag of stopRunOn on its last pattern.
export function placeSong(target: Uint8Array, source: Uint8Array, song: Song, to: number, sfx: ReadonlyMap<number, number>): Uint8Array {
  if (to < 0 || to + song.last - song.first > 63) throw new RangeError(`patterns ${song.first}–${song.last} do not fit from ${to}`);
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
  stopRunOn(out, source, song, to);
  return out;
}

// A song whose last pattern has neither a loop end nor the stop flag ends at the next pattern, which has no channel on,
// or past pattern 63 (m3 §4). Placed at to, right before a pattern of memory that plays, it would play on into it, so its
// last pattern takes the stop flag, as a loop end that stops does (Call 9); before a pattern that plays nothing, or at
// 63, it takes none.
export function stopRunOn(memory: Uint8Array, source: Uint8Array, song: Song, to: number): void {
  const { loopEnd, stop } = patternAt(source, song.last);
  const last = to + song.last - song.first;
  if (loopEnd || stop || allChannelsOff(source, song.last) || last === 63 || allChannelsOff(memory, last + 1)) return;
  memory[patternBase(last) + STOP] |= FLAG;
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
  const entry = changedEntry(before, after, entriesOf(songs, code), p => patterns.get(p) ?? p);
  if (entry !== undefined) return { kind: 'refused', refusal: { kind: 'playsDifferently', action: 'move', cause: 'entry', entry } };
  return { kind: 'done', arranged: { memory: after, sfx, patterns } };
}

// Moves the selected sfx, in order, to start at to (design 4.1). An instrument may not leave 0–7, whether it is dragged
// or pushed aside, since a note can only number 0–7 (design 3.3). A free sfx, empty and played by nothing, goes in the
// empty form of the slot it moves to: a blank sfx 0 reads at speed 1, which no other slot reads as empty (m3 §7), and
// would otherwise leave a slot that is neither free nor in use. An empty sfx that something plays keeps its bytes, as its
// speed sets how long it plays.
export function moveSfx(memory: Uint8Array, selected: readonly number[], to: number, code: CartCode | undefined): ArrangeResult {
  if (to < 0) throw new RangeError(`no sfx ${to}`);
  if (to + selected.length > 64) return { kind: 'refused', refusal: { kind: 'pastEnd', action: 'move', what: 'sfx' } };
  const sound = analyzeSound(memory);
  const leaving = instrumentLeaving(sound, selected, to);
  if (leaving !== undefined) return { kind: 'refused', refusal: { kind: 'instrumentLeaves', ...leaving } };
  const sfx = movedOnly(sfxMoves(selected, to));
  const after = remap(memory, sfx, new Map());
  const free = freeSfx(sound, codeSlots(code));
  for (const [from, at] of sfx) if (free[from] && !isEmptySfx(after, at)) writeEmpty(after, at);
  return checked(memory, sound.songs, after, sfx, new Map(), code);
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
  const taken = (p: number) => !own(p) && !freeOnCart(memory, sound.songs, p);
  let first = to;
  while (first < to + length && !taken(first)) first++;
  if (first < to + length) {
    // The first run of taken patterns, so that the refusal never names a free one between two that are taken.
    let last = first;
    while (last + 1 < to + length && taken(last + 1)) last++;
    return { kind: 'refused', refusal: { kind: 'patternsTaken', patterns: [first, last] } };
  }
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
  // The earlier song goes in first, so that the later one, placed before it, finds it there when it would play on into
  // it (stopRunOn).
  after = placeSong(after, memory, earlier, earlierTo, new Map());
  after = placeSong(after, memory, later, laterTo, new Map());
  return checked(memory, songs, after, new Map(), movedOnly(patterns), code);
}

// PICO-8 writes an empty sfx as 00 10 00 00 with zero notes (design 4.2, m3 §7).
function writeEmpty(memory: Uint8Array, sfx: number): void {
  memory.fill(0, sfxBase(sfx), sfxBase(sfx + 1));
  memory[sfxBase(sfx) + 65] = 16;
}

// Writes each sfx as PICO-8 writes an empty one. An sfx that is empty already keeps its bytes: a blank sfx 0 reads at
// speed 1, and speed 16 would change the length of any pattern that plays it (design 6.1, Call 15).
export function clearSfx(memory: Uint8Array, sfx: readonly number[]): Uint8Array {
  const out = memory.slice();
  for (const s of sfx) if (!isEmptySfx(memory, s)) writeEmpty(out, s);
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
