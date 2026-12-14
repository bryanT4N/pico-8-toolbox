import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import type { Run } from '../src/cart/blank';
import { MEMORY_SIZE, MUSIC, sfxBase } from '../src/cart/memory';
import { layoutOf, readP8, sectionLines } from '../src/cart/p8';
import { musicRow, sfxRow } from '../src/cart/write';
import { includeLines } from '../src/code/includes';
import { pasted } from '../src/code/pasted';
import { dataBeside, packCart } from '../src/pico8/pack';
import type { PackedCart } from '../src/pico8/pack';
import { packed, readForm } from '../src/text/forms';
import { dataMemory } from '../src/text/generated';
import { literalBytes } from '../src/text/p8scii';
import { firstDiff, fixture, generatedFiles, gffRows, gfxRows, goldenText, mapRows, sfxLine, span } from './helpers';

// The files of the folder /g, by their paths from there.
type Files = Record<string, string | Uint8Array>;
const bytesIn = (contents: string | Uint8Array) => (typeof contents === 'string' ? Buffer.from(contents) : Buffer.from(contents));
const latin1 = (contents: string | Uint8Array) => bytesIn(contents).toString('latin1');
const readIn = (files: Files) => async (file: string) => {
  const contents = files[path.posix.relative('/g', file)];
  return contents === undefined ? undefined : bytesIn(contents);
};
const pack = (files: Files, cart = 'game.p8') => packCart(`/g/${cart}`, readIn(files), 'linux');

// The memory of a cart with a sheet, a map, flags and sfx of its own, and blank parts between them.
const OWN = new Uint8Array(Buffer.from(JSON.parse(fs.readFileSync(fixture('text/blank-runs.json'), 'utf8')).memory, 'base64'));
const LABEL = span(0, 127).map(y => (y % 2 === 0 ? '7' : 'v').repeat(128));

// A memory whose blank parts are these alone.
function memoryWith(...parts: Run[]): Uint8Array {
  const memory = new Uint8Array(MEMORY_SIZE).fill(0x11);
  for (const { address, length } of parts) memory.fill(0, address, address + length);
  return memory;
}
const notesOf = (sfx: number): Run => ({ address: sfxBase(sfx), length: 64 });

// A cart with this code and memory, and with a section of every kind.
function cartOf(code: readonly string[], memory: Uint8Array = OWN, version = 43): string {
  return ['pico-8 cartridge // http://www.pico-8.com', `version ${version}`, '__lua__', ...code, '__gfx__', ...gfxRows(memory), '__label__', ...LABEL,
    '__gff__', ...gffRows(memory), '__map__', ...mapRows(memory), '__sfx__', ...span(0, 63).map(sfx => sfxRow(memory, sfx)),
    '__music__', ...span(0, 63).map(pattern => musicRow(memory, pattern)), '', '__meta:title__', 'a game', ''].join('\n');
}

function cartIn(text: string) {
  const read = readP8(text);
  if (read.kind !== 'cart') throw new Error('not a cart');
  return read.cart;
}
const linesOf = (text: string, section: 'lua' | 'gfx') => sectionLines(text, layoutOf(text)!, section);

