import * as assert from 'assert';
import * as fs from 'fs';
import { isSaved, restoreTokens } from '../src/text/byBytes';
import { bytesOf, textOf } from '../src/text/p8scii';
import { asSaved, fixture, randomOf } from './helpers';

// Code as PICO-8 writes it or as its author wrote it, and what the prototype, run against PICO-8, gives for it. known: the
// characters that the cart is known to hold; stays: the lines that stay; saved: whether PICO-8 can have written the code.
interface Case { name: string; code: string; known: string[]; stays: number[]; saved: boolean; back: string }
const CASES: Case[] = JSON.parse(fs.readFileSync(fixture('text/by-bytes.json'), 'utf8'));

const NONE: ReadonlySet<string> = new Set();
const back = (code: string) => restoreTokens(code, NONE, () => false, isSaved(code));

// One condition of the rule each: a text as its author wrote it, the characters known, and what comes back after PICO-8
// saved it, where that is not the whole text again.
type Told = [what: string, text: string, known?: string, back?: string];
// The text is a string of a code that has one in PICO-8's own kana too.
const IN_KANA_CODE: Told[] = [
  ['one character that is known carries 24 kana', `${'あ'.repeat(24)}森`, '森'],
  ['one character that is known does not carry 25 kana', `${'あ'.repeat(25)}森`, '森', `${'あ'.repeat(25)}${asSaved('森')}`],
  ['▥, the last of PICO-8\'s signs before its kana, is no kana', '▥안녕'],
  ['ネ🐱い, with the bytes of ア, is no character, as PICO-8 holds ア as its own', 'ネ🐱い世界'],
  ['ぁ is a kana that PICO-8 lacks and tells a text by itself', 'うわぁ'],
  ['゛ tells a text in kana', 'ヘ♥♥゛ヘ♥♥゛'],
  ['《 is no kana', '《标题》'],
  ['× between two of the first Chinese characters is one', '九×九'],
  ['× between two of the later Chinese characters is one', '銀×金'],
  ['れた between 「 and 」 is no é', '「れた」', 'é'],
  ['れた after ㎏ is no é', '㎏れた', '㎏é'],
  ['れた between （ and ） is no é', '（れた）', 'é'],
  ['a letter with an accent after a capital is one', 'カフェ CAFÉ', 'É'],
  ['a letter with an accent before a small letter is one', 'Écoleへ', 'É'],
  ['れた before a digit is no é', '倒れた5人', '倒人é'],
  ['÷ after a digit is one', '10÷2は?', '÷'],
  ['° after a digit is one', 'かくど45°', '°'],
  ['° before a letter is one', '单位°C'],
  ['the signs from ¡ to ¿ are ones after a quote and a space where they are known', '¡你好! ¯5 ±5 ¶5 ¸5 ¿是?', '¡¯±¶¸¿'],
  ['À, the first letter after them, is none before a digit', 'À5森', 'À森', `${asSaved('À')}5森`],
  ['× after a letter is one', 'HP×ダメージ', '×'],
  ['× after a space is one', 'ダメージ × レベル', '×'],
  ['× after ~ is one', 'HP~×ダメージ', '×'],
  ['× before a capital is one', 'ジャンプ×Z', '×'],
  ['× before a small letter is one', 'ジャンプ×z', '×'],
  ['れ❎ before ！ is no ×', '走れ❎！', '走×！'],
  ['れ❎ between a kana and a Chinese character is no ×', 'とれ❎剣', '×剣'],
  ['れた between ◜ and ◝ is no é', '◜れた◝', 'é'],
  ['˚, of two bytes from 0xcb, counts beside two others as é does', '기온 25˚'],
  ['ア♥, of two bytes from 0xcc, does not', 'ア♥ Да'],
  ['a character that is known is no sigh', '吐', '吐'],
  ['an unknown × beside one Chinese character is none', '剑×5', '', asSaved('剑×5')],
  ['an unknown × beside two Chinese characters is one', '铁剑×5'],
  ['an unknown é beside Chinese characters is none', '开始 café', '', `开始 ${asSaved('café')}`],
  ['an unknown · among Russian letters is one', 'Да·нет'],
  ['two pairs that do not count tell nothing of れた and った', 'カか キき れた った'],
  ['two letters with an accent that are known tell nothing of a third', 'é è à', 'éè', `é è ${asSaved('à')}`],
  ['a letter alone counts where its alphabet makes a word', 'Я и ты'],
  ['a letter of an alphabet that makes none does not', 'Да Δ', '', `Да ${asSaved('Δ')}`],
  ['letters that stand apart make no word', 'オ♪ カ♪'],
  ['letters of two alphabets side by side make none', 'ウ⬆️オ⬇️'],
  ['a gasp of オ… and カ… is no word', 'オ…カ…ア…'],
  ['オおカか, with the bytes of a word, is none beside a kana', 'オおカか ナな'],
  ['a letter that is known counts beside kana', 'ゲームのЯ', 'Я'],
  ['an unknown × in a text with kana is none', '剣と盾×２', '', `剣と盾${asSaved('×')}２`],
  ['an unknown Chinese character beside kana stays where others are known', 'ボスの剣', '盾', `ボスの${asSaved('剣')}`],
  ['オに, with the bytes of Я, is no character beside kana', 'ゲームのオに'],
  ['the first of the emoji is one', 'うずまき🌀'],
  ['one of the last emoji is one', 'どせい🪐'],
  ['a rare Chinese character of four bytes is none of everyday Japanese', 'ボス𠮷', '', `ボス${asSaved('𠮷')}`],
  ['the first character of a row of JIS X 0208 is everyday Japanese', 'ボスの鼻'],
  ['the last character of a row is everyday Japanese', 'ボスの時間'],
  ['a character of row 47 is everyday Japanese', 'ボスの腕'],
  ['a character of row 48 is none', 'ボスの弌', '', `ボスの${asSaved('弌')}`],
  ['ヤよや, with the bytes of U+FFFD, is no character', 'ボスのヤよや'],
];

