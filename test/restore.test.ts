import * as assert from 'assert';
import * as fs from 'fs';
import { bytesOf, read, textOf } from '../src/text/p8scii';
import { merge, restore } from '../src/text/restore';
import { fixture, randomOf } from './helpers';

// The lines of a cart's __lua__ section, joined by line feeds.
function luaOf(name: string): string {
  const lines = fs.readFileSync(fixture(`text/${name}`), 'utf8').split('\n');
  return lines.slice(lines.indexOf('__lua__') + 1).join('\n');
}

// What PICO-8 writes for a text: every character by its bytes, each byte from 0x80 up as PICO-8's own character.
const asSaved = (text: string) => read(text).map(item => (item.bytes.length > 1 ? textOf(item.bytes) : item.text)).join('');
const sameBytes = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((value, k) => value === b[k]);

// The four arrows and U+1F17E, each of which, followed by U+FE0F, is one character of PICO-8's set.
const ARROWS = ['\u{2b05}', '\u{2b06}', '\u{2b07}', '\u{27a1}', '\u{1f17e}'];
// Whether the bytes hold the UTF-8 of an arrow alone followed by that of U+FE0F, which written back as characters would
// read as one byte.
function joinsArrow(bytes: readonly number[]): boolean {
  const hex = (of: readonly number[]) => ` ${of.map(byte => byte.toString(16).padStart(2, '0')).join(' ')} `;
  const held = hex(bytes);
  return ARROWS.some(arrow => held.includes(hex([...bytesOf(arrow), ...bytesOf('\u{fe0f}')])));
}

// A cart with binary data in a string and kana of PICO-8's own set, which the bytes alone cannot tell from text (q9e.js).
const CART = `-- 数据与文字
d="ハ♥♥ノ♥♥ム★▒ケ⬇️░ハなし"
t="ゲームのなかで ハなし"
s="生命 ♥♥♥ 第 3 关"
print(s,3,2,7)
print(t,3,20,7)
`;

