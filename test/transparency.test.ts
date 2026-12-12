import * as assert from 'assert';
import type { Call, CartCode, Incomplete } from '../src/code/ls';
import { readPalette } from '../src/code/palette';
import type { PalettePlace } from '../src/code/palette';
import {
  DEFAULT_TRANSPARENT, decideTransparency, firstSettingCall, givenTransparency, paltCall, readTransparency, transparentValue,
} from '../src/code/transparency';
import type { CodeTransparency, TransparencyPlace } from '../src/code/transparency';
import { codeOf, range, span } from './helpers';
import { A, atRangeOf, codeWith, inFile, lit, pal, palt, unsure } from './paletteHelpers';

const NONE: CodeTransparency = { kind: 'none' };
const UNREADABLE: CodeTransparency = { kind: 'unreadable' };

const read = (...calls: Call[]) => readTransparency(codeWith(...calls));

// Sixteen colours, these transparent and the others opaque.
const clear = (...colours: number[]) => span(0, 15).map(colour => colours.includes(colour));
// The default with these colours changed, as [colour, transparent].
const changed = (...changes: [number, boolean][]) => DEFAULT_TRANSPARENT.map((on, colour) => changes.find(([c]) => c === colour)?.[1] ?? on);
// The place of a call that sets a colour transparent or opaque.
const placeOf = (call: Call, transparent: boolean): TransparencyPlace => ({ file: call.file, range: call.range, transparent });
const firstOf = (call: Call): PalettePlace => ({ file: call.file, range: call.range });
// The places that a palt(n) call gives every colour, by what it sets.
const allAt = (call: Call, transparent: readonly boolean[]) => transparent.map(on => placeOf(call, on));
// Sixteen places, with these colours at these places and the others at none.
const placesWith = (given: Record<number, TransparencyPlace>) => span(0, 15).map(colour => given[colour] ?? null);
// What a reading gives: its colours, places and first index where it is set, else its kind.
const shown = (reading: CodeTransparency) => (reading.kind === 'set' ? [reading.transparent, reading.places, reading.firstIndex] : reading.kind);

