import * as assert from 'assert';
import { literalsOf, tellingStrings, wanted, withCharacters } from '../src/text/characters';
import { literal, TEXT } from '../src/text/p8scii';
import { randomOf } from './helpers';

const ASCII = Array.from({ length: 95 }, (_, k) => String.fromCharCode(32 + k));
const byCodePoint = (a: string, b: string) => a.codePointAt(0)! - b.codePointAt(0)!;

interface Expected { more: string[]; after: [number, string[]][]; outside: string[]; styled?: boolean }

// What the literals want, with outside by code point.
function wants(strings: string[], codes: number[]) {
  const { styled, all, after, outside } = wanted(strings, codes);
  return { styled, all, after: [...after], outside: [...outside].sort(byCodePoint) };
}

// strings: the literals as they are written. more: the characters of all after the 95 of ASCII.
function check(strings: string[], codes: number[], expected: Expected): void {
  assert.deepEqual(wants(strings, codes),
    { styled: expected.styled ?? false, all: [...ASCII, ...expected.more], after: expected.after, outside: expected.outside }, strings.join(' '));
}

describe('the characters a cart wants', () => {
  it('starts with the 95 characters of ASCII in order and never wants a button', () => {
    assert.deepEqual([ASCII[0], ASCII[94]], [' ', '~']);
    check(['"⬅️❎"', '"\\^f2⬅️a❎"'], [1, 2], { more: [], after: [[1, []], [2, ['a']]], outside: [] });
  });

  it('reads a font code written \\^f and a digit in a quoted literal or as the character ⁶ in any literal, and none after an escaped backslash or in a long literal', () => {
    check(['"\\\\^f2字"'], [1, 2], { more: ['字'], after: [[1, []], [2, []]], outside: ['字'] });
    check(['"⁶f2字"'], [1, 2], { more: ['字'], after: [[1, []], [2, ['字']]], outside: ['字'] });
    check(['[[\\^f2字]]'], [1, 2], { more: ['字'], after: [[1, []], [2, []]], outside: ['字'] });
    check(['[[⁶f2字]]'], [1, 2], { more: ['字'], after: [[1, []], [2, ['字']]], outside: ['字'] });
  });

  it('makes a font current to the next code or the literal\'s end, and \\^f0 or a code of no font changes nothing', () => {
    check(['"\\^f2字\\^f1大"'], [1, 2], { more: ['大', '字'], after: [[1, ['大']], [2, ['字']]], outside: ['大', '字'] });
    check(['"\\^f0ab\\^f2字"'], [1, 2], { more: ['字'], after: [[1, []], [2, ['字']]], outside: ['字'] });
    check(['"\\^f2字\\^f0b大"'], [1, 2], { more: ['大', '字'], after: [[1, []], [2, ['b', '大', '字']]], outside: ['大', '字'] });
    check(['"\\^f5字"'], [1, 2], { more: ['字'], after: [[1, []], [2, []]], outside: ['字'] });
    check(['"\\^f2字"', '"大"'], [2], { more: ['大', '字'], after: [[2, ['字']]], outside: ['大', '字'] });
  });

  it('gives each character once and by its code point, in all and in after, wherever the strings stand', () => {
    const strings = ['"大\\^f2字 a字"', '"\\^f2大"', '"♥…\\^f2z♥"', '"字"', '"ー\\^f2ア"', '"😀"'];
    const expected: Expected = { more: ['…', '♥', 'ア', 'ー', '大', '字', '😀'], after: [[2, [' ', 'a', 'z', '♥', 'ア', '大', '字']]], outside: ['ー', '大', '字', '😀'] };
    check(strings, [2], expected);
    const random = randomOf(1);
    for (let k = 0; k < 20; k++) check([...strings, ...strings].sort(() => random.below(3) - 1), [2], expected);
  });

  it('wants the kana of PICO-8\'s set only where a literal holds one together with a character outside the set, and then every kana written', () => {
    check(['"イ"', '"アイ"', '"\\^f2イ"', '"字"'], [2], { more: ['字'], after: [[2, []]], outside: ['字'] });
    check(['"イ"', '"\\^f2イ"', '"ア字"'], [2], { more: ['ア', 'イ', '字'], after: [[2, ['イ']]], outside: ['字'] });
    // A character outside the set that has no shape of its own is still one.
    check(['"ア\u{200b}"'], [], { more: ['ア'], after: [], outside: [] });
  });

  it('wants of a string of binary data the characters of PICO-8\'s set that are no control character, ASCII, button or kana', () => {
    const bytes = Array.from({ length: 256 }, (_, b) => b);
    const own = bytes.filter(b => (b >= 16 && b < 32) || (b >= 127 && b < 154 && ![131, 139, 142, 145, 148, 151].includes(b)) || b >= 254);
    check([literal(bytes)], [1], { more: own.map(b => TEXT[b]).sort(byCodePoint), after: [[1, []]], outside: [], styled: true });
  });

  it('wants no character outside the set that has no shape of its own, as a variation selector after a character', () =>
    check(['"字\u{fe0f}♥\u{fe0f}\u{200a}\u{200b}\u{200f}\u{2010}\u{2060}\u{fe00}\u{feff}\u{e0100}\u{e01ef}"'], [],
      { more: ['\u{200a}', '\u{2010}', '♥', '字'], after: [], outside: ['\u{200a}', '\u{2010}', '字'] }));

  it('reads a letter U+1D622 as the A of ASCII', () =>
    check(['"\\^f2\u{1d622}字"'], [2], { more: ['字'], after: [[2, ['A', '字']]], outside: ['字'] }));

  it('reads a literal in single quotes as one in double quotes', () => {
    check(['\'…\''], [2], { more: ['…'], after: [[2, []]], outside: [] });
    check(['\'\\^f2…"\''], [2], { more: ['…'], after: [[2, ['"', '…']]], outside: [] });
  });

  it('reads the body of a literal without its closing quote or bracket, and to its end where that is missing', () => {
    check(['"⁶f2a"', '[==[⁶f2b]==]'], [2], { more: [], after: [[2, ['a', 'b']]], outside: [] });
    check(['"⁶f2字'], [2], { more: ['字'], after: [[2, ['字']]], outside: ['字'] });
    check(['[==[⁶f2大]]\n'], [2], { more: ['大'], after: [[2, [']', '大']]], outside: ['大'] });
    check(['"', '[[', '', '"\\'], [2], { more: [], after: [[2, []]], outside: [] });
  });

  it('is styled where the bytes of a literal, its escapes read, hold 2, or 6 and one of d u i # o x w t p, or 6, - and one of w t p', () => {
    const styled = ['"\\^d1"', '"\\^#"', '"\\#8"', '"\\^i"', '"\\^u"', '"\\^o8ff"', '"\\^x4"', '"\\6i"', '"\\006i"', '"\\x06i"', '"\\z \n \\^i"', '\'\\^\\x69\'', '"⁶i"', '[[⁶i]]', '[=[\n²7]=]', '"\\^i',
      '"\\^w"', '"\\^t"', '"\\^p"', '"\\^-w"', '"\\^-t"', '"\\^-p"', '[[⁶-p]]'];
    const plain = ['"\\^f2"', '"\\a"', '"\\^-i"', '"\\^-u"', '"\\^c7"', '"\\\\^i"', '"\\x6 i"', '"\\^\\"i"', '[[\\^i]]', '[[\\#8]]', '"\\^-"', '"\\-w"'];
    assert.deepEqual([styled, plain].map(strings => strings.map(raw => wants(['"a"', raw], []).styled)), [styled.map(() => true), plain.map(() => false)]);
  });

  it('asks for the code that scales where a literal holds wide, tall or pinball print or its end, and for the styled code then too', () => {
    const literals = ['"\\^w你"', '"\\^t你"', '"\\^p你"', '"你\\^-w"', '"你\\^-p"', '[[⁶t你]]', '"\\^i你"', '"\\^xt你"', '"\\^dp你"', '"\\^-i你"', '"你"'];
    assert.deepEqual(literals.map(raw => [wanted([raw], [1]).styled, wanted([raw], [1]).scaled]),
      [[true, true], [true, true], [true, true], [true, true], [true, true], [true, true], [true, false], [true, false], [true, false], [false, false], [false, false]]);
  });

  it('reads each literal as it stands, also where PICO-8\'s own characters have the bytes of another', () => {
    // ヒ▤に has the bytes of 是, ハ…… those of 吐, and ムなし, at the end of a word, those of 쮥.
    check(['"ヒ▤に"', '"ハ……"'], [], { more: ['…', '▤'], after: [], outside: [] });
    check(['"ヒ▤に"', '"\\^f2ハ……"', '"アイテムなし"', '"ア字"'], [2], { more: [...'…▤しなにアイテハヒム字'], after: [[2, ['…', 'ハ']]], outside: ['字'] });
  });

  it('of the text of a file are those that its lines want as strings of the code, each read once', () => {
    const pieces = ['你', '好', 'é', 'a', ' ', '"', '…', '♥', 'ア', '⬅️', '😀', '\u{200b}', '\\n', '\\^f1', '\\^f2', '\\^f5', '⁶f2', '\\#8', '\\x027', '²7', '\\^i', '\\6w'], random = randomOf(3);
    for (let k = 0; k < 300; k++) {
      const lines = ['ア字', ...Array.from({ length: random.below(5) }, () => Array.from({ length: random.below(6) }, () => pieces[random.below(pieces.length)]).join(''))];
      assert.deepStrictEqual(wanted(literalsOf(lines.join(k % 2 === 0 ? '\n' : '\r\n')), [1, 2]), wanted(lines.map(line => `"${line}"`), [1, 2]), lines.join('|'));
    }
    assert.deepEqual([literalsOf('你好\n\n好你\n'), literalsOf('')], [['"你 好"'], ['""']]);
  });

  it('of a file of JSON are those that its escapes stand for', () => {
    check(literalsOf('{"a": "\\u4f60\\n\\ud83d\\ude00",\n"b": "大\\\\^f2\\u597D"}'), [2], { more: ['大', '你', '好', '😀'].sort(byCodePoint), after: [[2, ['"', '}', '好']]], outside: ['大', '你', '好', '😀'].sort(byCodePoint) });
  });

  it('take in more of them for each font that holds everything, and ask nobody for these', () => {
    const want = wanted(['"好\\^f2大"'], [1, 2]);
    assert.deepStrictEqual(withCharacters(want, ['你', '好', 'A']), { ...want, all: [...ASCII, ...['你', '大', '好'].sort(byCodePoint)] });
  });

  it('are asked of the literals that tell something: those with a backslash, a character under 0x20 or one over 0x7e', () => {
    assert.deepEqual(tellingStrings('a="x" b="你" c="\\^f2x" d="¹"'), ['"你"', '"\\^f2x"', '"¹"']);
    assert.deepEqual(tellingStrings('-- "你"\na=\'~ \' //[[你]]\nb=[[\n~]] c="\t" d="\x7f" e="open 你\nf=[=[你'), ['[[\n~]]', '"\t"', '"\x7f"', '"open 你', '[=[你']);
    assert.deepEqual(['x=1 -- 你好', ''].map(tellingStrings), [[], []]);
  });
});
