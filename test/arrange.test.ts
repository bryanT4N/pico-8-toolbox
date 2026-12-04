import * as assert from 'assert';
import { MUSIC, SFX, SFX_SIZE } from '../src/cart/memory';
import { noteAt } from '../src/analysis/sfx';
import { codeOf, hex, memoryOf, musicRows, sfxLine, sfxRows } from './helpers';
import { detectSongs } from '../src/analysis/music';
import { analyzeSound } from '../src/analysis/usage';
import { clearSfx, deleteSong, moveSfx, moveSong, orphans, placeSong, remap, swapSongs } from '../src/sound/arrange';
import type { ArrangeResult, Arranged } from '../src/sound/arrange';
import { codeSlots } from '../src/sound/slots';
import type { Call } from '../src/code/ls';

const row = (m: Uint8Array, p: number) => hex(m.subarray(MUSIC + p * 4, MUSIC + p * 4 + 4));
const sfxBytes = (m: Uint8Array, s: number) => hex(m.subarray(SFX + s * SFX_SIZE, SFX + (s + 1) * SFX_SIZE));
const pairs = (map: Map<number, number>) => [...map].sort((a, b) => a[0] - b[0]);

function done(result: ArrangeResult): Arranged {
  if (result.kind !== 'done') assert.fail('refused: ' + JSON.stringify(result.refusal));
  return result.arranged;
}

function makeCall(name: 'sfx' | 'music', value: number): Call {
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
  return { name, file: 'f', range, certain: true, args: [{ range, value }] };
}

