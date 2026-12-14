import * as assert from 'assert';
import * as fs from 'fs';
import { bytesOf, literal, literalBytes, read, TEXT, textOf } from '../src/text/p8scii';
import { fixture, randomOf } from './helpers';

// The lines of a cart's __lua__ section, joined by line feeds.
function luaOf(name: string): string {
  const lines = fs.readFileSync(fixture(`text/${name}`), 'utf8').split('\n');
  return lines.slice(lines.indexOf('__lua__') + 1).join('\n');
}

describe('PICO-8 characters', () => {
  it('holds the texts that PICO-8 writes for its 256 bytes', () =>
    assert.deepEqual(TEXT, JSON.parse(fs.readFileSync(fixture('text/p8scii.json'), 'utf8'))));

  it('reads a text as PICO-8 does: its own characters as their bytes, the letters U+1D622 to U+1D63B as A to Z, any other character as UTF-8', () => {
    const items = read('a你⬅️❎¹\u{1d622}…');
    assert.deepEqual(items.map(item => item.text), ['a', '你', '⬅️', '❎', '¹', '\u{1d622}', '…']);
    assert.deepEqual(items.map(item => item.bytes), [[97], [228, 189, 160], [139], [151], [1], [65], [144]]);
    assert.deepEqual(items.map(item => item.own), [false, false, true, true, true, true, true]);
  });

  it('reads a control character of ASCII and a button without its variation selector as characters of their own UTF-8', () => {
    const items = read('\n⬅');
    assert.deepEqual(items.map(item => item.bytes), [[10], [0xe2, 0xac, 0x85]]);
    assert.deepEqual(items.map(item => item.own), [false, false]);
  });

  it('gives back the bytes of the text of every byte, alone and all in a row', () => {
    for (let b = 0; b < 256; b++) assert.deepEqual(bytesOf(textOf([b])), [b], `byte ${b}`);
    const all = Array.from({ length: 256 }, (_, b) => b);
    assert.deepEqual(bytesOf(textOf(all)), all);
  });

  it('gives the bytes of each character whatever stands beside it', () => {
    const random = randomOf(44), few = ['a', '\0', '\n', '"', '⬇️', '⬇', '\ufe0f', '🅾️', '🅾', '🐱', 'あ', '好', '\u{1d622}', 'é', '¹'];
    for (let k = 0; k < 200; k++) {
      const text = Array.from({ length: random.below(30) }, () => few[random.below(few.length)]).join('');
      assert.deepEqual(bytesOf(text), read(text).flatMap(item => item.bytes), JSON.stringify(text));
    }
  });

  it('holds the same bytes for the code of a cart before and after PICO-8 saved it', () => {
    const before = luaOf('saved-before.p8'), after = luaOf('saved-after.p8');
    assert.notEqual(after, before);
    assert.deepEqual(bytesOf(after), bytesOf(before));
  });

  it('writes bytes as a string literal of PICO-8 that escapes only 0, 10, 13, 34 and 92', () => {
    assert.equal(literal([0, 49, 10, 13, 34, 92, 228]), '"\\0001\\n\\r\\"\\\\ノ"');
    assert.equal(literal([0, 97]), '"\\0a"');
  });

  it('reads the bytes back from every literal that it writes, zeros before digits among them', () => {
    const random = randomOf(43), few = [0, 48, 57, 10, 13, 34, 92, 110, 114, 128, 139];
    const drawn = Array.from({ length: 400 }, (_, k) => Array.from({ length: random.below(40) }, () => (k % 2 ? random.below(256) : few[random.below(few.length)])));
    for (const bytes of [[], Array.from({ length: 256 }, (_, b) => b), [0], [0, 48], [0, 0, 49], ...drawn]) {
      assert.deepEqual(literalBytes(literal(bytes)), Uint8Array.from(bytes), literal(bytes));
    }
  });

  it('reads no bytes from a text that it would not write so', () => {
    const others = ['', '"', 'a', '"a', 'a"', '\'a\'', '[[a]]', '"a"b"', '"a" ', '"\\"', '"\\q"', '"\\1"', '"\\000"', '"\\00"', '"\n"', '"你"', '"\u{1d622}"'];
    assert.deepEqual(others.map(literalBytes), others.map(() => undefined));
  });
});
