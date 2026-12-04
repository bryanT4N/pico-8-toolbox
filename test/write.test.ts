import * as assert from 'assert';
import * as fs from 'fs';
import { Cart, P8Layout } from '../src/cart/cart';
import { blankMemory, clearSilentSlides, MUSIC, SFX, SFX_SIZE } from '../src/cart/memory';
import { readP8, sectionLines } from '../src/cart/p8';
import { applyReplaces, musicRow, sfxRow, SoundWrite, TextReplace, writeSound } from '../src/cart/write';
import { fixture, sfxLine } from './helpers';

const cart = (lines: string[], eol = '\n') => lines.join(eol) + eol;
const apply = applyReplaces;
const cartOf = (text: string) => (readP8(text) as { cart: Cart }).cart;
const read = (text: string) => cartOf(text).memory;
const load = (name: string) => fs.readFileSync(fixture(name), 'latin1');
const edits = (result: SoundWrite) => { assert.equal(result.kind, 'edits'); return (result as { edits: TextReplace[] }).edits; };
const lineAt = (text: string, line: number) => { const l = cartOf(text).layout!.lines[line]; return { start: l.start, end: l.end }; };
const at = (offset: number) => ({ start: offset, end: offset });

const HEAD = ['pico-8 cartridge // http://www.pico-8.com', 'version 42'];
const OLD = ['pico-8 cartridge // http://www.pico-8.com', 'version 10'];
const SFX_DEFAULT = '00100000' + '0'.repeat(160);
const SFX_ZERO = '00010000' + '0'.repeat(160);
const ROW = sfxLine('00100000', ['24730']);

function setNote(m: Uint8Array, sfx: number, k: number, note: number): void {
  m[SFX + sfx * SFX_SIZE + 2 * k] = note & 0xff;
  m[SFX + sfx * SFX_SIZE + 2 * k + 1] = note >> 8;
}

// The address and both values of the first byte where two memories differ.
function firstDiff(actual: Uint8Array, expected: Uint8Array): string | undefined {
  const i = expected.findIndex((b, k) => actual[k] !== b);
  return i < 0 ? undefined : `byte 0x${i.toString(16)} reads 0x${actual[i].toString(16)}, expected 0x${expected[i].toString(16)}`;
}

function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ROW_OF = { sfx: sfxRow, music: musicRow };
const ROW_BYTES = { sfx: [SFX, SFX_SIZE], music: [MUSIC, 4] } as const;

// The section and row number of each row line of a layout, by line index.
function soundRowLines(layout: P8Layout): Map<number, ['sfx' | 'music', number]> {
  const rows = new Map<number, ['sfx' | 'music', number]>();
  for (const name of ['sfx', 'music'] as const)
    layout.sections.filter(s => s.name === name).flatMap(s => s.rows).forEach((line, r) => rows.set(line, [name, r]));
  return rows;
}

// The blank lines that end the last span of a section.
function trailingBlanks(layout: P8Layout, name: 'sfx' | 'music'): number {
  const rows = layout.sections.filter(s => s.name === name).at(-1)?.rows ?? [];
  const blank = (line: number) => layout.lines[line].start === layout.lines[line].end;
  let count = 0;
  while (count < rows.length && blank(rows[rows.length - 1 - count])) count++;
  return count;
}

