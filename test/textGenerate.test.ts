import * as assert from 'assert';
import { build } from '../src/text/build';
import { wanted } from '../src/text/characters';
import { contentOf } from '../src/text/fileTexts';
import type { Content } from '../src/text/fileTexts';
import type { PixelFont } from '../src/text/font';
import { generate } from '../src/text/generate';
import { fontOf } from './helpers';

// sample-10 lacks 蛳, which sample-12 has; neither has 龘, outside PICO-8's set, nor ✽, one of PICO-8's own.
const F12 = fontOf('sample-12.bdf'), F10 = fontOf('sample-10.bdf');
const LITERALS = ['"你好✽龘"', '"\\^f2蛳字"'];

describe('the generated code of fonts and of what the strings want of them', () => {
  it('builds the default font with every wanted character and a font with only those written after its code', () => {
    const generated = generate([{ code: 1, font: F12, only: false }, { code: 2, font: F10, only: true }], wanted(LITERALS, [1, 2]));
    const want = wanted(LITERALS, [1, 2]);
    const built = build([{ font: F12, chars: want.all, code: 1 }, { font: F10, chars: want.after.get(2)!, code: 2 }], false);
    assert.deepEqual(want.after.get(2), ['字', '蛳']);
    assert.deepEqual(generated, {
      text: built.text, fonts: [{ code: 1, bytes: built.shares[0], missing: ['龘'] }, { code: 2, bytes: built.shares[1], missing: ['蛳'] }],
    });
    // The characters of PICO-8's own set that a font lacks are drawn by PICO-8, so only those outside the set are missing.
    assert.deepEqual(built.missing, [['✽', '龘'], ['蛳']]);
    assert.ok(built.text.stream.length > 0 && built.shares.every(share => share > 0));
  });

  it('starts with the default font, whatever its code, and gives every font without only all the wanted characters', () => {
    const generated = generate([{ code: 2, font: F10, only: false }, { code: 1, font: F12, only: false }], wanted(LITERALS, [2, 1]));
    const want = wanted(LITERALS, [2, 1]);
    const built = build([{ font: F10, chars: want.all, code: 2 }, { font: F12, chars: want.all, code: 1 }], false);
    assert.deepEqual(generated, {
      text: built.text, fonts: [{ code: 2, bytes: built.shares[0], missing: ['蛳', '龘'] }, { code: 1, bytes: built.shares[1], missing: ['龘'] }],
    });
  });

  it('does not say that the default font lacks a character that is written only after the code of another font', () => {
    const missing = (...literals: string[]) => generate([{ code: 1, font: F10, only: false }, { code: 2, font: F12, only: true }], wanted(literals, [1, 2]))
      .fonts.map(font => font.missing);
    assert.deepEqual(missing('"你好"', '"\\^f2蛳"'), [[], []]);
    assert.deepEqual(missing('"蛳"', '"\\^f2蛳"'), [['蛳'], []]);
    assert.deepEqual(missing('"\\^f2蛳\\^f1蛳"'), [['蛳'], []]);
    assert.deepEqual(missing('"\\^f2龘"'), [[], ['龘']]);
  });

  it('works the missing characters out again where only the place of a character changes', () => {
    const fonts = [{ code: 1, font: F10, only: false }, { code: 2, font: F12, only: true }];
    const of = (literals: string[], before?: Content) => contentOf('line', fonts, wanted(literals, [1, 2]), before);
    const coded = of(['"\\^f2蛳"']), both = of(['"\\^f2蛳"', '"蛳"'], coded);
    assert.deepEqual([coded, both].map(({ generated }) => generated.fonts[0].missing), [[], ['蛳']]);
    assert.equal(of(['"蛳"', '"\\^f2蛳"'], both), both);
  });

  it('gives a font with only nothing where no literal writes its code', () => {
    const plain = ['"你好"'];
    const generated = generate([{ code: 1, font: F12, only: false }, { code: 2, font: F10, only: true }], wanted(plain, [1, 2]));
    const built = build([{ font: F12, chars: wanted(plain, [1, 2]).all, code: 1 }, { font: F10, chars: [], code: 2 }], false);
    assert.deepEqual([generated.text, generated.fonts], [built.text, [{ code: 1, bytes: built.shares[0], missing: [] }, { code: 2, bytes: 0, missing: [] }]]);
  });

  it('draws styled text where the bytes of a literal ask for a style, however it writes them', () => {
    // \^i sets invert; the second spells the same bytes with an escape of the digit.
    for (const styling of ['"\\^i"', '"\\6i"']) {
      const literals = [...LITERALS, styling];
      const want = wanted(literals, [1]);
      const built = build([{ font: F12, chars: want.all, code: 1 }], true);
      assert.equal(want.styled, true);
      assert.deepEqual(generate([{ code: 1, font: F12, only: false }], want).text, built.text);
    }
  });

  it('gives no code and no bytes where no font has a glyph for a wanted character', () => {
    const blank: PixelFont = { size: 8, ascent: 7, descent: 1, glyph: () => undefined };
    assert.deepEqual(generate([{ code: 1, font: blank, only: false }], wanted(['"字"'], [1])),
      { text: { stream: new Uint8Array(0), before: '', after: '' }, fonts: [{ code: 1, bytes: 0, missing: ['字'] }] });
  });
});
