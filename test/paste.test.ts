import * as assert from 'assert';
import { MUSIC, SFX, SFX_SIZE } from '../src/cart/memory';
import { noteAt } from '../src/analysis/sfx';
import { analyzeSound } from '../src/analysis/usage';
import type { Call, CartCode } from '../src/code/ls';
import { sfxKey } from '../src/sound/content';
import { makeClip, paste, replace } from '../src/sound/paste';
import type { PasteInto, PasteResult, Pasted, SoundClip } from '../src/sound/paste';
import { changedEntry, entriesOf, playFrom } from '../src/sound/playback';
import type { Refusal } from '../src/sound/refusal';
import type { SoundTarget } from '../src/view/protocol';
import { codeOf, hex, memoryOf, musicRows, sfxLine, sfxRows } from './helpers';

const SRC = 'file:///carts/source.p8', DST = 'file:///carts/target.p8';

const row = (m: Uint8Array, p: number) => hex(m.subarray(MUSIC + p * 4, MUSIC + p * 4 + 4));
const sfxBytes = (m: Uint8Array, s: number) => hex(m.subarray(SFX + s * SFX_SIZE, SFX + (s + 1) * SFX_SIZE));
const pairs = (map: Map<number, number>) => [...map].sort((a, b) => a[0] - b[0]);
const span = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, i) => first + i);
const rowsOf = (slots: readonly number[], line: string): Record<number, string> => Object.fromEntries(slots.map(s => [s, line]));
const refused = (refusal: Refusal): PasteResult => ({ kind: 'refused', refusal });

// An instrument; an sfx whose notes no sfx of the source has; and a pattern that is in no song and is not free: no
// channel is on, and its fourth flag (08) makes it differ from the default row (m3 §5).
const INSTRUMENT = sfxLine('00020000', ['18470', '18460', '18450', '18440']);
const OTHER = sfxLine('00070000', ['30050']);
const TAKEN = '08 41424344';

// The cart of design 2.3–2.5. Its song at 0–3 plays sfx 8–11, with 11 muted on channel 3 of patterns 0 and 1, and loops
// back to pattern 0, which has no loop start; sfx 9 plays sfx 6 as an instrument (digit e). Nothing plays sfx 12, and the
// song at 8–9 plays sfx 13 and 14 and stops.
function source(instrument = INSTRUMENT): Uint8Array {
  return memoryOf([
    ['__sfx__', sfxRows({
      6: instrument,
      8: sfxLine('00100000', ['18050']),
      9: sfxLine('00100000', ['24e50', '27e50']),
      10: sfxLine('00100000', ['1c150']),
      11: sfxLine('00100000', ['1f250']),
      12: sfxLine('00140000', ['20350']),
      13: sfxLine('00140000', ['26050']),
      14: sfxLine('00140000', ['29050']),
    })],
    ['__music__', musicRows({ 0: '00 08090a4b', 1: '00 08090a4b', 2: '00 08090a0b', 3: '02 08090a0b', 8: '00 0d0e4344', 9: '04 0d0e4344' })],
  ]);
}

// A cart whose songs play sfx 8, for songs of other lengths and endings than the design cart's.
const songsCart = (music: Record<number, string>) =>
  memoryOf([['__sfx__', sfxRows({ 8: sfxLine('00100000', ['18050']) })], ['__music__', musicRows(music)]]);

function target(rows: { sfx?: Record<number, string>; music?: Record<number, string> } = {}): Uint8Array {
  const sections: [string, string[]][] = [];
  if (rows.sfx) sections.push(['__sfx__', sfxRows(rows.sfx)]);
  if (rows.music) sections.push(['__music__', musicRows(rows.music)]);
  return memoryOf(sections);
}

// A target with a song at pattern 50 that plays sfx 60 and stops, which a paste into the rest of the cart must leave
// playing as it did.
function guarded(rows: { sfx?: Record<number, string>; music?: Record<number, string> } = {}): Uint8Array {
  return target({ sfx: { 60: OTHER, ...rows.sfx }, music: { 50: '04 3c424344', ...rows.music } });
}

function clipOf(selection: SoundTarget, memory = source()): SoundClip {
  const clip = makeClip(SRC, 'source.p8', memory, selection);
  return clip ?? assert.fail('no clip');
}