describe('the text after a save by PICO-8', () => {
  const before = luaOf('saved-before.p8'), saved = luaOf('saved-after.p8');

  it('expects of a save what PICO-8 0.2.7 wrote: every character outside its set as its bytes, each a character of PICO-8\'s own', () => {
    assert.equal(asSaved(before), saved);
  });

  it('restores by the bytes alone the code that PICO-8 saved, and changes nothing in the code before the save', () => {
    assert.deepStrictEqual([restore(saved) === before, restore(before) === before], [true, true]);
  });

  it('brings the text back whole after a save without a change in PICO-8', () => {
    assert.equal(merge(before, saved), before);
  });

  it('brings binary data and kana back as written, where the bytes alone cannot tell them', () => {
    const savedCart = asSaved(CART);
    const byBytes = restore(savedCart).split('\n'), written = CART.split('\n');
    assert.equal(merge(CART, savedCart), CART);
    assert.deepStrictEqual([byBytes[1] === written[1], byBytes[2] === written[2]], [false, false]);
  });

  it('brings back what PICO-8 left alone after changes there, and keeps what was typed there, with the bytes of the saved text', () => {
    // A line changed at both ends around Chinese, a line typed anew with PICO-8's own characters, a line removed, a number
    // changed, as PICO-8's editor makes them.
    const edited = asSaved(CART).split('\n');
    edited[3] = edited[3].replace('s=', 'msg=') + '..""';
    edited[4] = 'print(msg,3,2,8)';
    edited.splice(5, 1, 'x="ハ♥♥" -- typed in pico-8');
    const now = edited.join('\n');
    const want = CART.split('\n');
    want[3] = 'msg="生命 ♥♥♥ 第 3 关"..""';
    want[4] = 'print(msg,3,2,8)';
    want.splice(5, 1, 'x="ハ♥♥" -- typed in pico-8');
    const merged = merge(CART, now);
    assert.deepStrictEqual([merged, bytesOf(merged)], [want.join('\n'), bytesOf(now)]);
  });

  it('keeps a character of which PICO-8\'s editor removed a byte as PICO-8 wrote it', () => {
    const cutNow = asSaved('s="你好"').replace('や', '');
    assert.equal(merge('s="你好"', cutNow), cutNow.replace(asSaved('好'), '好'));
  });

  it('leaves a text changed outside PICO-8 as it is, and a text merged with itself', () => {
    const typed = CART.replace('第 3 关', '第 4 关：风之谷');
    assert.deepStrictEqual([merge(CART, typed), merge(CART, CART)], [typed, CART]);
  });

  it('keeps a line restored by hand, brings back a line that PICO-8 rewrote since, and does not turn a text restored by hand back', () => {
    const lines = CART.split('\n');
    const was = [lines[0], asSaved(lines[3]), lines[4]].join('\n'), is = [asSaved(lines[0]), lines[3], lines[4]].join('\n');
    assert.equal(merge(was, is), [lines[0], lines[3], lines[4]].join('\n'));
    assert.equal(merge(asSaved(CART), CART), CART);
  });

  it('reads PICO-8\'s own letters and control characters as one byte each', () => {
    assert.equal(bytesOf('\u{1d622}\u{b9}\u{2076}f1').join(','), '65,1,6,102,49');
  });

  it('does not join an arrow and a U+FE0F that PICO-8 brought together into one of its characters, and brings the line beside it back', () => {
    // In PICO-8, the heart deleted from between the arrow and its U+FE0F: e2 ac 85 ef b8 8f are left.
    const arrows = 's="你好"\nprint("\u{2b05}\u{2764}\u{fe0f}")', arrowsNow = asSaved(arrows).replace(asSaved('\u{2764}'), '');
    const arrowsWant = `s="你好"\n${arrowsNow.split('\n')[1]}`;
    assert.deepStrictEqual(bytesOf(arrowsNow.split('\n')[1]).slice(7, 13), [0xe2, 0xac, 0x85, 0xef, 0xb8, 0x8f]);
    assert.deepStrictEqual([merge(arrows, arrowsNow), restore(arrowsNow)], [arrowsWant, arrowsWant]);
  });

  it('keeps the 6 or 7 bytes of each arrow and of U+1F17E before a U+FE0F', () => {
    const joined = ARROWS.map(first => asSaved(first) + asSaved('\u{fe0f}'));
    assert.deepStrictEqual(joined.map(text => bytesOf(text).length), [6, 6, 6, 6, 7]);
    assert.deepStrictEqual(joined.map(text => bytesOf(restore(text))), joined.map(text => bytesOf(text)));
  });

  it('leaves a pair of lines too long to compare as PICO-8 saved it, and merges texts too long to pair by their lines each line with the one at its place', () => {
    // 2,001 characters of 3 bytes each: 6,003 × 6,003 bytes are over 4,000,000.
    const long = '字'.repeat(2001), changed = asSaved(long).replace('ハ', 'ノ');
    const head = 's="你好"';
    // The texts are compared as a whole, so that a failure does not print them.
    const merged = merge(`${head}\n${long}`, `${asSaved(head)}\n${changed}`).split('\n');
    assert.deepStrictEqual([merged.length, merged[0], merged[1] === changed], [2, head, true]);
    // 2,001 × 2,001 lines are over 4,000,000. Lines of the same bytes in the same places still pair; a line put in at the
    // start leaves each line merged with the one at its place, which writes another character, so that each keeps the
    // saved text.
    const chars = ['你', '好', '字'];
    const many = Array.from({ length: 2001 }, (_, k) => `-- ${chars[k % 3]}`), savedMany = many.map(asSaved);
    const moved = ['x=1', ...savedMany.slice(0, 2000)].join('\n');
    assert.deepStrictEqual([merge(many.join('\n'), savedMany.join('\n')) === many.join('\n'), merge(many.join('\n'), moved) === moved], [true, true]);
  });

  it('keeps the bytes of the text that PICO-8 saved for 200 random pairs of texts', () => {
    const random = randomOf(14);
    const pieces = ['你', '好', '字', '界', 'ゲ', 'ア', 'か', 'ノ', 'ハ', 'や', '♥', '⬅️', '…', '▒', '¹', 'a', ' ', '"', '=', '\n', ...ARROWS, '\u{fe0f}',
      asSaved('你'), asSaved('界'), asSaved('ゲ')];
    const text = (length: number) => Array.from({ length }, () => pieces[random.below(pieces.length)]).join('');
    // PICO-8's save of a text, then edits there: items removed, and pieces put in.
    const edited = (from: string) => read(asSaved(from)).flatMap(item => {
      if (random.chance(0.1)) return [];
      return random.chance(0.1) ? [item.text, pieces[random.below(pieces.length)]] : [item.text];
    }).join('');
    let restored = 0;
    for (let k = 0; k < 200; k++) {
      const a = text(random.below(40)), b = random.chance(0.7) ? edited(a) : text(random.below(40));
      const merged = merge(a, b);
      assert.deepStrictEqual(bytesOf(merged), bytesOf(b), `pair ${k}: ${JSON.stringify([a, b])}`);
      if (merged !== b) restored++;
    }
    // Most of the pairs of a save bring characters back, so that the bytes are kept by texts that change.
    assert.ok(restored > 100, `${restored} pairs changed`);
  });

  it('keeps the bytes of 2,000 random texts through merge and restore, many of which hold an arrow alone before a U+FE0F', () => {
    // As q9e.js: before, the pieces as characters, half the time with a heart between each two; now, what PICO-8 holds
    // of the pieces alone, each piece by its own bytes, as after the hearts were deleted in PICO-8's editor, and a third
    // of the time with one to three more bytes cut out.
    const pieces = ['你', '好', ...ARROWS, '\u{fe0f}', '⬅️', '🅾️', 'ハ', '♥', 'a', ' ', '"', '\n'];
    const random = randomOf(7);
    let joins = 0;
    for (let round = 0; round < 2000; round++) {
      const chosen = Array.from({ length: 1 + random.below(10) }, () => pieces[random.below(pieces.length)]);
      const text = chosen.join(random.below(2) === 1 ? '\u{2764}' : '');
      let bytes = chosen.flatMap(piece => bytesOf(piece));
      if (random.below(3) === 0) {
        const at = random.below(bytes.length + 1);
        bytes = [...bytes.slice(0, at), ...bytes.slice(at + 1 + random.below(3))];
      }
      const now = textOf(bytes);
      if (joinsArrow(bytes)) joins++;
      const kept = [bytesOf(now), bytesOf(merge(text, now)), bytesOf(restore(now))].every(held => sameBytes(held, bytes));
      assert.ok(kept, `round ${round}: ${JSON.stringify([text, now])}`);
    }
    assert.ok(joins > 100, `${joins} texts hold an arrow alone before a U+FE0F`);
  });

  it('keeps the bytes of 200 random texts of bytes in PICO-8\'s saved form', () => {
    const random = randomOf(15);
    // The UTF-8 of characters outside PICO-8's set alone, the arrows and U+FE0F among them, a line feed, two of PICO-8's
    // buttons, and any byte.
    const chunks = [...['你', '字', 'ゲ', 'é', ...ARROWS, '\u{fe0f}'].map(char => bytesOf(char)), [10], [0x8b], [0x83]];
    let restored = 0, joins = 0;
    for (let k = 0; k < 200; k++) {
      const bytes = Array.from({ length: random.below(30) }, () => (random.chance(0.3) ? [random.below(256)] : chunks[random.below(chunks.length)])).flat();
      const text = textOf(bytes), back = restore(text);
      assert.deepStrictEqual([bytesOf(text), bytesOf(back)], [bytes, bytes], `text ${k}: ${JSON.stringify(text)}`);
      if (back !== text) restored++;
      if (joinsArrow(bytes)) joins++;
    }
    assert.ok(restored > 100 && joins > 20, `${restored} texts changed, ${joins} hold an arrow alone before a U+FE0F`);
  });
});
