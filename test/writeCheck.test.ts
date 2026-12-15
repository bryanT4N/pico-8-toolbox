import * as assert from 'assert';
import { allowsWrite } from '../src/cart/writeCheck';
import type { IncludeChange } from '../src/cart/writeCheck';
import { textOf } from '../src/text/p8scii';
import { asSaved, cartText } from './helpers';

const encode = (text: string) => new TextEncoder().encode(text);
const allows = (current: string | Uint8Array, next: string | Uint8Array, include?: IncludeChange) =>
  allowsWrite(typeof current === 'string' ? encode(current) : current, typeof next === 'string' ? encode(next) : next, include);

// Characters outside PICO-8's set, by their code points from U+4E00, and PICO-8's own kana, by their bytes.
const han = (...codes: number[]) => String.fromCodePoint(...codes.map(code => 0x4e00 + code));
const KANA = textOf([0xcc, 0xcd, 0xce]);
// A cart as the developer wrote it, with a sheet and sounds after the code, and the same as PICO-8 saves it.
const GAME = ['-- lark', `print("${han(1, 2, 3, 4)}")`, 'x=1', `?"${KANA}"`];
const SHEET: [string, string[]] = ['__gfx__', ['0123']], SOUNDS: [string, string[]] = ['__sfx__', ['01020304']];
const cart = (code: readonly string[], more: [string, string[]][] = [SHEET, SOUNDS]) => cartText([['__lua__', [...code]], ...more]);
const SAVED = asSaved(cart(GAME)), RESTORED = cart(GAME);
const LINE = '#include lark.text.lua';
// The line as the mark tells it, by its own text without its line break.
const include = (on: boolean): IncludeChange => ({ on, isLine: line => /^[ \t]*#include lark\.text\.lua$/.test(line) });

describe('the check of a write-back at the last moment (m7 flow Task 10)', () => {
  it('allows the text back where every line of __lua__ holds the bytes that PICO-8 holds and every other byte stays', () => {
    assert.deepStrictEqual([allows(SAVED, RESTORED), allows(RESTORED, SAVED), allows(SAVED, SAVED)], [true, true, true]);
    // Line breaks, a BOM and the lines after ##end_p8, which PICO-8 does not read, stay as they are.
    const crlf = (text: string) => `\ufeff${text.replace(/\n/g, '\r\n')}##end_p8\r\nprint("${han(5)}")\r\n`;
    assert.equal(allows(crlf(SAVED), crlf(RESTORED)), true);
  });

  it('refuses a text that is not exact UTF-8, on the disk or to be written', () => {
    const latin1 = new Uint8Array([...encode(SAVED), 0xe9, 0x0a]), cut = encode(RESTORED).slice(0, encode(RESTORED).indexOf(0xe4) + 1);
    assert.deepStrictEqual([allows(latin1, RESTORED), allows(SAVED, cut), allows(cut, cut)], [false, false, false]);
  });

  it('refuses other sections, or the same in another order', () => {
    assert.deepStrictEqual([
      allows(SAVED, cart(GAME, [SHEET])), allows(SAVED, cart(GAME, [SOUNDS, SHEET])), allows(SAVED, cart(GAME, [SHEET, SOUNDS, ['__label__', []]])),
      // A row of __lua__ that begins as a header is one for PICO-8, and a row that does not is none.
      allows(asSaved(cart([...GAME, '__map__'])), cart([...GAME, '-_map__'])), allows(cart([...GAME, '-_map__']), cart([...GAME, '__map__'])),
    ], [false, false, false, false, false]);
  });

  it('refuses any byte outside the rows of __lua__ that is another, line breaks among them', () => {
    const changed = [
      RESTORED.replace('0123', '0124'), RESTORED.replace('version 42', 'version 43'), RESTORED.replace('__sfx__\n', '__sfx__\r\n'),
      RESTORED.replace('-- lark\n', '-- lark\r\n'), `${RESTORED}\n`, RESTORED.slice(0, -1), `\ufeff${RESTORED}`,
    ];
    assert.deepStrictEqual(changed.map(text => allows(SAVED, text)), changed.map(() => false));
  });

  it('refuses a row of __lua__ whose bytes of PICO-8 are others, and a row more or less', () => {
    const changed = [
      cart(['-- lark', `print("${han(1, 2, 3)}")`, 'x=1', `?"${KANA}"`]), cart(['-- lark', `print("${han(1, 2, 3, 5)}")`, 'x=1', `?"${KANA}"`]),
      cart([...GAME.slice(0, 2), 'x=2', GAME[3]]), cart([...GAME, '']), cart([...GAME.slice(0, 2), GAME[3]]), cart([...GAME, LINE]),
    ];
    assert.deepStrictEqual(changed.map(text => allows(SAVED, text)), changed.map(() => false));
  });

  it('allows the #include line of the mark put in or taken out, with the text back beside it, and no other line', () => {
    const withLine = cart(['-- lark', LINE, ...GAME.slice(1)]), twice = asSaved(cart(['-- lark', LINE, ...GAME.slice(1), `  ${LINE}`]));
    assert.deepStrictEqual([
      allows(SAVED, withLine, include(true)), allows(asSaved(withLine), RESTORED, include(false)), allows(twice, RESTORED, include(false)),
      allows(SAVED, RESTORED, include(true)), allows(SAVED, RESTORED, include(false)),
    ], [true, true, true, false, false]);
    const crlf = (text: string) => `\ufeff${text.replace(/\n/g, '\r\n')}`;
    assert.deepStrictEqual([allows(crlf(SAVED), crlf(withLine), include(true)), allows(crlf(asSaved(withLine)), crlf(RESTORED), include(false))], [true, true]);
    // The line goes where nothing else changes, and only that line: another one, or one more, is refused.
    const other = cart(['-- lark', '#include other.text.lua', ...GAME.slice(1)]), more = cart(['-- lark', LINE, LINE, ...GAME.slice(1)]);
    const elsewhere = cart(['-- lark', LINE, GAME[1], 'x=2', GAME[3]]), removed = cart(GAME.slice(0, 3));
    assert.deepStrictEqual([
      allows(SAVED, other, include(true)), allows(SAVED, more, include(true)), allows(SAVED, elsewhere, include(true)),
      allows(asSaved(withLine), removed, include(false)), allows(asSaved(withLine), withLine, include(false)),
    ], [false, false, false, false, false]);
    // Outside __lua__ a line of the same text is no line of the code.
    assert.equal(allows(cartText([['__lua__', GAME], ['__gfx__', [LINE]]]), cartText([['__lua__', GAME], ['__gfx__', []]]), include(false)), false);
  });

  // m7 review F2: the tool renames the line of a copy whose fonts change, which then names a file of the copy's own.
  it('allows the line of the mark in the place of each line of the name that the tool renamed, and no other line', () => {
    const OTHER = '#include other.text.lua', renamed: IncludeChange = { on: true, isLine: line => line === OTHER, was: include(true).isLine };
    const withLine = cart(['-- lark', LINE, ...GAME.slice(1)]), withOther = (...code: string[]) => cart(['-- lark', OTHER, ...code]);
    assert.deepStrictEqual([
      allows(asSaved(withLine), withOther(...GAME.slice(1)), renamed), allows(asSaved(cart([...GAME, LINE, LINE])), cart([...GAME, OTHER, OTHER]), renamed),
      allows(SAVED, withOther(...GAME.slice(1)), renamed),
    ], [true, true, true]);
    assert.deepStrictEqual([
      allows(asSaved(withLine), cart(['-- lark', '#include third.text.lua', ...GAME.slice(1)]), renamed), allows(asSaved(withLine), withOther(GAME[1], 'x=2', GAME[3]), renamed),
      allows(asSaved(withLine), cart([OTHER, ...GAME.slice(1)]), renamed), allows(asSaved(withLine), withLine, renamed),
    ], [false, false, false, false]);
  });
});
