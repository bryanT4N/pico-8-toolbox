import * as assert from 'assert';
import { tellingStrings, wanted } from '../src/text/characters';
import { literal, TEXT } from '../src/text/p8scii';
import { asSaved, randomOf } from './helpers';

const ASCII = Array.from({ length: 95 }, (_, k) => String.fromCharCode(32 + k));
const byCodePoint = (a: string, b: string) => a.codePointAt(0)! - b.codePointAt(0)!;

interface Expected { more: string[]; after: [number, string[]][]; outside: string[]; styled?: boolean }

// What the literals want, with outside by code point. known: the characters that the generated file holds.
function wants(strings: string[], codes: number[], known = '') {
  const { styled, all, after, outside } = wanted(strings, codes, new Set(known));
  return { styled, all, after: [...after], outside: [...outside].sort(byCodePoint) };
}

// strings: the literals as they are written. more: the characters of all after the 95 of ASCII.
function check(strings: string[], codes: number[], expected: Expected, known = ''): void {
  assert.deepEqual(wants(strings, codes, known),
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

  it('is styled where the bytes of a literal, its escapes read, hold 2, or 6 and one of d u i # o x', () => {
    const styled = ['"\\^d1"', '"\\^#"', '"\\#8"', '"\\^i"', '"\\^u"', '"\\^o8ff"', '"\\^x4"', '"\\6i"', '"\\006i"', '"\\x06i"', '"\\z \n \\^i"', '\'\\^\\x69\'', '"⁶i"', '[[⁶i]]', '[=[\n²7]=]', '"\\^i'];
    const plain = ['"\\^f2"', '"\\^w"', '"\\a"', '"\\^-i"', '"\\^c7"', '"\\\\^i"', '"\\x6 i"', '"\\^\\"i"', '[[\\^i]]', '[[\\#8]]'];
    assert.deepEqual([styled, plain].map(strings => strings.map(raw => wants(['"a"', raw], []).styled)), [styled.map(() => true), plain.map(() => false)]);
  });

  it('wants of Japanese that PICO-8 never rewrote only what is written, where a katakana and the hiragana after it have the bytes of a character', () => {
    // ムなし has the bytes of 쮥 and フかう those of 矜, which the game would draw in their place once a font held it.
    check(['"アイテムなし"', '"ナイフかう"'], [], { more: [], after: [], outside: [] });
    check(['"アイテムなし"', '"\\^f2ゲームにもどる"'], [2], { more: [...'しどなにもるアイゲテムー'], after: [[2, [...'どにもるゲムー']]], outside: ['ど', 'ゲ', 'ー'] });
  });

  describe('of a text that PICO-8 rewrote', () => {
    it('are those of the text, also the ones outside PICO-8\'s set, where its bytes tell it', () => {
      const strings = ['"你好，世界"', '"\\^f2生命·3 ♥"', '[[第一行\n第二行]]'];
      const saved = strings.map(asSaved);
      assert.ok(saved.every((string, k) => string !== strings[k]));
      assert.deepEqual(wants(saved, [1, 2]), wants(strings, [1, 2]));
      check([asSaved('"\\^f2你好，世界"')], [2],
        { more: ['世', '你', '好', '界', '，'], after: [[2, ['世', '你', '好', '界', '，']]], outside: ['世', '你', '好', '界', '，'] });
    });

    it('are a single character as well, and none of PICO-8\'s own that make it up, but that one is among those outside the set only where the developer wrote it too or the generated file holds it', () => {
      check([asSaved('"是"')], [2], { more: ['是'], after: [[2, []]], outside: [] });
      check([asSaved('"a\\^f2是"')], [2], { more: ['是'], after: [[2, ['是']]], outside: [] });
      check([asSaved('"是"'), '"是"', `"是${asSaved('是')}"`], [], { more: ['是'], after: [], outside: ['是'] });
      check([asSaved('"a\\^f2是"')], [2], { more: ['是'], after: [[2, ['是']]], outside: ['是'] }, '是');
    });

    it('are those of the text in all and after where the text holds kana of PICO-8\'s set, whose rule counts such a character', () => {
      check(['"スタート"', '"\\^f2タ"'], [2], { more: ['ス', 'タ', 'ト', 'ー'], after: [[2, ['タ']]], outside: ['ー'] });
      for (const strings of [['"スタート"', '"\\^f2スタート"'], ['"買う"', '"\\^f2おかね"'], ['"ヒ"', '"是"']]) {
        const { all, after } = wants(strings, [2]), saved = wants(strings.map(asSaved), [2]);
        assert.deepEqual([saved.all, saved.after], [all, after], strings.join(' '));
      }
    });

    it('are those of the text among many of PICO-8\'s kana, where it holds a kana that PICO-8 lacks or a character that the generated file holds', () => {
      const start = ['"はじめから"', '"\\^f2おかねがない"'], forest = ['"\\^f2森のおくへ"'], potions = ['"\\^f2ポーション×3"'];
      check(start, [2], { more: [...'いおかがじなねはめら'], after: [[2, [...'いおかがなね']]], outside: ['が', 'じ'] });
      check(forest, [2], { more: [...'おくのへ森'], after: [[2, [...'おくのへ森']]], outside: ['森'] });
      check(potions, [2], { more: [...'×シポョンー'], after: [[2, [...'3×シポョンー']]], outside: ['×', 'ポ', 'ー'] });
      assert.deepEqual([wants(start.map(asSaved), [2]), wants(forest.map(asSaved), [2], '森'), wants(potions.map(asSaved), [2], '×')],
        [wants(start, [2]), wants(forest, [2]), wants(potions, [2])]);
    });

    it('leave out such a character that has no shape of its own', () =>
      // A heart deleted in PICO-8 from between an arrow and its U+FE0F: their bytes side by side would read as one character.
      check([`"${asSaved('\u{2b05}')}${asSaved('\u{fe0f}')}"`], [], { more: ['\u{2b05}'], after: [], outside: [] }));
  });

  it('are asked of the literals that tell something: those with a backslash, a character under 0x20 or one over 0x7e', () => {
    assert.deepEqual(tellingStrings('a="x" b="你" c="\\^f2x" d="¹"'), ['"你"', '"\\^f2x"', '"¹"']);
    assert.deepEqual(tellingStrings('-- "你"\na=\'~ \' //[[你]]\nb=[[\n~]] c="\t" d="\x7f" e="open 你\nf=[=[你'), ['[[\n~]]', '"\t"', '"\x7f"', '"open 你', '[=[你']);
    assert.deepEqual(['x=1 -- 你好', ''].map(tellingStrings), [[], []]);
  });
});
