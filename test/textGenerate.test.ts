import * as assert from 'assert';
import * as fs from 'fs';
import * as zlib from 'zlib';
import { build } from '../src/text/build';
import { Literal, wanted } from '../src/text/characters';
import { PixelFont, readFont } from '../src/text/font';
import { generate } from '../src/text/generate';
import { bytesOf, textOf } from '../src/text/p8scii';
import { countTokens } from '../src/text/tokens';
import { fixture } from './helpers';

function fontOf(name: string): PixelFont {
  const font = readFont(new Uint8Array(fs.readFileSync(fixture(`text/${name}`))), zlib.inflateSync);
  if ('refusal' in font) throw new Error(`${name} refused as ${font.refusal}`);
  return font;
}

// A literal as PICO-8-LS gives it: raw, its text in the source, and as value the text of the bytes that PICO-8 holds for
// held, the literal's text with its escapes read.
const lit = (raw: string, held: string): Literal => ({ raw, value: textOf(bytesOf(held)) });

// sample-10 lacks 蛳, which sample-12 has; neither has 龘, outside PICO-8's set, nor ✽, one of PICO-8's own.
const F12 = fontOf('sample-12.bdf'), F10 = fontOf('sample-10.bdf');
const LITERALS = [lit('"你好✽龘"', '你好✽龘'), lit('"\\^f2蛳字"', '⁶f2蛳字')];

describe('what Generate gives for a cart\'s fonts and literals', () => {
  it('builds the default font with every wanted character and a font with only those written after its code', () => {
    const generated = generate([{ code: 1, font: F12, only: false }, { code: 2, font: F10, only: true }], LITERALS);
    const want = wanted(LITERALS, [1, 2]);
    const built = build([{ font: F12, chars: want.all, code: 1 }, { font: F10, chars: want.after.get(2)!, code: 2 }], false);
    assert.deepEqual(want.after.get(2), ['蛳', '字']);
    assert.deepEqual(generated, {
      code: built.code, bytes: built.bytes.length, tokens: countTokens(built.code),
      fonts: [{ code: 1, bytes: built.shares[0], missing: ['龘'] }, { code: 2, bytes: built.shares[1], missing: ['蛳'] }],
    });
    // The characters of PICO-8's own set that a font lacks are drawn by PICO-8, so only those outside the set are missing.
    assert.deepEqual(built.missing, [['✽', '龘'], ['蛳']]);
    assert.ok(generated.bytes > 0 && generated.tokens > 0 && built.shares.every(share => share > 0));
  });

  it('starts with the default font, whatever its code, and gives every font without only all the wanted characters', () => {
    const generated = generate([{ code: 2, font: F10, only: false }, { code: 1, font: F12, only: false }], LITERALS);
    const want = wanted(LITERALS, [2, 1]);
    const built = build([{ font: F10, chars: want.all, code: 2 }, { font: F12, chars: want.all, code: 1 }], false);
    assert.deepEqual(generated, {
      code: built.code, bytes: built.bytes.length, tokens: countTokens(built.code),
      fonts: [{ code: 2, bytes: built.shares[0], missing: ['龘', '蛳'] }, { code: 1, bytes: built.shares[1], missing: ['龘'] }],
    });
  });

  it('gives a font with only nothing where no literal writes its code', () => {
    const plain = [lit('"你好"', '你好')];
    const generated = generate([{ code: 1, font: F12, only: false }, { code: 2, font: F10, only: true }], plain);
    const built = build([{ font: F12, chars: wanted(plain, [1, 2]).all, code: 1 }, { font: F10, chars: [], code: 2 }], false);
    assert.deepEqual([generated.code, generated.fonts], [built.code, [{ code: 1, bytes: built.shares[0], missing: [] }, { code: 2, bytes: 0, missing: [] }]]);
  });

  it('draws styled text where a literal\'s value asks for a style, whatever its raw text', () => {
    // \^i sets invert; the raw text of the second spells the same bytes with an escape of the digit.
    for (const styling of [lit('"\\^i"', '⁶i'), lit('"\\6i"', '⁶i')]) {
      const literals = [...LITERALS, styling];
      const want = wanted(literals, [1]);
      const built = build([{ font: F12, chars: want.all, code: 1 }], true);
      assert.equal(want.styled, true);
      assert.deepEqual(generate([{ code: 1, font: F12, only: false }], literals).code, built.code);
    }
  });

  it('gives no code and no bytes where no font has a glyph for a wanted character', () => {
    const blank: PixelFont = { size: 8, ascent: 7, descent: 1, glyph: () => undefined };
    assert.deepEqual(generate([{ code: 1, font: blank, only: false }], [lit('"字"', '字')]),
      { code: '', bytes: 0, tokens: 0, fonts: [{ code: 1, bytes: 0, missing: ['字'] }] });
  });
});
