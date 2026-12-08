import * as assert from 'assert';
import * as fs from 'fs';
import { Cart, DataSection, firstUnreadable, GRAPHICS_SECTIONS, SOUND_SECTIONS, Unreadable } from '../src/cart/cart';
import { LABEL_DIGITS } from '../src/cart/memory';
import { readP8, rowShape, sectionLines, startsSection } from '../src/cart/p8';
import { cartText, fixture, hex, readDump } from './helpers';

const cartOf = (text: string) => { const r = readP8(text); assert.equal(r.kind, 'cart'); return (r as { cart: Cart }).cart; };

describe('.p8 reader', () => {
  it('reads the memory PICO-8 0.2.7 reads from rows.p8', () => {
    const text = fs.readFileSync(fixture('rows.p8'), 'latin1');
    const cart = cartOf(text);
    const dump = readDump(fixture('rows.pico8.txt'));
    assert.equal(dump.size, 268);
    for (const [address, bytes] of dump) assert.equal(hex(cart.memory.subarray(address, address + 64)), bytes, address.toString(16));
    assert.deepEqual(cart.unreadable, []);
  });
  it('reads CRLF line breaks and a BOM as it reads LF', () => {
    const lf = fs.readFileSync(fixture('rows.p8'), 'latin1');
    const crlf = cartOf('\ufeff' + lf.replace(/\n/g, '\r\n'));
    assert.deepEqual(crlf.memory, cartOf(lf).memory);
    assert.equal(crlf.layout!.bom, true); assert.equal(crlf.layout!.eol, '\r\n');
    assert.equal(cartOf(lf).layout!.bom, false); assert.equal(cartOf(lf).layout!.eol, '\n');
    const lines = crlf.layout!.lines;
    assert.equal(lines.length, cartOf(lf).layout!.lines.length);
    assert.deepEqual(lines[0], { start: 1, end: 42, next: 44 });
    assert.deepEqual(lines[1], { start: 44, end: 54, next: 56 });
    assert.deepEqual(lines[6], { start: lines[6].start, end: lines[6].start, next: lines[6].start + 2 });
  });
  it('marks a section unreadable at its first bad line', () => {
    const cases: [[string, string[]][], Unreadable][] = [
      [[['__gfx__', ['1'.repeat(128), 'A'.repeat(128)]]], { section: 'gfx', line: 5, reason: 'character' }],
      [[['__gfx__', ['0'.repeat(127)]]], { section: 'gfx', line: 4, reason: 'length' }],
      [[['__gfx__', ['0'.repeat(129)]]], { section: 'gfx', line: 4, reason: 'length' }],
      [[['__gfx__', ['0'.repeat(64) + ' ' + '0'.repeat(63)]]], { section: 'gfx', line: 4, reason: 'character' }],
      [[['__gfx__', ['__foo__']]], { section: 'gfx', line: 4, reason: 'length' }],
      [[['__music__', ['01 0102030']]], { section: 'music', line: 4, reason: 'length' }],
      [[['__music__', ['01 010203040']]], { section: 'music', line: 4, reason: 'length' }],
      [[['__music__', ['01-01020304']]], { section: 'music', line: 4, reason: 'character' }],
      [[['__label__', ['w'.repeat(128)]]], { section: 'label', line: 4, reason: 'character' }],
      [[['__gff__', ['0'.repeat(256), '0'.repeat(256), '0'.repeat(256)]]], { section: 'gff', line: 6, reason: 'extraLine' }],
      [[['__gff__', ['0'.repeat(256)]], ['__map__', []], ['__gff__', ['0'.repeat(256), '0'.repeat(256)]]], { section: 'gff', line: 8, reason: 'extraLine' }],
      [[['__map__', ['00\r' + '0'.repeat(253)]]], { section: 'map', line: 4, reason: 'character' }],
    ];
    for (const [sections, expected] of cases) assert.deepEqual(cartOf(cartText(sections)).unreadable, [expected]);
    assert.deepEqual(cartOf(cartText([['__gfx__', []], ['__map__', ['0']], ['__gfx__', ['0']]])).unreadable,
      [{ section: 'map', line: 5, reason: 'length' }, { section: 'gfx', line: 7, reason: 'length' }]);
  });
  it('keeps the defaults of an unreadable section and reads the others', () => {
    const cart = cartOf(cartText([['__gfx__', ['1'.repeat(128), 'A'.repeat(128)]], ['__music__', ['01 01020304']]]));
    assert.equal(cart.memory[0], 0);
    assert.equal(hex(cart.memory.subarray(0x3100, 0x3104)), '81020304');
    assert.deepEqual(firstUnreadable(cart, GRAPHICS_SECTIONS), { section: 'gfx', line: 5, reason: 'character' });
    assert.equal(firstUnreadable(cart, SOUND_SECTIONS), undefined);
  });
  it('reads trailing blank lines past the last row without complaint', () => {
    assert.deepEqual(cartOf(cartText([['__gff__', ['0'.repeat(256), '0'.repeat(256), '', '']]])).unreadable, []);
  });
  it('starts a section at a line that begins with its name, as PICO-8 does', () => {
    const cart = cartOf(cartText([['__map__x', ['33'.repeat(128)]]]));
    assert.equal(cart.memory[0x2000], 0x33);
    assert.deepEqual(cart.unreadable, []);
    for (const line of [' __gff__', '__GFF__'])
      assert.deepEqual(cartOf(cartText([['__map__', [line]]])).unreadable, [{ section: 'map', line: 4, reason: 'length' }]);
    const second = cartOf('pico-8 cartridge // http://www.pico-8.com\n__gfx__\n' + '1'.repeat(128) + '\n');
    assert.equal(second.memory[0], 0);
    assert.deepEqual(second.layout!.sections, []);
  });
  it('starts a section at a line that begins with any section name PICO-8 0.2.7 knows', () => {
    const names = [['__lua__', 'lua'], ['__gfx__', 'gfx'], ['__gff__', 'gff'], ['__map__', 'map'], ['__sfx__', 'sfx'],
      ['__music__', 'music'], ['__label__', 'label'], ['__change_mask__', 'changeMask'], ['__meta:', 'meta']];
    for (const [header, name] of names)
      assert.deepEqual(cartOf(cartText([[header + 'x', ['']]])).layout!.sections.map(s => [s.name, s.header, s.rows]), [[name, 2, [3]]], header);
  });
  it('tells a line that starts a section', () => {
    assert.deepStrictEqual(['__gfx__', '__map__x', '__meta:x', '##end_p8 x'].map(line => startsSection(line)), [true, true, true, true]);
    assert.deepStrictEqual([' __gff__', '__GFF__', '__foo__', 'x__lua__'].map(line => startsSection(line)), [false, false, false, false]);
  });
  it('reads no data from the rows of a change mask section, as PICO-8 does', () => {
    for (const header of ['__change_mask__', '__change_mask__x']) {
      const cart = cartOf(cartText([['__music__', ['01 01020304']], [header, ['fa', '02 05060708']]]));
      assert.deepEqual(cart.unreadable, [], header);
      assert.equal(hex(cart.memory.subarray(0x3100, 0x3108)), '8102030441424344', header);
    }
  });
  it('stops reading at a line that begins with ##end_p8, as PICO-8 does', () => {
    for (const marker of ['##end_p8', '##end_p8x', '##end_p8 ']) {
      const text = cartText([['__lua__', ['a=1']], ['__gfx__', ['1'.repeat(128)]],
        [marker, ['2'.repeat(128), '__map__', '22'.repeat(128), '__lua__', 'b=2']]]);
      const cart = cartOf(text);
      assert.deepEqual([cart.memory[0], cart.memory[64], cart.memory[0x2000]], [0x11, 0, 0], marker);
      assert.deepEqual(cart.unreadable, [], marker);
      assert.deepEqual(sectionLines(text, cart.layout!, 'lua'), ['a=1'], marker);
      assert.deepEqual(cart.layout!.sections.map(s => [s.name, s.header, s.rows]),
        [['lua', 2, [3]], ['gfx', 4, [5]], ['end', 6, [7, 8, 9, 10, 11]]], marker);
    }
    for (const line of [' ##end_p8', '##END_P8', '##end_p'])
      assert.deepEqual(cartOf(cartText([['__gfx__', [line]]])).unreadable, [{ section: 'gfx', line: 4, reason: 'length' }], line);
    const second = cartOf('pico-8 cartridge // http://www.pico-8.com\n##end_p8\n__gfx__\n' + '1'.repeat(128) + '\n');
    assert.equal(second.memory[0], 0x11);
  });
  it('reads a missing or blank sfx 0 with speed 1 and any other missing sfx with speed 16, as PICO-8 does', () => {
    const speeds = (sections: [string, string[]][]) => { const m = cartOf(cartText(sections)).memory; return [m[0x3241], m[0x3285]]; };
    const row = ('00100000' + '24730').padEnd(168, '0');
    assert.deepEqual(speeds([['__gfx__', ['1'.repeat(128)]]]), [1, 16]);
    assert.deepEqual(speeds([['__sfx__', []], ['__gfx__', ['1'.repeat(128)]]]), [1, 16]);
    assert.deepEqual(speeds([['__sfx__', ['', row]]]), [1, 16]);
    assert.deepEqual(speeds([['__sfx__', [row, '', row]]]), [16, 16]);
    assert.deepEqual(speeds([['__sfx__', ['00100000'.padEnd(168, '0')]]]), [16, 16]);
  });
  it('takes the slide off silent notes when the cart is version 10 or older, as PICO-8 does', () => {
    const slide = ('00100000' + '16301' + '16371' + '00001').padEnd(168, '0');
    const kept = 'd610d61e0010', cleared = 'd600d61e0000';
    const notes = (second: string, more: string[] = []) =>
      hex(cartOf(cartText([['__sfx__', [slide, ...more]]]).replace('version 42', second)).memory.subarray(0x3200, 0x3206));
    for (const second of ['version 11', 'version11', 'version\t11', 'version 11x', 'version 011', 'version +11', 'version 43',
      'version -4294967285'])
      assert.equal(notes(second), kept, second);
    for (const second of ['version 10', 'version 8', '-- no version line', 'version x', ' version 11', 'Version 11', 'version -11',
      'version 0x0b', 'version 4294967306'])
      assert.equal(notes(second), cleared, second);
    const sfx = (header: string, note: string) => (header + note).padEnd(168, '0');
    for (const more of [[sfx('00104000', '24730')], [sfx('00100040', '24730')], [...Array(62).fill(''), sfx('00100000', '24830')]])
      assert.equal(notes('version 8', more), kept, more.at(-1));
    for (const more of [[sfx('00103f00', '24730')], [sfx('00100021', '24730')], [sfx('80100000', '24730')], [sfx('00800000', '24730')]])
      assert.equal(notes('version 8', more), cleared, more.at(-1));
  });
  it('has a label when a row line follows __label__', () => {
    assert.equal(cartOf(cartText([['__label__', []]])).hasLabel, false);
    assert.equal(cartOf(cartText([['__label__', []]])).label, undefined);
    const blank = cartOf(cartText([['__label__', ['']]]));
    assert.equal(blank.hasLabel, true); assert.equal(blank.label!.length, 16384); assert.ok(blank.label!.every(c => c === 0));
    const row = cartOf(cartText([['__label__', [LABEL_DIGITS.repeat(4)]]]));
    assert.equal(row.label![31], 31); assert.equal(row.label![128], 0);
    const bad = cartOf(cartText([['__label__', ['w'.repeat(128)]]]));
    assert.equal(bad.hasLabel, true); assert.equal(bad.label, undefined);
    const second = cartOf(cartText([['__label__', []], ['__label__', ['1'.repeat(128)]]]));
    assert.equal(second.hasLabel, true); assert.equal(second.label![0], 1); assert.equal(second.label![128], 0);
    const followed = cartOf(cartText([['__label__', []], ['__gff__', ['0'.repeat(256)]]]));
    assert.equal(followed.hasLabel, false);
    for (const after of [[], ['0'.repeat(128)]])
      assert.equal(cartOf(cartText([['__label__', []], ['##end_p8', after]])).hasLabel, false, after.join());
  });
  it('continues the rows of an earlier section with the same name, as PICO-8 does', () => {
    const cart = cartOf(cartText([['__gfx__', ['1'.repeat(128), '1'.repeat(128)]], ['__label__', ['1'.repeat(128)]],
      ['__gfx__', ['2'.repeat(128)]], ['__label__', ['2'.repeat(128), '3'.repeat(128)]]]));
    assert.deepEqual([0, 64, 128, 192].map(a => cart.memory[a]), [0x11, 0x11, 0x22, 0]);
    assert.equal(cart.hasLabel, true);
    assert.deepEqual([0, 1, 2, 3].map(r => cart.label![r * 128]), [1, 2, 3, 0]);
    assert.deepEqual(cart.unreadable, []);
    assert.deepEqual(cart.layout!.sections.map(s => [s.name, s.header, s.rows]),
      [['gfx', 2, [3, 4]], ['label', 5, [6]], ['gfx', 7, [8]], ['label', 9, [10, 11]]]);
  });
  it('is a cart when its first line, from its first p, starts with pico-8 cartridge', () => {
    assert.equal(readP8('').kind, 'notCart');
    assert.equal(readP8('hello\n').kind, 'notCart');
    assert.equal(readP8('PICO-8 cartridge // http://www.pico-8.com\n').kind, 'notCart');
    assert.equal(readP8('p pico-8 cartridge // http://www.pico-8.com\n').kind, 'notCart');
    assert.equal(readP8('xx pico-8 cartridge // http://www.pico-8.com\nversion 42\n').kind, 'cart');
  });
  it('records the lines of each section', () => {
    const text = 'pico-8 cartridge // http://www.pico-8.com\nversion 42\n__lua__\nx=1\n__gfx__\n00\n\n__meta:t__\nm\n__lua__\ny=2\n';
    const layout = cartOf(text).layout!;
    assert.deepEqual(layout.sections.map(s => [s.name, s.header, s.rows]),
      [['lua', 2, [3]], ['gfx', 4, [5, 6]], ['meta', 7, [8]], ['lua', 9, [10]]]);
    assert.deepEqual(layout.lines[5], { start: text.indexOf('00\n'), end: text.indexOf('00\n') + 2, next: text.indexOf('00\n') + 3 });
    assert.equal(layout.lines.length, 11);
    assert.deepEqual(sectionLines(text, layout, 'lua'), ['x=1', 'y=2']);
  });
  it('gives the row length and the row count it reads for each data section', () => {
    const shapes = { gfx: [128, 128], label: [128, 128], gff: [256, 2], map: [256, 32], sfx: [168, 64], music: [11, 64] };
    for (const [section, shape] of Object.entries(shapes) as [DataSection, number[]][]) {
      const { width, capacity } = rowShape(section);
      assert.deepEqual([width, capacity], shape, section);
      const row = section === 'music' ? '00 41424344' : '0'.repeat(width);
      const read = (rows: string[]) => cartOf(cartText([[`__${section}__`, rows]])).unreadable.map(u => u.reason);
      assert.deepEqual(read(Array(capacity).fill(row)), [], section);
      assert.deepEqual(read([row.slice(1)]), ['length'], section);
      assert.deepEqual(read([...Array(capacity).fill(''), row]), ['extraLine'], section);
    }
  });
});
