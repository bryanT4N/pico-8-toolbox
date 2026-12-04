import { sfxBase } from '../cart/memory';
import { detectSongs, songIndexOf } from '../analysis/music';
import type { Song } from '../analysis/music';
import { isEmptySfx } from '../analysis/sfx';
import { analyzeSound } from '../analysis/usage';
import type { SoundAnalysis } from '../analysis/usage';
import type { CartCode } from '../code/ls';
import { clearSfx, deleteSong, moveInstruments, orphans, placeSong, remap, stopRunOn } from './arrange';
import type { Arranged } from './arrange';
import { hasWaveformFlag, sfxContents, sfxKey, songContents } from './content';
import type { Contents } from './content';
import { changedEntry, entriesOf } from './playback';
import type { Entry } from './playback';
import type { Refusal } from './refusal';
import { ascending, codeSlots, freePatterns, freeSfx, span } from './slots';
import type { CodeSlots } from './slots';
import type { MusicSelection, SoundTarget } from './target';

// A copy of songs or sfx (design 2.3). memory is the sound of the cart it came from as it was when copied, so that a
// later change there does not change what is pasted. songs are the copied songs, and sfx the selected sfx in ascending
// order; each is empty for the other kind. contents is what the copy carries (Call 6).
export interface SoundClip { uri: string; file: string; kind: 'songs' | 'sfx'; memory: Uint8Array; songs: Song[]; sfx: number[]; contents: Contents }

// at is, for a paste, a slot to start from when it is free (Call 8), and for a replace, what it replaces. fix makes the
// room that a refusal without room for an instrument offers to make (Call 11).
export interface PasteInto { memory: Uint8Array; uri: string; code: CartCode | undefined; at?: SoundTarget; fix?: boolean }

export interface Pasted {
  memory: Uint8Array;
  // Source numbers to target numbers, for everything the copy carries.
  sfx: Map<number, number>; patterns: Map<number, number>;
  // Target numbers. added: for a paste, every sfx and pattern it wrote. For a replace, only the sfx it wrote besides
  // those it overwrote: the instruments the copy needs and, for a song, its sfx, which may take the numbers the old
  // song's sfx left. The sfx a replace overwrote and every pattern of a new song, even past the old song's range, are
  // named through replaced, and added.patterns is empty. reused: the identical sfx and instruments that the target
  // already had.
  added: { sfx: number[]; patterns: number[] };
  reused: { sfx: number[]; instruments: number[] };
  // The sfx that only a replaced song used and that no new sfx took: cleared when PICO-8-LS read all of the code, and
  // kept otherwise (Call 13).
  cleared: number[]; kept: number[];
  replaced?: { sfx: number[] } | { song: number; before: [number, number] };
  // The moves of the fix, done before the paste.
  moved?: Arranged;
  select: SoundTarget;
}
export type PasteResult = { kind: 'done'; pasted: Pasted } | { kind: 'refused'; refusal: Refusal };

const refused = (refusal: Refusal): PasteResult => ({ kind: 'refused', refusal });
const targetsOf = (map: ReadonlyMap<number, number>, pick: (source: number) => boolean) =>
  ascending([...map].filter(([source]) => pick(source)).map(([, target]) => target));

// A note can name only sfx 0–7 as its instrument (m3 §6).
const LOW = span(0, 7), HIGH = span(8, 63);

// The songs that a selection stands for, as indexes into the analysis; a selected pattern stands for its song (design
// 2.3).
function songsOf(songs: readonly Song[], selection: MusicSelection): number[] {
  switch (selection.kind) {
    case 'song': return songs[selection.song] === undefined ? [] : [selection.song];
    case 'pattern': {
      const song = songIndexOf(songs, selection.pattern);
      return song < 0 ? [] : [song];
    }
    case 'songs': return ascending(selection.songs.filter(song => songs[song] !== undefined));
  }
}

// None for a pattern of no song, or for a selection of nothing.
export function makeClip(uri: string, file: string, memory: Uint8Array, target: SoundTarget): SoundClip | undefined {
  const copy = memory.slice();
  if (target.tab === 'sfx') {
    const sfx = ascending(target.sfx);
    return sfx.length === 0 ? undefined : { uri, file, kind: 'sfx', memory: copy, songs: [], sfx, contents: sfxContents(copy, sfx) };
  }
  const sound = analyzeSound(copy);
  const songs = songsOf(sound.songs, target.selection);
  if (songs.length === 0) return undefined;
  return { uri, file, kind: 'songs', memory: copy, songs: songs.map(song => sound.songs[song]), sfx: [], contents: songContents(copy, sound, songs) };
}