const song0 = () => clipOf({ tab: 'music', selection: { kind: 'song', song: 0 } });
const sfxCopy = (sfx: number[]) => clipOf({ tab: 'sfx', sfx });
const into = (memory: Uint8Array, more: Partial<PasteInto> = {}): PasteInto => ({ memory, uri: DST, code: undefined, ...more });

function done(result: PasteResult): Pasted {
  if (result.kind !== 'done') assert.fail('refused: ' + JSON.stringify(result.refusal));
  return result.pasted;
}

// No song start and no music literal of the target plays differently (design 3.4); skip leaves out the entries that a
// replace overwrites.
function keepsEntries(before: Uint8Array, after: Uint8Array, code?: CartCode, skip?: (p: number) => number | undefined): void {
  assert.equal(changedEntry(before, after, entriesOf(analyzeSound(before).songs, code), skip), undefined);
}

// The placed song plays from first as the copied one plays from its first pattern.
function playsAsCopied(after: Uint8Array, first: number, copied = source(), from = 0): void {
  assert.deepEqual(playFrom(after, first), playFrom(copied, from));
}

function call(name: 'sfx' | 'music', value: number): Call {
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
  return { name, file: DST, range, certain: true, args: [{ range, value }] };
}

// The target's song at 8–12 plays sfx 9–13 and 14, which nothing else plays, and sfx 13 is empty; its song at 0 plays
// sfx 20 and stops, and sfx 8 holds notes that nothing plays.
function withSong(): Uint8Array {
  const notes = (pitch: string) => sfxLine('00090000', [pitch + '050']);
  return target({
    sfx: { 8: OTHER, 9: notes('10'), 10: notes('11'), 11: notes('12'), 12: notes('13'), 14: notes('14'), 20: OTHER },
    music: { 0: '04 14424344', 8: '01 090a0b0c', 9: '00 090a0b0c', 10: '00 0d0e4344', 11: '00 090a0b0c', 12: '02 090a0b0c' },
  });
}
const outsideOldSong = (p: number) => (p >= 8 && p <= 12 ? undefined : p);