describe('moving, clearing and deleting inside a cart', () => {
  it('moves sfx and rewrites the patterns that play them, on or muted, and the instrument numbers of notes', () => {
    // Waveform digit b is instrument 3 (bit 15 with bits 6–8 = 3). Pattern 1 holds the placeholder 42 on channel 1
    // and a muted reference to sfx 2 on channel 2, under the stop flag.
    const m = memoryOf([
      ['__sfx__', sfxRows({
        3: sfxLine('00100000', ['18350']),
        4: sfxLine('00100000', ['20450']),
        5: sfxLine('00100000', ['24550']),
        9: sfxLine('00100000', ['18b50', '1c050']),
        10: sfxLine('00100000', ['18050']),
      })],
      ['__music__', musicRows({ 0: '00 0942434c', 1: '04 0a424244' })],
    ]);

    const swapped = done(moveSfx(m, [9], 4, undefined));
    assert.deepEqual(pairs(swapped.sfx), [[4, 9], [9, 4]]);
    assert.equal(swapped.patterns.size, 0);
    assert.equal(row(swapped.memory, 0), '0442434c');
    assert.equal(sfxBytes(swapped.memory, 4), sfxBytes(m, 9));
    assert.equal(sfxBytes(swapped.memory, 9), sfxBytes(m, 4));

    const moved = done(moveSfx(m, [2], 30, undefined)).memory;
    assert.equal(row(moved, 1), '0a42de44', 'the placeholder stays 42, the muted reference keeps its off and flag bits');

    const instruments = done(moveSfx(m, [3], 5, undefined));
    assert.deepEqual(pairs(instruments.sfx), [[3, 5], [5, 3]]);
    assert.deepEqual(noteAt(instruments.memory, 9, 0), { pitch: 0x18, waveform: 5, volume: 5, effect: 0, custom: true });
    assert.deepEqual(noteAt(instruments.memory, 9, 1), noteAt(m, 9, 1));
    assert.equal(sfxBytes(instruments.memory, 5), sfxBytes(m, 3));

    // A moved pattern takes its source's bytes and then follows the sfx that moved, as every other pattern does; the
    // default row that 0 lands on goes back to 0.
    const both = remap(m, new Map([[9, 4], [4, 9]]), new Map([[0, 7]]));
    assert.deepEqual([0, 7].map(p => row(both, p)), ['41424344', '0442434c']);
  });

  it('completes a map to the slots that it vacates, and throws on two slots moved to one', () => {
    // Pattern 0 plays sfx 3 on channel 0 and sfx 40 on channel 1.
    const m = memoryOf([
      ['__sfx__', sfxRows({ 3: sfxLine('00100000', ['18350']), 40: sfxLine('00100000', ['20050']) })],
      ['__music__', musicRows({ 0: '00 03284344' })],
    ]);
    // 40 is not a source, so it goes to 3, the source that nothing lands on, and the pattern follows both.
    const moved = remap(m, new Map([[3, 40]]), new Map());
    assert.deepEqual([sfxBytes(moved, 40), sfxBytes(moved, 3)], [sfxBytes(m, 3), sfxBytes(m, 40)]);
    assert.equal(row(moved, 0), '28034344');
    assert.throws(() => remap(m, new Map([[3, 5], [4, 5]]), new Map()), RangeError);
    assert.throws(() => remap(m, new Map(), new Map([[0, 9], [1, 9]])), RangeError);
    assert.throws(() => remap(m, new Map([[3, 64]]), new Map()), RangeError);
  });

  it('leaves the bytes of sfx with the waveform flag alone when instruments move', () => {
    // Sfx 1 is a waveform instrument (byte 66 = 0x80) whose samples read as notes of instruments 3 and 5 (m3 §6.2).
    const m = memoryOf([['__sfx__', sfxRows({
      1: sfxLine('00108000', ['18b50', '20d30']),
      3: sfxLine('00100000', ['18350']),
      5: sfxLine('00100000', ['24550']),
      9: sfxLine('00100000', ['18b50']),
    })]]);
    const after = done(moveSfx(m, [3], 5, undefined)).memory;
    assert.equal(sfxBytes(after, 1), sfxBytes(m, 1));
    assert.equal(noteAt(after, 9, 0).waveform, 5);
  });

  it('moves an sfx out of 0–7 when only the samples of an sfx with the waveform flag name it', () => {
    // Sfx 20 has the waveform flag, and its bytes read as a note of instrument 3; nothing plays sfx 3 as an instrument.
    const m = memoryOf([['__sfx__', sfxRows({
      3: sfxLine('00100000', ['18350']),
      20: sfxLine('00108000', ['18b50']),
    })]]);
    const moved = done(moveSfx(m, [3], 30, undefined));
    assert.deepEqual(pairs(moved.sfx), [[3, 30], [30, 3]]);
    assert.equal(sfxBytes(moved.memory, 20), sfxBytes(m, 20));
  });

  it('writes an empty sfx that nothing plays in the empty form of the slot it moves to', () => {
    // A blank sfx 0 reads at speed 1 (m3 §7), which no other slot reads as empty. Moved onto 0, sfx 5 pushes it to 5,
    // where it is empty again.
    const m = memoryOf([['__sfx__', sfxRows({ 5: sfxLine('00100000', ['18050']) })]]);
    m[SFX + 65] = 1;
    const moved = done(moveSfx(m, [5], 0, undefined));
    assert.deepEqual([sfxBytes(moved.memory, 0), sfxBytes(moved.memory, 5)], [sfxBytes(m, 5), '00'.repeat(64) + '00100000']);
    assert.equal(analyzeSound(moved.memory).sfx[5].state, 'empty');

    // A pattern that plays the blank sfx 0 would play it at another speed, so it keeps its bytes, and so does one that
    // a literal reaches.
    const played = memoryOf([['__sfx__', sfxRows({ 5: sfxLine('00100000', ['18050']) })], ['__music__', musicRows({ 0: '04 00424344' })]]);
    played[SFX + 65] = 1;
    assert.equal(sfxBytes(done(moveSfx(played, [5], 0, undefined)).memory, 5), sfxBytes(played, 0));
    assert.equal(sfxBytes(done(moveSfx(m, [5], 0, codeOf(['f'], [makeCall('sfx', 0)]))).memory, 5), sfxBytes(m, 0));
  });

  it('refuses to move an instrument out of 0–7, dragged or pushed aside, and past 63', () => {
    const m = memoryOf([['__sfx__', sfxRows({
      3: sfxLine('00100000', ['18350']),
      9: sfxLine('00100000', ['18b50']),
      12: sfxLine('00100000', ['20b50']),
      20: sfxLine('00100000', ['18050']),
    })]]);
    const leaves = { kind: 'refused', refusal: { kind: 'instrumentLeaves', sfx: 3, usedBy: [9, 12] } };
    assert.deepEqual(moveSfx(m, [3], 20, undefined), leaves, 'dragged');
    assert.deepEqual(moveSfx(m, [20], 3, undefined), leaves, 'pushed aside');
    assert.deepEqual(moveSfx(m, [62, 63], 63, undefined),
      { kind: 'refused', refusal: { kind: 'pastEnd', action: 'move', what: 'sfx' } });
  });

  it('moves a song to free patterns, writes its old patterns back to the default row, and adds a loop start when it looped back to pattern 0', () => {
    // The loop end on 2 finds no loop start, so the song goes back to pattern 0 (m3 §4).
    const m = memoryOf([['__music__', musicRows({ 0: '00 08424344', 1: '00 09424344', 2: '02 08424344' })]]);
    const moved = done(moveSong(m, 0, 10, undefined));
    assert.deepEqual([10, 11, 12].map(p => row(moved.memory, p)), ['88424344', '09424344', '08c24344']);
    assert.deepEqual([0, 1, 2].map(p => row(moved.memory, p)), ['41424344', '41424344', '41424344']);
    assert.deepEqual(pairs(moved.patterns), [[0, 10], [1, 11], [2, 12]]);
    assert.equal(moved.sfx.size, 0);
    assert.deepEqual(done(moveSong(m, 0, 0, undefined)), { memory: m, sfx: new Map(), patterns: new Map() });

    // With pattern 0 off, the loop end on 6 stops the music; the stop flag keeps it stopping at the new place.
    const stops = memoryOf([['__music__', musicRows({ 5: '00 08424344', 6: '02 09424344' })]]);
    const placed = done(moveSong(stops, 0, 20, undefined)).memory;
    assert.deepEqual([20, 21].map(p => row(placed, p)), ['08424344', '09c2c344']);
  });

  it('swaps a song with the next in the order later, middle, earlier', () => {
    // Song 0–1 loops back to pattern 0; song 4–6 loops back to its loop start on 4.
    const m = memoryOf([['__music__', musicRows({
      0: '00 08424344', 1: '02 09424344', 4: '01 0a424344', 5: '00 0b424344', 6: '02 0c424344',
    })]]);
    const swapped = done(swapSongs(m, 0, 1, undefined));
    assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(p => row(swapped.memory, p)),
      ['8a424344', '0b424344', '0cc24344', '41424344', '41424344', '88424344', '09c24344']);
    assert.deepEqual(pairs(swapped.patterns), [[0, 5], [1, 6], [2, 3], [3, 4], [4, 0], [5, 1], [6, 2]]);
    assert.deepEqual(done(swapSongs(m, 1, 0, undefined)), swapped);
  });

  it('places a song with its sfx numbers moved, keeping the off and flag bits and the placeholders, inside patterns 0–63', () => {
    // Pattern 0 (loop start): sfx 8 on, the placeholder 42, a muted reference to 8. Pattern 1 (stop): a muted reference
    // to 2 on channel 0, sfx 8 on, the placeholder 43 under the stop flag.
    const m = memoryOf([['__music__', musicRows({ 0: '01 08424844', 1: '04 42084344' })]]);
    const [song] = detectSongs(m);
    const placed = placeSong(m, m, song, 20, new Map([[8, 30], [2, 31]]));
    assert.deepEqual([20, 21].map(p => row(placed, p)), ['9e425e44', '5f1ec344']);
    assert.deepEqual([0, 1].map(p => row(placed, p)), [row(m, 0), row(m, 1)]);
    assert.throws(() => placeSong(m, m, song, 63, new Map()), RangeError);
  });

  it('gives a moved song that ends at a pattern with no channel on the stop flag only where it lands before a pattern that plays', () => {
    // Song 0–1 stops only because pattern 2 is off; song 20–22 ends with the stop flag.
    const m = memoryOf([['__music__', musicRows({
      0: '00 08424344', 1: '00 09424344', 20: '00 0a424344', 21: '00 0b424344', 22: '04 0c424344',
    })]]);
    // Right before the song at 20 it would run on into it; the stop flag on 19 ends it there, as pattern 2 did.
    const before20 = done(moveSong(m, 0, 18, undefined));
    assert.deepEqual([18, 19, 20].map(p => row(before20.memory, p)), ['08424344', '0942c344', '0a424344']);
    // Before an empty pattern it ends as it did, and takes no flag.
    const free = done(moveSong(m, 0, 10, undefined));
    assert.deepEqual([10, 11].map(p => row(free.memory, p)), ['08424344', '09424344']);
  });

  it('swaps songs whose later one ends at a pattern with no channel on, giving it the stop flag only where the earlier one follows it', () => {
    // The song at 0 stops; the song at 1–2 stops only because pattern 3 is off. Once swapped, 1–2 comes first, right
    // before the song at 0, and the stop flag on its last pattern ends it there.
    const touching = memoryOf([['__music__', musicRows({ 0: '04 08424344', 1: '00 09424344', 2: '00 0a424344' })]]);
    const swapped = done(swapSongs(touching, 0, 1, undefined));
    assert.deepEqual([0, 1, 2].map(p => row(swapped.memory, p)), ['09424344', '0a42c344', '0842c344']);
    // With an empty pattern between them, the song that comes first ends at it as before, and takes no flag.
    const apart = memoryOf([['__music__', musicRows({ 0: '04 08424344', 2: '00 09424344', 3: '00 0a424344' })]]);
    const kept = done(swapSongs(apart, 0, 1, undefined));
    assert.deepEqual([0, 1, 2, 3].map(p => row(kept.memory, p)), ['09424344', '0a424344', '41424344', '0842c344']);
  });

  it('refuses a song move that the song before would run into or that a music literal would hear differently', () => {
    // Song 0–1 stops only because pattern 2 is off; song 20–22 ends with the stop flag.
    const m = memoryOf([['__music__', musicRows({
      0: '00 08424344', 1: '00 09424344', 20: '00 0a424344', 21: '00 0b424344', 22: '04 0c424344',
    })]]);
    assert.deepEqual(moveSong(m, 1, 2, undefined),
      { kind: 'refused', refusal: { kind: 'playsDifferently', action: 'move', cause: 'entry', entry: { pattern: 0, song: 0 } } });

    // music(11) plays nothing now, and pattern 11 would hold the song's second pattern.
    const call = makeCall('music', 11);
    assert.deepEqual(moveSong(m, 0, 10, codeOf(['f'], [call])),
      { kind: 'refused', refusal: { kind: 'playsDifferently', action: 'move', cause: 'entry', entry: { pattern: 11, call } } });
    assert.equal(moveSong(m, 0, 10, undefined).kind, 'done');

    assert.deepEqual(moveSong(m, 0, 21, undefined), { kind: 'refused', refusal: { kind: 'patternsTaken', patterns: [21, 22] } });
    // Patterns 30 and 32 hold muted references and 31 is free: the refusal names the run of taken patterns at 30 only.
    const gaps = memoryOf([['__music__', musicRows({
      0: '00 08424344', 1: '00 09424344', 2: '04 0a424344', 30: '00 4b424344', 32: '00 4c424344',
    })]]);
    assert.deepEqual(moveSong(gaps, 0, 30, undefined), { kind: 'refused', refusal: { kind: 'patternsTaken', patterns: [30, 30] } });
    assert.deepEqual(moveSong(m, 0, 63, undefined),
      { kind: 'refused', refusal: { kind: 'pastEnd', action: 'move', what: 'pattern' } });
  });

  it('clears sfx to 00 10 00 00 with zero notes, and deletes a song by writing default rows', () => {
    const m = memoryOf([
      ['__sfx__', sfxRows({ 8: sfxLine('01200310', ['18350', '20450']) })],
      ['__music__', musicRows({ 0: '00 08424344', 1: '00 08424344', 2: '04 08424344', 5: '04 08424344' })],
    ]);
    // A blank sfx 0 reads at speed 1 (m3 §7); it is empty already, so clearing it leaves its speed.
    m[SFX + 65] = 1;
    const cleared = clearSfx(m, [0, 8]);
    assert.equal(sfxBytes(cleared, 8), '00'.repeat(64) + '00100000');
    assert.equal(sfxBytes(cleared, 0), '00'.repeat(64) + '00010000');

    const deleted = deleteSong(m, 0);
    assert.deepEqual([0, 1, 2].map(p => row(deleted, p)), ['41424344', '41424344', '41424344']);
    assert.equal(row(deleted, 5), row(m, 5));
  });

  it('lists the sfx that nothing uses once a song is gone', () => {
    // The song plays sfx 8 and 9; 9 uses instruments 3 and 4, 4 uses instrument 5, and sfx 20, which nothing
    // plays, also uses 3.
    const m = memoryOf([
      ['__sfx__', sfxRows({
        3: sfxLine('00100000', ['18350']),
        4: sfxLine('00100000', ['18d50']),
        5: sfxLine('00100000', ['24550']),
        8: sfxLine('00100000', ['18050']),
        9: sfxLine('00100000', ['18b50', '18c50']),
        20: sfxLine('00100000', ['18b50']),
      })],
      ['__music__', musicRows({ 0: '00 08424344', 1: '04 09424344' })],
    ]);
    const after = deleteSong(m, 0);
    assert.deepEqual(orphans(after, [3, 8, 9], codeSlots(codeOf(['f'], [makeCall('sfx', 8)]))), [9]);
    assert.deepEqual(orphans(after, [3, 8, 9], codeSlots(undefined)), [8, 9]);
    // 4 is used only by 9 and 5 only by 4, both listed, so they are listed too; 3 is still kept by sfx 20.
    assert.deepEqual(orphans(after, [3, 4, 5, 8, 9], codeSlots(undefined)), [4, 5, 8, 9]);

    // A muted reference outside any song keeps 9, so its instrument 4 stays, and then 4's instrument 5; sfx 10 is
    // empty.
    const kept = after.slice();
    kept[MUSIC + 40 * 4] = 0x49;
    assert.deepEqual(orphans(kept, [10, 9, 8, 5, 4, 3], codeSlots(undefined)), [8]);
  });
});
