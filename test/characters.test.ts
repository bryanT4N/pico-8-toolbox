import * as assert from 'assert';
import { Literal, wanted } from '../src/text/characters';
import { bytesOf, literal, TEXT, textOf } from '../src/text/p8scii';

const ASCII = Array.from({ length: 95 }, (_, k) => String.fromCharCode(32 + k));

// A literal as PICO-8-LS gives it: raw, its text in the source, and as value the text of the bytes that PICO-8 holds for
// held, which is the literal's text with its escapes read.
const lit = (raw: string, held: string): Literal => ({ raw, value: textOf(bytesOf(held)) });

interface Expected { more: string[]; after: [number, string[]][]; outside: string[]; styled?: boolean }

// more: the characters of all after the 95 of ASCII.
function check(literals: Literal[], codes: number[], expected: Expected): void {
  const got = wanted(literals, codes);
  assert.deepEqual({ styled: got.styled, all: got.all, after: [...got.after], outside: [...got.outside] },
    { styled: expected.styled ?? false, all: [...ASCII, ...expected.more], after: expected.after, outside: expected.outside },
    literals.map(l => l.raw).join(' '));
}

describe('the characters a cart wants', () => {
  it('starts with the 95 characters of ASCII in order and never wants a button', () => {
    assert.deepEqual([ASCII[0], ASCII[94]], [' ', '~']);
    check([lit('"⬅️❎"', '⬅️❎'), lit('"\\^f2⬅️a❎"', '⁶f2⬅️a❎')], [1, 2], { more: [], after: [[1, []], [2, ['a']]], outside: [] });
  });

  it('reads a font code written \\^f and a digit in a quoted literal or as the character ⁶ in any literal, and none after an escaped backslash or in a long literal', () => {
    check([lit('"\\\\^f2字"', '\\^f2字')], [1, 2], { more: ['字'], after: [[1, []], [2, []]], outside: ['字'] });
    check([lit('"⁶f2字"', '⁶f2字')], [1, 2], { more: ['字'], after: [[1, []], [2, ['字']]], outside: ['字'] });
    check([lit('[[\\^f2字]]', '\\^f2字')], [1, 2], { more: ['字'], after: [[1, []], [2, []]], outside: ['字'] });
    check([lit('[[⁶f2字]]', '⁶f2字')], [1, 2], { more: ['字'], after: [[1, []], [2, ['字']]], outside: ['字'] });
  });

  it('makes a font current to the next code or the literal\'s end, and \\^f0 or a code of no font changes nothing', () => {
    check([lit('"\\^f2字\\^f1大"', '⁶f2字⁶f1大')], [1, 2], { more: ['字', '大'], after: [[1, ['大']], [2, ['字']]], outside: ['字', '大'] });
    check([lit('"\\^f0ab\\^f2字"', '⁶f0ab⁶f2字')], [1, 2], { more: ['字'], after: [[1, []], [2, ['字']]], outside: ['字'] });
    check([lit('"\\^f2字\\^f0b大"', '⁶f2字⁶f0b大')], [1, 2], { more: ['字', '大'], after: [[1, []], [2, ['字', 'b', '大']]], outside: ['字', '大'] });
    check([lit('"\\^f5字"', '⁶f5字')], [1, 2], { more: ['字'], after: [[1, []], [2, []]], outside: ['字'] });
    check([lit('"\\^f2字"', '⁶f2字'), lit('"大"', '大')], [2], { more: ['字', '大'], after: [[2, ['字']]], outside: ['字', '大'] });
  });

  it('gives each character once, in the order it is first written, in all and in after', () =>
    check([lit('"大\\^f2字 a字"', '大⁶f2字 a字'), lit('"\\^f2大"', '⁶f2大')], [2],
      { more: ['大', '字'], after: [[2, ['字', ' ', 'a', '大']]], outside: ['大', '字'] }));

  it('wants the kana of PICO-8\'s set only where a literal holds one together with a character outside the set, and then every kana written', () => {
    check([lit('"イ"', 'イ'), lit('"アイ"', 'アイ'), lit('"\\^f2イ"', '⁶f2イ'), lit('"字"', '字')], [2],
      { more: ['字'], after: [[2, []]], outside: ['字'] });
    check([lit('"イ"', 'イ'), lit('"\\^f2イ"', '⁶f2イ'), lit('"ア字"', 'ア字')], [2],
      { more: ['イ', 'ア', '字'], after: [[2, ['イ']]], outside: ['字'] });
    // A character outside the set that has no shape of its own is still one.
    check([lit('"ア\u{200b}"', 'ア\u{200b}')], [], { more: ['ア'], after: [], outside: [] });
  });

  it('wants of a string of binary data the characters of PICO-8\'s set that are no control character, ASCII, button or kana', () => {
    const bytes = Array.from({ length: 256 }, (_, b) => b);
    const own = bytes.filter(b => (b >= 16 && b < 32) || (b >= 127 && b < 154 && ![131, 139, 142, 145, 148, 151].includes(b)) || b >= 254);
    check([lit(literal(bytes), textOf(bytes))], [1], { more: own.map(b => TEXT[b]), after: [[1, []]], outside: [], styled: true });
  });

  it('wants no character outside the set that has no shape of its own, as a variation selector after a character', () =>
    check([lit('"字\u{fe0f}♥\u{fe0f}\u{200a}\u{200b}\u{200f}\u{2010}\u{2060}\u{fe00}\u{feff}\u{e0100}\u{e01ef}"',
      '字\u{fe0f}♥\u{fe0f}\u{200a}\u{200b}\u{200f}\u{2010}\u{2060}\u{fe00}\u{feff}\u{e0100}\u{e01ef}')], [],
    { more: ['字', '♥', '\u{200a}', '\u{2010}'], after: [], outside: ['字', '\u{200a}', '\u{2010}'] }));

  it('reads a letter U+1D622 as the A of ASCII', () =>
    check([lit('"\\^f2\u{1d622}字"', '⁶f2\u{1d622}字')], [2], { more: ['字'], after: [[2, ['A', '字']]], outside: ['字'] }));

  it('reads a literal in single quotes as one in double quotes', () => {
    check([lit('\'…\'', '…')], [2], { more: ['…'], after: [[2, []]], outside: [] });
    check([lit('\'\\^f2…"\'', '⁶f2…"')], [2], { more: ['…'], after: [[2, ['…', '"']]], outside: [] });
  });

  it('reads the body of a literal without its closing quote or bracket, and to its end where that is missing', () => {
    check([lit('"⁶f2a"', '⁶f2a'), lit('[==[⁶f2b]==]', '⁶f2b')], [2], { more: [], after: [[2, ['a', 'b']]], outside: [] });
    check([lit('"⁶f2字', '⁶f2字')], [2], { more: ['字'], after: [[2, ['字']]], outside: ['字'] });
    check([lit('[==[⁶f2大]]\n', '⁶f2大]]\n')], [2], { more: ['大'], after: [[2, ['大', ']']]], outside: ['大'] });
    check([lit('"', ''), lit('[[', ''), lit('', '')], [2], { more: [], after: [[2, []]], outside: [] });
  });

  it('is styled where the bytes of a value hold 2, or 6 and one of d u i # o x', () => {
    for (const [raw, held] of [['"\\^i"', '⁶i'], ['"\\#3"', '²3'], ['"\\^d5"', '⁶d5'], ['"\\^x8"', '⁶x8'], ['"\\^u"', '⁶u'], ['"\\^o7"', '⁶o7'],
      ['"\\^#"', '⁶#']]) assert.equal(wanted([lit('"a"', 'a'), lit(raw, held)], []).styled, true, raw);
    for (const [raw, held] of [['"\\^w"', '⁶w'], ['"\\^-i"', '⁶-i'], ['"\\^c7"', '⁶c7'], ['[[\\^i]]', '\\^i']]) {
      assert.equal(wanted([lit(raw, held)], []).styled, false, raw);
    }
  });
});