describe('the text that PICO-8 rewrote, told by its bytes', () => {
  it('has the 62 expected outputs', () => assert.equal(CASES.length, 62));

  for (const { name, code, known, stays, saved, back: expected } of CASES) {
    it(`gives the code expected for "${name}", with the same bytes`, () => {
      const restored = restoreTokens(code, new Set(known), line => stays.includes(line), saved);
      assert.equal(restored, expected);
      assert.deepEqual(bytesOf(restored), bytesOf(code));
    });
  }

  for (const [what, text, known = '', restored = text] of IN_KANA_CODE) {
    it(`takes ${JSON.stringify(text.replace(/あ+/, 'あ…'))} for what it is in a code with kana: ${what}`, () => {
      const code = `x="${text}" y="スコア"`;
      assert.equal(restoreTokens(asSaved(code), new Set(known), () => false, true), `x="${restored}" y="スコア"`);
    });
  }

  it('reads U+FE0E and U+FE0F after a sign or an emoji in a comment', () => {
    for (const selector of ['\u{fe0e}', '\u{fe0f}']) {
      const code = `-- がんばれ❤${selector}\nx="スコア"`;
      assert.equal(restoreTokens(asSaved(code), new Set('❤'), () => false, true), code);
    }
  });

  it('reads words in five alphabets, from the first letter of each to the last, and none in a table in kana', () => {
    const words = ['Άλφα', 'ώρα', 'Ѐ дај', 'џеп', 'Ґанок', 'ґудзик', 'את', 'شيء', 'پیچ', 'ژاکت', 'گل', 'Արև'];
    const tables = ['イはウは', 'カかキき', 'サさシし', 'セせソそ'];
    const codes = [...words, ...tables].map(text => `x="${text}" y="スコア"`);
    assert.deepEqual(codes.map(asSaved).map(back), codes);
  });

  it('reads a text of which a part came back before by what PICO-8 left of it', () => {
    // The characters that stand there tell nothing of × by themselves, do not weigh as kana, and are kana where they are.
    const code = `a="剑${asSaved('×')}盾" b="你好${asSaved('金币')}" c="バー${asSaved('金币')}" d="スコア"`;
    assert.equal(restoreTokens(code, NONE, () => false, true), `a="剑${asSaved('×')}盾" b="你好金币" c="バー${asSaved('金币')}" d="スコア"`);
  });

  describe('in a code that its author went on writing', () => {
    const now = (code: string, known = '') => restoreTokens(code, new Set(known), () => false, false);

    it('restores only a text that can be nothing else', () => {
      // Each in a code of its own. A word of three letters or two characters of three bytes prove it. One character does not,
      // nor do a word of two letters, also beside one character, one letter three times, letters that are known, known
      // characters beside a kana, and a katakana with two signs twice.
      const texts = ['Нет', '暗暗', 'ㄅ', '😀', 'Δ剑', 'Да森', 'Да ааа', 'オに オに オに', '森の城', 'ヘ▥▥ヘ▥▥'];
      assert.deepEqual(texts.map(text => now(`x="${asSaved(text)}"`, '森城Я')), texts.map((text, k) => `x="${k < 2 ? text : asSaved(text)}"`));
    });

    it('counts each sequence once such a text stands there and no kana does, but leaves what holds a character of the author\'s', () => {
      const [start, page, yes] = ['开始', '页', '是'].map(asSaved);
      assert.deepEqual([now(`a="${start}" b="${page}" c="新${yes}"`), now(`a="新${start}" b="${page}"`)],
        [`a="开始" b="页" c="新${yes}"`, `a="新${start}" b="${page}"`]);
    });
  });

  it('reads a code that PICO-8 saved as one without kana where it holds two sequences, one of them none that kana make', () => {
    // Told by a character with a hiragana among its bytes, a word, a character from U+00A0 to ÿ among letters of ASCII, a
    // letter beside one, and a sign in its place.
    const codes = ['a="是" b="否"', 'a="剑×5" b="是"', 'a="Да" b="Я"', 'a="È finita" b="è"', 'a="È OK" b="è"',
      'a="100\u{a0}000 points" b="50\u{a0}000 points"', 'a="OK ÿ" b="ÿ"', 'a="Sí" b="é"', 'a="5×3" b="½"'];
    assert.deepEqual(codes.map(asSaved).map(back), codes);
    assert.equal(back(asSaved('a="开始 café ©" b="是"')), `a="开始 ${asSaved('café ©')}" b="是"`);
  });

  it('leaves the few words in kana of a code that is else in ASCII', () => {
    // るか and ろ█ have the bytes of U+009F and U+0100, on either side of the characters that tell among letters of ASCII.
    const codes = ['a="OK るか" b="OK わに"', 'a="OK ろ█" b="OK わに"', 'a="れい x2" b="れつ"', 'a="るす" b="わに"', 'a="A れい B れつ"',
      'a="ハ♪♪" b="フ♥♥"', 'a="Xケす" b="Zオく"', 'a="OK れ…" b="わに" c="わし"', 'a="é" b="吐"'];
    assert.deepEqual(codes.map(asSaved).map(back), codes.map(asSaved));
  });

  describe('with another TextDecoder in the runtime', () => {
    // Runs with the module loaded anew, as where the extension starts in such a runtime.
    function inRuntime(decoder: typeof TextDecoder, run: (restore: (text: string) => string) => void): void {
      const real = globalThis.TextDecoder, file = require.resolve('../src/text/byBytes'), loaded = require.cache[file];
      delete require.cache[file];
      globalThis.TextDecoder = decoder;
      try {
        const { restoreTokens: anew } = require(file) as typeof import('../src/text/byBytes');
        run(text => anew(asSaved(`"${text}"`), NONE, () => false, true).slice(1, -1));
      } finally {
        globalThis.TextDecoder = real;
        require.cache[file] = loaded;
      }
    }

    it('reads the characters of everyday Japanese once, at the first text that asks for them', () => {
      let reads = 0;
      class Counting extends TextDecoder { constructor(label?: string) { super(label); if (label === 'euc-jp') reads++; } }
      inRuntime(Counting, restore => {
        const counts = ['你好', 'ボスの剣', 'ゲームの盾'].map(text => [restore(text), reads]);
        assert.deepEqual(counts, [['你好', 0], ['ボスの剣', 1], ['ゲームの盾', 1]]);
      });
    });

    it('takes every sign, Chinese character and full-width form for one of them where EUC-JP cannot be read', () => {
      class Without extends TextDecoder { constructor(label?: string) { if (label === 'euc-jp') throw new RangeError(label); super(label); } }
      inRuntime(Without, restore => assert.equal(restore('ボス→時々鹍！10㎏'), `ボス→時々鹍！10${asSaved('㎏')}`));
    });
  });

  it('takes a code for one that PICO-8 can have written where it holds no character outside PICO-8\'s set, in a string, a comment or anywhere else', () => {
    assert.deepEqual(['x="ヒ▤に" -- おわり ♥⬅️\nなまえ=1', '', 'x="是"', 'x=1 -- 是', '是=1'].map(isSaved), [true, true, false, false, false]);
  });

  it('restores the whole code that PICO-8 saved, and changes nothing of the code before the save', () => {
    const luaOf = (name: string) => {
      const lines = fs.readFileSync(fixture(`text/${name}`), 'utf8').split('\n');
      return lines.slice(lines.indexOf('__lua__') + 1).join('\n');
    };
    const before = luaOf('saved-before.p8');
    assert.deepEqual([back(luaOf('saved-after.p8')), back(before)], [before, before]);
  });

  it('leaves a string in which an arrow and a U+FE0F would join into one of PICO-8\'s characters', () => {
    // Each of these, followed by U+FE0F, is one character of PICO-8's set, whose one byte would stand for six or seven.
    for (const arrow of ['\u{2b05}', '\u{2b06}', '\u{2b07}', '\u{27a1}', '\u{1f17e}']) {
      const joined = `"${asSaved(arrow)}${asSaved('\u{fe0f}')}"`;
      assert.equal(back(`x=${joined} y=${asSaved('"你好"')}`), `x=${joined} y="你好"`);
    }
  });

  it('keeps the bytes of 2,000 random strings, whatever is known, whichever lines stay and whoever wrote the code', () => {
    // Any byte, and the UTF-8 of characters outside PICO-8's set, the arrows and U+FE0F among them.
    const chars = ['你', '字', 'ゲ', 'é', '·', '\u{2b05}', '\u{27a1}', '\u{1f17e}', '\u{fe0f}'].map(bytesOf);
    const random = randomOf(48);
    const restored = { saved: 0, written: 0 };
    for (let k = 0; k < 2000; k++) {
      const of = [0, 0.2, 0.7][k % 3];
      const bytes = Array.from({ length: random.below(40) }, () => (random.chance(of) ? chars[random.below(chars.length)] : [random.below(256)])).flat();
      const code = `x="${textOf(bytes)}`, first = random.below(4), known = new Set(random.chance(0.5) ? ['é', '字'] : []);
      for (const saved of [true, false]) {
        const now = restoreTokens(code, known, line => line === first, saved);
        assert.deepEqual(bytesOf(now), bytesOf(code), `string ${k}: ${JSON.stringify(code)}`);
        if (now !== code) restored[saved ? 'saved' : 'written']++;
      }
    }
    assert.ok(restored.saved > 400 && restored.written > 400, JSON.stringify(restored));
  });
});
