import * as assert from 'assert';
import { wanted } from '../src/text/characters';
import type { Content } from '../src/text/fileTexts';
import { moreText } from '../src/text/moreText';

const LEFT = { bytes: 10001, characters: 60000 }, BLANK = 16384, DATA = 1000;

// What the generated file holds for a string: DATA bytes of glyphs of fonts of these sizes, which have only the characters of has.
function contentFor(text: string, sizes: readonly number[] = [12], has = '一'): Content {
  const glyph = (code: number) => (has.includes(String.fromCodePoint(code)) ? { advance: 1, w: 1, h: 1, x: 0, y: 0, rows: [1] } : undefined);
  const fonts = sizes.map((size, k) => ({ code: k + 1, font: { size, ascent: size, descent: 0, glyph }, only: false }));
  const want = wanted([`"${text}"`], fonts.map(({ code }) => code));
  return { line: '', fonts, want, generated: { text: { stream: new Uint8Array(DATA), before: '', after: '' }, fonts: [] } };
}

describe('about how much more text a cart holds', () => {
  it('is a character for two bytes that the code has left while the blank parts take the glyphs, rounded down to two digits', () => {
    const more = (bytes: number) => moreText(contentFor('你好'), { ...LEFT, bytes }, BLANK);
    assert.deepEqual([10001, 9999, 1999, 199, 19, 1, 0, -5].map(more), [5000, 4900, 990, 99, 9, 0, 0, 0]);
  });

  it('is less where the code takes the glyphs, the more so the larger the fonts that hold every character are', () => {
    const more = (sizes: number[]) => moreText(contentFor('你好', sizes), LEFT, 0), [small, large, both] = [[8], [12], [12, 8]].map(more);
    assert.ok(5000 > small && small > large && large > both && both > 0, `${[small, large, both]}`);
    const only = contentFor('你好', [12, 8]);
    only.fonts[1].only = true;
    assert.equal(moreText(only, LEFT, 0), large);
  });

  it('is more where kana stand in the text, and most in an alphabet, which the default font tells before the cart has any text', () => {
    const more = (text: string, has?: string) => moreText(contentFor(text, [12], has), LEFT, BLANK);
    const [chinese, japanese, russian] = ['你好', '漢字かな', 'Привет'].map(text => more(text));
    assert.ok(chinese < japanese && japanese < russian, `${[chinese, japanese, russian]}`);
    assert.deepEqual([more('hello'), more('hello', '가'), more('hello', 'Ж')], [chinese, chinese, russian]);
  });

  it('takes no more characters than the code may still have, three for each of the text', () => {
    assert.deepEqual([300, 2, -1].map(characters => moreText(contentFor('你好'), { ...LEFT, characters }, BLANK)), [100, 0, 0]);
  });
});
