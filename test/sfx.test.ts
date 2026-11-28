import * as assert from 'assert';
import { blankMemory } from '../src/cart/memory';
import { noteAt, sfxHeader, sfxLoop, isEmptySfx, instrumentsOf, instrumentClosure } from '../src/analysis/sfx';
import { memoryOf, sfxRows, sfxLine } from './helpers';

describe('sfx', () => {
  it('decodes a note', () => {
    const m = memoryOf([['__sfx__', sfxRows({ 1: sfxLine('00100000', ['00000', '00000', '18b53']) })]]);
    assert.deepEqual(noteAt(m, 1, 2), { pitch: 0x18, waveform: 3, volume: 5, effect: 3, custom: true });
  });
  it('reads the waveform flag only for sfx 0 to 7', () => {
    const m = memoryOf([['__sfx__', sfxRows({ 3: sfxLine('00108800', []), 9: sfxLine('00108800', []) })]]);
    assert.deepEqual(sfxHeader(m, 3), { editor: 0, speed: 16, loopStart: 8, loopEnd: 0, waveform: true });
    assert.deepEqual(sfxHeader(m, 9), { editor: 0, speed: 16, loopStart: 0x88, loopEnd: 0, waveform: false });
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
  it('follows instruments that use instruments, through cycles', () => {
    const m = memoryOf([['__sfx__', sfxRows({ 1: sfxLine('00100000', ['18a50']), 2: sfxLine('00100000', ['18950']),
      8: sfxLine('00100000', ['18970']) })]]);
    assert.deepEqual(instrumentClosure(m, [8]), [1, 2]);
  });
});