describe('pasting and replacing sound', () => {
  it('keeps the source numbers where they are free', () => {
    const before = guarded();
    const pasted = done(paste(song0(), into(before)));
    assert.deepEqual(pasted.added, { sfx: [6, 8, 9, 10, 11], patterns: [0, 1, 2, 3] });
    assert.deepEqual(pasted.reused, { sfx: [], instruments: [] });
    assert.deepEqual(pairs(pasted.sfx), [[6, 6], [8, 8], [9, 9], [10, 10], [11, 11]]);
    assert.deepEqual(pairs(pasted.patterns), [[0, 0], [1, 1], [2, 2], [3, 3]]);
    assert.deepEqual(span(0, 3).map(p => row(pasted.memory, p)), span(0, 3).map(p => row(source(), p)));
    assert.deepEqual(pasted.select, { tab: 'music', selection: { kind: 'song', song: 0 } });
    keepsEntries(before, pasted.memory);
    playsAsCopied(pasted.memory, 0);
  });

  it('reuses an identical instrument or sfx, comparing after instrument numbers, and never an sfx in the same cart', () => {
    // The target holds sfx 6's bytes at 2, and at 30 sfx 9's notes with instrument 2 (digit a) where the source has 6.
    const before = guarded({ sfx: { 2: INSTRUMENT, 30: sfxLine('00100000', ['24a50', '27a50']) } });
    const pasted = done(paste(song0(), into(before)));
    assert.deepEqual(pasted.reused, { instruments: [2], sfx: [30] });
    assert.deepEqual(pairs(pasted.sfx), [[6, 2], [8, 8], [9, 30], [10, 10], [11, 11]]);
    assert.deepEqual(pasted.added, { sfx: [8, 10, 11], patterns: [0, 1, 2, 3] });
    keepsEntries(before, pasted.memory);
    playsAsCopied(pasted.memory, 0);

    // Without sfx 30, sfx 9 is placed new, and its notes name instrument 2, where the target already has sfx 6's bytes.
    const instrumentOnly = guarded({ sfx: { 2: INSTRUMENT } });
    const named = done(paste(song0(), into(instrumentOnly)));
    assert.deepEqual(named.reused, { instruments: [2], sfx: [] });
    assert.deepEqual(noteAt(named.memory, 9, 0), { pitch: 0x24, waveform: 2, volume: 5, effect: 0, custom: true });
    keepsEntries(instrumentOnly, named.memory);
    playsAsCopied(named.memory, 0);

    // In its own cart the song's patterns and sfx 6–14 are taken: the copy goes to patterns 4–7 with new sfx from 15 on.
    const own = source();
    const again = done(paste(song0(), { memory: own, uri: SRC, code: undefined }));
    assert.deepEqual(again.reused, { instruments: [6], sfx: [] });
    assert.deepEqual(pairs(again.sfx), [[6, 6], [8, 15], [9, 16], [10, 17], [11, 18]]);
    assert.deepEqual(again.added, { sfx: [15, 16, 17, 18], patterns: [4, 5, 6, 7] });
    assert.deepEqual(again.select, { tab: 'music', selection: { kind: 'song', song: 1 } });
    keepsEntries(own, again.memory);
    playsAsCopied(again.memory, 4);
  });

  it('falls back to the lowest free slots', () => {
    // Sfx 6 and 8–63 are taken but for 12 and 40. The target's song at 0–3 loops, and its song at pattern 4 has no flag,
    // so a copy at 5 would make it play on.
    const before = target({
      sfx: { 6: OTHER, ...rowsOf(span(8, 63).filter(s => s !== 12 && s !== 40), OTHER) },
      music: { 0: '00 08424344', 1: '00 08424344', 2: '00 08424344', 3: '02 08424344', 4: '00 09424344' },
    });
    const pasted = done(paste(song0(), into(before)));
    assert.deepEqual(pairs(pasted.sfx), [[6, 0], [8, 12], [9, 40], [10, 1], [11, 2]]);
    assert.deepEqual(pairs(pasted.patterns), [[0, 6], [1, 7], [2, 8], [3, 9]]);
    keepsEntries(before, pasted.memory);
    playsAsCopied(pasted.memory, 6);
  });

  it('gives a copied song that ends at a pattern with no channel on the stop flag where it lands before a pattern that plays', () => {
    // The copied song at 0–1 has no flag and ends because pattern 2 is off. Each free run of the target, 0–1 and 3–4,
    // ends right before a song, into which the copy would play on; the stop flag on its last pattern ends it there.
    const playsOn = songsCart({ 0: '00 08424344', 1: '00 08424344' });
    const song = clipOf({ tab: 'music', selection: { kind: 'song', song: 0 } }, playsOn);
    const runs = target({ sfx: { 20: OTHER }, music: { 2: '04 14424344', 5: '04 14424344', ...rowsOf(span(6, 63), TAKEN) } });
    const placed = done(paste(song, into(runs)));
    assert.deepEqual(pairs(placed.patterns), [[0, 0], [1, 1]]);
    assert.deepEqual([0, 1].map(p => row(placed.memory, p)), ['08424344', '0842c344']);
    keepsEntries(runs, placed.memory);
    playsAsCopied(placed.memory, 0, playsOn);

    // Before an empty pattern it ends as it did, with no flag.
    const free = done(paste(song, into(guarded())));
    assert.deepEqual([0, 1].map(p => row(free.memory, p)), ['08424344', '08424344']);

    // Two such songs pasted from a selected pattern go one right after the other, the first ending with the stop flag.
    const twoSongs = songsCart({ 0: '00 08424344', 1: '00 08424344', 4: '00 08424344' });
    const both = clipOf({ tab: 'music', selection: { kind: 'songs', songs: [0, 1] } }, twoSongs);
    const adjacent = done(paste(both, into(guarded(), { at: { tab: 'music', selection: { kind: 'pattern', pattern: 30 } } })));
    assert.deepEqual(pairs(adjacent.patterns), [[0, 30], [1, 31], [4, 32]]);
    assert.deepEqual([30, 31, 32].map(p => row(adjacent.memory, p)), ['08424344', '0842c344', '08424344']);
    keepsEntries(guarded(), adjacent.memory);
    playsAsCopied(adjacent.memory, 30, twoSongs);
    playsAsCopied(adjacent.memory, 32, twoSongs, 4);

    // A three-pattern song of this kind replaces the song at 8–9, which ends the same way, and ends right before the song
    // at 11.
    const three = songsCart({ 0: '00 08424344', 1: '00 08424344', 2: '00 08424344' });
    const close = target({ sfx: { 9: OTHER, 20: OTHER }, music: { 8: '00 09424344', 9: '00 09424344', 11: '04 14424344' } });
    const replaced = done(replace(clipOf({ tab: 'music', selection: { kind: 'song', song: 0 } }, three),
      into(close, { at: { tab: 'music', selection: { kind: 'song', song: 0 } } })));
    assert.deepEqual([8, 9, 10, 11].map(p => row(replaced.memory, p)), ['08424344', '08424344', '0842c344', '1442c344']);
    keepsEntries(close, replaced.memory, undefined, p => (p === 8 || p === 9 ? undefined : p));
    playsAsCopied(replaced.memory, 8, three);
  });

  it('starts from a selected free slot', () => {
    const empty = guarded();
    const at40 = done(paste(sfxCopy([8, 12]), into(empty, { at: { tab: 'sfx', sfx: [40] } })));
    assert.deepEqual(pairs(at40.sfx), [[8, 40], [12, 41]]);
    assert.deepEqual([40, 41].map(s => sfxKey(at40.memory, s)), [8, 12].map(s => sfxKey(source(), s)));
    assert.deepEqual(at40.select, { tab: 'sfx', sfx: [40, 41] });
    keepsEntries(empty, at40.memory);

    const at30 = done(paste(song0(), into(empty, { at: { tab: 'music', selection: { kind: 'pattern', pattern: 30 } } })));
    assert.deepEqual(at30.added.patterns, [30, 31, 32, 33]);
    keepsEntries(empty, at30.memory);
    playsAsCopied(at30.memory, 30);

    // Of several songs the first goes to the selected pattern, and each later one to the first place after the one before.
    const both = clipOf({ tab: 'music', selection: { kind: 'songs', songs: [0, 1] } });
    const two = done(paste(both, into(empty, { at: { tab: 'music', selection: { kind: 'pattern', pattern: 30 } } })));
    assert.deepEqual(pairs(two.patterns), [[0, 30], [1, 31], [2, 32], [3, 33], [8, 34], [9, 35]]);
    assert.deepEqual(two.select, { tab: 'music', selection: { kind: 'songs', songs: [0, 1] } });
    keepsEntries(empty, two.memory);
    playsAsCopied(two.memory, 30);
    playsAsCopied(two.memory, 34, source(), 8);

    assert.deepEqual(paste(song0(), into(empty, { at: { tab: 'music', selection: { kind: 'pattern', pattern: 62 } } })),
      refused({ kind: 'noPatternRoom', need: 4, from: 62 }));

    const nine = guarded({ sfx: { 9: OTHER } });
    const atTaken = done(paste(sfxCopy([8, 12]), into(nine, { at: { tab: 'sfx', sfx: [9] } })));
    assert.deepEqual(pairs(atTaken.sfx), [[8, 8], [12, 12]]);
    keepsEntries(nine, atTaken.memory);
  });

  it('adds a loop start to a song that looped back to pattern 0', () => {
    const empty = guarded();
    const pasted = done(paste(song0(), into(empty, { at: { tab: 'music', selection: { kind: 'pattern', pattern: 16 } } })));
    assert.equal(row(source(), 0), '08090a4b');
    assert.equal(row(pasted.memory, 16), '88090a4b', 'flag 01 is bit 7 of byte 0 (m3 §5)');
    keepsEntries(empty, pasted.memory);
    playsAsCopied(pasted.memory, 16);
  });

  it('places a waveform instrument that a pasted song needs in 0–7 and leaves its bytes alone', () => {
    // Byte 66 = 80 flags sfx 6, and its samples read as notes that name instrument 6 (digit e) (m3 §6.2). The target's
    // sfx 6 is taken, so the instrument goes to 0 and sfx 9's notes name 0.
    const copied = source(sfxLine('00028000', ['18e50', '20e30', '1c470']));
    const before = guarded({ sfx: { 6: OTHER } });
    const pasted = done(paste(clipOf({ tab: 'music', selection: { kind: 'song', song: 0 } }, copied), into(before)));
    assert.equal(pasted.sfx.get(6), 0);
    assert.equal(sfxBytes(pasted.memory, 0), sfxBytes(copied, 6));
    assert.deepEqual(noteAt(pasted.memory, 9, 0), { pitch: 0x24, waveform: 0, volume: 5, effect: 0, custom: true });
    keepsEntries(before, pasted.memory);
    playsAsCopied(pasted.memory, 0, copied);
  });

  it('refuses without room for an instrument, and offers the fix only when it works', () => {
    // Sfx 20 plays 0, 1, 2, 4, 6 and 7 as instruments (digits 8, 9, a, c, e, f); no note plays 3 or 5, and the song at
    // pattern 50 plays sfx 3 and stops, so the fix's move must take that song along.
    const low = sfxLine('00030000', ['0c050']);
    const user = sfxLine('00100000', ['18850', '18950', '18a50', '18c50', '18e50', '18f50']);
    const full = (free: number[]) => target({
      sfx: { ...rowsOf(span(0, 7), low), ...rowsOf(span(8, 63).filter(s => !free.includes(s)), OTHER), 20: user },
      music: { 50: '04 03424344' },
    });
    const before = full(span(40, 63));
    assert.deepEqual(paste(song0(), into(before)),
      refused({ kind: 'noInstrumentRoom', instruments: [6], notInstruments: [3, 5], fix: [[3, 40]] }));

    const fixed = done(paste(song0(), into(before, { fix: true })));
    assert.deepEqual(fixed.moved && pairs(fixed.moved.sfx), [[3, 40]]);
    assert.equal(sfxBytes(fixed.memory, 40), sfxBytes(before, 3));
    assert.equal(row(fixed.memory, 50), '2842c344', 'the song at 50 plays sfx 40 (28) and keeps its stop flag');
    assert.deepEqual(pairs(fixed.sfx), [[6, 3], [8, 41], [9, 42], [10, 43], [11, 44]]);
    keepsEntries(before, fixed.memory);
    playsAsCopied(fixed.memory, 0);

    // With no free sfx from 8 up, sfx 3 has nowhere to go; with only 40, the copied sfx find no room once 3 is there.
    for (const free of [[], [40]]) {
      assert.deepEqual(paste(song0(), into(full(free))), refused({ kind: 'noInstrumentRoom', instruments: [6], notInstruments: [3, 5] }));
    }
  });

  it('refuses without enough free sfx and names the unused ones', () => {
    // Only 50 and 51 are free. Code plays every other sfx but 40–45, which hold notes that nothing plays, and 6, which
    // nothing plays either but which the paste reuses as the copied instrument, so that clearing it would not help.
    const taken = span(0, 63).filter(s => s !== 50 && s !== 51);
    const before = target({ sfx: { ...rowsOf(taken, OTHER), 6: INSTRUMENT } });
    const code = codeOf([DST], taken.filter(s => (s < 40 || s > 45) && s !== 6).map(s => call('sfx', s)));
    assert.deepEqual(paste(song0(), into(before, { code })),
      refused({ kind: 'noSfxRoom', need: 4, free: 2, unused: [40, 41, 42, 43, 44, 45] }));
  });

  it('refuses without a run of free patterns and names the longest', () => {
    const free = [20, 21, 22, 30, 31];
    const before = target({ music: rowsOf(span(0, 63).filter(p => !free.includes(p)), TAKEN) });
    assert.deepEqual(paste(song0(), into(before)), refused({ kind: 'noPatternRoom', need: 4, longest: [20, 22] }));

    // Of two songs of six patterns, the first takes 10–15 of the only free run, 10–19, and leaves the second 16–19: the
    // refusal names the run that the second song met, and says that the song before it left it.
    const sixes = songsCart({ ...rowsOf(span(0, 4), '00 08424344'), 5: '04 08424344', ...rowsOf(span(8, 12), '00 08424344'), 13: '04 08424344' });
    const both = clipOf({ tab: 'music', selection: { kind: 'songs', songs: [0, 1] } }, sixes);
    const onlyRun = target({ music: rowsOf(span(0, 63).filter(p => p < 10 || p > 19), TAKEN) });
    assert.deepEqual(paste(both, into(onlyRun)), refused({ kind: 'noPatternRoom', need: 6, longest: [16, 19], left: true }));
  });

  it('refuses when every run of free patterns would change how another song plays', () => {
    // Pattern 0 plays sfx 0 and goes on into the next pattern with a channel on; 1–4 are the only free run.
    const before = target({ music: { 0: '00 00424344', ...rowsOf(span(5, 63), TAKEN) } });
    assert.deepEqual(paste(song0(), into(before)), refused({ kind: 'playsDifferently', action: 'paste', cause: 'entry' }));
    assert.deepEqual(paste(song0(), into(before, { at: { tab: 'music', selection: { kind: 'pattern', pattern: 1 } } })),
      refused({ kind: 'playsDifferently', action: 'paste', cause: 'entry', at: 1 }));
  });

  it('replaces sfx in order and places the instruments they need', () => {
    // The song at 0 plays sfx 30 and the song at 10 plays sfx 21, and each stops. Sfx 6 is taken, so the instrument of
    // sfx 9 goes to 0.
    const before = target({ sfx: { 6: OTHER, 21: OTHER, 30: OTHER }, music: { 0: '04 1e424344', 10: '04 15424344' } });
    const entries = entriesOf(analyzeSound(before).songs, undefined);
    const copy = sfxCopy([8, 9, 10]);
    for (const selected of [[20, 21, 22], [20]]) {
      const replaced = done(replace(copy, into(before, { at: { tab: 'sfx', sfx: selected } })));
      assert.deepEqual(pairs(replaced.sfx), [[6, 0], [8, 20], [9, 21], [10, 22]]);
      assert.deepEqual(replaced.replaced, { sfx: [20, 21, 22] });
      assert.deepEqual(replaced.added, { sfx: [0], patterns: [] });
      assert.equal(sfxBytes(replaced.memory, 0), sfxBytes(source(), 6));
      assert.equal(noteAt(replaced.memory, 21, 0).waveform, 0);
      assert.deepEqual([20, 21, 22].map(s => sfxKey(replaced.memory, s)), [8, 9, 10].map(s => sfxKey(source(), s)));
      assert.deepEqual(replaced.select, { tab: 'sfx', sfx: [20, 21, 22] });
      // The song at 10 now plays the copied sfx 9 (design 2.6), and it is the only entry that changed.
      assert.deepEqual(changedEntry(before, replaced.memory, entries), { pattern: 10, song: 10 });
      assert.deepEqual(playFrom(replaced.memory, 10), { steps: [[sfxKey(source(), 9), 'off', 'off', 'off'].join('\t')], loopTo: null });
      keepsEntries(before, replaced.memory, undefined, p => (p === 10 ? undefined : p));
    }
    assert.deepEqual(replace(copy, into(before, { at: { tab: 'sfx', sfx: [62] } })),
      refused({ kind: 'pastEnd', action: 'replace', what: 'sfx' }));

    // A copied instrument that overwrites an sfx in 0–7 stays there for the notes of the sfx that uses it, with room left
    // in 0–7 and with none.
    const pair = sfxCopy([6, 9]);
    for (const room of [before, guarded({ sfx: rowsOf(span(0, 7), OTHER) })]) {
      const inPlace = done(replace(pair, into(room, { at: { tab: 'sfx', sfx: [3, 4] } })));
      assert.deepEqual(pairs(inPlace.sfx), [[6, 3], [9, 4]]);
      assert.deepEqual(inPlace.added, { sfx: [], patterns: [] });
      assert.equal(sfxBytes(inPlace.memory, 3), sfxBytes(source(), 6));
      assert.equal(noteAt(inPlace.memory, 4, 0).waveform, 3);
      assert.deepEqual(span(0, 63).filter(s => sfxBytes(inPlace.memory, s) !== sfxBytes(room, s)), [3, 4]);
      keepsEntries(room, inPlace.memory);
    }
  });

  it('replaces a song from its first pattern, clears the sfx only it used and reuses their numbers', () => {
    // Sfx 9–11 keep their numbers, which the old song's sfx left, and sfx 8, whose number is taken, takes the lowest
    // number they left, 12. Sfx 13 is empty and so is not cleared (Call 14), and 14 is the one that no new sfx takes.
    const before = withSong(), code = codeOf([DST]);
    const replaced = done(replace(song0(), into(before, { code, at: { tab: 'music', selection: { kind: 'song', song: 1 } } })));
    assert.deepEqual(pairs(replaced.patterns), [[0, 8], [1, 9], [2, 10], [3, 11]]);
    assert.equal(row(replaced.memory, 12), '41424344');
    assert.deepEqual(replaced.cleared, [14]);
    assert.deepEqual(replaced.kept, []);
    assert.equal(sfxBytes(replaced.memory, 14), sfxBytes(target(), 14));
    assert.deepEqual(pairs(replaced.sfx), [[6, 6], [8, 12], [9, 9], [10, 10], [11, 11]]);
    assert.deepEqual(replaced.added, { sfx: [6, 9, 10, 11, 12], patterns: [] });
    assert.deepEqual(replaced.replaced, { song: 8, before: [8, 12] });
    assert.deepEqual(replaced.select, { tab: 'music', selection: { kind: 'song', song: 1 } });
    keepsEntries(before, replaced.memory, code, outsideOldSong);
    playsAsCopied(replaced.memory, 8);

    // The old song at 8–9 plays sfx 20, which plays sfx 3 as an instrument (digit b); both are freed. Of the new song's
    // sfx, 9 keeps its free number, 11 takes the freed 20 before the free 8, which 12 takes, and none takes the freed
    // 3, which 0–7 keep for instruments (design 2.4).
    const freesThree = target({
      sfx: { 3: sfxLine('00030000', ['0c050']), 6: OTHER, 11: OTHER, 12: OTHER, 20: sfxLine('00100000', ['18b50']), 40: OTHER },
      music: { 0: '04 28424344', 8: '00 14424344', 9: '04 14424344' },
    });
    const secondSong: SoundTarget = { tab: 'music', selection: { kind: 'song', song: 1 } };
    const plain = memoryOf([
      ['__sfx__', sfxRows({ 9: sfxLine('00100000', ['18050']), 11: sfxLine('00100000', ['1c050']), 12: sfxLine('00100000', ['1f050']) })],
      ['__music__', musicRows({ 0: '04 090b0c44' })],
    ]);
    const outsideEightNine = (p: number) => (p === 8 || p === 9 ? undefined : p);
    const plainDone = done(replace(clipOf({ tab: 'music', selection: { kind: 'song', song: 0 } }, plain), into(freesThree, { code, at: secondSong })));
    assert.deepEqual(pairs(plainDone.sfx), [[9, 9], [11, 20], [12, 8]]);
    assert.deepEqual(plainDone.cleared, [3]);
    keepsEntries(freesThree, plainDone.memory, code, outsideEightNine);
    playsAsCopied(plainDone.memory, 8, plain);

    // An instrument whose number is taken takes a freed slot in 0–7 before a free one: 6 goes to the freed 3, not to 0.
    const withInstrument = memoryOf([
      ['__sfx__', sfxRows({ 6: INSTRUMENT, 13: sfxLine('00100000', ['24e50']) })],
      ['__music__', musicRows({ 0: '04 0d424344' })],
    ]);
    const instrumentDone = done(replace(clipOf({ tab: 'music', selection: { kind: 'song', song: 0 } }, withInstrument),
      into(freesThree, { code, at: secondSong })));
    assert.deepEqual(pairs(instrumentDone.sfx), [[6, 3], [13, 13]]);
    assert.deepEqual(instrumentDone.cleared, [20]);
    keepsEntries(freesThree, instrumentDone.memory, code, outsideEightNine);
    playsAsCopied(instrumentDone.memory, 8, withInstrument);
  });

  it('keeps the old song\'s sfx when the code is not known', () => {
    // A selected pattern stands for its song. The new sfx take the lowest free numbers from 8 up, 13 (empty, and played
    // by nothing once the old song is gone), 15, 16 and 17.
    const before = withSong();
    const replaced = done(replace(song0(), into(before, { at: { tab: 'music', selection: { kind: 'pattern', pattern: 10 } } })));
    assert.deepEqual(replaced.cleared, []);
    assert.deepEqual(replaced.kept, [9, 10, 11, 12, 14]);
    assert.deepEqual(pairs(replaced.sfx), [[6, 6], [8, 13], [9, 15], [10, 16], [11, 17]]);
    for (const s of replaced.kept) assert.equal(sfxBytes(replaced.memory, s), sfxBytes(before, s));
    keepsEntries(before, replaced.memory, undefined, outsideOldSong);
    playsAsCopied(replaced.memory, 8);
  });

  it('refuses a replace that does not fit', () => {
    // A 6-pattern song, and a target whose song at 8–11 has pattern 12 taken after it.
    const six = songsCart({ ...rowsOf(span(0, 4), '00 08424344'), 5: '02 08424344' });
    const before = target({ sfx: { 9: OTHER }, music: { 8: '01 09424344', 9: '00 09424344', 10: '00 09424344', 11: '02 09424344', 12: TAKEN } });
    const song: SoundTarget = { tab: 'music', selection: { kind: 'song', song: 0 } };
    assert.deepEqual(replace(clipOf(song, six), into(before, { at: song })), refused({ kind: 'replaceLonger', more: 2, after: 11 }));

    // The loop end of the song at 12–13 finds no loop start and stops, as pattern 0 is off (m3 §4); a new song that loops
    // on its own loop start at 8 would take that loop end back to 8.
    const looping = songsCart({ 0: '03 08424344' });
    const stopsAtEnd = target({ sfx: { 9: OTHER, 20: OTHER }, music: { 8: '04 09424344', 12: '00 14424344', 13: '02 14424344' } });
    assert.deepEqual(replace(clipOf(song, looping), into(stopsAtEnd, { at: song })),
      refused({ kind: 'playsDifferently', action: 'replace', cause: 'entry', entry: { pattern: 12, song: 12 } }));
    assert.deepEqual(replace(song0(), into(before, { at: { tab: 'sfx', sfx: [9] } })), refused({ kind: 'replaceNeedsSong' }));
    assert.deepEqual(replace(song0(), into(before, { at: { tab: 'music', selection: { kind: 'pattern', pattern: 20 } } })),
      refused({ kind: 'replaceNeedsSong' }));
    assert.deepEqual(replace(sfxCopy([8]), into(before, { at: song })), refused({ kind: 'replaceNeedsSfx' }));
    const both = clipOf({ tab: 'music', selection: { kind: 'songs', songs: [0, 1] } });
    assert.deepEqual(replace(both, into(before, { at: song })), refused({ kind: 'replaceOneSong', songs: 2 }));
  });

  it('makes a clip from a song selection, a pattern of a song, songs, or sfx, and none from a pattern of no song', () => {
    const memory = source();
    const make = (selection: SoundTarget) => {
      const clip = makeClip(SRC, 'source.p8', memory, selection);
      return clip && { uri: clip.uri, file: clip.file, kind: clip.kind, songs: clip.songs.map(s => [s.first, s.last]), sfx: clip.sfx, contents: clip.contents };
    };
    const first = {
      uri: SRC, file: 'source.p8', kind: 'songs', songs: [[0, 3]], sfx: [],
      contents: { patterns: [0, 1, 2, 3], sfx: [8, 9, 10, 11], instruments: [6] },
    };
    assert.deepEqual(make({ tab: 'music', selection: { kind: 'song', song: 0 } }), first);
    assert.deepEqual(make({ tab: 'music', selection: { kind: 'pattern', pattern: 2 } }), first);
    assert.deepEqual(make({ tab: 'music', selection: { kind: 'songs', songs: [0, 1] } }), {
      ...first, songs: [[0, 3], [8, 9]], contents: { patterns: [0, 1, 2, 3, 8, 9], sfx: [8, 9, 10, 11, 13, 14], instruments: [6] },
    });
    assert.deepEqual(make({ tab: 'sfx', sfx: [12, 9] }), {
      ...first, kind: 'sfx', songs: [], sfx: [9, 12], contents: { patterns: [], sfx: [9, 12], instruments: [6] },
    });
    assert.equal(make({ tab: 'music', selection: { kind: 'pattern', pattern: 5 } }), undefined);

    const clip = clipOf({ tab: 'sfx', sfx: [8] }, memory);
    memory.fill(0);
    assert.equal(hex(clip.memory), hex(source()));
  });
});
