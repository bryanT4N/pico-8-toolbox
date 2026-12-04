import * as assert from 'assert';
import { blankMemory, MUSIC, SFX, SFX_SIZE } from '../src/cart/memory';
import { codeOf } from './helpers';
import { playFrom, entriesOf, changedEntry } from '../src/sound/playback';
import type { Song } from '../src/analysis/music';
import type { Call } from '../src/code/ls';

// Set a note at position n in sfx s: 16-bit little-endian.
function setNote(m: Uint8Array, s: number, n: number, value: number): void {
  const at = SFX + s * SFX_SIZE + n * 2;
  m[at] = value & 0xff; m[at + 1] = value >> 8;
}

// A note value that uses the given instrument (bit 15 set, instrument in bits 6–8).
function instNote(instrument: number): number { return 0x8000 | (instrument << 6); }

// Set the loopEnd flag on a pattern (bit 7 of byte 1 in memory).
function setLoopEnd(m: Uint8Array, pattern: number): void {
  m[MUSIC + pattern * 4 + 1] |= 0x80;
}

// Set the loopStart flag on a pattern (bit 7 of byte 0 in memory).
function setLoopStart(m: Uint8Array, pattern: number): void {
  m[MUSIC + pattern * 4] |= 0x80;
}

// Set the stop flag on a pattern (bit 7 of byte 2 in memory).
function setStop(m: Uint8Array, pattern: number): void {
  m[MUSIC + pattern * 4 + 2] |= 0x80;
}

// Turn a pattern on: channel 0 plays sfx 0, others off. blankMemory fills patterns with 0x41424344 (all off),
// so clearing byte 0 to 0x00 makes channel 0 on with sfx 0 (the brief's 'on = 00').
function turnOn(m: Uint8Array, pattern: number): void {
  m[MUSIC + pattern * 4] = 0x00;
}

function makeMusic(value: number, certain = true): Call {
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
  return { name: 'music', file: 'f', range, certain, args: [{ range, value }] };
}

