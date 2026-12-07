import * as assert from 'assert';
import { blankMemory, MUSIC, SFX, SFX_SIZE } from '../src/cart/memory';
import { memoryOf, musicRows, sfxLine, sfxRows } from './helpers';
import { sfxKey, hasWaveformFlag, songContents, sfxContents } from '../src/sound/content';
import { analyzeCart } from '../src/analysis/usage';
import { ALL_SPRITES } from '../src/cart/parts';

// Set a note at position n in sfx s: 16-bit little-endian, bit-15 = custom, bits 6–8 = waveform.
function setNote(m: Uint8Array, s: number, n: number, value: number): void {
  const at = SFX + s * SFX_SIZE + n * 2;
  m[at] = value & 0xff; m[at + 1] = value >> 8;
}

// A note value that uses the given instrument (custom=true, waveform=instrument, all other fields 0).
function instNote(instrument: number): number { return 0x8000 | (instrument << 6); }

describe('sfx content keys and copy contents', () => {
  it('keys an sfx by its bytes with each instrument number replaced by the key of the instrument', () => {
    const m = blankMemory();
    // sfx 3: has two non-zero note bytes so it carries a distinct key
    m[SFX + 3 * SFX_SIZE] = 0x05; m[SFX + 3 * SFX_SIZE + 1] = 0x07;
    m[SFX + 3 * SFX_SIZE + 65] = 16;
    // sfx 5: different content from sfx 3
    m[SFX + 5 * SFX_SIZE] = 0x0a; m[SFX + 5 * SFX_SIZE + 1] = 0x09;
    m[SFX + 5 * SFX_SIZE + 65] = 16;
    // sfx 9: note 0 uses instrument 3
    setNote(m, 9, 0, instNote(3));
    m[SFX + 9 * SFX_SIZE + 65] = 16;

    const key1 = sfxKey(m, 9);

    // m2: swap sfx 3 and sfx 5, rewrite sfx 9's instrument from 3 to 5
    const m2 = m.slice();
    const sfx3 = m.slice(SFX + 3 * SFX_SIZE, SFX + 3 * SFX_SIZE + SFX_SIZE);
    const sfx5 = m.slice(SFX + 5 * SFX_SIZE, SFX + 5 * SFX_SIZE + SFX_SIZE);
    m2.set(sfx5, SFX + 3 * SFX_SIZE);
    m2.set(sfx3, SFX + 5 * SFX_SIZE);
    setNote(m2, 9, 0, instNote(5)); // rewrite sfx 9's instrument from 3 to 5
    assert.strictEqual(sfxKey(m2, 9), key1);

    // m3: change one note byte of sfx 3 (original) → sfx 9 uses instrument 3, its key changes
    const m3 = m.slice();
    m3[SFX + 3 * SFX_SIZE] = 0x06; // was 0x05
    assert.notStrictEqual(sfxKey(m3, 9), key1);
  });

  it('keys a waveform instrument by its raw bytes, and stops at a cycle', () => {
    const m = blankMemory();
    // sfx 2: waveform flag (byte 66 = 0x80) and a bit-15 note as sample data
    m[SFX + 2 * SFX_SIZE + 66] = 0x80;
    m[SFX + 2 * SFX_SIZE] = 0x00; m[SFX + 2 * SFX_SIZE + 1] = 0x80; // bit-15 note in sfx 2
    m[SFX + 2 * SFX_SIZE + 65] = 16;
    assert.ok(hasWaveformFlag(m, 2));
    // sfx 8 uses instrument 2
    setNote(m, 8, 0, instNote(2));
    m[SFX + 8 * SFX_SIZE + 65] = 16;

    const k1 = sfxKey(m, 8);
    // change a note byte of sfx 2 → key of sfx 8 changes
    const m2 = m.slice();
    m2[SFX + 2 * SFX_SIZE] = 0x01; // was 0x00
    assert.notStrictEqual(sfxKey(m2, 8), k1);

    // sfx 4 uses instrument 4 (itself) → cycle, must not overflow
    const m3 = blankMemory();
    setNote(m3, 4, 0, instNote(4));
    m3[SFX + 4 * SFX_SIZE + 65] = 16;
    assert.doesNotThrow(() => sfxKey(m3, 4));
  });

  it('carries a song\'s patterns, the sfx its channels refer to without placeholders, and their instrument closure', () => {
    // patterns 0 and 1: ch0=5 on, ch1=9 on; pattern 1 ch2 is muted ref to 12, ch3 is placeholder
    const m = memoryOf([['__music__', musicRows({ 0: '00 05094344', 1: '00 05094c44' })]]);
    // sfx 9 uses instrument 6
    setNote(m, 9, 0, instNote(6));
    m[SFX + 9 * SFX_SIZE + 65] = 16;
    // sfx 6 uses instruments 5 and 7
    setNote(m, 6, 0, instNote(5));
    setNote(m, 6, 1, instNote(7));
    m[SFX + 6 * SFX_SIZE + 65] = 16;
    // sfx 5: some non-empty content, no custom notes
    m[SFX + 5 * SFX_SIZE] = 0x05;
    m[SFX + 5 * SFX_SIZE + 65] = 16;
    const sound = analyzeCart({ format: 'p8', memory: m, label: undefined, hasLabel: false, unreadable: [], layout: undefined }, ALL_SPRITES).sound!;
    const result = songContents(m, sound, [0]);
    assert.deepEqual(result.patterns, [0, 1]);
    assert.deepEqual(result.sfx, [9, 12]);           // sfx 5 moves to instruments because sfx 6 uses it
    assert.deepEqual(result.instruments, [5, 6, 7]);
  });

  it('carries no instruments from the bytes of an sfx with the waveform flag that a song plays', () => {
    // Pattern 0 plays sfx 20, whose waveform flag makes its bit-15 bytes samples, not notes of instrument 3 (m3 §6.1).
    const m = memoryOf([
      ['__sfx__', sfxRows({ 3: sfxLine('00100000', ['18350']), 20: sfxLine('00108000', ['18b50']) })],
      ['__music__', musicRows({ 0: '00 14424344' })],
    ]);
    const sound = analyzeCart({ format: 'p8', memory: m, label: undefined, hasLabel: false, unreadable: [], layout: undefined }, ALL_SPRITES).sound!;
    assert.deepEqual(songContents(m, sound, [0]), { patterns: [0], sfx: [20], instruments: [] });
  });

  it('carries the selected sfx and the instruments they need, an instrument among them counted once as an instrument', () => {
    const m = blankMemory();
    // sfx 20 uses instrument 3
    setNote(m, 20, 0, instNote(3));
    m[SFX + 20 * SFX_SIZE + 65] = 16;
    // sfx 3 uses instrument 1
    setNote(m, 3, 0, instNote(1));
    m[SFX + 3 * SFX_SIZE + 65] = 16;
    // sfx 1: some content, no instruments
    m[SFX + 1 * SFX_SIZE] = 0x05;
    m[SFX + 1 * SFX_SIZE + 65] = 16;
    const result = sfxContents(m, [3, 20]);
    assert.deepEqual(result.patterns, []);
    assert.deepEqual(result.sfx, [20]);      // sfx 3 is an instrument (sfx 20 uses it)
    assert.deepEqual(result.instruments, [1, 3]);
  });
});