// What the target offers the carried sfx. closed holds the slots that the operation writes otherwise, the sfx that a
// replace overwrites. freed holds the sfx of a replaced song that were cleared, which the new song's sfx take first
// (design 2.6). from is a selected free sfx, where the copied sfx of an sfx copy start (Call 8).
interface SfxRoom { base: Uint8Array; code: CodeSlots; sameCart: boolean; closed: ReadonlySet<number>; freed: readonly number[]; from?: number }

// Source numbers to target numbers. reused holds the source numbers whose identical sfx the target already had.
interface Placement { instruments: Map<number, number>; sfx: Map<number, number>; reused: Set<number> }

type Placing = { kind: 'placed'; placement: Placement } | { kind: 'refused'; refusal: Refusal };

// Finds a slot for each instrument and then for each sfx (design 2.4): an identical one to reuse, else its own number
// where that is free, else the lowest free slot, which for an instrument lies in 0–7 and for an sfx from 8 up and then
// in 0–7, so that 0–7 stay for instruments. Within each range a replaced song's freed sfx come before the other free
// slots (design 2.6); a freed sfx is itself free, as it was cleared and nothing plays it. The copied sfx of an sfx copy
// pasted at a selected free sfx take the free slots from there up, in order (Call 8). The stages run in turn over every
// source left without a slot, so that an sfx that cannot keep its number never takes the number of a later one that can.
function placeSfx(source: Uint8Array, instruments: readonly number[], sfx: readonly number[], room: SfxRoom): Placing {
  const { base, code, closed } = room;
  const sound = analyzeSound(base);
  const free = freeSfx(sound, code).map((isFree, s) => isFree && !closed.has(s));
  const freed = new Set(room.freed);
  const taken = new Set<number>(), reused = new Set<number>();
  const keys = new Map<number, string>();
  const keyOf = (t: number) => {
    let key = keys.get(t);
    if (key === undefined) keys.set(t, key = sfxKey(base, t));
    return key;
  };
  const isFree = (t: number) => free[t], isFreed = (t: number) => freed.has(t);
  // Only an sfx that is not empty is reused, since an empty one stays free and could be taken again (Call 7). Keys
  // compare after instrument numbers (Call 5).
  const reuse = (slots: readonly number[]) => (s: number) => {
    const key = sfxKey(source, s);
    const same = slots.filter(t => !closed.has(t) && !isEmptySfx(base, t) && keyOf(t) === key);
    const t = same.includes(s) ? s : same[0];
    if (t !== undefined) reused.add(s);
    return t;
  };
  const own = (pool: (t: number) => boolean) => (s: number) => (pool(s) && !taken.has(s) ? s : undefined);
  const lowest = (order: readonly number[]) => () => order.find(t => !taken.has(t));
  const assign = (sources: readonly number[], stages: ((s: number) => number | undefined)[]) => {
    const map = new Map<number, number>();
    for (const stage of stages) {
      for (const s of sources) {
        if (map.has(s)) continue;
        const t = stage(s);
        if (t === undefined) continue;
        map.set(s, t);
        taken.add(t);
      }
    }
    return map;
  };

  const instrumentMap = assign(instruments, [reuse(LOW), own(isFree), lowest(LOW.filter(isFreed)), lowest(LOW.filter(isFree))]);
  const homeless = instruments.filter(s => !instrumentMap.has(s));
  if (homeless.length > 0) {
    // The taken sfx in 0–7 that no note plays as an instrument, which could leave to make room (design 2.7).
    const notInstruments = LOW.filter(t => !free[t] && !taken.has(t) && !closed.has(t) && sound.sfx[t].usedAsInstrumentBy.length === 0);
    return { kind: 'refused', refusal: { kind: 'noInstrumentRoom', instruments: homeless, notInstruments } };
  }

  const order = room.from === undefined ? [...HIGH, ...LOW] : span(room.from, 63);
  const stages = room.from !== undefined ? [lowest(order.filter(isFree))] : [
    ...(room.sameCart ? [] : [reuse(span(0, 63))]),
    own(isFree),
    lowest(HIGH.filter(isFreed)), lowest(HIGH.filter(isFree)), lowest(LOW.filter(isFreed)), lowest(LOW.filter(isFree)),
  ];
  const left = order.filter(t => free[t] && !taken.has(t)).length;
  const sfxMap = assign(sfx, stages);
  if (sfxMap.size < sfx.length) {
    // Unused: notes that no pattern, no instrument note and no literal plays (design 2.7), and that this paste does not
    // reuse, since clearing one of those would not make room.
    const unused = ascending(order.filter(t => sound.sfx[t].state === 'unused' && !code.sfx.has(t) && !closed.has(t) && !taken.has(t)));
    const need = sfx.filter(s => !reused.has(s)).length;
    const refusal: Refusal = room.from === undefined
      ? { kind: 'noSfxRoom', need, free: left, unused }
      : { kind: 'noSfxRoom', need, free: left, from: room.from, unused };
    return { kind: 'refused', refusal };
  }
  return { kind: 'placed', placement: { instruments: instrumentMap, sfx: sfxMap, reused } };
}

