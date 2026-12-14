import * as assert from 'assert';
import { build } from '../src/text/build';
import { wanted } from '../src/text/characters';
import type { PixelFont } from '../src/text/font';
import { inCode } from '../src/text/forms';
import { generate } from '../src/text/generate';
import { countTokens } from '../src/text/tokens';
import { asSaved, fontOf } from './helpers';

// sample-10 lacks 蛳, which sample-12 has; neither has 龘, outside PICO-8's set, nor ✽, one of PICO-8's own.
const F12 = fontOf('sample-12.bdf'), F10 = fontOf('sample-10.bdf');
const NONE: ReadonlySet<string> = new Set();
const LITERALS = ['"你好✽龘"', '"\\^f2蛳字"'];

describe('what Generate gives for a cart\'s fonts and literals', () => {
  it('builds the default font with every wanted character and a font with only those written after its code', () => {
    const generated = generate([{ code: 1, font: F12, only: false }, { code: 2, font: F10, only: true }], LITERALS, NONE);
    const want = wanted(LITERALS, [1, 2], NONE);
    const built = build([{ font: F12, chars: want.all, code: 1 }, { font: F10, chars: want.after.get(2)!, code: 2 }], false);
    assert.deepEqual(want.after.get(2), ['字', '蛳']);
    assert.deepEqual(generated, {
      text: built.text, code: inCode(built.text), bytes: built.text.stream.length, tokens: countTokens(inCode(built.text)),
      fonts: [{ code: 1, bytes: built.shares[0], missing: ['龘'] }, { code: 2, bytes: built.shares[1], missing: ['蛳'] }],
    });
    // The characters of PICO-8's own set that a font lacks are drawn by PICO-8, so only those outside the set are missing.
    assert.deepEqual(built.missing, [['✽', '龘'], ['蛳']]);
    assert.ok(generated.bytes > 0 && generated.tokens > 0 && built.shares.every(share => share > 0));
  });

  it('starts with the default font, whatever its code, and gives every font without only all the wanted characters', () => {
    const generated = generate([{ code: 2, font: F10, only: false }, { code: 1, font: F12, only: false }], LITERALS, NONE);
    const want = wanted(LITERALS, [2, 1], NONE);
    const built = build([{ font: F10, chars: want.all, code: 2 }, { font: F12, chars: want.all, code: 1 }], false);
    assert.deepEqual(generated, {
      text: built.text, code: inCode(built.text), bytes: built.text.stream.length, tokens: countTokens(inCode(built.text)),
      fonts: [{ code: 2, bytes: built.shares[0], missing: ['蛳', '龘'] }, { code: 1, bytes: built.shares[1], missing: ['龘'] }],
    });
  });

  it('gives a font with only nothing where no literal writes its code', () => {
    const plain = ['"你好"'];
    const generated = generate([{ code: 1, font: F12, only: false }, { code: 2, font: F10, only: true }], plain, NONE);
    const built = build([{ font: F12, chars: wanted(plain, [1, 2], NONE).all, code: 1 }, { font: F10, chars: [], code: 2 }], false);
    assert.deepEqual([generated.text, generated.fonts], [built.text, [{ code: 1, bytes: built.shares[0], missing: [] }, { code: 2, bytes: 0, missing: [] }]]);
  });

  it('draws styled text where the bytes of a literal ask for a style, however it writes them', () => {
    // \^i sets invert; the second spells the same bytes with an escape of the digit.
    for (const styling of ['"\\^i"', '"\\6i"']) {
      const literals = [...LITERALS, styling];
      const want = wanted(literals, [1], NONE);
      const built = build([{ font: F12, chars: want.all, code: 1 }], true);
      assert.equal(want.styled, true);
      assert.deepEqual(generate([{ code: 1, font: F12, only: false }], literals, NONE).text, built.text);
    }
  });

  it('gives the same for a text that PICO-8 rewrote, but names no character as missing that its bytes alone do not settle', () => {
    const fonts = [{ code: 1, font: F12, only: false }, { code: 2, font: F10, only: true }];
    const generated = generate(fonts, [...LITERALS, '"字"'], NONE), saved = generate(fonts, [...LITERALS, '"字"'].map(asSaved), NONE);
    assert.deepEqual(saved, generated);
    // 龘 alone in its string, which neither font has, as it is written, rewritten, and rewritten with it known.
    const alone = [generate(fonts, ['"龘"'], NONE), generate(fonts, [asSaved('"龘"')], NONE), generate(fonts, [asSaved('"龘"')], new Set('龘'))];
    assert.deepEqual(alone.map(({ fonts: [first] }) => first.missing), [['龘'], [], ['龘']]);
  });

  it('gives no code and no bytes where no font has a glyph for a wanted character', () => {
    const blank: PixelFont = { size: 8, ascent: 7, descent: 1, glyph: () => undefined };
    assert.deepEqual(generate([{ code: 1, font: blank, only: false }], ['"字"'], NONE),
      { text: { stream: new Uint8Array(0), before: '', after: '' }, code: '', bytes: 0, tokens: 0, fonts: [{ code: 1, bytes: 0, missing: ['字'] }] });
  });
});
