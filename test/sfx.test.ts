import * as assert from 'assert';
import { blankMemory } from '../src/cart/memory';
import {
  noteAt, sfxHeader, sfxLoop, isEmptySfx, instrumentsOf, instrumentClosure, pitchColour, SFX_GRAPH_COLOURS, sfxGraphMarks,
} from '../src/analysis/sfx';
import { memoryOf, sfxRows, sfxLine } from './helpers';

describe('sfx', () => {
  it('decodes a note', () => {
    const m = memoryOf([['__sfx__', sfxRows({ 1: sfxLine('00100000', ['00000', '00000', '18b53']) })]]);
    assert.deepEqual(noteAt(m, 1, 2), { pitch: 0x18, waveform: 3, volume: 5, effect: 3, custom: true });
  });
  it('colours a pitch by its waveform, 8 to 15, or white for a custom instrument, and the volume grey on black', () => {
    const notes = ['0c050', '0c150', '0c250', '0c350', '0c450', '0c550', '0c650', '0c750', '0c850', '0cf50'];
    const m = memoryOf([['__sfx__', sfxRows({ 1: sfxLine('00100000', notes) })]]);
    assert.deepEqual(notes.map((_, n) => pitchColour(noteAt(m, 1, n))), [8, 9, 10, 11, 12, 13, 14, 15, 7, 7]);
    assert.deepEqual(SFX_GRAPH_COLOURS, { background: 0, volume: 6 });
  });
  it('lays an sfx out as milestone 1 did at 64 × 40, and at any size at least 32 px across keeps a pixel of every note in its column', () => {
    // Note n plays pitch 2n + (n & 1), from 0 to 63, on waveform n & 7 at volume n % 7 + 1; note 5 is silent.
    const hex = (value: number) => value.toString(16).padStart(2, '0');
    const notes = Array.from({ length: 32 }, (_, n) => `${hex(2 * n + (n & 1))}${n & 7}${n === 5 ? 0 : n % 7 + 1}0`);
    const m = memoryOf([['__sfx__', sfxRows({ 1: sfxLine('00100000', notes) })]]);
    const audible = Array.from({ length: 32 }, (_, n) => n).filter(n => n !== 5);
    assert.deepEqual(sfxGraphMarks(m, 1, 64, 40), audible.flatMap(n => {
      const note = noteAt(m, 1, n);
      return [
        { x: 2 * n, y: 31 - (note.pitch >> 1), width: 2, height: 1, colour: pitchColour(note) },
        { x: 2 * n, y: 40 - note.volume, width: 1, height: note.volume, colour: SFX_GRAPH_COLOURS.volume },
      ];
    }));
    for (const width of [32, 33, 43, 58, 64, 77, 138, 207]) {
      for (const height of [16, 20, 26, 32, 40, 51, 76]) {
        const marks = sfxGraphMarks(m, 1, width, height);
        assert.equal(marks.length, 2 * audible.length);
        audible.forEach((n, i) => {
          const pitch = marks[2 * i], volume = marks[2 * i + 1], where = `note ${n} at ${width} × ${height}`;
          const left = Math.floor(n * width / 32), right = Math.floor((n + 1) * width / 32);
          assert.ok(pitch.width >= 1 && pitch.height >= 1, `${where}: no pixel of pitch`);
          assert.ok(pitch.x >= left && pitch.x + pitch.width <= right, `${where}: pitch outside its column`);
          assert.ok(pitch.y >= 0 && pitch.y + pitch.height <= height * 32 / 40, `${where}: pitch outside the top 32/40`);
          assert.ok(volume.width >= 1 && volume.height >= 1, `${where}: no pixel of volume`);
          assert.ok(volume.x >= left && volume.x + volume.width <= left + Math.ceil((right - left) / 2), `${where}: volume outside the left half of its column`);
          assert.ok(volume.y >= height * 33 / 40 && volume.y + volume.height === height, `${where}: volume outside the bottom 7/40`);
          // A higher pitch is never lower down, and a louder note never has a shorter bar.
          if (i > 0) assert.ok(pitch.y <= marks[2 * i - 2].y, `${where}: higher than note ${audible[i - 1]} but drawn lower`);
          audible.forEach((other, j) => {
            if (noteAt(m, 1, other).volume < noteAt(m, 1, n).volume) assert.ok(marks[2 * j + 1].height <= volume.height, `${where}: bar shorter than note ${other}'s`);
          });
        });
      }
    }
  });
  it('reads the waveform flag from bit 7 of byte 66 and the loop start from its other bits, in every slot', () => {
    const m = memoryOf([['__sfx__', sfxRows({ 3: sfxLine('00108800', []), 20: sfxLine('00108500', []) })]]);
    assert.deepEqual(sfxHeader(m, 3), { editor: 0, speed: 16, loopStart: 8, loopEnd: 0, waveform: true });
    assert.deepEqual(sfxHeader(m, 20), { editor: 0, speed: 16, loopStart: 5, loopEnd: 0, waveform: true });
  });
  it('tells a loop from a length', () => {
    const h = (loopStart: number, loopEnd: number) => ({ editor: 0, speed: 16, loopStart, loopEnd, waveform: false });
    assert.deepEqual(sfxLoop(h(0, 8)), { kind: 'loop', start: 0, end: 8 });
    assert.deepEqual(sfxLoop(h(8, 0)), { kind: 'length', notes: 8 });
    assert.deepEqual(sfxLoop(h(8, 8)), { kind: 'none' });
    assert.deepEqual(sfxLoop(h(0, 0)), { kind: 'none' });
  });
  it('counts as empty only an sfx with no notes and a default header', () => {
    const m = memoryOf([['__sfx__', sfxRows({ 1: sfxLine('00000000', []), 2: sfxLine('00200000', []),
      3: sfxLine('01100000', []), 4: sfxLine('00100001', []), 5: sfxLine('00100000', ['0c000']) })]]);
    assert.deepEqual([0, 1, 2, 3, 4, 5].map(s => isEmptySfx(m, s)), [true, true, false, false, false, false]);
  });
  it('counts every sfx of a cart without sfx as empty, speed 1 as default only in sfx 0, and a loop start as data', () => {
    const blank = blankMemory();
    assert.deepEqual(Array.from({ length: 64 }, (_, s) => isEmptySfx(blank, s)), Array(64).fill(true));
    const m = memoryOf([['__sfx__', sfxRows({ 0: sfxLine('00010000', []), 1: sfxLine('00010000', []),
      2: sfxLine('00100100', []) })]]);
    assert.deepEqual([0, 1, 2].map(s => isEmptySfx(m, s)), [true, false, false]);
  });
  it('finds instruments by bit 15 whatever the volume, and none in a waveform instrument', () => {
    const m = memoryOf([['__sfx__', sfxRows({ 0: sfxLine('00018000', Array(32).fill('00c07')),
      8: sfxLine('00100000', ['18900', '18970', '18a70']) })]]);
    assert.deepEqual(instrumentsOf(m, 8), [1, 2]);
    assert.deepEqual(instrumentsOf(m, 0), []);
  });
  it('finds no instruments in the bytes of an sfx with the waveform flag outside 0–7', () => {
    // Digit b is instrument 3 with bit 15; byte 66 = 0x80 makes the bytes samples (m3 §6.1).
    const m = memoryOf([['__sfx__', sfxRows({ 20: sfxLine('00108000', ['18b50', '20d30']) })]]);
    assert.deepEqual(instrumentsOf(m, 20), []);
  });
  it('follows instruments that use instruments, through cycles', () => {
    const m = memoryOf([['__sfx__', sfxRows({ 1: sfxLine('00100000', ['18a50']), 2: sfxLine('00100000', ['18950']),
      8: sfxLine('00100000', ['18970']) })]]);
    assert.deepEqual(instrumentClosure(m, [8]), [1, 2]);
  });
});