// The pairs whose sfx the target gets new.
const written = ({ instruments, sfx, reused }: Placement) => [...instruments, ...sfx].filter(([source]) => !reused.has(source));

function reusedOf({ instruments, sfx, reused }: Placement): Pasted['reused'] {
  return { sfx: targetsOf(sfx, s => reused.has(s)), instruments: targetsOf(instruments, s => reused.has(s)) };
}

// Copies each sfx to its slot, and then makes the instrument notes of each copy name the slots that its instruments
// went to; a copy with the waveform flag keeps its bytes, which are samples (design 3.3, m3 §6.2).
function writeSfx(target: Uint8Array, source: Uint8Array, pairs: readonly (readonly [number, number])[],
  instruments: ReadonlyMap<number, number>): Uint8Array {
  const out = target.slice();
  for (const [s, t] of pairs) out.set(source.subarray(sfxBase(s), sfxBase(s + 1)), sfxBase(t));
  for (const [, t] of pairs) if (!hasWaveformFlag(out, t)) moveInstruments(out, t, instruments);
  return out;
}

interface PlacedSong { song: Song; to: number }

// A placed song plays from each of its starts as the copied one did (design 3.4).
function playsAsCopied(source: Uint8Array, after: Uint8Array, { song, to }: PlacedSong): boolean {
  const starts = song.starts.map((pattern): Entry => ({ pattern, song: song.first }));
  return changedEntry(source, after, starts, p => to + p - song.first) === undefined;
}

// The longest run of free patterns, the first of equal ones, for a refusal to name (Call 10).
function longestRun(free: readonly boolean[]): [number, number] | undefined {
  let longest: [number, number] | undefined;
  for (let first = 0; first < 64; first++) {
    if (!free[first]) continue;
    let last = first;
    while (last + 1 < 64 && free[last + 1]) last++;
    if (longest === undefined || last - first > longest[1] - longest[0]) longest = [first, last];
    first = last;
  }
  return longest;
}

type SongsPlacing = { kind: 'placed'; memory: Uint8Array; placed: PlacedSong[] } | { kind: 'refused'; refusal: Refusal };

