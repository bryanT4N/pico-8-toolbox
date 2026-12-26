import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import type { Run } from '../src/cart/runs';
import { blankMemory, MEMORY_SIZE, MUSIC, sfxBase } from '../src/cart/memory';
import { layoutOf, readP8, sectionLines } from '../src/cart/p8';
import { musicRow, sfxRow } from '../src/cart/write';
import { includeLines } from '../src/code/includes';
import { codeOf, pasted } from '../src/code/pasted';
import { packCart } from '../src/pico8/pack';
import type { OwnTexts, PackedCart, Packing } from '../src/pico8/pack';
import { CODE_BYTES } from '../src/text/codeSize';
import { sizeOf } from '../src/text/fileTexts';
import { dataFilesOf, packed, readForm } from '../src/text/forms';
import { dataMemory, dataName } from '../src/text/generated';
import { bytesOf, literalBytes } from '../src/text/p8scii';
import { countTokens } from '../src/text/tokens';
import { firstDiff, fixture, fontOf, generatedFiles, generateFor, gffRows, gfxRows, goldenText, lettersOf, mapRows, sfxLine, span } from './helpers';

// The files of the folder /g, by their paths from there.
type Files = Record<string, string | Uint8Array>;
const bytesIn = (contents: string | Uint8Array) => (typeof contents === 'string' ? Buffer.from(contents) : Buffer.from(contents));
const latin1 = (contents: string | Uint8Array) => bytesIn(contents).toString('latin1');
const readIn = (files: Files) => async (file: string) => {
  const contents = files[path.posix.relative('/g', file)];
  return contents === undefined ? undefined : bytesIn(contents);
};
const packing = (files: Files, cart = 'game.p8') => packCart(`/g/${cart}`, readIn(files), 'linux');
// The copy with the data of the glyphs in the blank parts, which is the last one for a format that holds one cart; or that with
// the data in the code, which comes before it where there is one.
type Placement = 'code' | 'packed';
async function copyOf(made: Packing, placement: Placement = 'packed'): Promise<PackedCart | undefined> {
  if (made.kind === 'unreadable') throw new Error(`${made.file} cannot be read`);
  return placement === 'packed' ? made.copies.at(-1)?.() : made.copies.at(-2)?.();
}
const pack = async (files: Files, cart?: string) => copyOf(await packing(files, cart));
// The code that PICO-8 runs of a cart.
const codeIn = async (files: Files) =>
  codeOf(await pasted('/g/game.p8', bytesIn(files['game.p8']).toString(), async file => (await readIn(files)(file))?.toString(), 'linux'));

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
  const code = String(files[name]), memories = dataFilesOf(code).map((_, k) => dataMemory(String(files[dataName(name, k + 1)])));
  return packed(readForm(code, memories)!, runs, reloads) + '\n\n';
}

