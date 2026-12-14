import * as assert from 'assert';
import * as fs from 'fs';
import { perhaps, restoreToken, restoreTokens } from '../src/text/byBytes';
import { bytesOf, textOf } from '../src/text/p8scii';
import { asSaved, fixture, randomOf } from './helpers';

// Code rewritten as PICO-8 writes it, and what the prototype, run against PICO-8, gives for it: known, the characters that
// the cart is known to hold; stays, the lines that stay. perhaps: the characters of a string that restoreToken leaves.
interface Fixture {
  cases: { name: string; code: string; known: string[]; stays: number[]; back: string }[];
  perhaps: { text: string; chars: string[] }[];
}
const { cases: CASES, perhaps: PERHAPS }: Fixture = JSON.parse(fs.readFileSync(fixture('text/by-bytes.json'), 'utf8'));

const NONE: ReadonlySet<string> = new Set();
const back = (code: string) => restoreTokens(code, NONE, () => false);

describe('the text that PICO-8 rewrote, told by its bytes', () => {
  it('has the 11 expected outputs for code and the 6 for strings', () => assert.deepEqual([CASES.length, PERHAPS.length], [11, 6]));

  for (const { name, code, known, stays, back: expected } of CASES) {
    it(`gives the code expected for "${name}", with the same bytes`, () => {
      const restored = restoreTokens(code, new Set(known), line => stays.includes(line));
      assert.equal(restored, expected);
      assert.deepEqual(bytesOf(restored), bytesOf(code));
    });
  }

  it('gives the characters that a string may hold where its bytes alone do not settle it, and none where they do', () => {
    for (const { text, chars } of PERHAPS) {
      assert.deepEqual(perhaps(text), chars, text);
      assert.deepEqual(bytesOf(restoreToken(text, NONE)), bytesOf(text), text);
    }
  });

  it('restores the code that PICO-8 saved, but for a line of its own kana with one character outside its set, and changes nothing of the code before the save', () => {
    const luaOf = (name: string) => {
      const lines = fs.readFileSync(fixture(`text/${name}`), 'utf8').split('\n');
      return lines.slice(lines.indexOf('__lua__') + 1);
    };
    const before = luaOf('saved-before.p8'), after = luaOf('saved-after.p8');
    assert.deepEqual(back(after.join('\n')).split('\n'), before.map((line, k) => (line.startsWith('t=') ? after[k] : line)));
    assert.equal(back(before.join('\n')), before.join('\n'));
  });

  it('leaves a string in which an arrow and a U+FE0F would join into one of PICO-8\'s characters, and says that it may hold the two', () => {
    // Each of these, followed by U+FE0F, is one character of PICO-8's set, whose one byte would stand for six or seven.
    for (const arrow of ['\u{2b05}', '\u{2b06}', '\u{2b07}', '\u{27a1}', '\u{1f17e}']) {
      const joined = `"${asSaved(arrow)}${asSaved('\u{fe0f}')}"`, code = `x=${joined} y=${asSaved('"你好"')}`;
      assert.deepEqual([back(code), perhaps(joined)], [`x=${joined} y="你好"`, [arrow, '\u{fe0f}']]);
    }
  });

  it('keeps the bytes of 2,000 random strings, whatever is known and whichever lines stay', () => {
    // Any byte, and the UTF-8 of characters outside PICO-8's set, the arrows and U+FE0F among them.
    const chars = ['你', '字', 'ゲ', 'é', '·', '\u{2b05}', '\u{27a1}', '\u{1f17e}', '\u{fe0f}'].map(bytesOf);
    const random = randomOf(48);
    let restored = 0;
    for (let k = 0; k < 2000; k++) {
      const of = [0, 0.2, 0.7][k % 3];
      const bytes = Array.from({ length: random.below(40) }, () => (random.chance(of) ? chars[random.below(chars.length)] : [random.below(256)])).flat();
      const code = `x="${textOf(bytes)}`, first = random.below(4);
      const now = restoreTokens(code, new Set(random.chance(0.5) ? ['é', '字'] : []), line => line === first);
      assert.deepEqual(bytesOf(now), bytesOf(code), `string ${k}: ${JSON.stringify(code)}`);
      if (now !== code) restored++;
    }
    assert.ok(restored > 500, `${restored} strings changed`);
  });
});