// Places the songs in turn on the memory so far (Call 9). A song tries its source's first pattern, and then each first
// pattern from 0 up whose run of free patterns is long enough, and takes the first where the target's entries and the
// songs placed so far still play as they did. From a selected free pattern the first song goes there, and each later
// one is sought from after the one before (design 2.4). A song placed before takes the stop flag where the next one
// lands right after it and it would play on into it (stopRunOn). With no run long enough the refusal names the longest
// run that the song met: that of the target as found, which the view shows, or, for a later song, the one that the songs
// before it left, which the refusal says. Where every place changes some entry, or every place leaves a copied
// song playing differently, the refusal says which (Call 10); where each place fails one way or the other, it names the
// entries.
function placeSongs(clip: SoundClip, memory: Uint8Array, sfx: ReadonlyMap<number, number>, code: CodeSlots,
  keepsEntries: (after: Uint8Array) => boolean, at: number | undefined): SongsPlacing {
  const placed: PlacedSong[] = [];
  let out = memory;
  for (const song of clip.songs) {
    const need = song.last - song.first + 1;
    const free = freePatterns(out, analyzeSound(out), code);
    const fits = (p: number) => p + need <= 64 && span(p, p + need - 1).every(q => free[q]);
    const previous = placed.at(-1);
    const candidates = at === undefined ? [song.first, ...span(0, 63)]
      : previous === undefined ? [at] : span(previous.to + previous.song.last - previous.song.first + 1, 63);
    const fitting = [...new Set(candidates)].filter(fits);
    if (fitting.length === 0) {
      const longest = longestRun(free);
      const refusal: Refusal = at !== undefined ? { kind: 'noPatternRoom', need, from: at }
        : longest === undefined ? { kind: 'noPatternRoom', need }
        : placed.length > 0 ? { kind: 'noPatternRoom', need, longest, left: true } : { kind: 'noPatternRoom', need, longest };
      return { kind: 'refused', refusal };
    }
    let accepted: { to: number; after: Uint8Array } | undefined;
    let entryEverywhere = true, copyEverywhere = true;
    for (const to of fitting) {
      const after = placeSong(out, clip.memory, song, to, sfx);
      for (const p of placed) stopRunOn(after, clip.memory, p.song, p.to);
      const keeps = keepsEntries(after);
      const asCopied = [...placed, { song, to }].every(p => playsAsCopied(clip.memory, after, p));
      if (keeps && asCopied) {
        accepted = { to, after };
        break;
      }
      entryEverywhere &&= !keeps;
      copyEverywhere &&= !asCopied;
    }
    if (accepted === undefined) {
      const cause = copyEverywhere && !entryEverywhere ? 'copy' : 'entry';
      const refusal: Refusal = at === undefined ? { kind: 'playsDifferently', action: 'paste', cause } : { kind: 'playsDifferently', action: 'paste', cause, at };
      return { kind: 'refused', refusal };
    }
    placed.push({ song, to: accepted.to });
    out = accepted.after;
  }
  return { kind: 'placed', memory: out, placed };
}

// The placed songs, as indexes into the new analysis (Call 27).
function songSelection(memory: Uint8Array, firsts: readonly number[]): SoundTarget {
  const songs = detectSongs(memory);
  const indexes = ascending(firsts.map(p => songIndexOf(songs, p)));
  return { tab: 'music', selection: indexes.length === 1 ? { kind: 'song', song: indexes[0] } : { kind: 'songs', songs: indexes } };
}

// A selected slot starts a paste only when it is free; otherwise things go where they would go without it (Call 8).
function freeSfxAt(at: SoundTarget | undefined, sound: SoundAnalysis, code: CodeSlots): number | undefined {
  if (at?.tab !== 'sfx' || at.sfx.length === 0) return undefined;
  const first = Math.min(...at.sfx);
  return freeSfx(sound, code)[first] ? first : undefined;
}

function freePatternAt(at: SoundTarget | undefined, memory: Uint8Array, sound: SoundAnalysis, code: CodeSlots): number | undefined {
  if (at?.tab !== 'music' || at.selection.kind !== 'pattern') return undefined;
  const { pattern } = at.selection;
  return freePatterns(memory, sound, code)[pattern] ? pattern : undefined;
}

// The host renumbers the literals that reach an sfx the fix moves (design 2.7), so the slots they reach move with it.
function afterMoves(code: CodeSlots, sfx: ReadonlyMap<number, number> | undefined): CodeSlots {
  return sfx === undefined ? code : { sfx: new Set([...code.sfx].map(s => sfx.get(s) ?? s)), patterns: code.patterns };
}