// Each edit inserts at a line start or at the end of the text, or replaces the text of one row line (a blank one
// included) whose row changed or whose text reads differently from memory (design 6.1). Each line an edit writes is
// the header of a new section, the row of next at its place, or the blank second line a cart of one line needs, and
// the blank lines that end a section still end it. Gives the number of rows written that did not change.
function checkEdits(where: string, from: { text: string; cart: Cart }, to: { text: string; cart: Cart },
  edits: readonly TextReplace[], next: Uint8Array): number {
  const lines = from.cart.layout!.lines, after = to.cart.layout!;
  const oldRows = soundRowLines(from.cart.layout!), newRows = soundRowLines(after);
  const headers = new Map(after.sections.map(s => [s.header, s.name]));
  for (const name of ['sfx', 'music'] as const)
    assert.equal(trailingBlanks(after, name), trailingBlanks(from.cart.layout!, name), `${where}: the blank lines that end ${name}`);
  let shift = 0, unchanged = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start || a.end - b.end)) {
    const index = lines.findIndex(l => l.start === edit.start);
    const fillsBlank = edit.start === edit.end && oldRows.has(index) && lines[index].end === edit.start
      && !edit.text.includes('\n');
    if (edit.start < edit.end || fillsBlank) {
      const row = oldRows.get(index);
      assert.ok(row && lines[index].end === edit.end, `${where}: the replacement at ${edit.start} is not the text of one row line`);
      const [name, r] = row!;
      const at = ROW_BYTES[name][0] + r * ROW_BYTES[name][1];
      const changed = next.subarray(at, at + ROW_BYTES[name][1]).some((b, k) => b !== from.cart.memory[at + k]);
      const asRead = from.text.slice(edit.start, edit.end) === ROW_OF[name](from.cart.memory, r);
      assert.ok(changed || !asRead, `${where}: ${name} row ${r} did not change`);
      if (!changed) unchanged++;
    } else {
      assert.ok(index >= 0 || edit.start === from.text.length, `${where}: the insert at ${edit.start} lies inside a line`);
    }
    const start = edit.start + shift, end = start + edit.text.length;
    shift += edit.text.length - (edit.end - edit.start);
    after.lines.forEach((line, index) => {
      if (line.start < start || line.start >= end) return;
      const content = to.text.slice(line.start, line.end);
      const row = newRows.get(index), header = headers.get(index);
      const newHeader = (header === 'sfx' || header === 'music') && content === `__${header}__`
        && !from.cart.layout!.sections.some(s => s.name === header);
      const neededBlank = index === 1 && content === '' && lines.length === 1;
      const fine = line.end <= end && (row ? content === ROW_OF[row[0]](next, row[1]) : newHeader || neededBlank);
      assert.ok(fine, `${where}: written line ${index + 1} is no new header, row of next or needed blank: ${content.slice(0, 24)}`);
    });
  }
  return unchanged;
}

