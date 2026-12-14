import * as assert from 'assert';
import * as fs from 'fs';
import { Cart, P8Layout } from '../src/cart/cart';
import { blankMemory, clearSilentSlides, FLAGS, MAP, MUSIC, SFX, SFX_SIZE, SHARED } from '../src/cart/memory';
import { layoutOf, readP8, sectionLines } from '../src/cart/p8';
import {
  applyReplaces, gffRow, gfxRow, mapRow, musicRow, savedSections, sfxRow, SoundWrite, TextReplace, writeGraphics, writeSound,
} from '../src/cart/write';
import { firstDiff, fixture, randomOf, sfxLine } from './helpers';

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

  it('gives a cart of one line one blank second line before both of its new sections', () => {
    const one = HEAD[0];
    const next = read(one);
    setNote(next, 1, 0, 0x0a18);
    next[MUSIC] = 0x01;
    const written = apply(one, edits(writeSound(one, next)));
    // A blank line after the last sfx row would be one more sfx row.
    assert.deepEqual(written.split('\n'), [one, '', '__sfx__', SFX_ZERO, sfxRow(next, 1), '__music__', '00 01424344']);
    assert.deepEqual(read(written), next);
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
    const { below } = randomOf(3);
    let rewrites = 0;
    for (const [name, text, version] of carts) {
      const original = { text, cart: cartOf(text) };
      const before = original.cart.memory;
      for (let i = 0; i < 400; i++) {
        const next = before.slice();
        for (let n = 1 + below(4); n > 0; n--) {
          const sfx = below(64), base = SFX + sfx * SFX_SIZE;
          for (let c = 64; c < 68; c++) next[base + c] = below(256);
          for (let k = 1 + below(32); k > 0; k--) setNote(next, sfx, below(32), below(0x10000));
        }
        for (let n = 1 + below(3); n > 0; n--) {
          const base = MUSIC + below(64) * 4;
          for (let c = 0; c < 4; c++) next[base + c] = below(256);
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

// The row text of each graphics section, and the address and size in bytes of its rows.
const GRAPHICS_ROWS = [['gfx', gfxRow, 0, 64], ['gff', gffRow, FLAGS, 128], ['map', mapRow, MAP, 128]] as const;

type Read = { text: string; cart: Cart };
const readOf = (text: string): Read => ({ text, cart: cartOf(text) });

// The lines of a text outside the sprite, flag and map sections, their headers included.
function outsideGraphics({ text, cart }: Read): string[] {
  const layout = cart.layout!;
  const inside = new Set(layout.sections.filter(s => ['gfx', 'gff', 'map'].includes(s.name))
    .flatMap(s => [s.header, ...s.rows]));
  return layout.lines.flatMap((line, i) => inside.has(i) ? [] : [text.slice(line.start, line.end)]);
}

// Each row line of the three sections in the written text is the original line where its row did not change, and
// the row of next elsewhere.
function checkGraphicsRows(where: string, from: Read, to: Read, next: Uint8Array): void {
  for (const [name, row, start, size] of GRAPHICS_ROWS) {
    const old = sectionLines(from.text, from.cart.layout!, name);
    sectionLines(to.text, to.cart.layout!, name).forEach((line, r) => {
      const base = start + r * size;
      const kept = r < old.length && next.subarray(base, base + size).every((b, k) => b === from.cart.memory[base + k]);
      assert.equal(line, kept ? old[r] : row(next, r), `${where}: ${name} row ${r}`);
    });
  }
}

describe('writing sprite, flag and map rows', () => {
  const hex = (byte: number) => byte.toString(16).padStart(2, '0');
  const gfx = (r: number) => r.toString(16).repeat(128);
  const map = (r: number) => hex(r + 1).repeat(128);

  it('writes each gfx, gff and map row of PICO-8\'s own file as PICO-8 does', () => {
    const text = load('basic.pico8.p8');
    const memory = read(text);
    const layout = cartOf(text).layout!;
    const lines = GRAPHICS_ROWS.map(([name]) => sectionLines(text, layout, name));
    assert.deepEqual(lines.map(l => l.length), [128, 2, 32]);
    GRAPHICS_ROWS.forEach(([name, row], i) => lines[i].forEach((line, r) => assert.equal(row(memory, r), line, `${name} ${r}`)));
  });

  it('replaces only the rows that change and keeps every other byte', () => {
    const text = load('basic.p8');
    const next = read(text);
    // Pixel (5, 9) is the high four bits of byte 9 * 64 + 2.
    next[9 * 64 + 2] = (next[9 * 64 + 2] & 0x0f) | 0xc0;
    next[FLAGS + 130] = 0x81;
    next[MAP + 2 * 128 + 3] = 0xab;
    const result = writeGraphics(text, next);
    const layout = cartOf(text).layout!;
    const rowLine = (name: string, r: number) => layout.sections.find(s => s.name === name)!.rows[r];
    const [gfxLine9, gffLine1, mapLine2] = [rowLine('gfx', 9), rowLine('gff', 1), rowLine('map', 2)];
    const before = text.split('\n');
    const put = (line: number, at: number, digits: string) =>
      before[line].slice(0, at) + digits + before[line].slice(at + digits.length);
    assert.deepEqual(result, [
      { ...lineAt(text, gfxLine9), text: put(gfxLine9, 5, 'c') },
      { ...lineAt(text, gffLine1), text: put(gffLine1, 4, '81') },
      { ...lineAt(text, mapLine2), text: put(mapLine2, 6, 'ab') },
    ]);
    const after = apply(text, result).split('\n');
    assert.equal(after.length, before.length);
    assert.deepEqual(before.flatMap((line, i) => line === after[i] ? [] : [i]), [gfxLine9, gffLine1, mapLine2]);
    assert.deepEqual(read(apply(text, result)), next);
  });

  it('writes map rows 32–63 and sprites 128–255 into the lower rows of __gfx__', () => {
    const text = load('basic.p8');
    const next = read(text);
    // mset(0,32,0x21) makes pixel (0,64) colour 1 and pixel (1,64) colour 2 (m4 §3).
    next[SHARED] = 0x21;
    const result = writeGraphics(text, next);
    const line = cartOf(text).layout!.sections.find(s => s.name === 'gfx')!.rows[64];
    const { start, end } = lineAt(text, line);
    assert.deepEqual(result, [{ start, end, text: '12' + text.slice(start + 2, end) }]);
    assert.deepEqual(read(apply(text, result)), next);
  });

  it('writes the missing rows before a changed one as they are in memory', () => {
    const text = cart([...HEAD, '__gfx__', ...Array.from({ length: 8 }, (_, r) => gfx(r)), '__map__', map(0)]);
    const next = read(text);
    next[70 * 64 + 10] = 0x5a;
    const result = writeGraphics(text, next);
    const rows = [...Array<string>(62).fill('0'.repeat(128)), '0'.repeat(20) + 'a5' + '0'.repeat(106)];
    assert.deepEqual(result, [{ ...at(text.indexOf('__map__')), text: rows.map(r => r + '\n').join('') }]);
    assert.deepEqual(read(apply(text, result)), next);
  });

  it('fills a blank row line in place', () => {
    const text = cart([...HEAD, '__map__', map(0), map(1), '', map(3)]);
    const next = read(text);
    next[MAP + 2 * 128 + 5] = 0x3c;
    const result = writeGraphics(text, next);
    assert.deepEqual(result, [{ ...at(text.indexOf('\n\n') + 1), text: '00'.repeat(5) + '3c' + '00'.repeat(122) }]);
    assert.deepEqual(read(apply(text, result)), next);
  });

  it('adds a missing section before the next one in PICO-8\'s order', () => {
    const lines = (...l: string[]) => l.map(line => line + '\n').join('');
    const cases: [string, string, (next: Uint8Array) => void, string][] = [
      [cart([...HEAD, '__gfx__', gfx(1), '__map__', map(0)]), '__map__', next => { next[FLAGS + 3] = 0x12; },
        lines('__gff__', '00'.repeat(3) + '12' + '00'.repeat(124))],
      [cart([...HEAD, '__gfx__', gfx(1), '__sfx__', ROW]), '__sfx__', next => { next[MAP + 128 + 1] = 0x34; },
        lines('__map__', '0'.repeat(256), '0034' + '00'.repeat(126))],
      [cart([...HEAD, '__lua__', 'x=1']), '', next => { next[64 + 3] = 0x56; },
        lines('__gfx__', '0'.repeat(128), '0'.repeat(6) + '65' + '0'.repeat(120))],
      // A row added to __gfx__ at the same place comes before the new section.
      [cart([...HEAD, '__gfx__', gfx(1), '__map__', map(0)]), '__map__',
        next => { next[64 + 3] = 0x56; next[FLAGS + 3] = 0x12; },
        lines('0'.repeat(6) + '65' + '0'.repeat(120), '__gff__', '00'.repeat(3) + '12' + '00'.repeat(124))],
      // In a cart whose last line has no break, the rows added to __gfx__ and the new section both go at the end,
      // each after a break, and make one edit.
      [cart([...HEAD, '__gfx__', gfx(1)]).slice(0, -1), '', next => { next[64 + 3] = 0x56; next[FLAGS + 3] = 0x12; },
        '\n' + '0'.repeat(6) + '65' + '0'.repeat(120) + '\n__gff__\n' + '00'.repeat(3) + '12' + '00'.repeat(124)],
      // Section names count from the third line on (M1 fact 4), so a cart of one line gets one blank second line,
      // before all of its new sections.
      [HEAD[0], '', next => { next[0] = 0x21; next[FLAGS] = 0x01; },
        '\n\n__gfx__\n12' + '0'.repeat(126) + '\n__gff__\n01' + '0'.repeat(254)],
    ];
    cases.forEach(([text, before, change, expected], i) => {
      const next = read(text);
      change(next);
      const result = writeGraphics(text, next);
      assert.deepEqual(result, [{ ...at(before === '' ? text.length : text.indexOf(before)), text: expected }], `cart ${i}`);
      assert.deepEqual(read(apply(text, result)), next, `cart ${i}`);
    });
  });

  it('counts the rows of repeated sections together', () => {
    const text = cart([...HEAD, '__map__', map(0), map(1), '__sfx__', ROW, '__map__', map(2)]);
    const next = read(text);
    next[MAP + 2 * 128 + 7] = 0x9f;
    const result = writeGraphics(text, next);
    const line = cartOf(text).layout!.sections.filter(s => s.name === 'map')[1].rows[0];
    assert.deepEqual(result, [{ ...lineAt(text, line), text: '03'.repeat(7) + '9f' + '03'.repeat(120) }]);
    assert.deepEqual(read(apply(text, result)), next);
  });

  it('keeps CRLF and a BOM', () => {
    // A cart can hold fewer than 128 gfx rows, as PICO-8 writes them only up to the last one that is not zero
    // (M1 fact 7). This copy of basic.p8 keeps only its first 64, so that the changed row is past the last one.
    const lines = load('basic.p8').split('\n');
    const header = lines.indexOf('__gfx__');
    const text = '\ufeff' + [...lines.slice(0, header + 65), ...lines.slice(header + 129)].join('\r\n');
    const next = read(text);
    // Cell (5, 40) is byte 0x1000 + 8 * 128 + 5, in gfx row 80 (m4 §3).
    next[SHARED + 8 * 128 + 5] = 0x21;
    const result = writeGraphics(text, next);
    const rows = [...Array<string>(16).fill('0'.repeat(128)), '0'.repeat(10) + '12' + '0'.repeat(116)];
    assert.deepEqual(result, [{ ...at(text.indexOf('__gff__')), text: rows.map(r => r + '\r\n').join('') }]);
    const written = apply(text, result);
    assert.equal(written[0], '\ufeff');
    assert.equal(written.replace(/\r\n/g, '').includes('\n'), false);
    assert.deepEqual(read(written), next);
  });

  it('leaves __label__, the sound rows and the code as they are', () => {
    // PICO-8's own file has __label__ between __gfx__ and __gff__, ending with a blank line (M1 fact 7); sparse.p8
    // has 3 gfx rows and neither __gff__ nor __map__.
    for (const name of ['basic.pico8.p8', 'sparse.p8']) {
      const original = readOf(load(name));
      const next = original.cart.memory.slice();
      next[3 * 64 + 1] ^= 0x35;
      next[100 * 64 + 7] ^= 0x9c;
      next[FLAGS + 200] ^= 0x44;
      next[MAP + 31 * 128 + 127] ^= 0xee;
      const written = readOf(apply(original.text, writeGraphics(original.text, next)));
      assert.deepEqual(outsideGraphics(written), outsideGraphics(original), name);
      checkGraphicsRows(name, original, written, next);
      assert.deepEqual(written.cart.memory, next, name);
    }
  });

  it('reads back to the memory it was given for 400 random changes', function () {
    this.timeout(30000);
    const basic = load('basic.p8');
    const carts: [string, string][] = [
      ['basic.p8', basic], ['sparse.p8', load('sparse.p8')], ['basic.p8 in CRLF', basic.replace(/\n/g, '\r\n')],
    ];
    const { below } = randomOf(4);
    for (const [name, text] of carts) {
      const original = readOf(text);
      const outside = outsideGraphics(original);
      for (let i = 0; i < 400; i++) {
        const next = original.cart.memory.slice();
        // Bytes 0x0000–0x30ff: the sheet, the map and the flags.
        for (let n = 1 + below(6); n > 0; n--) next[below(MUSIC)] = below(256);
        const where = `${name}, change ${i}`;
        const written = readOf(apply(text, writeGraphics(text, next)));
        const diff = firstDiff(written.cart.memory, next);
        assert.equal(diff, undefined, `${where}: ${diff}`);
        assert.deepEqual(outsideGraphics(written), outside, where);
        checkGraphicsRows(where, original, written, next);
      }
    }
  });

  it('refuses misuse', () => {
    assert.throws(() => writeGraphics('hello\n', blankMemory()), /not a \.p8 cart/);
    const unreadable = cart([...HEAD, '__gfx__', '0'.repeat(127)]);
    assert.throws(() => writeGraphics(unreadable, read(unreadable)), /graphics of the cart cannot be read/);
    const text = load('basic.p8');
    const next = read(text);
    assert.throws(() => writeGraphics(text, next.slice(0, 100)), /holds 100 bytes instead of 17152/);
    next[MUSIC] ^= 1;
    assert.throws(() => writeGraphics(text, next), /differs outside the graphics/);
  });
});

// The live story rich: PICO-8 left out the sheet of one row of zeros, so that its first save looked cut short (m7 flow Ruling 68).
// probes/utf8/q25-sections.js has PICO-8 0.2.7's .p8 writer save each of these carts.
describe('PICO-8, as it saves a cart,', () => {
  const saved = (lines: string[]) => savedSections(cart(lines), layoutOf(cart(lines))!);
  const DATA = [
    '__gfx__', '0'.repeat(128), '', '__gff__', '0'.repeat(256), '__map__', '0'.repeat(256), '0'.repeat(256), '__sfx__', SFX_ZERO, SFX_DEFAULT, '__music__', '00 41424344',
  ];

  it('leaves out a section of data whose rows, blank lines among them, all read as a blank cart\'s, and one without rows', () => {
    assert.deepStrictEqual([saved([...HEAD, '__lua__', 'x=1', ...DATA]), saved([...HEAD, '__lua__', '__gfx__', '__map__'])], [['lua'], ['lua']]);
  });

  it('leaves out a label whose rows are all of colour 0, 128 of them or one, and keeps one with a pixel of another colour', () => {
    const label = (...rows: string[]) => saved([...HEAD, '__lua__', '__label__', ...rows]);
    assert.deepStrictEqual([label(...Array<string>(128).fill('0'.repeat(128))), label('0'.repeat(128)), label('', '0'.repeat(128)), label('0'.repeat(127) + '1')],
      [['lua'], ['lua'], ['lua'], ['lua', 'label']]);
  });

  it('keeps the code and the other sections, and a section of data with one row of a blank cart\'s otherwise written or not read', () => {
    const others = ['__meta:title__', 'x', '__change_mask__', '0'];
    assert.deepStrictEqual(saved([...HEAD, '__lua__', ...others]), ['lua', 'meta', 'changeMask']);
    const kept = [
      // sfx 1 at speed 1, where a blank cart's has 16; a pitch that reads as the blank one; an upper-case digit, which is not
      // read; a row more than the section holds.
      ['__sfx__', SFX_ZERO, SFX_ZERO], ['__sfx__', SFX_ZERO, `0010000040${'0'.repeat(158)}`], ['__gfx__', '0'.repeat(127) + 'A'],
      ['__gff__', '0'.repeat(256), '0'.repeat(256), '0'.repeat(256)],
    ];
    assert.deepStrictEqual(kept.map(rows => saved([...HEAD, '__lua__', ...rows])), [['lua', 'sfx'], ['lua', 'sfx'], ['lua', 'gfx'], ['lua', 'gff']]);
  });
});