// The lines of a cart without the sections that can take glyph data, and without the names of the included files.
function otherLines(text: string): string[] {
  const { lines, sections } = layoutOf(text)!, includes = new Set(includeLines(text).map(({ line }) => line));
  const data = new Set(sections.filter(({ name }) => ['gfx', 'gff', 'map', 'sfx'].includes(name)).flatMap(({ header, rows }) => [header, ...rows]));
  return lines.map(({ start, end }, i) => (includes.has(i) ? text.slice(start, end).replace(/#include .*/, '#include') : text.slice(start, end)))
    .filter((_, i) => !data.has(i));
}

// The code of a packed generated file as PICO-8 runs it, the runs that it reads, and the data that these and itself give.
interface Found { code: string; runs: Run[]; stream: Uint8Array }

// The packed files of a copy in the order of their lines, once everything else in it is found to be the cart's own: what
// PICO-8 runs of the cart and of its other included files, every other line, the line breaks, and each byte of the memory
// that no packed code reads.
async function packedIn(files: Files, made: PackedCart | undefined, cart = 'game.p8'): Promise<Found[]> {
  assert.equal(made?.cart, cart);
  const own = latin1(files[cart]), copy = latin1(made!.files.get(cart)!);
  assert.deepEqual(otherLines(copy), otherLines(own));
  assert.deepEqual(new Set(copy.match(/\r?\n/g)), new Set(own.match(/\r?\n/g)));
  const before = await pasted(`/g/${cart}`, own, async file => (await readIn(files)(file))?.toString(), 'linux');
  const after = await pasted(`/t/in/${cart}`, copy, async file => {
    const bytes = made!.files.get(path.posix.relative('/t/in', file));
    return bytes && bytesIn(bytes).toString();
  }, 'linux');
  assert.equal(after.length, before.length);
  const { memory, unreadable } = cartIn(copy), unread = memory.slice(), found: Found[] = [];
  before.forEach((part, k) => {
    const { text: code, missing } = after[k];
    if (!part.text.includes('\nlocal n,d,p,r,c')) {
      assert.deepEqual([code, missing], [part.text, part.missing]);
      return;
    }
    const [, numbers = ''] = /,split"([\d,]+)"\nfor i=1,#m,2 do d\.\.=chr\(peek\(m\[i\],m\[i\+1\]\)\) memset\(/.exec(code) ?? [];
    const runs = [...numbers.matchAll(/(\d+),(\d+)/g)].map(([, address, length]) => ({ address: Number(address), length: Number(length) }));
    const [, rest = '""'] = /^(?:d\.\.=|local n,d,p,r,c=\{\},)(".*?")(?:,1,1>>>16,0)?$/m.exec(code) ?? [];
    const read = runs.flatMap(({ address, length }) => [...memory.subarray(address, address + length)]);
    found.push({ code, runs, stream: Uint8Array.from([...read, ...literalBytes(rest)!]) });
    for (const { address, length } of runs) {
      assert.deepEqual(unread.subarray(address, address + length), memory.subarray(address, address + length), 'two codes read one part');
      unread.fill(0, address, address + length);
    }
  });
  // The blank parts are zeros in the cart, as they are here once their data is taken out.
  assert.equal(firstDiff(unread, cartIn(own).memory), undefined);
  assert.deepEqual(unreadable.map(({ section, reason }) => [section, reason]), cartIn(own).unreadable.map(({ section, reason }) => [section, reason]));
  return found;
}

// The code that PICO-8 runs of a generated file of these packed into the runs.
function codeWith(files: Files, name: string, runs: readonly Run[], reloads: boolean): string {
  const data = files[name.replace(/\.lua$/, '.p8')];
  return packed(readForm(String(files[name]), data === undefined ? undefined : dataMemory(String(data)))!, runs, reloads) + '\n\n';
}

const GUARD = 'rawset(_ENV,"reload",';
const ONE = goldenText('one-plain'), TWO = goldenText('two-styled-small'), KANA = goldenText('kana-styled');
const CODE = ['-- lark', '-- by the river', '#include game.text.lua', 'print("你好",8,8,7)', 'x=1'];
const FORMS = ['code', 'beside'] as const;

describe('the packed copy of a cart', () => {
  for (const [name, text] of Object.entries({ 'one-plain': ONE, 'two-styled-small': TWO, 'kana-styled': KANA })) {
    it(`holds the glyph data of ${name} in the cart's blank parts, the same from the form in the code and from the form beside`, async () => {
      const filesOf = (form: 'code' | 'beside') => ({ 'game.p8': cartOf(CODE), ...generatedFiles('game', text, form) });
      const [made, other] = await Promise.all(FORMS.map(form => pack(filesOf(form))));
      assert.deepEqual(other, made);
      assert.deepEqual([...made!.files.keys()].sort(), ['1-game.text.lua', 'game.p8']);
      const [found, ...others] = await packedIn(filesOf('code'), made);
      assert.deepEqual([found.stream, found.runs, others], [text.stream, [{ address: 0x300, length: text.stream.length }], []]);
      assert.equal(found.code, codeWith(filesOf('code'), 'game.text.lua', found.runs, false));
      assert.equal(linesOf(latin1(made!.files.get('game.p8')!), 'lua')[2], '#include 1-game.text.lua');
    });
  }

  it('holds the cart\'s own text byte for byte, also where that is no UTF-8', async () => {
    const start = cartOf(['#include game.text.lua', 's="']).split('\n__gfx__')[0], odd = Buffer.from([0x80, 0xff, 0xe4, 0xbd]);
    const files = { 'game.p8': Buffer.concat([Buffer.from(start), odd, Buffer.from('"\n')]), ...generatedFiles('game', ONE, 'beside') };
    const made = await pack(files), [found] = await packedIn(files, made);
    assert.deepEqual(found.stream, ONE.stream);
    assert.ok(bytesIn(made!.files.get('game.p8')!).includes(Buffer.concat([Buffer.from('s="'), odd, Buffer.from('"\n')])));
  });

  it('keeps the line breaks of Windows, a BOM, and a last line without a break', async () => {
    const whole = cartOf(CODE), code = whole.split('\n__gfx__')[0], windows = (text: string) => text.replace(/\n/g, '\r\n');
    const last = cartOf(['x=1', '#include game.text.lua']).split('\n__gfx__')[0];
    for (const text of [windows(whole), '\ufeff' + whole, '\ufeff' + windows(whole), whole.slice(0, -1), code, windows(code), last, '\ufeff' + windows(last)]) {
      for (const form of FORMS) {
        const files = { 'game.p8': text, ...generatedFiles('game', TWO, form) }, [found] = await packedIn(files, await pack(files));
        assert.deepEqual([found.stream, found.runs.length > 0], [TWO.stream, true]);
      }
    }
  });

  it('is the same where the generated file and its data file have the line breaks of Windows or a BOM', async () => {
    const files = { 'game.p8': cartOf(CODE), ...generatedFiles('game', ONE, 'beside') }, made = await pack(files);
    for (const change of [(text: string) => text.replace(/\n/g, '\r\n'), (text: string) => '\ufeff' + text]) {
      const changed = Object.entries(files).map(([name, text]) => [name, name === 'game.p8' ? text : change(text)]);
      assert.deepEqual(await pack(Object.fromEntries(changed)), made);
    }
  });

  it('is made of what it read of each file once, so that a save meanwhile changes nothing', async () => {
    const files: Files = { 'game.p8': cartOf(['#include game.text.lua', '#include a.lua', '#include a.lua']), ...generatedFiles('game', ONE, 'beside'), 'a.lua': 'a=1\n' };
    const made = await pack(files), left = { ...files };
    assert.deepEqual(await packCart('/g/game.p8', async file => {
      const bytes = await readIn(left)(file);
      delete left[path.posix.relative('/g', file)];
      return bytes;
    }, 'linux'), made);
    assert.deepEqual(left, {});
  });

  describe('holds of the other included files', () => {
    const LEVEL = cartOf(['a=1', '-->8', 'b=2', '-->8', 'c=3']), NOTES = 'n=1\r\n-->8\r\nm=2';
    const namesIn = (made: PackedCart | undefined) => includeLines(latin1(made!.files.get('game.p8')!));

    it('each whole under a name of its own, once where two lines name it, with the tabs that the lines name', async () => {
      const files: Files = {
        'game.p8': cartOf(['#include game.text.lua', '  #include util.lua  ', '#include ../lib/level.p8:1', '#include sub/util.lua', '#include ./util.lua',
          '#include words.txt', 'x=1', '#include ../lib/level.p8:', '#include ../lib/level.p8: 2 ']),
        ...generatedFiles('game', ONE, 'beside'), 'util.lua': 'u=1\r\n', '../lib/level.p8': LEVEL, 'sub/util.lua': Buffer.from([0x2d, 0x2d, 0x80, 0xff]), 'words.txt': NOTES,
      };
      const made = await pack(files), [found] = await packedIn(files, made);
      assert.deepEqual(found.stream, ONE.stream);
      assert.deepEqual(namesIn(made).map(({ name, tab }) => (tab === undefined ? name : `${name}:${tab}`)),
        ['1-game.text.lua', '2-util.lua', '3-level.p8:1', '4-util.lua', '2-util.lua', '5-words.txt', '3-level.p8:', '3-level.p8: 2']);
      const copies = { '2-util.lua': 'util.lua', '3-level.p8': '../lib/level.p8', '4-util.lua': 'sub/util.lua', '5-words.txt': 'words.txt' };
      assert.deepEqual([...made!.files.keys()].sort(), ['1-game.text.lua', ...Object.keys(copies), 'game.p8']);
      for (const [copy, file] of Object.entries(copies)) assert.ok(bytesIn(made!.files.get(copy)!).equals(bytesIn(files[file])), file);
    });

    it('one of which PICO-8 makes tabs, as one in a folder with .lua in its name, under a name with which it makes them too, and no other so', async () => {
      const names = ['old.lua/notes.txt', 'notes.lua.txt', 'NOTES.LUA', 'notes.txt', 'old.lua/level.p8', 'level.p8', 'old.lua/util.lua'];
      for (const tab of ['', ':0', ':1']) {
        const files: Files = { 'game.p8': cartOf(['#include game.text.lua', ...names.map(name => `#include ${name}${tab}`)]), ...generatedFiles('game', ONE, 'code') };
        for (const name of names) files[name] = name.endsWith('.p8') ? LEVEL : NOTES;
        const made = await pack(files);
        // packedIn holds what PICO-8 pastes of each copy against what it pastes for the cart itself.
        assert.equal((await packedIn(files, made)).length, 1);
        assert.deepEqual(namesIn(made).slice(1).map(({ name }) => name),
          ['2.lua-notes.txt', '3-notes.lua.txt', '4-NOTES.LUA', '5-notes.txt', '6.lua-level.p8', '7-level.p8', '8-util.lua']);
      }
    });

    it('none under the name of the cart or of a file that is not there, whatever the case, whose line stays as it is', async () => {
      const lines = ['#include game.text.lua', ' #include ../gone/lib.lua:1 ', '#include level.p8', '#include sub/../4-Util.lua', '#include util.lua'];
      const files = { '2-LEVEL.p8': cartOf(lines), ...generatedFiles('game', ONE, 'beside'), 'level.p8': LEVEL, 'util.lua': 'u=1\n' };
      const made = await pack(files, '2-LEVEL.p8');
      assert.equal((await packedIn(files, made, '2-LEVEL.p8')).length, 1);
      assert.deepEqual([...made!.files.keys()].sort(), ['1-game.text.lua', '2-LEVEL.p8', '3-level.p8', '5-util.lua']);
      assert.deepEqual(linesOf(latin1(made!.files.get('2-LEVEL.p8')!), 'lua'),
        ['#include 1-game.text.lua', lines[1], '#include 3-level.p8', lines[3], '#include 5-util.lua']);
    });

    it('the cart as it is on the disk where it includes itself', async () => {
      const files = { 'game.p8': cartOf(['#include game.text.lua', '#include game.p8:1', '-->8', 'y=2']), ...generatedFiles('game', ONE, 'code') };
      const made = await pack(files);
      assert.equal((await packedIn(files, made)).length, 1);
      assert.equal(latin1(made!.files.get('2-game.p8')!), latin1(files['game.p8']));
    });
  });

  it('finds the files on Windows, by names with either separator and above the cart\'s folder, and has the cart\'s name as that is written', async () => {
    const files: Files = { 'C:\\g\\My Game.P8': cartOf(['#include ..\\lib\\a b.lua', '#include sub/x.text.lua']), 'C:\\lib\\a b.lua': 'a=1\n' };
    for (const [name, text] of Object.entries(generatedFiles('sub/x', ONE, 'beside'))) files[`C:\\g\\${name.replace('/', '\\')}`] = text;
    const made = await packCart('C:\\g\\My Game.P8', async file => (files[file] === undefined ? undefined : bytesIn(files[file])), 'win32');
    assert.deepEqual([made!.cart, [...made!.files.keys()].sort()], ['My Game.P8', ['1-a b.lua', '2-x.text.lua', 'My Game.P8']]);
  });

  it('has the function for reload where the code names that, in the cart, in an included file or in a comment, and only there', async () => {
    const reloads = async (code: readonly string[], more: Files = {}, form: 'code' | 'beside' = 'beside') => {
      const files = { 'game.p8': cartOf(['#include game.text.lua', ...code]), ...generatedFiles('game', ONE, form, true), ...more };
      const [found] = await packedIn(files, await pack(files)), guarded = found.code.includes(GUARD);
      assert.equal(found.code, codeWith(files, 'game.text.lua', found.runs, guarded));
      return guarded;
    };
    const level = cartOf(['a=1', '-->8', 'reload()']);
    assert.deepEqual(await Promise.all([reloads(['reload()']), reloads(['x=1 -- reload the map']), reloads(['#include a.lua'], { 'a.lua': 'function a() reload(0,0,64) end' }),
      reloads(['#include level.p8:1'], { 'level.p8': level }), reloads(['reload()'], {}, 'code')]), [true, true, true, true, true]);
    // The code of the form beside calls reload itself, and a tab that no line names is no part of the game.
    assert.deepEqual(await Promise.all([reloads(['x=1']), reloads(['reloading=1 preload()']), reloads(['#include level.p8:0'], { 'level.p8': level })]), [false, false, false]);
  });

  it('leaves the whole data in the code where the code names cstore, with which a game keeps its saves in the blank parts', async () => {
    const codes: [string[], Files][] = [[['cstore(0x1f00,0x5e00,256)'], {}], [['-- cstore'], {}], [['#include a.lua'], { 'a.lua': 'cstore()' }]];
    for (const [code, more] of codes) {
      for (const form of FORMS) {
        const files = { 'game.p8': cartOf(['#include game.text.lua', ...code, 'reload()']), ...generatedFiles('game', ONE, form, true), ...more };
        const made = await pack(files), [found] = await packedIn(files, made);
        assert.deepEqual([found.runs, found.stream], [[], ONE.stream]);
        assert.equal(bytesIn(made!.files.get('1-game.text.lua')!).toString(), generatedFiles('game', ONE, 'code')['game.text.lua']);
      }
    }
  });

  it('leaves in the code what finds no room, and all of it in a cart without a blank part', async () => {
    for (const parts of [[{ address: 0x2400, length: 100 }, notesOf(3), notesOf(7), notesOf(60), { address: 0x3010, length: 40 }], []]) {
      const files = { 'game.p8': cartOf(['#include game.text.lua', 'reload()'], memoryWith(...parts)), ...generatedFiles('game', ONE, 'beside', true) };
      const [found] = await packedIn(files, await pack(files));
      assert.deepEqual([found.runs, found.stream], [parts, ONE.stream]);
      assert.equal(found.code, codeWith(files, 'game.text.lua', parts, true));
    }
  });

  it('leaves the sheet, the map and the flags alone where one of them cannot be read, and the sfx of an old cart from which PICO-8 would take data', async () => {
    const broken = { 'game.p8': cartOf(CODE).replace('\n__gfx__\n', '\n__gfx__\n0123\n'), ...generatedFiles('game', ONE, 'beside') };
    const made = await pack(broken), [inNotes] = await packedIn(broken, made);
    assert.deepEqual([inNotes.stream, inNotes.runs.length, inNotes.runs.every(({ address }) => address > MUSIC)], [ONE.stream, 18, true]);
    assert.deepEqual(linesOf(latin1(made!.files.get('game.p8')!), 'gfx'), linesOf(broken['game.p8'], 'gfx'));

    // An sfx with a silent note without a slide: PICO-8 takes the slide off one in a cart of version 10 or older.
    const sound = `\n__sfx__\n${sfxLine('00100000', ['18050', '18000'])}\n__music__`;
    for (const [version, parts] of [[10, 0], [11, 18]]) {
      const files = { 'game.p8': cartOf(CODE, memoryWith(), version).replace(/\n__sfx__\n[^]*?\n__music__/, sound), ...generatedFiles('game', ONE, 'beside') };
      const [found] = await packedIn(files, await pack(files));
      assert.deepEqual([found.stream, found.runs.length], [ONE.stream, parts], `version ${version}`);
    }
  });

  it('gives each of two generated files parts of its own, in each of their forms, and one that two lines include too', async () => {
    const lines = ['#include game.text.lua', 'y=1', '#include menu.text.lua', 'reload()'];
    // With room for both in one part, and with room for some of the second alone.
    for (const memory of [OWN, memoryWith(...span(0, 29).map(notesOf))]) {
      for (const first of FORMS) {
        for (const second of FORMS) {
          const files = { 'game.p8': cartOf(lines, memory), ...generatedFiles('game', ONE, first, true), ...generatedFiles('menu', TWO, second, true) };
          const [one, two] = await packedIn(files, await pack(files)), room = two.runs.reduce((sum, { length }) => sum + length, 0);
          assert.deepEqual([one.stream, two.stream], [ONE.stream, TWO.stream]);
          assert.deepEqual([one.code, two.code], [codeWith(files, 'game.text.lua', one.runs, true), codeWith(files, 'menu.text.lua', two.runs, true)]);
          assert.equal(room, memory === OWN ? TWO.stream.length : 30 * 64 - ONE.stream.length);
        }
      }
    }
    const twice = { 'game.p8': cartOf(['#include game.text.lua', '#include game.text.lua']), ...generatedFiles('game', ONE, 'beside') };
    const found = await packedIn(twice, await pack(twice));
    assert.deepEqual(found.map(({ stream, runs }) => [stream, runs.length]), [[ONE.stream, 1], [ONE.stream, 1]]);
  });

  it('finds the data where the code reads it, as PICO-8 does, and beside the generated file where both were moved or renamed', async () => {
    const { 'game.text.lua': lua, 'game.text.p8': data } = generatedFiles('game', ONE, 'beside'), other = generatedFiles('game', TWO, 'beside')['game.text.p8'];
    const renamed = { 'game.p8': cartOf(['#include quest.text.lua']), 'quest.text.lua': lua, 'game.text.p8': data, 'quest.text.p8': other };
    const moved = { 'game.p8': cartOf(['#include text/quest.text.lua']), 'text/quest.text.lua': lua, 'text/quest.text.p8': data };
    for (const files of [renamed, moved]) {
      const [found] = await packedIn(files, await pack(files));
      assert.deepEqual([found.stream, found.runs.length], [ONE.stream, 1]);
    }
  });

  it('is made of the generated files whose data is there, and holds another as it is', async () => {
    const menu = generatedFiles('menu', TWO, 'beside')['menu.text.lua'];
    const files = { 'game.p8': cartOf(['#include game.text.lua', '#include menu.text.lua']), ...generatedFiles('game', ONE, 'beside'), 'menu.text.lua': menu };
    const made = await pack(files), code = (name: string) => bytesIn(made!.files.get(name)!).toString();
    assert.equal(code('2-menu.text.lua'), menu);
    // The code of the other calls reload.
    assert.ok(code('1-game.text.lua').includes(`,split"768,${ONE.stream.length}"`) && code('1-game.text.lua').includes(GUARD));
  });

  it('is none for a cart without glyph data to pack', async () => {
    const own = { 'game.p8': cartOf(CODE) }, beside = generatedFiles('game', ONE, 'beside'), lua = generatedFiles('game', ONE, 'code')['game.text.lua'];
    const cases: [string, Files][] = [
      ['no generated file', own], ['no cart', { 'game.text.lua': lua }], ['a text that is no cart', { 'game.p8': 'x=1\n#include game.text.lua\n', 'game.text.lua': lua }],
      ['a cart that does not include it', { 'game.p8': cartOf(['x=1']), 'game.text.lua': lua }], ['a file of the developer', { ...own, 'game.text.lua': 'print("你好")\n' }],
      ['a blank file', { ...own, 'game.text.lua': '\n' }], ['a file without a glyph', { ...own, 'game.text.lua': lua.split('\n').slice(0, 2).join('\n') + '\n' }],
      ['a file cut short', { ...own, 'game.text.lua': lua.slice(0, lua.length / 2) }], ['a file with a conflict', { ...own, 'game.text.lua': `<<<<<<< HEAD\n${lua}` }],
      ['a tab that the file does not have', { 'game.p8': cartOf(['#include game.text.lua:1']), 'game.text.lua': lua }],
      ['no data file', { ...own, 'game.text.lua': beside['game.text.lua'] }], ['a cart of the developer in its place', { ...own, ...beside, 'game.text.p8': cartOf(['x=1']) }],
      ['a data file with a conflict', { ...own, ...beside, 'game.text.p8': beside['game.text.p8'].replace('__gfx__', '<<<<<<< HEAD\n__gfx__') }],
    ];
    for (const [name, files] of cases) assert.equal(await pack(files), undefined, name);
  });
});

describe('glyph data beside a cart', () => {
  it('is told by the form of the generated files that the cart includes, whether the data file is there or not', async () => {
    const files = (...forms: ('code' | 'beside')[]): Files => Object.assign({ 'game.p8': cartOf(forms.map((_, k) => `#include g${k}.text.lua`)) },
      ...forms.map((form, k) => generatedFiles(`g${k}`, ONE, form)));
    const beside = (of: Files) => dataBeside('/g/game.p8', readIn(of), 'linux');
    const { 'g0.text.p8': _, ...alone } = files('beside');
    assert.deepEqual(await Promise.all([files('beside'), files('code', 'beside'), files('beside', 'code'), alone].map(beside)), [true, true, true, true]);
    const own = { 'game.p8': cartOf(['#include a.lua', '#include gone.lua']), 'a.lua': 'reload(0,0,64,"a.p8")\n' };
    assert.deepEqual(await Promise.all([files('code'), files(), own, {}].map(beside)), [false, false, false, false]);
  });
});