describe('writing sound rows', () => {
  it('writes each sfx and music row of PICO-8\'s own file as PICO-8 does, in lower case', () => {
    const text = load('basic.pico8.p8');
    const memory = read(text);
    const layout = cartOf(text).layout!;
    const sfx = sectionLines(text, layout, 'sfx'), music = sectionLines(text, layout, 'music');
    // PICO-8 ends the music section with a blank line (M1 fact 7).
    assert.deepEqual([sfx.length, music.length, music[64]], [11, 65, '']);
    sfx.forEach((line, r) => assert.equal(sfxRow(memory, r), line, `sfx ${r}`));
    music.slice(0, 64).forEach((line, p) => assert.equal(musicRow(memory, p), line, `pattern ${p}`));
    memory[MUSIC + 3 * 4 + 3] |= 0x80;
    assert.equal(musicRow(memory, 3), '08 41424344');
  });

  it('replaces only the rows that change and keeps every other byte', () => {
    const text = load('basic.p8');
    const next = read(text);
    next[SFX + 2 * SFX_SIZE + 5] ^= 0x10;
    next[MUSIC + 4 * 4 + 1] = 0x05;
    const result = edits(writeSound(text, next));
    const layout = cartOf(text).layout!;
    const sfxLine2 = layout.sections.find(s => s.name === 'sfx')!.rows[2];
    const musicLine4 = layout.sections.find(s => s.name === 'music')!.rows[4];
    assert.deepEqual(result, [
      { ...lineAt(text, sfxLine2), text: sfxLine('00100000', ['24350', '24350', '24351', '24350']) },
      { ...lineAt(text, musicLine4), text: '04 0a054444' },
    ]);
    const before = text.split('\n'), after = apply(text, result).split('\n');
    assert.equal(after.length, before.length);
    assert.deepEqual(before.flatMap((line, i) => line === after[i] ? [] : [i]), [sfxLine2, musicLine4]);
    assert.deepEqual(read(apply(text, result)), next);
  });

  it('writes the cart\'s line end in new lines and keeps CRLF', () => {
    // PICO-8's own file holds sfx 0–10, so sfx 40 lies past the last row.
    const text = load('basic.pico8.p8').replace(/\n/g, '\r\n');
    const next = read(text);
    next[SFX + 40 * SFX_SIZE + 65] = 0x0c;
    setNote(next, 40, 0, 0x0a18);
    const result = edits(writeSound(text, next));
    const offset = text.indexOf('__music__');
    const rows = Array.from({ length: 30 }, (_, k) => sfxRow(next, 11 + k));
    assert.deepEqual(rows.slice(0, 2), [SFX_DEFAULT, SFX_DEFAULT]);
    assert.equal(rows[29], sfxLine('000c0000', ['18050']));
    assert.deepEqual(result, [{ ...at(offset), text: rows.map(r => r + '\r\n').join('') }]);
    const written = apply(text, result);
    assert.equal(written.slice(0, offset), text.slice(0, offset));
    assert.equal(written.slice(offset + result[0].text.length), text.slice(offset));
    assert.equal(written.replace(/\r\n/g, '').includes('\n'), false);
    assert.deepEqual(read(written), next);
  });

  it('writes the missing rows before a changed one with the values in memory, sfx 0 at speed 1', () => {
    const text = cart([...HEAD, '__sfx__', '__music__', '00 01020304']);
    const next = read(text);
    next[SFX + 3 * SFX_SIZE + 65] = 0x08;
    setNote(next, 3, 0, 0x0a18);
    const result = edits(writeSound(text, next));
    const rows = [SFX_ZERO, SFX_DEFAULT, SFX_DEFAULT, sfxLine('00080000', ['18050'])];
    assert.deepEqual(result, [{ ...at(text.indexOf('__music__')), text: rows.map(r => r + '\n').join('') }]);
    const written = read(apply(text, result));
    assert.equal(written[SFX + 65], 1);
    assert.deepEqual(written, next);
  });

  it('fills a blank row line in place', () => {
    const text = cart([...HEAD, '__music__', '00 01020304', '00 01020304', '', '00 01020304']);
    const next = read(text);
    next[MUSIC + 2 * 4] = 0x05;
    const blank = text.indexOf('\n\n') + 1;
    const result = edits(writeSound(text, next));
    assert.deepEqual(result, [{ ...at(blank), text: '00 05424344' }]);
    assert.deepEqual(read(apply(text, result)), next);
  });

  it('appends rows before the blank lines that end the last section', () => {
    const text = cart([...HEAD, '__music__', '00 01020304', '']);
    const next = read(text);
    next[MUSIC + 3 * 4] = 0x01;
    const result = edits(writeSound(text, next));
    assert.deepEqual(result, [{ ...at(text.length - 1), text: '00 41424344\n00 41424344\n00 01424344\n' }]);
    const written = apply(text, result);
    assert.ok(written.endsWith('\n00 01424344\n\n'));
    assert.deepEqual(read(written), next);

    // The blank line before a row is filled in place, and the two blank lines after the last row stay last.
    const mixed = cart([...HEAD, '__music__', '00 01020304', '', '00 01020304', '', '']);
    const changed = read(mixed);
    changed[MUSIC + 1 * 4] = 0x05;
    changed[MUSIC + 4 * 4] = 0x06;
    const both = edits(writeSound(mixed, changed));
    assert.deepEqual(both, [
      { ...at(mixed.indexOf('\n\n') + 1), text: '00 05424344' },
      { ...at(mixed.length - 2), text: '00 41424344\n00 06424344\n' },
    ]);
    assert.ok(apply(mixed, both).endsWith('\n00 06424344\n\n\n'));
    assert.deepEqual(read(apply(mixed, both)), changed);
  });

  it('adds a missing section before the next one in PICO-8\'s order, else before __change_mask__, __meta: or ##end_p8, else at the end', () => {
    const sfxOnly = (next: Uint8Array) => { setNote(next, 1, 0, 0x0a18); };
    const patternOnly = (next: Uint8Array) => { next[MUSIC + 4] = 0x01; };
    const cases: [string, (next: Uint8Array) => void, string, (next: Uint8Array) => string][] = [
      [cart([...HEAD, '__lua__', 'x=1', '__music__', '00 01020304']), sfxOnly, '__music__',
        next => ['__sfx__', SFX_ZERO, sfxRow(next, 1)].map(l => l + '\n').join('')],
      [cart([...HEAD, '__sfx__', ROW, '__change_mask__', 'ff', '__meta:title__', 'x']), patternOnly, '__change_mask__',
        next => ['__music__', '00 41424344', musicRow(next, 1)].map(l => l + '\n').join('')],
      [cart([...HEAD, '__sfx__', ROW, '##end_p8', '__music__', '00 01020304']), patternOnly, '##end_p8',
        next => ['__music__', '00 41424344', musicRow(next, 1)].map(l => l + '\n').join('')],
      [cart([...HEAD, '__lua__', 'x=1', '__sfx__', ROW]), patternOnly, '',
        next => ['__music__', '00 41424344', musicRow(next, 1)].map(l => l + '\n').join('')],
    ];
    for (const [text, change, before, expected] of cases) {
      const next = read(text);
      change(next);
      const offset = before === '' ? text.length : text.indexOf(before);
      const result = edits(writeSound(text, next));
      assert.deepEqual(result, [{ ...at(offset), text: expected(next) }], before);
      assert.deepEqual(read(apply(text, result)), next, before);
    }
  });

  it('appends rows after the last row of the last of repeated sections', () => {
    const text = cart([...HEAD, '__sfx__', ROW, ROW, '__music__', '00 01020304', '__sfx__', ROW, '__lua__', 'x=1']);
    const next = read(text);
    setNote(next, 4, 0, 0x0a18);
    const result = edits(writeSound(text, next));
    assert.deepEqual(result, [{ ...at(text.indexOf('__lua__')), text: SFX_DEFAULT + '\n' + sfxRow(next, 4) + '\n' }]);
    assert.deepEqual(read(apply(text, result)), next);
  });

  it('adds a line break before rows appended after a last line that has none', () => {
    const text = cart([...HEAD, '__sfx__', ROW]).slice(0, -1);
    const next = read(text);
    setNote(next, 2, 0, 0x0a18);
    let result = edits(writeSound(text, next));
    assert.deepEqual(result, [{ ...at(text.length), text: '\n' + SFX_DEFAULT + '\n' + sfxRow(next, 2) }]);
    assert.deepEqual(read(apply(text, result)), next);

    // A change to that last line and rows after it make one replacement.
    setNote(next, 0, 1, 0x0a18);
    result = edits(writeSound(text, next));
    assert.deepEqual(result, [{ start: text.lastIndexOf('\n') + 1, end: text.length,
      text: [sfxRow(next, 0), SFX_DEFAULT, sfxRow(next, 2)].join('\n') }]);
    assert.deepEqual(read(apply(text, result)), next);

    // Section names count from the third line on (M1 fact 4), so a cart of one line gets a blank second line.
    const one = HEAD[0];
    const pattern = read(one);
    pattern[MUSIC] = 0x01;
    result = edits(writeSound(one, pattern));
    assert.deepEqual(result, [{ ...at(one.length), text: '\n\n__music__\n00 01424344' }]);
    assert.deepEqual(read(apply(one, result)), pattern);
  });

  it('rewrites the sfx rows that hold slides of silent notes when the change turns the slide removal of an old cart off', () => {
    const text = cart([...OLD, '__sfx__', ROW, sfxLine('00100000', ['18001']), ROW]);
    const before = read(text);
    // PICO-8 has taken the slide off the silent note (M1 fact 15).
    assert.equal(sfxRow(before, 1), sfxLine('00100000', ['18000']));
    const next = before.slice();
    next[SFX + 2 * SFX_SIZE + 1] |= 0x80;
    const result = edits(writeSound(text, next));
    const rows = cartOf(text).layout!.sections[0].rows;
    assert.deepEqual(result, [
      { ...lineAt(text, rows[1]), text: sfxLine('00100000', ['18000']) },
      { ...lineAt(text, rows[2]), text: sfxLine('00100000', ['24f30']) },
    ]);
    assert.deepEqual(read(apply(text, result)).subarray(MUSIC), next.subarray(MUSIC));
  });

  it('refuses a change that turns the slide removal back on over a silent slide', () => {
    const text = cart([...OLD, '__sfx__', ROW, sfxLine('00100000', ['18001']), ROW, sfxLine('00100000', ['24f30'])]);
    const next = read(text);
    assert.equal(sfxRow(next, 1), sfxLine('00100000', ['18001']));
    next[SFX + 3 * SFX_SIZE + 1] &= 0x7f;
    assert.deepEqual(writeSound(text, next), { kind: 'refused', reason: 'slides' });
  });

  it('reads back to the memory it was given for 400 random changes', function () {
    this.timeout(30000);
    const basic = load('basic.p8');
    // Notes with bit 15 keep PICO-8's slide removal off in the version 8 copy of basic.p8, so one more old cart, with
    // the removal on, holds slides of silent notes in its text that its memory lacks (M1 fact 15). Its sections end
    // with a blank line, as PICO-8 ends __music__ (M1 fact 7).
    const slides = cart([...OLD, '__sfx__',
      ...Array.from({ length: 12 }, (_, r) => sfxLine('00100000', r % 3 === 0 ? ['18001', '24730', '00001'] : ['24730'])),
      '', '__music__', '00 01020304', '']);
    const carts: [string, string, number][] = [
      ['basic.p8', basic, 42],
      ['sparse.p8', load('sparse.p8'), 42],
      ['basic.p8 in CRLF', basic.replace(/\n/g, '\r\n'), 42],
      ['basic.p8 with version 8', basic.replace('version 42', 'version 8'), 8],
      ['an old cart whose text holds slides of silent notes', slides, 10],
    ];
    const random = mulberry32(3);
    const int = (n: number) => Math.floor(random() * n);
    let rewrites = 0;
    for (const [name, text, version] of carts) {
      const original = { text, cart: cartOf(text) };
      const before = original.cart.memory;
      for (let i = 0; i < 400; i++) {
        const next = before.slice();
        for (let n = 1 + int(4); n > 0; n--) {
          const sfx = int(64), base = SFX + sfx * SFX_SIZE;
          for (let c = 64; c < 68; c++) next[base + c] = int(256);
          for (let k = 1 + int(32); k > 0; k--) setNote(next, sfx, int(32), int(0x10000));
        }
        for (let n = 1 + int(3); n > 0; n--) {
          const base = MUSIC + int(64) * 4;
          for (let c = 0; c < 4; c++) next[base + c] = int(256);
        }
        const where = `${name}, change ${i}`;
        const result = writeSound(text, next);
        // Only an old cart can make PICO-8 take a slide off the new memory, and then no text reads back to it
        // (M1 fact 15).
        const cleared = next.slice();
        clearSilentSlides(cleared, version);
        assert.equal(result.kind, firstDiff(cleared, next) === undefined ? 'edits' : 'refused', where);
        assert.ok(result.kind === 'edits' || version <= 10, where);
        if (result.kind === 'refused') continue;
        const written = apply(text, result.edits);
        const writtenCart = cartOf(written);
        // next equals the original memory outside the sound, so this compares the rest of memory with the original's.
        const diff = firstDiff(writtenCart.memory, next);
        assert.equal(diff, undefined, `${where}: ${diff}`);
        rewrites += checkEdits(where, original, { text: written, cart: writtenCart }, result.edits, next);
      }
    }
    assert.ok(rewrites > 0, 'no change rewrote a row whose text holds a slide that memory lacks');
  });

  it('refuses misuse', () => {
    assert.throws(() => writeSound('hello\n', blankMemory()), /not a \.p8 cart/);
    const unreadable = cart([...HEAD, '__sfx__', '0'.repeat(167)]);
    assert.throws(() => writeSound(unreadable, read(unreadable)), /cannot be read/);
    const text = load('basic.p8');
    const next = read(text);
    assert.throws(() => writeSound(text, next.slice(0, 100)), /holds 100 bytes instead of 17152/);
    next[0] ^= 1;
    assert.throws(() => writeSound(text, next), /differs outside the sound/);
  });

  it('applies replacements in any order, and throws for overlapping ones and ones outside the text', () => {
    const text = 'abcdefghij';
    const replaces: TextReplace[] = [
      { start: 2, end: 2, text: 'X' }, { start: 2, end: 4, text: 'Y' }, { start: 4, end: 4, text: 'Z' },
      { start: 6, end: 7, text: 'W' }, { start: 10, end: 10, text: '!' },
    ];
    const orders = (list: TextReplace[]): TextReplace[][] => list.length <= 1 ? [list]
      : list.flatMap((first, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map(rest => [first, ...rest]));
    const all = orders(replaces);
    assert.equal(all.length, 120);
    for (const order of all) assert.equal(apply(text, order), 'abXYZefWhij!', JSON.stringify(order));
    // Inserts at one place keep their order.
    assert.equal(apply(text, [{ start: 1, end: 1, text: 'X' }, { start: 1, end: 1, text: 'Y' }]), 'aXYbcdefghij');
    assert.throws(() => apply(text, [{ start: 2, end: 5, text: '' }, { start: 4, end: 6, text: '' }]), /overlap/);
    assert.throws(() => apply(text, [{ start: 3, end: 3, text: 'X' }, { start: 2, end: 5, text: '' }]), /overlap/);
    assert.throws(() => apply(text, [{ start: 8, end: 11, text: '' }]), /outside the text/);
    assert.throws(() => apply(text, [{ start: -1, end: 0, text: '' }]), /outside the text/);
    assert.throws(() => apply(text, [{ start: 5, end: 4, text: '' }]), /ends before it starts/);
  });
});
