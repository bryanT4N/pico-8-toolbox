import * as assert from 'assert';
import * as fs from 'fs';
import { bytesOf, read, textOf } from '../src/text/p8scii';
import { merge, restore, wholeLines } from '../src/text/restore';
import { asSaved, fixture, randomOf } from './helpers';
import type { Random } from './helpers';

// The lines of a cart's __lua__ section, joined by line feeds.
function luaOf(name: string): string {
  const lines = fs.readFileSync(fixture(`text/${name}`), 'utf8').split('\n');
  return lines.slice(lines.indexOf('__lua__') + 1).join('\n');
}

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

  describe('a long line and a long text', () => {
    // 10,000 Chinese characters, 30,000 bytes, each of them next to others than itself.
    const hanzi = Array.from({ length: 10000 }, (_, k) => String.fromCodePoint(0x4e00 + (k * 7919) % 20000));
    const line = (chars: readonly string[]) => `t="${chars.join('')}"`, long = line(hanzi);

    // The texts are compared as a whole, so that a failure does not print them.
    it('brings back whole a line of 30,000 bytes that PICO-8 saved without a change', () => {
      assert.ok(merge(long, asSaved(long)) === long);
    });

    it('brings back a line of 30,000 bytes but for the character that PICO-8\'s editor changed', () => {
      // The first byte of a character changed in PICO-8, as ハ typed over ノ: the three are the UTF-8 of another character.
      const at = hanzi.findIndex(char => asSaved(char).startsWith('ノ')), changed = hanzi.slice();
      changed[at] = asSaved(hanzi[at]).replace('ノ', 'ハ');
      const typed = hanzi.slice();
      typed[5000] = 'x';
      assert.deepStrictEqual([merge(long, asSaved(line(changed))) === line(changed), merge(long, asSaved(line(typed))) === line(typed)], [true, true]);
    });

    it('brings back a line of 30,000 bytes but for its first and its last character, which PICO-8\'s editor changed', () => {
      const changed = hanzi.slice();
      changed[0] = 'x';
      changed[9999] = 'y';
      assert.ok(merge(long, asSaved(line(changed))) === line(changed));
    });

    it('brings back a text of 2,500 lines with a line put in near its start and a line changed near its end', () => {
      const lines = Array.from({ length: 2500 }, (_, k) => `s${k}="${hanzi[k]}${hanzi[k + 1]} ${k}"`), edited = lines.slice();
      edited.splice(3, 0, 'x=1');
      edited[2400] = edited[2400].replace('s2399=', 'q=');
      assert.ok(merge(lines.join('\n'), asSaved(edited.join('\n'))) === edited.join('\n'));
    });

    it('brings back in a line of 30,000 bytes that differs everywhere from the line before the characters that the line before held, and no other', () => {
      // About half of the characters of the other line are characters of the line before.
      const otherChars = hanzi.map((_, k) => String.fromCodePoint(0x4e00 + (k * 104729 + 17) % 20000)).reverse(), held = new Set(hanzi);
      const want = line(otherChars.map(char => (held.has(char) ? char : asSaved(char))));
      assert.ok(merge(long, asSaved(line(otherChars))) === want);
      assert.ok(otherChars.filter(char => held.has(char)).length > 4000 && otherChars.filter(char => !held.has(char)).length > 4000);
    });

    // Lines of a text of the length, each with two Chinese characters.
    const textLines = (length: number) => Array.from({ length }, (_, k) => `s${k}="${hanzi[k]}${hanzi[k + 1]} ${k}"`);

    it('brings back a block of 1,500 lines of 1,800 that PICO-8\'s editor commented out at its place', () => {
      const lines = textLines(1800), edited = lines.map((line, k) => (k >= 150 && k < 1650 ? `--${line}` : line));
      assert.ok(merge(lines.join('\n'), asSaved(edited.join('\n'))) === edited.join('\n'));
    });

    it('brings back all the lines of a text of 3,000 that PICO-8\'s editor commented out', () => {
      // No line kept its bytes, so no line pairs and every line is a changed line of one run.
      const lines = textLines(3000), edited = lines.map(line => `--${line}`);
      assert.ok(merge(lines.join('\n'), asSaved(edited.join('\n'))) === edited.join('\n'));
    });

    it('brings back in a text of 3,000 lines every second line of which PICO-8\'s editor replaced the lines left, and the characters of the text in the lines put in', () => {
      // The pairing of the lines gives up: the lines differ at 3,000 places.
      const lines = textLines(3000), edited = lines.map((line, k) => (k % 2 === 1 ? `r${k}="${hanzi[k + 1]}"` : line));
      assert.ok(merge(lines.join('\n'), asSaved(edited.join('\n'))) === edited.join('\n'));
    });
  });

  it('pairs the lines of 3,000 random texts under the table\'s bound as a longest common subsequence, and takes the lines that no pair holds as Ruling 26 says', () => {
    // pairs as it was before the search, as the reference for the lines of a text: the pairs of a longest common
    // subsequence of two lists, after the common start and end are set aside.
    function pairsBefore<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): [number, number][] {
      let s = 0, ea = a.length, eb = b.length;
      while (s < ea && s < eb && same(a[s], b[s])) s++;
      while (ea > s && eb > s && same(a[ea - 1], b[eb - 1])) {
        ea--;
        eb--;
      }
      const n = ea - s, m = eb - s, out: [number, number][] = [];
      for (let i = 0; i < s; i++) out.push([i, i]);
      if (n > 0 && m > 0) {
        const width = m + 1, t = new Uint32Array((n + 1) * width);
        for (let i = n - 1; i >= 0; i--) {
          for (let j = m - 1; j >= 0; j--) {
            t[i * width + j] = same(a[s + i], b[s + j]) ? t[(i + 1) * width + j + 1] + 1 : Math.max(t[(i + 1) * width + j], t[i * width + j + 1]);
          }
        }
        for (let i = 0, j = 0; i < n && j < m;) {
          if (same(a[s + i], b[s + j])) {
            out.push([s + i, s + j]);
            i++;
            j++;
          } else if (t[(i + 1) * width + j] >= t[i * width + j + 1]) i++;
          else j++;
        }
      }
      for (let k = 0; ea + k < a.length; k++) out.push([ea + k, eb + k]);
      return out;
    }
    // merge with its lines paired by pairsBefore and the lines that no pair holds taken by the rules of Ruling 26. What
    // merge does with one line is held fixed by merge itself: a line of now with the line of before whose bytes it has is
    // one line each, which pair; a changed line with the lines of before that its run replaced has the bytes of none of
    // them, so merge pairs nothing and brings back the characters that they hold.
    function mergedByRules(before: string, now: string): string {
      if (before === now) return now;
      const a = before.split('\n'), b = now.split('\n'), key = (line: string) => bytesOf(line).join(',');
      const aKeys = a.map(key), bKeys = b.map(key), paired = pairsBefore(aKeys, bKeys, (x, y) => x === y);
      const held = new Set(paired.map(([i]) => i)), took = new Set<number>(), out = b.slice();
      let pa = 0, pb = 0;
      for (const [i, j] of [...paired, [a.length, b.length]]) {
        for (let k = pb; k < j; k++) {
          const free = aKeys.findIndex((x, d) => x === bKeys[k] && !held.has(d) && !took.has(d)), first = aKeys.indexOf(bKeys[k]);
          if (free >= 0) took.add(free);
          out[k] = first < 0 ? merge(a.slice(pa, i).join('\n'), b[k]) : merge(a[free >= 0 ? free : first], b[k]);
        }
        if (j < b.length) out[j] = merge(a[i], b[j]);
        pa = i + 1;
        pb = j + 1;
      }
      return out.join('\n');
    }
    // Lines of the same bytes and other texts, as a line restored by hand and the line as PICO-8 saved it, so that which
    // lines pair shows in what comes back.
    const typed = ['s="你好"', 't="字"', 'print(s..t)', 'u="ハ♥"'], pool = [...typed, ...typed.map(asSaved), 'x=1', 'y=2', ''];
    const random = randomOf(31);
    let differ = 0;
    for (let round = 0; round < 3000; round++) {
      const textOf = () => Array.from({ length: random.below(16) }, () => pool[random.below(pool.length)]).join('\n');
      const before = textOf(), now = textOf(), merged = merge(before, now);
      assert.equal(merged, mergedByRules(before, now), `round ${round}: ${JSON.stringify([before, now])}`);
      if (merged !== now) differ++;
    }
    assert.ok(differ > 500, `${differ} texts changed`);
  });

  describe('characters, not bytes', () => {
    it('brings back a character after one that PICO-8\'s editor took out and that starts with the same byte', () => {
      // 你 and 们 start with e4, 睓 and 癤 with e7.
      for (const [before, taken] of [['你们', '你'], ['睓癤', '睓']]) {
        const text = `s="${before}"`, now = asSaved(text).replace(asSaved(taken), '');
        assert.equal(merge(text, now), text.replace(taken, ''));
      }
    });

    it('brings back a character after one of PICO-8\'s own that PICO-8\'s editor took out and whose byte starts it', () => {
      // ハ is e5, the first byte of 字. The text now is also what is left where the first of the three characters that 字
      // became was taken out after ハ: the bytes are those of 字 either way, and 字 comes back.
      const text = 's="ハ字"', now = asSaved('s="字"');
      assert.equal(merge(text, now), 's="字"');
    });

    it('brings back a character after one of PICO-8\'s own put in before it whose byte starts it, with the bytes of the text now', () => {
      const now = `s="ハ${asSaved('字')}"`, merged = merge('s="字"', now);
      assert.deepStrictEqual([merged, bytesOf(merged)], ['s="ハ字"', bytesOf(now)]);
    });
  });

  describe('lines that no pair holds', () => {
    const lines = ['a=1', 'print("你好，世界")', 's="字体"', 'b=2'], text = lines.join('\n');
    const saved = lines.map(asSaved);

    it('brings back a line that PICO-8\'s editor cut in two in both halves, and two lines that it joined as one', () => {
      const cut = [saved[0], asSaved('print("你好，'), asSaved('世界")'), saved[2], saved[3]];
      const joined = [saved[0], saved[1] + saved[2], saved[3]];
      assert.deepStrictEqual([merge(text, cut.join('\n')), merge(text, joined.join('\n'))],
        [['a=1', 'print("你好，', '世界")', 's="字体"', 'b=2'].join('\n'), ['a=1', 'print("你好，世界")s="字体"', 'b=2'].join('\n')]);
    });

    it('brings back a line changed below a line that was put in, and lines changed above and below a line that was taken out', () => {
      const putIn = [saved[0], 'x=0', `${saved[1]}--`, saved[2], saved[3]];
      const above = [saved[0], `${saved[1]}--`, saved[3]], below = [saved[0], `${saved[2]}--`, saved[3]];
      assert.deepStrictEqual([putIn, above, below].map(now => merge(text, now.join('\n'))), [
        ['a=1', 'x=0', 'print("你好，世界")--', 's="字体"', 'b=2'].join('\n'),
        ['a=1', 'print("你好，世界")--', 'b=2'].join('\n'),
        ['a=1', 's="字体"--', 'b=2'].join('\n'),
      ]);
    });

    it('brings back whole a line that PICO-8\'s editor moved, two lines that it swapped, a line that it copied and a block of lines that it moved', () => {
      const orders = [[0, 2, 3, 1], [0, 2, 1, 3], [0, 1, 2, 3, 1], [2, 3, 0, 1]];
      assert.deepStrictEqual(orders.map(order => merge(text, order.map(k => saved[k]).join('\n'))), orders.map(order => order.map(k => lines[k]).join('\n')));
    });

    it('brings back a character that PICO-8\'s editor moved inside its line, and one that it copied there', () => {
      const moved = lines[2].replace(/"(.)(.)"/u, '"$2$1"'), copied = lines[2].replace(/"(.)(.)"/u, '"$1$2$1"');
      assert.deepStrictEqual([moved, copied].map(line => merge(text, [saved[0], saved[1], asSaved(line), saved[3]].join('\n'))),
        [moved, copied].map(line => [lines[0], lines[1], line, lines[3]].join('\n')));
    });

    it('leaves as PICO-8 wrote it a character that the lines that a changed line replaced did not hold', () => {
      // The first character of the line of dialogue, put in the line below it, which the pairing pairs.
      const first = [...lines[1]][7], changed = `${lines[2].slice(0, -1)}${first}"`;
      assert.equal(merge(text, [saved[0], saved[1], asSaved(changed), saved[3]].join('\n')), [lines[0], lines[1], `${lines[2].slice(0, -1)}${asSaved(first)}"`, lines[3]].join('\n'));
    });

    describe('binary data and kana in a block that changed as a whole (m7 Ruling 28)', () => {
      // A character of the line s=, and the first of the line of dialogue, whose three bytes are kana of PICO-8.
      const kanji = [...lines[2]][3], first = [...lines[1]][7];
      // A string of binary data and one of kana that hold the bytes of those characters as PICO-8's own characters.
      const data = `d="${textOf([0x80, 0x81, ...bytesOf(kanji), 0x90])}"`, kana = `k="${textOf([0xa2, 0xa4, ...bytesOf(first), 0xa6])}"`;
      const block = [lines[0], lines[1], data, lines[2], kana, lines[3]], before = block.join('\n');
      const merged = (edited: readonly string[]) => merge(before, asSaved(edited.join('\n')));

      it('leaves the data and the kana as PICO-8 wrote them, and brings the text back whole, in a block commented, indented, and commented with a line put in', () => {
        assert.ok(read(data.slice(3, -1)).every(item => item.own) && read(kana.slice(3, -1)).every(item => item.own && /[぀-ヿ]/u.test(item.text)));
        const commented = block.map(line => `--${line}`), indented = block.map(line => `  ${line}`);
        const putIn = [...commented.slice(0, 3), 'x=0', ...commented.slice(3)];
        assert.deepStrictEqual([commented, indented, putIn].map(merged), [commented, indented, putIn].map(edited => edited.join('\n')));
      });

      it('leaves the data and the kana as PICO-8 wrote them, and brings the text back whole, where a part of the block changed and the rest did not', () => {
        const part = (from: number, to: number) => block.map((line, k) => (k >= from && k <= to ? `--${line}` : line));
        assert.deepStrictEqual([part(1, 4), part(2, 3)].map(merged), [part(1, 4), part(2, 3)].map(edited => edited.join('\n')));
      });

      it('writes as the character a sequence of its bytes that came into a changed line between other neighbours than where the replaced lines held it as PICO-8\'s own', () => {
        const typed = block.map((line, k) => `--${k === 2 ? `d="${textOf([0x86, ...bytesOf(kanji), 0x87])}"` : line}`);
        const want = typed.map((line, k) => (k === 2 ? `--d="${textOf([0x86])}${kanji}${textOf([0x87])}"` : line));
        assert.equal(merged(typed), want.join('\n'));
      });

      it('writes as the character a sequence that the replaced lines held both as it and as PICO-8\'s own between the same two neighbours', () => {
        const both = [`t="${kanji}"`, `e="${textOf(bytesOf(kanji))}"`];
        assert.equal(merge(both.join('\n'), asSaved(both.map(line => `--${line}`).join('\n'))), [`--t="${kanji}"`, `--e="${kanji}"`].join('\n'));
      });
    });
  });

  it('keeps in a paired line a character that the text now writes where the text before has another of the same bytes (m7 Ruling 29)', () => {
    // A lone surrogate and U+FFFD have the same bytes.
    assert.equal(merge('s="�" x=1', 's="\ud83d" x=1'), 's="\ud83d" x=1');
  });

  describe('the whole lines of another code (m7 areas Ruling 27)', () => {
    const [NI, HAO] = [0x4f60, 0x597d].map(point => String.fromCodePoint(point));

    it('writes each line that has the bytes of a line of text of the other code as that line, wherever it stands, and no other line, also one that holds the bytes of its characters', () => {
      const said = `s="${NI}${HAO}"`, data = asSaved(`d="${NI}"`);
      assert.equal(wholeLines(`a=1\n${said}\nb=2`, [data, asSaved(said), 'b=2', asSaved(`${said} x`), asSaved(said)].join('\n')), [data, said, 'b=2', asSaved(`${said} x`), said].join('\n'));
    });

    it('takes the line of text where the other code holds the same bytes as PICO-8 wrote them before it', () => {
      assert.equal(wholeLines(`${asSaved(NI)}\n${NI}`, asSaved(NI)), NI);
    });

    it('keeps a character that the line holds already, and leaves as given a line that would hold other bytes', () => {
      // A lone surrogate and U+FFFD have the same bytes. An arrow alone beside a U+FE0F would read as one byte.
      const arrow = '\u{2b05}', selector = '\u{fe0f}';
      assert.equal(wholeLines('\ufffd', '\ud83d'), '\ud83d');
      assert.equal(wholeLines(arrow + asSaved(selector), asSaved(arrow) + selector), asSaved(arrow) + selector);
    });
  });

  describe('random texts saved by PICO-8 and changed in its editor, against the text known by construction', () => {
    // The characters of the texts: Chinese, ASCII and PICO-8's own characters from 0x80 up. Those of PICO-8 have bytes
    // from 0x80 to 0xbf, which start no UTF-8 sequence, and no byte of the Chinese after its first is one of theirs, so
    // that nothing that a change leaves is a character of the text before but the one that it was. One of PICO-8's own
    // put in, or taken out, beside a rewritten character whose first byte it is has two right answers and has tests of
    // its own above (Ruling 24).
    const OWN = ['█', '▒', '♥', '★'], OWN_BYTES = OWN.map(char => bytesOf(char)[0]);
    // What PICO-8 writes for each byte of a character of the text before, and the tokens of the text now, each with at,
    // the index of the byte that it writes, -1 for one put in, which is uppercase ASCII and no character of before.
    interface Written { char: string; glyphs: string[]; chinese: boolean; tokens: { text: string; at: number }[] }

    function written(char: string): Written {
      const glyphs = read(asSaved(char)).map(item => item.text);
      return { char, glyphs, chinese: glyphs.length > 1, tokens: glyphs.map((text, at) => ({ text, at })) };
    }
    function chineseOf(random: Random): string {
      for (;;) {
        const char = String.fromCodePoint(0x4e00 + random.below(0x5200));
        if (!bytesOf(char).slice(1).some(byte => OWN_BYTES.includes(byte))) return char;
      }
    }
    const charOf = (random: Random) => {
      const r = random.below(10);
      return r < 6 ? chineseOf(random) : r < 9 ? 'abcdefghijklmnopqrstuvwxyz '[random.below(27)] : OWN[random.below(OWN.length)];
    };
    const originals = (item: Written) => item.tokens.filter(token => token.at >= 0);

    // The changes that PICO-8's editor makes in a character: ASCII put in before, inside or after it (kind 0), the
    // character taken out whole (1), or one of the characters that a rewritten character became taken out (2).
    function change(item: Written, random: Random, kind = random.below(3)): void {
      if (kind === 0) item.tokens.splice(random.below(item.tokens.length + 1), 0, { text: String.fromCharCode(65 + random.below(26)), at: -1 });
      else if (kind === 1) item.tokens = item.tokens.filter(token => token.at < 0);
      else if (item.chinese && originals(item).length === item.glyphs.length) {
        const cut = originals(item)[random.below(item.glyphs.length)];
        item.tokens = item.tokens.filter(token => token !== cut);
      }
    }
    const nowOf = (item: Written) => item.tokens.map(token => token.text).join('');
    // A rewritten character whose bytes are all there, one after the other, comes back; any other stays as PICO-8 wrote it.
    function wantOf(item: Written): string {
      const at = item.tokens.map(token => token.at), first = at.indexOf(0), last = at.indexOf(item.glyphs.length - 1);
      if (!item.chinese || first < 0 || last - first !== item.glyphs.length - 1 || at.slice(first, last + 1).some((index, k) => index !== k)) return nowOf(item);
      return nowOf({ ...item, tokens: item.tokens.slice(0, first) }) + item.char + nowOf({ ...item, tokens: item.tokens.slice(last + 1) });
    }
    // Whether the text now has the first byte of a rewritten character before the byte of another rewritten character
    // that is not a first one, with only PICO-8's own between them: the two could read as a third character, which the
    // text known by construction does not foresee.
    function joinsAcross(items: readonly Written[]): boolean {
      const tokens = items.flatMap(item => item.tokens.map(token => ({ ...token, item })));
      return tokens.some((token, k) => token.item.chinese && token.at === 0 && tokens.slice(k + 1, k + 3).some((next, d) =>
        next.at >= 0 && next.item.chinese && next.item !== token.item && next.at > 0 && tokens.slice(k + 1, k + 1 + d).every(between => between.at >= 0)));
    }

    // A character as it stands now moved or copied by PICO-8's editor, from the characters of from at start or after, to
    // a place between those of to at start or after; from and to may be one line.
    function carry(random: Random, from: Written[], to: Written[], fromStart = 0, toStart = 0): void {
      if (from.length <= fromStart) return;
      const at = fromStart + random.below(from.length - fromStart);
      const item = random.below(2) === 0 ? from.splice(at, 1)[0] : { ...from[at], tokens: from[at].tokens.map(token => ({ ...token })) };
      to.splice(toStart + random.below(to.length - toStart + 1), 0, item);
    }
    const letters = (k: number) => k.toString(26).replace(/./g, digit => 'abcdefghijklmnopqrstuvwxyz'[parseInt(digit, 26)]);

    // A line of the length with the changes and the characters moved or copied inside it, and the text before, now and
    // wanted; undefined where joinsAcross.
    function lineOf(random: Random, length: number, changes: number, carried: number) {
      const items = Array.from({ length }, () => written(charOf(random))), before = items.map(item => item.char).join('');
      for (let c = 0; c < changes; c++) change(items[random.below(length)], random);
      for (let c = 0; c < carried; c++) carry(random, items, items);
      if (joinsAcross(items)) return undefined;
      return { before, now: items.map(nowOf).join(''), want: items.map(wantOf).join('') };
    }

    function check(cases: { before: string; now: string; want: string }[]): void {
      cases.forEach(({ before, now, want }, k) => {
        const merged = merge(before, now);
        const short = before.length < 400 ? `: ${JSON.stringify([before, now, merged, want])}` : '';
        assert.ok(merged === want && sameBytes(bytesOf(merged), bytesOf(now)), `case ${k}${short}`);
      });
    }

    it('brings back the characters of long lines and of short lines with characters changed, moved and copied in them', function () {
      this.timeout(20000);
      const random = randomOf(23);
      const cases = [];
      for (let round = 0; round < 40; round++) {
        const made = lineOf(random, 2500 + random.below(1500), 2 + random.below(19), random.below(5));
        if (made !== undefined) cases.push(made);
      }
      for (let round = 0; round < 400; round++) {
        const made = lineOf(random, 3 + random.below(250), 1 + random.below(20), random.below(5));
        if (made !== undefined) cases.push(made);
      }
      check(cases);
      assert.ok(cases.length > 420, `${cases.length} cases`);
    });

    it('brings back in texts with lines put in, taken out, cut in two, joined and changed, and characters moved and copied, the characters that the lines replaced held', function () {
      this.timeout(20000);
      const random = randomOf(29);
      const cases = [];
      for (let round = 0; round < 80; round++) {
        // One text in eight has more than 2,000 lines, changed near its start and near its end, so that its lines are
        // paired by the search.
        const long = round % 8 === 0, count = long ? 2100 + random.below(600) : 5 + random.below(60);
        // Each line starts with a name of its own and =, which no change touches and no other character is, so that the
        // lines that no change touches are those that the lines pair. named: the count of those characters, Infinity
        // for a line that gets no change of its characters.
        const lines = Array.from({ length: count }, (_, k) => [...`${letters(k)}=`].map(written)
          .concat(Array.from({ length: 1 + random.below(12) }, () => written(charOf(random)))));
        const named = lines.map(line => line.findIndex(item => item.char === '=') + 1);
        const beforeLines = lines.map(line => line.map(item => item.char).join(''));
        const heldBy = lines.map(line => line.filter(item => item.chinese).map(item => item.char));
        const centers = long ? [random.below(30), count - 35 + random.below(30)] : [random.below(count - 4)];
        for (const center of centers) {
          for (let c = 1 + random.below(4); c > 0; c--) {
            const at = Math.min(center + random.below(4), lines.length - 1), to = Math.min(at + random.below(3), lines.length - 1);
            const kind = random.below(6);
            if (kind === 0) {
              lines.splice(at, 0, Array.from({ length: 1 + random.below(8) }, () => written(String.fromCharCode(65 + random.below(26)))));
              named.splice(at, 0, Infinity);
            } else if (kind === 1) {
              lines.splice(at, 1);
              named.splice(at, 1);
            } else if (kind === 2 && lines[at].length - named[at] >= 2) {
              const cut = named[at] + 1 + random.below(lines[at].length - named[at] - 1);
              lines.splice(at, 1, lines[at].slice(0, cut), lines[at].slice(cut));
              named.splice(at, 1, named[at], Infinity);
            } else if (kind === 3 && at + 1 < lines.length) {
              lines.splice(at, 2, [...lines[at], ...lines[at + 1]]);
              named.splice(at, 2, Infinity);
            } else if (kind === 4 && named[at] < Infinity && named[to] < Infinity) {
              carry(random, lines[at], lines[to], named[at], named[to]);
            } else if (named[at] < lines[at].length) {
              for (let d = 1 + random.below(3); d > 0; d--) change(lines[at][named[at] + random.below(lines[at].length - named[at])], random);
            }
          }
        }
        if (lines.some(joinsAcross)) continue;
        // A line with the bytes of a line before is that line, untouched or changed back, which the lines pair and which
        // comes back whole. A changed line gets back the characters that the lines before held between the untouched
        // lines around it.
        const key = (text: string) => bytesOf(text).join(','), index = new Map(beforeLines.map((line, i) => [key(line), i]));
        const untouched = lines.map(line => index.get(key(line.map(nowOf).join(''))));
        const want = lines.map((line, k) => {
          const was = untouched[k];
          if (was !== undefined) return beforeLines[was];
          let above = k, below = k;
          while (above >= 0 && untouched[above] === undefined) above--;
          while (below < lines.length && untouched[below] === undefined) below++;
          const from = above < 0 ? 0 : untouched[above]! + 1, upTo = below === lines.length ? beforeLines.length : untouched[below]!;
          const held = new Set(heldBy.slice(from, upTo).flat());
          return line.map(item => (held.has(item.char) ? wantOf(item) : nowOf(item))).join('');
        });
        cases.push({ before: beforeLines.join('\n'), now: lines.map(line => line.map(nowOf).join('')).join('\n'), want: want.join('\n') });
      }
      check(cases);
      assert.ok(cases.length > 75, `${cases.length} cases`);
    });

    it('brings back whole the lines of texts that PICO-8\'s editor moved, swapped and copied, one by one and in blocks', function () {
      this.timeout(20000);
      const random = randomOf(37);
      const cases = [];
      for (let round = 0; round < 80; round++) {
        // One text in eight has more than 2,000 lines, so that its lines are paired by the search.
        const count = round % 8 === 0 ? 2100 + random.below(600) : 5 + random.below(60);
        const lines = Array.from({ length: count }, (_, k) => `${letters(k)}=${Array.from({ length: 1 + random.below(12) }, () => charOf(random)).join('')}`);
        const now = lines.slice();
        for (let c = 1 + random.below(4); c > 0; c--) {
          const kind = random.below(4), at = random.below(now.length), to = random.below(now.length);
          if (kind === 0) now.splice(to, 0, ...now.splice(at, 1));
          else if (kind === 1) [now[at], now[to]] = [now[to], now[at]];
          else if (kind === 2) now.splice(to, 0, now[at]);
          else {
            const block = now.splice(at, 2 + random.below(9));
            now.splice(random.below(now.length + 1), 0, ...block);
          }
        }
        cases.push({ before: lines.join('\n'), now: asSaved(now.join('\n')), want: now.join('\n') });
      }
      check(cases);
    });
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