const GUARD = 'rawset(_ENV,"reload",';
const ONE = goldenText('one-plain'), TWO = goldenText('two-styled-small'), KANA = goldenText('kana-styled');
const CODE = ['-- lark', '-- by the river', '#include game.text.lua', 'print("你好",8,8,7)', 'x=1'];
const FORMS = ['code', 'beside'] as const;
// A cart whose second tab is plain code; and what it is once exported to .p8.png and converted back: PICO-8 has written the
// included files into its code, so that the record of the generated one stands in its first lines.
const OLD = cartOf([...CODE, '-->8', 'function back() reload() end']);
const converted = async (files: Files) => cartOf((await codeIn(files)).split('\n'));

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
    const read = await packCart('/g/game.p8', async file => {
      const bytes = await readIn(left)(file);
      delete left[path.posix.relative('/g', file)];
      return bytes;
    }, 'linux');
    assert.deepEqual(left, {});
    assert.deepEqual(await copyOf(read), made);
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

    it('no name of a copy on a line with a tab that its file does not have, so that PICO-8 names the file of the developer', async () => {
      const lines = ['#include game.text.lua', '#include ../lib/level.p8:3', '#include ../lib/level.p8:10', '#include util.lua:1', '#include words.txt:1'];
      const files = { 'game.p8': cartOf(lines), ...generatedFiles('game', ONE, 'beside'), '../lib/level.p8': LEVEL, 'util.lua': 'u=1\n', 'words.txt': 'w=1\n' };
      const made = await pack(files);
      assert.equal((await packedIn(files, made)).length, 1);
      // PICO-8 has no more than 16 tabs and takes the number 10, which is 16, for no tab and no error.
      assert.deepEqual(linesOf(latin1(made!.files.get('game.p8')!), 'lua'),
        ['#include 1-game.text.lua', lines[1], '#include 2-level.p8:10', lines[3], '#include 3-words.txt:1']);
      assert.deepEqual([...made!.files.keys()].sort(), ['1-game.text.lua', '2-level.p8', '3-words.txt', 'game.p8']);
    });

    it('a cart that has generated code in its own, as one that was exported to .p8.png and converted back, as it is', async () => {
      const old = await converted({ 'game.p8': OLD, ...generatedFiles('game', TWO, 'code') });
      const files = { 'game.p8': cartOf(['#include old.p8', '#include game.text.lua']), 'old.p8': old, ...generatedFiles('game', ONE, 'beside') };
      const made = await pack(files), [other, found] = await packedIn(files, made);
      // Its data stays in its code and out of the game's blank parts, and the game calls reload as it does.
      assert.deepEqual([other.runs, other.stream, found.stream, found.code.includes(GUARD)], [[], TWO.stream, ONE.stream, true]);
      assert.equal(latin1(made!.files.get('1-old.p8')!), latin1(old));
    });

    it('a .lua with such code in its first tab with the data in blank parts and its own calls seen, and any other tab of it as it is', async () => {
      const own = await codeIn({ 'game.p8': OLD, ...generatedFiles('game', TWO, 'code') });
      const files = (...lines: string[]): Files => ({ 'game.p8': cartOf(lines), 'old.lua': own });
      const [found] = await packedIn(files('#include old.lua'), await pack(files('#include old.lua')));
      assert.deepEqual([found.stream, found.runs.length, found.code.includes(GUARD)], [TWO.stream, 1, true]);
      const tab = { ...files('#include old.lua:1', '#include game.text.lua'), ...generatedFiles('game', ONE, 'beside') };
      const [other, ...others] = await packedIn(tab, await pack(tab));
      assert.deepEqual([other.stream, other.code.includes(GUARD), others], [ONE.stream, true, []]);
      // One that is no UTF-8 stays as it is too, since its text does not give its bytes back.
      const odd = Buffer.concat([Buffer.from(own), Buffer.from([0x2d, 0x2d, 0xff])]);
      const made = await pack({ ...tab, 'game.p8': cartOf(['#include old.lua', '#include game.text.lua']), 'old.lua': odd });
      assert.equal(latin1(made!.files.get('1-old.lua')!), latin1(odd));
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
    const made = await copyOf(await packCart('C:\\g\\My Game.P8', async file => (files[file] === undefined ? undefined : bytesIn(files[file])), 'win32'));
    assert.deepEqual([made!.cart, [...made!.files.keys()].sort()], ['My Game.P8', ['1-a b.lua', '2-x.text.lua', 'My Game.P8']]);
  });

  it('has a name of ASCII on Windows where the cart has another, which PICO-8 may not open, and the cart\'s own elsewhere', async () => {
    const text = generatedFiles('game', ONE, 'code'), cart = cartOf(['#include game.text.lua', '#include cart.p8:0']);
    const files: Files = { 'C:\\游戏\\金币.p8': cart, 'C:\\游戏\\game.text.lua': text['game.text.lua'], 'C:\\游戏\\cart.p8': cartOf(['y=2']) };
    const made = await copyOf(await packCart('C:\\游戏\\金币.p8', async file => (files[file] === undefined ? undefined : bytesIn(files[file])), 'win32'));
    assert.deepEqual([made!.cart, [...made!.files.keys()].sort()], ['1-cart.p8', ['1-cart.p8', '2-game.text.lua', '3-cart.p8']]);
    assert.equal((await pack({ '金币.p8': cart, ...text, 'cart.p8': cartOf(['y=2']) }, '金币.p8'))!.cart, '金币.p8');
  });
  it('has the function for reload where the code names that, in the cart, in an included file or in a string, and not where a comment does alone', async () => {
    const reloads = async (code: readonly string[], more: Files = {}, form: 'code' | 'beside' = 'beside') => {
      const files = { 'game.p8': cartOf(['#include game.text.lua', ...code]), ...generatedFiles('game', ONE, form, true), ...more };
      const [found] = await packedIn(files, await pack(files)), guarded = found.code.includes(GUARD);
      assert.equal(found.code, codeWith(files, 'game.text.lua', found.runs, guarded));
      return guarded;
    };
    const level = cartOf(['a=1', '-->8', 'reload()']);
    assert.deepEqual(await Promise.all([reloads(['reload()']), reloads(['_ENV["reload"]()']), reloads(['#include a.lua'], { 'a.lua': 'function a() reload(0,0,64) end' }),
      reloads(['#include level.p8:1'], { 'level.p8': level }), reloads(['reload()'], {}, 'code')]), [true, true, true, true, true]);
    // The code of the form beside calls reload itself, and a tab that no line names is no part of the game.
    assert.deepEqual(await Promise.all([reloads(['x=1']), reloads(['reloading=1 preload()']), reloads(['x=1 -- reload the map', '--[[', 'reload()', ']]']),
      reloads(['#include a.lua'], { 'a.lua': '-- reload()\n' }), reloads(['#include level.p8:0'], { 'level.p8': level })]), [false, false, false, false, false]);
  });

  it('leaves the whole data in the code where the code names cstore, with which a game keeps its saves in the blank parts, but not for a comment', async () => {
    const codes: [string[], Files, number][] = [[['cstore(0x1f00,0x5e00,256)'], {}, 0], [['save="cstore"'], {}, 0], [['#include a.lua'], { 'a.lua': 'cstore()' }, 0],
      [['-- cstore(0,0,0x2000) -- run once'], {}, 1], [['#include a.lua'], { 'a.lua': '--[[\ncstore()\n]]' }, 1]];
    for (const [code, more, parts] of codes) {
      for (const form of FORMS) {
        const files = { 'game.p8': cartOf(['#include game.text.lua', ...code, 'reload()']), ...generatedFiles('game', ONE, form, true), ...more };
        const made = await pack(files), [found] = await packedIn(files, made);
        assert.deepEqual([found.runs.length, found.stream], [parts, ONE.stream], code[0]);
        if (parts === 0) assert.equal(bytesIn(made!.files.get('1-game.text.lua')!).toString(), generatedFiles('game', ONE, 'code')['game.text.lua']);
      }
    }
  });

  it('leaves in the code what finds no room, and all of it in a cart without a blank part, whose blank flags take nothing', async () => {
    for (const parts of [[{ address: 0x2400, length: 100 }, notesOf(3), notesOf(7), notesOf(60)], []]) {
      const flags = { address: 0x3010, length: 40 };
      const files = { 'game.p8': cartOf(['#include game.text.lua', 'reload()'], memoryWith(...parts, flags)), ...generatedFiles('game', ONE, 'beside', true) };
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

  it('is none where it has more than 8,192 tokens and the cart itself has not, since PICO-8 exports such a game without a word and does not run it', async () => {
    const tokensOf = async (files: Files) => countTokens(await codeIn(files));
    const filesWith = (form: 'code' | 'beside', lines: number, ...code: string[]): Files =>
      ({ 'game.p8': cartOf(['#include game.text.lua', ...code, ...Array(lines).fill('x=1')]), ...generatedFiles('game', ONE, form) });
    // A line has three tokens, and the code that reads the parts some 36 more than the one that holds its data.
    const most = Math.floor((8192 - await tokensOf(filesWith('code', 0))) / 3);
    assert.ok(await tokensOf(Object.fromEntries((await pack(filesWith('code', most - 20)))!.files)) <= 8192);
    assert.equal(await pack(filesWith('code', most)), undefined);
    // A cart that is over them as it is does not run under development either, and is exported as the developer wrote it.
    assert.notEqual(await pack(filesWith('code', most + 1)), undefined);
    // With the data beside a cart whose code did not name reload when that was generated, the copy takes more tokens too, but the
    // cart cannot be exported as it is: the copy then has all of the data in its code, which takes the fewest.
    const other = filesWith('beside', Math.floor((8192 - await tokensOf(filesWith('beside', 0, 'reload()'))) / 3), 'reload()');
    const made = await pack(other), [found] = await packedIn(other, made);
    assert.deepEqual([found.runs, found.stream], [[], ONE.stream]);
    assert.ok(await tokensOf(other) > 8189 && await tokensOf(Object.fromEntries(made!.files)) <= 8192);
  });

  it('is none where it has more than 65,535 characters, counted for itself, since its code names each part', async () => {
    const memory = memoryWith(...span(0, 99).map(k => ({ address: 64 * k, length: 32 })));
    const filesWith = (notes: number): Files => ({ 'game.p8': cartOf(['#include game.text.lua', '#include notes.lua'], memory), ...generatedFiles('game', TWO, 'beside'),
      'notes.lua': `--${'a'.repeat(notes)}` });
    const lengthOf = async (files: Files) => bytesOf(await codeIn(files)).length, copyWith = async (notes: number) => pack(filesWith(notes));
    const most = 65535 - await lengthOf(Object.fromEntries((await copyWith(0))!.files));
    assert.equal(await lengthOf(Object.fromEntries((await copyWith(most))!.files)), 65535);
    assert.equal(await copyWith(most + 1), undefined);
    assert.ok(await lengthOf(filesWith(most + 1)) < 65535);
  });

  it('is none for a cart without glyph data to pack, which is exported as it is', async () => {
    const own = { 'game.p8': cartOf(CODE) }, lua = generatedFiles('game', ONE, 'code')['game.text.lua'];
    const exported = Object.fromEntries((await pack({ 'game.p8': OLD, 'game.text.lua': lua }))!.files);
    const cases: [string, Files][] = [
      ['a tab of a cart that was exported as its packed copy and converted back', { 'game.p8': cartOf(['#include old.p8:1']), 'old.p8': await converted(exported) }],
      ['the code of such a cart moved into a .lua', { 'game.p8': cartOf(['#include old.lua']), 'old.lua': await codeIn(exported) }],
      ['a blank file of the generated file\'s name', { ...own, 'game.text.lua': '\n' }],
      ['no generated file', { 'game.p8': cartOf(['#include a.lua', '#include b.lua', '#include gone.lua']), 'a.lua': 'a=1', 'b.lua': '\n' }],
      ['no cart', { 'game.text.lua': lua }], ['a text that is no cart', { 'game.p8': 'x=1\n#include game.text.lua\n', 'game.text.lua': lua }],
      ['a cart that does not include it', { 'game.p8': cartOf(['x=1']), 'game.text.lua': lua }], ['a file of the developer', { ...own, 'game.text.lua': 'print("你好")\n' }],
      ['a file without a glyph', { ...own, 'game.text.lua': lua.split('\n').slice(0, 2).join('\n') + '\n' }],
      ['a tab that the file does not have', { 'game.p8': cartOf(['#include game.text.lua:1']), 'game.text.lua': lua.slice(0, 500) }],
    ];
    for (const [name, files] of cases) {
      const made = await packing(files);
      assert.ok(made.kind === 'readable' && made.isWhole, name);
      assert.deepEqual([made.copies, await made.cause(async () => assert.fail('PICO-8 was asked'))], [[], undefined], name);
    }
  });

  it('is none, nor is the cart itself exported, where the generated file or the file of its glyphs is not there or not whole: the name of that file is given', async () => {
    const own = { 'game.p8': cartOf(CODE) }, beside = generatedFiles('game', ONE, 'beside'), lua = generatedFiles('game', ONE, 'code')['game.text.lua'];
    const dataWith = (data: string) => ({ ...own, ...beside, 'game.text.p8': data });
    const cases: [string, Files, string][] = [
      ['no file of glyphs', { ...own, 'game.text.lua': beside['game.text.lua'] }, 'game.text.p8'],
      ['a cart of the developer in its place', dataWith(cartOf(['x=1'])), 'game.text.p8'],
      ['one with a conflict', dataWith(beside['game.text.p8'].replace('__gfx__', '<<<<<<< HEAD\n__gfx__')), 'game.text.p8'], ['a blank one', dataWith('\n'), 'game.text.p8'],
      ['no generated file', own, 'game.text.lua'],
      ['one cut short', { ...own, 'game.text.lua': lua.slice(0, lua.length / 2) }, 'game.text.lua'],
      ['one cut short in its first lines', { ...own, 'game.text.lua': lua.slice(0, 100) }, 'game.text.lua'],
      ['one with a conflict', { ...own, 'game.text.lua': `<<<<<<< HEAD\n${lua}` }, 'game.text.lua'],
      ['one of another version', { ...own, ...beside, 'game.text.lua': beside['game.text.lua'].replace('cls() stop"', 'stop"') }, 'game.text.lua'],
      ['one below the cart', { 'game.p8': cartOf(['#include text/x.text.lua']), 'text/x.text.lua': generatedFiles('text/x', ONE, 'beside')['text/x.text.lua'] }, 'x.text.p8'],
    ];
    for (const [name, files, file] of cases) assert.deepEqual(await packing(files), { kind: 'unreadable', file }, name);
    // Also where the glyphs of another generated file are there, whichever comes first.
    for (const lines of [['#include game.text.lua', '#include menu.text.lua'], ['#include menu.text.lua', '#include game.text.lua']]) {
      const files = { 'game.p8': cartOf(lines), ...beside, 'menu.text.lua': generatedFiles('menu', TWO, 'beside')['menu.text.lua'] };
      assert.deepEqual(await packing(files), { kind: 'unreadable', file: 'menu.text.p8' });
    }
  });
});

// m7 review F2: a generated file that several carts include holds the characters of all of them, and the export of each carries
// its own, which the text tool gives in the form in the code.
describe('the copy of a cart whose generated file holds more than its own characters', () => {
  const font = fontOf('sample-12.bdf'), textOf = (characters: string) => generateFor([{ code: 1, font, only: false }], [`"${characters}"`]).text;
  const SHARED = textOf('你好世界'), OWN_TEXT = textOf('你好'), ownLua = generatedFiles('game', OWN_TEXT, 'code')['game.text.lua'];
  const withOwn = (files: Files) => packCart('/g/game.p8', readIn(files), 'linux', new Map([['/g/game.text.lua', ownLua]]));

  it('holds the cart\'s own text in its code, or its glyph data in the blank parts, and the cart is not exported as it is', async () => {
    const files = { 'game.p8': cartOf(CODE), ...generatedFiles('game', SHARED, 'code') }, made = await withOwn(files);
    const [inCode, inParts] = [await copyOf(made, 'code'), await copyOf(made, 'packed')];
    const [[ownCode], [packedData]] = [await packedIn(files, inCode), await packedIn(files, inParts)];
    assert.deepEqual([made.kind === 'readable' && made.isWhole, bytesIn(inCode!.files.get('1-game.text.lua')!).toString(), ownCode.runs, ownCode.stream],
      [false, ownLua, [], OWN_TEXT.stream]);
    assert.deepEqual([packedData.runs, packedData.stream], [[{ address: 0x300, length: OWN_TEXT.stream.length }], OWN_TEXT.stream]);
  });

  it('is the cart itself where the file holds the cart\'s own text alone, and goes into the blank parts at once where the file lies beside the cart', async () => {
    const same = await withOwn({ 'game.p8': cartOf(CODE), ...generatedFiles('game', OWN_TEXT, 'code') });
    const besideFiles = { 'game.p8': cartOf(CODE), ...generatedFiles('game', SHARED, 'beside') }, beside = await withOwn(besideFiles);
    const [packedData] = await packedIn(besideFiles, await copyOf(beside, 'packed'));
    assert.deepEqual([same.kind === 'readable' && same.isWhole, await copyOf(same, 'code'), beside.kind === 'readable' && beside.isWhole, await copyOf(beside, 'code')],
      [true, undefined, false, undefined]);
    assert.deepEqual(packedData.stream, OWN_TEXT.stream);
  });
});

// What an export to HTML or a binary takes along: the further carts of the game, and carts that hold the data of the glyphs.
describe('the copy of a game for a format that holds several carts', () => {
  const gameOf = (files: Files, further: readonly string[], own: Readonly<Record<string, OwnTexts>> = {}) => packCart('/g/game.p8', readIn(files), 'linux',
    own['game.p8'], further.map(file => ({ path: `/g/${file}`, name: path.posix.basename(file), own: own[file] ?? new Map() })));
  // Every copy in its order. undefined for one that is not made.
  async function copiesOf(made: Packing): Promise<(PackedCart | undefined)[]> {
    if (made.kind === 'unreadable') throw new Error(`${made.file} cannot be read`);
    return Promise.all(made.copies.map(copy => copy()));
  }
  // The files of a copy but its carts, as text; its carts without the data of theirs that is not in the sheet.
  const textOf = (copy: PackedCart, name: string) => bytesIn(copy.files.get(name)!).toString();
  // The glyphs of the generated file that a cart of a copy includes, as the code reads them there, and where: in these carts.
  function glyphsOf(copy: PackedCart, cart: string): { stream: Uint8Array; carts: string[]; reloads: boolean } {
    const { name } = includeLines(textOf(copy, cart)).find(({ name }) => name.endsWith('.text.lua'))!;
    const code = textOf(copy, name), carts = dataFilesOf(code);
    return { stream: readForm(code, carts.map(data => dataMemory(textOf(copy, data))!))!.stream, carts, reloads: code.includes(GUARD) };
  }
  const inFolder = (folder: string, files: Files): Files => Object.fromEntries(Object.entries(files).map(([name, contents]) => [`${folder}/${name}`, contents]));
  const SMALL_LARGE_SMALL = 12544 + 4352;

  it('has every cart under the name by which the game reads it, with the files that each includes, and an image of a cart as it is', async () => {
    const image = Buffer.from([0x89, 0x50, 0, 0xff]), level = cartOf(['#include ../util.lua', '#include rocks.lua', 'x=2']);
    const files: Files = { 'game.p8': cartOf(['#include util.lua', 'x=1']), 'util.lua': 'u=1\r\n', 'data/level.p8': level, 'data/rocks.lua': 'r=1', 'title.p8.png': image };
    const made = await gameOf(files, ['title.p8.png', 'data/level.p8']), [copy, ...others] = await copiesOf(made);
    assert.ok(made.kind === 'readable' && !made.isWhole);
    assert.deepEqual([others, copy!.cart, copy!.further, [...copy!.files.keys()].sort()],
      [[], 'game.p8', ['level.p8', 'title.p8.png'], ['1-util.lua', '2-rocks.lua', 'game.p8', 'level.p8', 'title.p8.png']]);
    assert.deepEqual(['game.p8', 'level.p8', '1-util.lua', '2-rocks.lua', 'title.p8.png'].map(name => latin1(copy!.files.get(name)!)),
      [cartOf(['#include 1-util.lua', 'x=1']), cartOf(['#include 1-util.lua', '#include 2-rocks.lua', 'x=2']), 'u=1\r\n', 'r=1', latin1(image)]);
    assert.equal(await made.cause(async () => assert.fail('PICO-8 was asked')), undefined);
  });

  it('has the glyph data of each cart where that lies, and next all of it in carts of its own, none of which has the name of another file', async () => {
    const files: Files = {
      'game.p8': cartOf(['#include game.text.lua', 'reload(0,0,1,"level.p8")']), ...generatedFiles('game', ONE, 'code', true),
      'level.p8': cartOf(['#include level.text.lua']), ...generatedFiles('level', TWO, 'beside'),
      '2-glyphs.p8': cartOf(['x=1']),
    };
    const made = await gameOf(files, ['level.p8', '2-glyphs.p8']), [asItLies, beside, inBlank, ...others] = await copiesOf(made);
    assert.deepEqual([others, asItLies!.further, beside!.further], [[], ['level.p8', '2-glyphs.p8', '3-glyphs.p8'], ['level.p8', '2-glyphs.p8', '3-glyphs.p8', '5-glyphs.p8']]);
    assert.deepEqual([glyphsOf(asItLies!, 'game.p8'), glyphsOf(asItLies!, 'level.p8')],
      [{ stream: ONE.stream, carts: [], reloads: false }, { stream: TWO.stream, carts: ['3-glyphs.p8'], reloads: false }]);
    assert.deepEqual([glyphsOf(beside!, 'game.p8'), glyphsOf(beside!, 'level.p8')],
      [{ stream: ONE.stream, carts: ['3-glyphs.p8'], reloads: true }, { stream: TWO.stream, carts: ['5-glyphs.p8'], reloads: false }]);
    for (const copy of [asItLies!, beside!]) {
      for (const name of ['game.p8', 'level.p8']) assert.deepEqual(cartIn(textOf(copy, name)).memory, OWN, 'glyph data in the blank parts of a cart');
    }
    // Last, where neither fits, the data goes into the blank parts, whose code is the smallest.
    assert.deepEqual(inBlank!.further, ['level.p8', '2-glyphs.p8']);
    for (const [cart, { stream }] of [['game.p8', ONE], ['level.p8', TWO]] as const) {
      assert.deepEqual((await packedIn(files, { ...inBlank!, cart }, cart)).map(found => found.stream), [stream]);
    }
  });

  it('is the cart itself first where it reads no other and has its glyphs in its code, and next has their data in as many carts as that takes', async () => {
    const large = { ...TWO, stream: Uint8Array.from({ length: SMALL_LARGE_SMALL + 1 }, (_, k) => k % 251) };
    for (const [text, carts] of [[ONE, ['2-glyphs.p8']], [large, ['2-glyphs.p8', '3-glyphs.p8']]] as const) {
      const files = { 'game.p8': cartOf(CODE), ...generatedFiles('game', text, 'code') }, made = await gameOf(files, []), [copy, inBlank, ...others] = await copiesOf(made);
      assert.ok(made.kind === 'readable' && made.isWhole);
      assert.deepEqual([others, copy!.further, glyphsOf(copy!, 'game.p8'), inBlank!.further], [[], carts, { stream: text.stream, carts, reloads: false }, []]);
      // Those that lie beside it go into carts at once.
      const lying = await gameOf({ 'game.p8': cartOf(CODE), ...generatedFiles('game', text, 'beside') }, []);
      assert.ok(lying.kind === 'readable' && !lying.isWhole);
      assert.deepEqual(await copiesOf(lying), [copy, inBlank]);
    }
    const plain = await gameOf({ 'game.p8': cartOf(['x=1']) }, []);
    assert.ok(plain.kind === 'readable' && plain.isWhole);
    assert.deepEqual(await copiesOf(plain), []);
  });

  it('has of a generated file that several carts include the text that each cart has of it', async () => {
    const font = fontOf('sample-12.bdf'), glyphs = (characters: string) => generateFor([{ code: 1, font, only: false }], [`"${characters}"`]).text;
    const [all, game, level] = ['你好世界', '你好', '世界'].map(glyphs), include = cartOf(['#include all.text.lua']);
    const own = (text: typeof all): OwnTexts => new Map([['/g/all.text.lua', generatedFiles('all', text, 'code')['all.text.lua']]]);
    for (const form of FORMS) {
      const made = await gameOf({ 'game.p8': include, 'level.p8': include, ...generatedFiles('all', all, form) }, ['level.p8'], { 'game.p8': own(game), 'level.p8': own(level) });
      const copies = await copiesOf(made), inBlank = copies.pop();
      assert.equal(copies.length, form === 'code' ? 2 : 1);
      assert.deepEqual((await packedIn({ 'game.p8': include, ...generatedFiles('all', all, form) }, inBlank)).map(({ stream }) => stream), [game.stream]);
      for (const copy of copies) assert.deepEqual(['game.p8', 'level.p8'].map(name => glyphsOf(copy!, name).stream), [game.stream, level.stream]);
    }
  });

  it('has a bit in each cart whose data is all blank, without which a web page does not run it, and no other change of data', async () => {
    const blank = cartOf(['x=1'], blankMemory()), bare = 'pico-8 cartridge // http://www.pico-8.com\nversion 43\n__lua__\nx=1\n', own = cartOf(['x=1']);
    const files = { 'game.p8': bare, 'blank.p8': blank, 'own.p8': own }, [copy] = await copiesOf(await gameOf(files, ['blank.p8', 'own.p8']));
    const expected = blankMemory();
    expected[sfxBase(0) + 64] = 1;
    assert.deepEqual(['game.p8', 'blank.p8'].map(name => cartIn(textOf(copy!, name)).memory), [expected, expected]);
    assert.equal(latin1(copy!.files.get('own.p8')!), latin1(own));
  });

  it('is none where the code of one of the carts has more than 65,535 characters, which is the longest, whatever the glyphs of the others take', async () => {
    const notes = (characters: number) => ({ 'notes.lua': `--${'a'.repeat(characters - 2)}` });
    const files = (characters: number) => ({
      'game.p8': cartOf(CODE), ...generatedFiles('game', TWO, 'code'), 'level.p8': cartOf(['#include notes.lua']), ...notes(characters),
    });
    const [whole, long] = [await gameOf(files(65532), ['level.p8']), await gameOf(files(65533), ['level.p8'])];
    assert.deepEqual((await copiesOf(whole)).map(copy => copy?.cart), ['game.p8', 'game.p8', 'game.p8']);
    assert.deepEqual([await copiesOf(long), long.kind === 'readable' && long.longest], [[undefined, undefined, undefined], 'level.p8']);
  });

  it('is none where the glyphs of a further cart cannot be read, whose file is named', async () => {
    const files = { 'game.p8': cartOf(CODE), ...generatedFiles('game', ONE, 'code'), 'level.p8': cartOf(['#include level.text.lua']), 'level.text.lua': generatedFiles('level', TWO, 'beside')['level.text.lua'] };
    assert.deepEqual(await gameOf(files, ['level.p8']), { kind: 'unreadable', file: 'level.text.p8' });
  });
});

// Why neither a cart that has glyph data nor its packed copy is exported, where PICO-8 finds both too large or there is no copy
// (m7 review F3, Ruling 7): the characters of the cart's own code, as counted, else PICO-8's answer for a copy of the cart
// without its generated code, which the export gives cause as fits.
describe('the cause where a cart with glyph data is not exported', () => {
  // The cause, with fits in the place of PICO-8, and the copies that it was given.
  async function causeOf(files: Files, fits = async (_copy: PackedCart) => true) {
    const made = await packing(files), judged: PackedCart[] = [];
    if (made.kind === 'unreadable') throw new Error(`${made.file} cannot be read`);
    const cause = await made.cause(async copy => {
      judged.push(copy);
      return fits(copy);
    });
    return { cause, judged };
  }
  // The code that PICO-8 runs of a copy in its folder; and that of the cart without its generated files, which pasted leaves out.
  const codeOfCopy = async (made: PackedCart) => codeOf(await pasted(`/t/in/${made.cart}`, latin1(made.files.get(made.cart)!), async file => {
    const bytes = made.files.get(path.posix.relative('/t/in', file));
    return bytes && bytesIn(bytes).toString();
  }, 'linux'));
  const ownCodeIn = async (files: Files) => codeOf(await pasted('/g/game.p8', bytesIn(files['game.p8']).toString(),
    async file => (/\.text\.lua$/.test(file) ? undefined : (await readIn(files)(file))?.toString()), 'linux'));
  const withNotes = (notes: string): Files => ({ 'game.p8': cartOf(['#include game.text.lua', '#include notes.lua']), ...generatedFiles('game', ONE, 'code'), 'notes.lua': notes });

  it('gives PICO-8 a copy of the cart without its generated files to judge: their lines left out, every other file copied as in the packed copy', async () => {
    const level = cartOf(['a=1', '-->8', 'b=2']), lines = ['#include game.text.lua', '#include util.lua', '#include menu.text.lua', 'x=1', '#include ../lib/level.p8:1', '#include util.lua'];
    const files: Files = { 'game.p8': cartOf(lines), ...generatedFiles('game', ONE, 'beside'), ...generatedFiles('menu', TWO, 'code'), 'util.lua': 'u=1\r\n', '../lib/level.p8': level };
    const { cause, judged: [copy, ...more] } = await causeOf(files);
    // The cart's text byte for byte, but for its #include lines.
    const own = String(files['game.p8']).replace('#include game.text.lua\n', '\n').replace('#include menu.text.lua\n', '\n')
      .replaceAll('#include util.lua', '#include 1-util.lua').replace('#include ../lib/level.p8:1', '#include 2-level.p8:1');
    assert.deepEqual([cause, more.length, copy.cart, [...copy.files.keys()].sort()], [{ kind: 'noRoom', stores: false }, 0, 'game.p8', ['1-util.lua', '2-level.p8', 'game.p8']]);
    assert.deepEqual(['game.p8', '1-util.lua', '2-level.p8'].map(name => latin1(copy.files.get(name)!)), [own, 'u=1\r\n', level]);
    assert.equal(await codeOfCopy(copy), await ownCodeIn(files));
  });

  it('keeps in that copy the developer\'s code around the generated code in its file, of which only the generated code is left out', async () => {
    const lua = generatedFiles('game', ONE, 'code')['game.text.lua'];
    const included = (tabs: number) => cartOf(tabs === 0 ? ['#include own.lua'] : span(0, tabs - 1).map(tab => `#include own.lua:${tab}`));
    // What PICO-8 runs of the copy: the developer's lines, each tab once, with the two line breaks that it puts after the last
    // tab of a .lua and the break of each line of the cart; nothing of a tab that held the generated code alone.
    const cases: [string, Files, string][] = [
      ['after it', { 'game.p8': included(0), 'own.lua': `${lua}x=1\n` }, 'x=1\n\n\n\n'],
      ['in a tab after it', { 'game.p8': included(2), 'own.lua': `${lua}-->8\nx=1\n` }, '\nx=1\n\n\n\n'],
      ['before and after it', { 'game.p8': included(0), 'own.lua': `a=1\n${lua}y=2\n` }, 'a=1\ny=2\n\n\n\n'],
      ['in a tab before it, which begins a tab', { 'game.p8': included(2), 'own.lua': `a=1\n-->8\n${lua}y=2\n` }, 'a=1\ny=2\n\n\n\n'],
      ['in tabs before and after it, which is a tab of its own', { 'game.p8': included(3), 'own.lua': `a=1\n-->8\n${lua}-->8\nz=3\n` }, 'a=1\n\nz=3\n\n\n\n'],
    ];
    for (const [name, files, code] of cases) {
      const { cause, judged: [copy, ...more] } = await causeOf(files);
      assert.deepEqual([cause, more.length, await codeOfCopy(copy)], [{ kind: 'noRoom', stores: false }, 0, code], name);
    }
  });

  // F3's own case, where the estimate of the size cannot tell the code from the text.
  it('is the text where PICO-8 exports the cart\'s own code, also where that with the text in it would pass 15,616 bytes, and the code where it does not', async () => {
    // Some 14,000 compressed bytes of the cart's own code, to which the text in the code adds some 2,500.
    const files = withNotes(`--${lettersOf(15500)}`), own = sizeOf(await ownCodeIn(files)).bytes, whole = sizeOf(await codeIn(files)).bytes;
    assert.ok(own < CODE_BYTES && whole > CODE_BYTES, `${own}, ${whole}`);
    // In the place of PICO-8, a judge of the compressed bytes, which would not export the cart's code with the text in it.
    const byBytes = async (copy: PackedCart) => sizeOf(await codeOfCopy(copy)).bytes <= CODE_BYTES;
    const [fits, refused] = [await causeOf(files, byBytes), await causeOf(files, async () => false)];
    assert.deepEqual([fits.cause, refused.cause, refused.judged.length], [{ kind: 'noRoom', stores: false }, { kind: 'tooLarge' }, 1]);
  });

  it('names cstore where the code calls it and the cart has blank parts, which it keeps out, and not where it has none or where a comment names it', async () => {
    const cases: [string, string[], Uint8Array, Files, boolean][] = [
      ['a call', ['cstore(0,0,64)'], OWN, {}, true], ['a call in an included file', ['#include a.lua'], OWN, { 'a.lua': 'function save() cstore() end' }, true],
      ['a cart without a blank part', ['cstore(0,0,64)'], memoryWith(), {}, false], ['a comment', ['-- cstore(0,0,64)'], OWN, {}, false],
    ];
    for (const [name, code, memory, more, stores] of cases) {
      const files = { 'game.p8': cartOf([...CODE, ...code], memory), ...generatedFiles('game', ONE, 'beside'), ...more };
      assert.deepEqual((await causeOf(files)).cause, { kind: 'noRoom', stores }, name);
    }
  });

  it('is the code where that alone has more than 65,535 characters, as counted, without asking PICO-8', async () => {
    // The cart's own code of so many characters: a comment in notes.lua, the two line breaks that PICO-8 puts after a .lua, and
    // those of the cart's two lines; or a comment after the generated code in its file, with the breaks after the .lua and that
    // of the cart's one line.
    const lua = generatedFiles('game', ONE, 'code')['game.text.lua'];
    const inNotes = (characters: number) => withNotes(`--${'a'.repeat(characters - 6)}`);
    const afterText = (characters: number) => ({ 'game.p8': cartOf(['#include own.lua']), 'own.lua': `${lua}--${'a'.repeat(characters - 5)}` });
    for (const ownCode of [inNotes, afterText]) {
      const [over, at] = await Promise.all([ownCode(65536), ownCode(65535)].map(files => causeOf(files)));
      assert.deepEqual([over.cause, over.judged.length, at.cause, at.judged.length], [{ kind: 'tooLong' }, 0, { kind: 'noRoom', stores: false }, 1], ownCode.name);
    }
  });
});

describe('a cart itself', () => {
  const isWhole = async (files: Files) => {
    const made = await packing(files);
    return made.kind === 'readable' && made.isWhole;
  };

  it('is exported with up to 65,535 characters in it and in the files that it includes, as PICO-8 counts them', async () => {
    // 17 characters, of which PICO-8 has two in its own set, and the others by the bytes of their UTF-8.
    const line = 'print("⬅️♥你好")', cart = cartOf([line, '#include a.lua', line]);
    const filesWith = (notes: number) => ({ 'game.p8': cart, 'a.lua': `${line}\r\n--${'a'.repeat(notes)}` });
    // The line breaks: one after each line of the cart but the last, one in the file, and two that PICO-8 puts after that.
    const other = 3 * 17 + '--'.length + 2 + 1 + 2;
    assert.deepEqual(await Promise.all([0, 65535 - other, 65536 - other, 2 * 65536].map(notes => isWhole(filesWith(notes)))), [true, true, false, false]);
  });

  it('is not counted longer for bytes that are no UTF-8, each of which is a character to PICO-8', async () => {
    const filesWith = (notes: number) => ({ 'game.p8': cartOf(['#include a.lua']), 'a.lua': Buffer.concat([Buffer.from('--'), Buffer.alloc(notes, 0xc4)]) });
    assert.deepEqual(await Promise.all([65535 - 5, 65536 - 5].map(notes => isWhole(filesWith(notes)))), [true, false]);
  });

  it('is left to PICO-8, however long it is, where an included file or its tab is not there, which PICO-8 then names, or where one is no text', async () => {
    const files = { 'a.lua': 'a=1', 'image.p8.png': fs.readFileSync(fixture('basic.p8.png')), 'n.lua': `--${'a'.repeat(70000)}` };
    const lines = ['#include gone.lua', '#include a.lua:1', '#include image.p8.png', 'x=1'];
    assert.deepEqual(await Promise.all(lines.map(line => isWhole({ 'game.p8': cartOf([line, '#include n.lua']), ...files }))), [true, true, true, false]);
  });

  it('is not exported with the data of its glyphs in a file beside it, which an exported game does not have', async () => {
    const files = (...forms: ('code' | 'beside')[]): Files => Object.assign({ 'game.p8': cartOf(forms.map((_, k) => `#include g${k}.text.lua`)) },
      ...forms.map((form, k) => generatedFiles(`g${k}`, ONE, form)));
    assert.deepEqual(await Promise.all([files(), files('code'), files('beside'), files('code', 'beside'), files('beside', 'code')].map(isWhole)),
      [true, true, false, false, false]);
  });
});