describe('playback simulator', () => {
  it('plays patterns in PICO-8\'s order and keeps where a loop goes back to', () => {
    // task-5 b (m3 §4): 0 on S; 1 on X; 2 off; 3 on; 4 on E — music(3) plays 3, 4, 0, 1, stop.
    // playFrom(m, 3) has 4 steps and loopTo null.
    const mb = blankMemory();
    turnOn(mb, 0); setLoopStart(mb, 0);
    turnOn(mb, 1); setStop(mb, 1);
    // pattern 2: default (all off)
    turnOn(mb, 3);
    turnOn(mb, 4); setLoopEnd(mb, 4);
    const pt_b = playFrom(mb, 3);
    assert.strictEqual(pt_b.steps.length, 4, 'task-5 b: 4 steps');
    assert.strictEqual(pt_b.loopTo, null, 'task-5 b: loopTo null');

    // task-5 j (m3 §4): 0 on; 1 on S; 2 on; 3 on S; 4 on E — music(0) plays 0,1,2,3,4,3,4,…
    // playFrom(m, 0) has 5 steps and loopTo 3 (index of pattern 3 in the steps array).
    const mj = blankMemory();
    turnOn(mj, 0);
    turnOn(mj, 1); setLoopStart(mj, 1);
    turnOn(mj, 2);
    turnOn(mj, 3); setLoopStart(mj, 3);
    turnOn(mj, 4); setLoopEnd(mj, 4);
    const pt_j = playFrom(mj, 0);
    assert.strictEqual(pt_j.steps.length, 5, 'task-5 j: 5 steps');
    assert.strictEqual(pt_j.loopTo, 3, 'task-5 j: loopTo 3');

    // pending-loop-across (m3 §4): 0 on; 1 on S; 2 on X; 3 off; 4 on; 5 on E — music(4) plays 4,5,1,2,stop.
    // playFrom(m, 4) has 4 steps (4,5,1,2) and loopTo null.
    const ml = blankMemory();
    turnOn(ml, 0);
    turnOn(ml, 1); setLoopStart(ml, 1);
    turnOn(ml, 2); setStop(ml, 2);
    // pattern 3: default (all off)
    turnOn(ml, 4);
    turnOn(ml, 5); setLoopEnd(ml, 5);
    const pt_l = playFrom(ml, 4);
    assert.strictEqual(pt_l.steps.length, 4, 'pending-loop-across: 4 steps');
    assert.strictEqual(pt_l.loopTo, null, 'pending-loop-across: loopTo null');

    // task-5 c (m3 §4): 0 on; 1–61 off; 62, 63 on — music(62) plays 62, 63, stop.
    // playFrom(m, 62) has 2 steps.
    const mc = blankMemory();
    turnOn(mc, 0);
    turnOn(mc, 62);
    turnOn(mc, 63);
    const pt_c = playFrom(mc, 62);
    assert.strictEqual(pt_c.steps.length, 2, 'task-5 c: 2 steps');
    assert.strictEqual(pt_c.loopTo, null, 'task-5 c: loopTo null');

    // All-off starting pattern: 0 steps (nextPattern does not check the starting pattern,
    // so playFrom checks it itself and returns immediately).
    const moff = blankMemory(); // all patterns default to 0x41424344 (all off)
    const pt_off = playFrom(moff, 0);
    assert.strictEqual(pt_off.steps.length, 0, 'all-off: 0 steps');
    assert.strictEqual(pt_off.loopTo, null, 'all-off: loopTo null');
  });

  it('gives each step the content of the sfx on each channel, so that a renumbered copy plays the same', () => {
    // Before: patterns 0–1, sfx 8 and 9 (sfx 9 uses instrument 3).
    // After: patterns 20–21 (loopStart on 20), sfx 8→30, sfx 9→31 (instrument 3→5), sfx 3→5.
    // playFrom(after, 20) must deep-equal playFrom(before, 0) because sfxKey is content-based.
    const before = blankMemory();
    before[SFX + 8 * SFX_SIZE] = 0x05; before[SFX + 8 * SFX_SIZE + 1] = 0x07; before[SFX + 8 * SFX_SIZE + 65] = 16;
    setNote(before, 9, 0, instNote(3)); before[SFX + 9 * SFX_SIZE + 65] = 16;
    before[SFX + 3 * SFX_SIZE] = 0x0a; before[SFX + 3 * SFX_SIZE + 1] = 0x0b; before[SFX + 3 * SFX_SIZE + 65] = 8;
    // pattern 0: channel 0 on, sfx 8; pattern 1: channel 0 on, sfx 9; pattern 2+: default (all off)
    before[MUSIC + 0 * 4] = 0x08;
    before[MUSIC + 1 * 4] = 0x09;

    const after = before.slice();
    // Copy sfx 8 → 30, sfx 9 → 31 (then rewrite instrument 3 → 5), sfx 3 → 5.
    after.set(before.slice(SFX + 8 * SFX_SIZE, SFX + 8 * SFX_SIZE + SFX_SIZE), SFX + 30 * SFX_SIZE);
    after.set(before.slice(SFX + 9 * SFX_SIZE, SFX + 9 * SFX_SIZE + SFX_SIZE), SFX + 31 * SFX_SIZE);
    setNote(after, 31, 0, instNote(5)); // rewrite instrument 3 → 5 in sfx 31
    after.set(before.slice(SFX + 3 * SFX_SIZE, SFX + 3 * SFX_SIZE + SFX_SIZE), SFX + 5 * SFX_SIZE);
    // pattern 20: loopStart, channel 0 on, sfx 30; pattern 21: channel 0 on, sfx 31; pattern 22+: default
    after[MUSIC + 20 * 4] = 0x80 | 0x1e; // loopStart (bit 7) + sfx 30 (0x1e), channel on
    after[MUSIC + 21 * 4] = 0x1f;        // sfx 31, channel on

    assert.deepEqual(playFrom(after, 20), playFrom(before, 0));
  });

  it('takes as entries the starts of songs and the slots of music literals, certain or not', () => {
    // Songs at 0 and 8; calls: music(-2)→0, music(70)→63, uncertain music(8)→8, music(-1)→skipped.
    // Expected entry patterns: [0, 8, 0, 63, 8].
    const songs: Song[] = [
      { first: 0, last: 0, starts: [0], loopTo: null },
      { first: 8, last: 8, starts: [8], loopTo: null },
    ];
    const code = codeOf(['f'], [
      makeMusic(-2),
      makeMusic(70),
      makeMusic(8, false),
      makeMusic(-1),
    ]);
    const entries = entriesOf(new Uint8Array(0), songs, code);
    assert.deepEqual(entries.map(e => e.pattern), [0, 8, 0, 63, 8]);
    // Song entries carry song (first pattern of the song), call entries carry call.
    assert.strictEqual(entries[0].song, 0);
    assert.strictEqual(entries[0].call, undefined);
    assert.strictEqual(entries[1].song, 8);
    assert.strictEqual(entries[2].song, undefined);
    assert.ok(entries[2].call !== undefined);
    assert.strictEqual(entries[3].song, undefined);
    assert.ok(entries[3].call !== undefined);
    assert.strictEqual(entries[4].song, undefined);
    assert.ok(entries[4].call !== undefined);
  });

  it('finds the entry whose playthrough changed', () => {
    // Shared setup: before has patterns 0–1 on (sfx 8 and 9), pattern 2+ off.
    // after is a copy with patterns 20–21 added (the song moved), sfx remapped to 30–31.
    const before = blankMemory();
    before[SFX + 8 * SFX_SIZE] = 0x05; before[SFX + 8 * SFX_SIZE + 1] = 0x07; before[SFX + 8 * SFX_SIZE + 65] = 16;
    setNote(before, 9, 0, instNote(3)); before[SFX + 9 * SFX_SIZE + 65] = 16;
    before[SFX + 3 * SFX_SIZE] = 0x0a; before[SFX + 3 * SFX_SIZE + 1] = 0x0b; before[SFX + 3 * SFX_SIZE + 65] = 8;
    before[MUSIC + 0 * 4] = 0x08; before[MUSIC + 1 * 4] = 0x09;

    const after = before.slice();
    after.set(before.slice(SFX + 8 * SFX_SIZE, SFX + 8 * SFX_SIZE + SFX_SIZE), SFX + 30 * SFX_SIZE);
    after.set(before.slice(SFX + 9 * SFX_SIZE, SFX + 9 * SFX_SIZE + SFX_SIZE), SFX + 31 * SFX_SIZE);
    setNote(after, 31, 0, instNote(5));
    after.set(before.slice(SFX + 3 * SFX_SIZE, SFX + 3 * SFX_SIZE + SFX_SIZE), SFX + 5 * SFX_SIZE);
    after[MUSIC + 20 * 4] = 0x80 | 0x1e;
    after[MUSIC + 21 * 4] = 0x1f;

    const song01: Song[] = [{ first: 0, last: 1, starts: [0], loopTo: null }];
    const entries01 = entriesOf(before, song01, undefined);

    // A song that now runs into the next: patterns 0–1 on (no flags), 2 off, 3–4 on; turning on pattern 2 connects them.
    const before_a = blankMemory();
    turnOn(before_a, 0); turnOn(before_a, 1);
    turnOn(before_a, 3); turnOn(before_a, 4);
    const after_a = before_a.slice(); turnOn(after_a, 2);
    const songs_a: Song[] = [
      { first: 0, last: 1, starts: [0], loopTo: null },
      { first: 3, last: 4, starts: [3], loopTo: null },
    ];
    const entries_a = entriesOf(before_a, songs_a, undefined);
    const changed_a = changedEntry(before_a, after_a, entries_a);
    assert.strictEqual(changed_a?.pattern, 0, 'a song that now runs into the next: entry at 0');

    // Another song's loop end now finds a new loop start: song 4–6 has loopEnd (no loopStart → falls back to 0).
    // Adding loopStart on pattern 2 redirects the loop end, changing the playthrough.
    const before_b = blankMemory();
    turnOn(before_b, 0); turnOn(before_b, 2); turnOn(before_b, 3);
    turnOn(before_b, 4); turnOn(before_b, 5); turnOn(before_b, 6); setLoopEnd(before_b, 6);
    const after_b = before_b.slice(); setLoopStart(after_b, 2);
    const songs_b: Song[] = [{ first: 4, last: 6, starts: [4], loopTo: null }];
    const entries_b = entriesOf(before_b, songs_b, undefined);
    const changed_b = changedEntry(before_b, after_b, entries_b);
    assert.strictEqual(changed_b?.pattern, 4, 'loop end finds new loop start: entry at 4');

    // Nothing changed except sfx numbers: sfxKey is content-based, so steps stay equal.
    assert.strictEqual(changedEntry(before, after, entries01), undefined,
      'nothing changed except sfx numbers: undefined');

    // An entry the edit moves: to(0)=20 compares playFrom(before,0) with playFrom(after,20), which are equal.
    assert.strictEqual(changedEntry(before, after, entries01, p => p === 0 ? 20 : p), undefined,
      'entry moves: undefined');

    // An entry left out: to(0)=undefined skips the entry even when pattern 0 changed.
    const afterChanged = after.slice();
    afterChanged[SFX + 8 * SFX_SIZE] = 0x99; // change sfx 8 content so playthrough would differ
    assert.strictEqual(changedEntry(before, afterChanged, entries01, p => p === 0 ? undefined : p), undefined,
      'entry left out: undefined');
  });
});