function pasteOnto(clip: SoundClip, into: PasteInto, moved: Arranged | undefined): PasteResult {
  const base = moved?.memory ?? into.memory;
  const code = afterMoves(codeSlots(into.code), moved?.sfx);
  const sound = analyzeSound(base);
  const placing = placeSfx(clip.memory, clip.contents.instruments, clip.contents.sfx, {
    base, code, sameCart: clip.uri === into.uri, closed: new Set(), freed: [],
    from: clip.kind === 'sfx' ? freeSfxAt(into.at, sound, code) : undefined,
  });
  if (placing.kind === 'refused') return placing;
  const { placement } = placing;
  const sfx = new Map([...placement.instruments, ...placement.sfx]);
  const pairs = written(placement);
  // The fix moves only sfx that no note plays as an instrument, so every entry plays as it did in the target as found.
  const entries = entriesOf(detectSongs(into.memory), into.code);
  const keepsEntries = (after: Uint8Array) => changedEntry(into.memory, after, entries) === undefined;
  const songs = placeSongs(clip, writeSfx(base, clip.memory, pairs, placement.instruments), sfx, code, keepsEntries,
    clip.kind === 'songs' ? freePatternAt(into.at, base, sound, code) : undefined);
  if (songs.kind === 'refused') return songs;
  const patterns = new Map(songs.placed.flatMap(({ song, to }) =>
    span(song.first, song.last).map((p): [number, number] => [p, to + p - song.first])));
  return { kind: 'done', pasted: {
    memory: songs.memory, sfx, patterns,
    added: { sfx: ascending(pairs.map(([, t]) => t)), patterns: ascending(patterns.values()) },
    reused: reusedOf(placement),
    cleared: [], kept: [],
    ...(moved === undefined ? {} : { moved }),
    select: clip.kind === 'songs' ? songSelection(songs.memory, songs.placed.map(({ to }) => to))
      : { tab: 'sfx', sfx: targetsOf(sfx, s => clip.sfx.includes(s)) },
  } };
}

// The fix (Call 11): the lowest sfx in 0–7 that no note plays as an instrument, one for each instrument without room,
// go to the lowest free sfx from 8 up.
function fixMoves(into: PasteInto, refusal: { instruments: number[]; notInstruments: number[] }): Map<number, number> | undefined {
  const count = refusal.instruments.length;
  const free = freeSfx(analyzeSound(into.memory), codeSlots(into.code));
  const from = refusal.notInstruments.slice(0, count), to = HIGH.filter(t => free[t]).slice(0, count);
  return from.length < count || to.length < count ? undefined : new Map(from.map((s, i) => [s, to[i]]));
}

// Pastes the copy into free slots of the target (design 2.4): instruments, then sfx, then songs. Without room for an
// instrument, the refusal offers the fix only when the paste then works; with fix, the moves come first and make one
// edit with the paste (design 2.7).
export function paste(clip: SoundClip, into: PasteInto): PasteResult {
  const plain = pasteOnto(clip, into, undefined);
  if (plain.kind === 'done' || plain.refusal.kind !== 'noInstrumentRoom') return plain;
  const moves = fixMoves(into, plain.refusal);
  if (moves === undefined) return plain;
  const fixed = pasteOnto(clip, into, { memory: remap(into.memory, moves, new Map()), sfx: moves, patterns: new Map() });
  if (fixed.kind === 'refused') return plain;
  return into.fix ? fixed : refused({ ...plain.refusal, fix: [...moves] });
}

// The copied sfx overwrite the selected ones in order when the selection counts as many, and otherwise the numbers from
// the lowest selected one on (Call 12). Whatever played those numbers plays the new sfx; the instruments they need are
// placed as a paste places them (design 2.6), except a copied instrument that overwrites an sfx in 0–7, which the notes
// can name where it lands (m3 §6).
function replaceSfx(clip: SoundClip, into: PasteInto, selected: readonly number[]): PasteResult {
  const targets = selected.length === clip.sfx.length ? [...selected] : clip.sfx.map((_, i) => selected[0] + i);
  if (targets.some(t => t > 63)) return refused({ kind: 'pastEnd', action: 'replace', what: 'sfx' });
  const overwritten = clip.sfx.map((s, i): [number, number] => [s, targets[i]]);
  const inPlace = new Map(overwritten.filter(([s, t]) => t < 8 && clip.contents.instruments.includes(s)));
  const placing = placeSfx(clip.memory, clip.contents.instruments.filter(s => !inPlace.has(s)), [], {
    base: into.memory, code: codeSlots(into.code), sameCart: clip.uri === into.uri, closed: new Set(targets), freed: [],
  });
  if (placing.kind === 'refused') return placing;
  const { placement } = placing;
  const pairs = written(placement);
  return { kind: 'done', pasted: {
    memory: writeSfx(into.memory, clip.memory, [...pairs, ...overwritten], new Map([...placement.instruments, ...inPlace])),
    sfx: new Map([...placement.instruments, ...overwritten]), patterns: new Map(),
    added: { sfx: ascending(pairs.map(([, t]) => t)), patterns: [] },
    reused: reusedOf(placement),
    cleared: [], kept: [],
    replaced: { sfx: targets },
    select: { tab: 'sfx', sfx: targets },
  } };
}