describe('the transparent colours that the palt calls set', () => {
  it('reads palt(n) by the 16 bits of the whole part of n, bit 15 for colour 0 and bit 0 for colour 15', () => {
    // m6-palt findings: palt(0x8000.8), which PICO-8-LS gives as -32767.5, makes colour 0 alone transparent, palt(-1)
    // every colour, palt(3) colours 14 and 15, palt(0) none; 0x8002, given as -32766, makes 0 and 14.
    const cases: [string, number, boolean[]][] = [
      ['palt(0x8000.8)', -32767.5, clear(0)], ['palt(-1)', -1, clear(...span(0, 15))], ['palt(3)', 3, clear(14, 15)], ['palt(0)', 0, clear()],
      ['palt(0x8002)', -32766, clear(0, 14)], ['palt(0b1100000000000000)', -16384, clear(0, 1)], ['palt(1)', 1, clear(15)],
    ];
    for (const [text, n, transparent] of cases) {
      const call = palt(3, n);
      assert.deepStrictEqual(shown(read(call)), [transparent, allAt(call, transparent), 0], text);
    }
  });

  it('reads palt(c, t) by the low 4 bits of the whole part of c, opaque for false and nil and transparent for any number', () => {
    // [the call as written, the call, the colour set, transparent]
    const cases: [string, Call, number, boolean][] = [
      ['palt(14,true)', palt(3, 14, true), 14, true], ['palt(16,true)', palt(3, 16, true), 0, true], ['palt(-1,0)', palt(3, -1, 0), 15, true],
      ['palt(3,1)', palt(3, 3, 1), 3, true], ['palt(3,nil)', palt(3, 3, null), 3, false], ['palt(0,false)', palt(3, 0, false), 0, false],
      ['palt(14.5,true)', palt(3, 14.5, true), 14, true], ['palt(30,true)', palt(3, 30, true), 14, true],
      // Arguments past the second change nothing, whatever they are.
      ['palt(3,true,x)', palt(3, 3, true, undefined), 3, true],
    ];
    for (const [text, call, colour, transparent] of cases) {
      assert.deepStrictEqual(shown(read(call)), [changed([colour, transparent]), placesWith({ [colour]: placeOf(call, transparent) }), 0], text);
    }
  });

  it('cannot read a call whose needed argument is not a literal, or that may not be PICO-8\'s palt', () => {
    const readable = palt(2, 14, true);
    // A string has no value, though PICO-8 reads palt("14",true) as palt(14,true) (m6 Call 1).
    const cases: [string, Call][] = [
      ['palt(c)', palt(3, undefined)], ['palt(true)', palt(3, true)], ['palt("14",true)', palt(3, undefined, true)], ['palt(true,true)', palt(3, true, true)],
      ['palt(3,t)', palt(3, 3, undefined)], ['an uncertain palt(14,true)', unsure(palt(3, 14, true))], ['an uncertain palt(-1)', unsure(palt(3, -1))],
    ];
    for (const [text, call] of cases) assert.deepStrictEqual([read(call), read(readable, call), read(call, readable)], [UNREADABLE, UNREADABLE, UNREADABLE], text);
  });

  it('reads the calls together, each colour at the first call that sets it, and cannot read two that set a colour differently', () => {
    const fourteen = palt(2, 14, true), again = palt(5, 14, true);
    assert.deepStrictEqual(shown(read(fourteen, again)), [clear(0, 14), placesWith({ 14: placeOf(fourteen, true) }), 0], 'two that agree');
    assert.deepStrictEqual(read(fourteen, palt(5, 14, false)), UNREADABLE, 'palt(14,true) and palt(14,false)');
    assert.deepStrictEqual(read(palt(2, 0, false), palt(5, -32766)), UNREADABLE, 'palt(0,false) and palt(0x8002)');

    // palt() resets and is not read (m6 design 2.3), and neither is pal(); the first index counts every call of the
    // answer, those of other names among them.
    const opaque = palt(4, 0, false);
    assert.deepStrictEqual(shown(read(palt(1), pal(2), pal(3, lit(1), lit(129), lit(1)), fourteen, unsure(palt(3)), opaque)),
      [clear(14), placesWith({ 0: placeOf(opaque, false), 14: placeOf(fourteen, true) }), 3], 'palt() and pal() among settings');

    // A palt(n) beside a palt(c, t) that agrees: the colours of the first call are at it, the others at palt(n).
    const bits = palt(6, -32766);
    assert.deepStrictEqual(shown(read(bits, fourteen)), [clear(0, 14), allAt(bits, clear(0, 14)), 0], 'palt(0x8002) then palt(14,true)');
    assert.deepStrictEqual(shown(read(fourteen, bits)), [clear(0, 14), allAt(bits, clear(0, 14)).map((place, c) => (c === 14 ? placeOf(fourteen, true) : place)), 0],
      'palt(14,true) then palt(0x8002)');

    // A call in a file that the cart includes has its place there.
    const inLib = inFile('file:///carts/lib.lua', fourteen);
    assert.deepStrictEqual(shown(read(inLib)), [clear(0, 14), placesWith({ 14: placeOf(inLib, true) }), 0], 'in lib.lua');
  });

  it('reads none where no call sets a colour', () => {
    assert.deepStrictEqual([read(), read(palt(1)), read(unsure(palt(1))), read(pal(1, lit(1), lit(129), lit(1)))], [NONE, NONE, NONE, NONE]);
  });

  // m6 Ruling 1: a call of a file pasted in twice is listed once per reading, at one place; each listing is a call of its
  // own.
  it('reads each listing of a call of a file pasted in twice as a call of its own', () => {
    const first = palt(3, 3, true);
    assert.deepStrictEqual(shown(read(first, atRangeOf(first, palt(3, 3, true)))), [clear(0, 3), placesWith({ 3: placeOf(first, true) }), 0], 'readings that agree');
    // palt(3 run out of the file: one reading is palt(3), the other palt(3,true).
    assert.deepStrictEqual(read(palt(3, 3), atRangeOf(palt(3, 3), palt(3, 3, true))), UNREADABLE, 'readings that differ');
    // Arguments that the included file does not hold whole have neither a value nor a truth.
    assert.deepStrictEqual(read(palt(3, 3, undefined), atRangeOf(palt(3, 3, undefined), palt(3, 3, undefined))), UNREADABLE, 'readings without a truth');
  });

  it('decides by the answer and the last reading, as the palette\'s reading does', () => {
    const fourteen = palt(3, 14, true);
    const whole = codeWith(fourteen);
    const set = readTransparency(whole);
    assert.equal(set.kind, 'set');

    const notRead: Incomplete = { kind: 'not-read', message: 'the cart has no code' };
    assert.deepStrictEqual([decideTransparency(undefined, set), decideTransparency(codeOf([A], [], [notRead]), set)], [UNREADABLE, UNREADABLE]);
    for (const last of [undefined, NONE, UNREADABLE, set]) assert.deepStrictEqual(decideTransparency(whole, last), set, JSON.stringify(last));

    // A missing include leaves the calls of the other files to read.
    const missing: Incomplete = { kind: 'missing-include', file: A, range: range(1, 0, 16), name: 'b.lua' };
    const opaque = palt(2, 0, false);
    assert.deepStrictEqual(decideTransparency(codeOf([A], [opaque], [missing]), set), readTransparency(codeWith(opaque)));

    // A syntax error keeps the last reading as it is, whatever else the answer holds, and is unreadable before any.
    const syntaxError: Incomplete = { kind: 'syntax-error', file: A, range: range(5, 0, 1), message: 'unexpected symbol' };
    const cut: CartCode = codeOf([A], [opaque], [syntaxError]);
    assert.deepStrictEqual([set, NONE, UNREADABLE].map(last => decideTransparency(cut, last)), [set, NONE, UNREADABLE]);
    assert.deepStrictEqual([decideTransparency(cut, undefined), decideTransparency(codeOf([A], [opaque], [missing, syntaxError]), undefined)], [UNREADABLE, UNREADABLE]);
  });

  it('gives the code\'s transparent colours where it sets them, else the default', () => {
    const set = read(palt(3, 0, false), palt(4, 14, true));
    assert.deepStrictEqual([set, NONE, UNREADABLE, undefined].map(givenTransparency), [clear(14), clear(0), clear(0), clear(0)]);
  });

  it('gives the palt calls of the colours that differ from the default, else palt()', () => {
    assert.deepStrictEqual([paltCall(clear(14)), paltCall(clear(0)), paltCall(clear(0, 3, 14)), paltCall(clear())],
      ['palt(0,false) palt(14,true)', 'palt()', 'palt(3,true) palt(14,true)', 'palt(0,false)']);
    assert.equal(paltCall(clear(...span(0, 15))), span(1, 15).map(colour => `palt(${colour},true)`).join(' '));
  });

  it('gives the lowest transparent colour, else 0', () => {
    assert.deepStrictEqual([clear(0), clear(), clear(14), clear(2, 14), clear(15)].map(transparentValue), [0, 0, 14, 2, 15]);
  });

  // m6 Call 5: Set by the code links to whichever first call of the two readings comes first in the answer.
  it('finds the first call that sets the palette or a transparent colour', () => {
    const entry = pal(2, lit(1), lit(129), lit(1)), fourteen = palt(3, 14, true);
    const firstOfBoth = (...calls: Call[]) => {
      const code = codeWith(...calls);
      return firstSettingCall(readPalette(code), readTransparency(code));
    };
    assert.deepStrictEqual([firstOfBoth(entry, fourteen), firstOfBoth(fourteen, entry), firstOfBoth(entry), firstOfBoth(palt(1), fourteen), firstOfBoth(palt(1))],
      [firstOf(entry), firstOf(fourteen), firstOf(entry), firstOf(fourteen), undefined]);
    assert.deepStrictEqual([firstSettingCall(undefined, undefined), firstSettingCall({ kind: 'needsLs' }, undefined)], [undefined, undefined]);
  });
});