// The copied song starts where the selected one started, so that music(n) in code needs no change (design 2.6), and the
// old song's patterns become default rows. The sfx that only the old song used (Call 14) are cleared, and the new sfx
// take their numbers first, only when PICO-8-LS read all of the code: a literal it could not read may still play them
// (Call 13). Entries inside the old song are left out of the playback check.
function replaceSong(clip: SoundClip, song: Song, into: PasteInto, selection: MusicSelection): PasteResult {
  const sound = analyzeSound(into.memory);
  const index = selection.kind === 'song' ? selection.song : selection.kind === 'pattern' ? songIndexOf(sound.songs, selection.pattern) : -1;
  const old = sound.songs[index];
  if (old === undefined) return refused({ kind: 'replaceNeedsSong' });
  const length = song.last - song.first + 1, oldLength = old.last - old.first + 1;
  if (old.first + length > 64) return refused({ kind: 'pastEnd', action: 'replace', what: 'pattern' });
  const code = codeSlots(into.code);
  const free = freePatterns(into.memory, sound, code);
  if (span(old.last + 1, old.first + length - 1).some(p => !free[p])) {
    return refused({ kind: 'replaceLonger', more: length - oldLength, after: old.last });
  }
  const deleted = deleteSong(into.memory, index);
  const own = orphans(deleted, [...sound.songSfx[index], ...sound.songInstruments[index]], code);
  const complete = into.code?.complete === true;
  const base = complete ? clearSfx(deleted, own) : deleted;
  const placing = placeSfx(clip.memory, clip.contents.instruments, clip.contents.sfx, {
    base, code, sameCart: clip.uri === into.uri, closed: new Set(), freed: complete ? own : [],
  });
  if (placing.kind === 'refused') return placing;
  const { placement } = placing;
  const sfx = new Map([...placement.instruments, ...placement.sfx]);
  const pairs = written(placement);
  const after = placeSong(writeSfx(base, clip.memory, pairs, placement.instruments), clip.memory, song, old.first, sfx);
  const outside = (p: number) => (p < old.first || p > old.last ? p : undefined);
  const entry = changedEntry(into.memory, after, entriesOf(sound.songs, into.code), outside);
  if (entry !== undefined) return refused({ kind: 'playsDifferently', action: 'replace', cause: 'entry', entry });
  if (!playsAsCopied(clip.memory, after, { song, to: old.first })) return refused({ kind: 'playsDifferently', action: 'replace', cause: 'copy' });
  const taken = new Set(sfx.values());
  const left = own.filter(s => !taken.has(s));
  return { kind: 'done', pasted: {
    memory: after, sfx,
    patterns: new Map(span(song.first, song.last).map((p): [number, number] => [p, old.first + p - song.first])),
    added: { sfx: ascending(pairs.map(([, t]) => t)), patterns: [] },
    reused: reusedOf(placement),
    cleared: complete ? left : [], kept: complete ? [] : left,
    replaced: { song: old.first, before: [old.first, old.last] },
    select: songSelection(after, [old.first]),
  } };
}

// Replaces the selected sfx or song with the copy (design 2.6). A copy of songs needs one selected song and holds only
// one; a copy of sfx needs selected sfx.
export function replace(clip: SoundClip, into: PasteInto): PasteResult {
  const at = into.at;
  if (clip.kind === 'songs') {
    if (at?.tab !== 'music') return refused({ kind: 'replaceNeedsSong' });
    if (clip.songs.length > 1) return refused({ kind: 'replaceOneSong', songs: clip.songs.length });
    return replaceSong(clip, clip.songs[0], into, at.selection);
  }
  if (at?.tab !== 'sfx' || at.sfx.length === 0) return refused({ kind: 'replaceNeedsSfx' });
  return replaceSfx(clip, into, ascending(at.sfx));
}
