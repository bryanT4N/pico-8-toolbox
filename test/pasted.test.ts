import * as assert from 'assert';
import * as fs from 'fs';
import { codeOf, pasted } from '../src/code/pasted';
import { bytesOf } from '../src/text/p8scii';
import { cartText, fixture } from './helpers';

// Carts with #include lines, the files beside them, and the bytes, in base64, of the code that PICO-8 0.2.7 exports.
interface Fixture { files: Record<string, string>; cases: { name: string; cart: string; code: string }[] }
const { files: FILES, cases: CASES }: Fixture = JSON.parse(fs.readFileSync(fixture('text/pasted.json'), 'utf8'));

const lua = (...lines: string[]) => cartText([['__lua__', lines]]);
// The parts of the code of a cart in /g with these files beside it.
const partsOf = (cart: string, files: Record<string, string> = FILES) =>
  pasted('/g/main.p8', cart, async file => files[file.slice('/g/'.length)], 'linux');

describe('the code of a cart with its included files pasted in', () => {
  it('is byte for byte the code that PICO-8 exports', async () => {
    assert.equal(CASES.length, 10);
    for (const { name, cart, code } of CASES) assert.deepEqual(bytesOf(codeOf(await partsOf(cart))), [...Buffer.from(code, 'base64')], name);
  });

  it('gives the text of each included file as a part that names its path, between the lines of the cart', async () => {
    assert.deepStrictEqual(await partsOf(lua('x=1', 'y=2', '#include a.lua', '#include d.p8:1', 'z=3', '')), [
      { text: 'x=1\ny=2\n' },
      { text: 'a=1\n-- the last line without a break\n\n', file: '/g/a.lua' },
      { text: '\n' },
      { text: 'e=5', file: '/g/d.p8' },
      { text: '\nz=3\n' },
    ]);
    const found = await pasted('C:\\g\\main.p8', lua('#include sub\\a.lua'), async file => file, 'win32');
    assert.deepStrictEqual(found, [{ text: 'C:\\g\\sub\\a.lua\n\n', file: 'C:\\g\\sub\\a.lua' }, { text: '\n' }]);
  });

  it('marks as missing what PICO-8 does not include: a file that cannot be read, and a tab from 0 to f that the file does not have', async () => {
    assert.deepStrictEqual(await partsOf(lua('#include gone.lua', '#include d.p8:9', 'q=1')),
      [{ text: '', file: '/g/gone.lua', missing: true }, { text: '\n' }, { text: '', file: '/g/d.p8', missing: true }, { text: '\nq=1' }]);
    // Of a cart without code, and of a .lua, PICO-8 has tab 0 alone. Another number, and a tab of a file that has none, is no error.
    const files = { ...FILES, 'none.p8': cartText([['__gfx__', ['00']]]), 'e.lua': '', 't.txt': 'x=1' }, names = ['none.p8:0', 'none.p8:1', 'e.lua:0', 'e.lua:1', 'd.p8:10', 'd.p8:-2', 't.txt:7'];
    const marked = await Promise.all(names.map(async name => (await partsOf(lua(`#include ${name}`), files))[0].missing));
    assert.deepStrictEqual(marked, [undefined, true, undefined, true, undefined, undefined, undefined]);
  });

  it('reads the tab after the colon as a hexadecimal number, and takes the whole file for none and for -1', async () => {
    const tabs = Array.from({ length: 18 }, (_, k) => `t${k}=1`);
    const files = { 'd.p8': FILES['d.p8'], 'many.p8': lua(tabs.join('\n-->8\n')) };
    const of = async (name: string) => (await partsOf(lua(`#include ${name}`), files))[0].text;
    const named = ['d.p8:0', 'd.p8: 1', 'd.p8:02', 'd.p8:0x1', 'd.p8:1x', 'many.p8:a', 'many.p8:F'];
    assert.deepStrictEqual(await Promise.all(named.map(of)), ['d=4', 'e=5', 'f=6', 'e=5', 'e=5', 't10=1', 't15=1']);
    assert.deepStrictEqual(await Promise.all(['d.p8:', 'd.p8:g', 'd.p8:0x', 'd.p8:-1'].map(of)), ['', '', '', ''].map(() => 'd=4e=5f=6'));
    // A cart has 16 tabs at most, and PICO-8 pastes no more of them.
    assert.deepStrictEqual(await Promise.all(['d.p8:-2', 'd.p8:3', 'many.p8:10', 'many.p8'].map(of)), ['', '', '', tabs.slice(0, 16).join('')]);
  });

  it('leaves an #include line of an included file as text, as PICO-8 does', async () => {
    const files = { 'a.lua': '#include b.lua\n', 'a.p8': lua('#include b.lua'), 'b.lua': 'b=1\n' };
    assert.deepStrictEqual(await partsOf(lua('#include a.lua', '#include a.p8', 'q=1'), files), [
      { text: '#include b.lua\n\n\n', file: '/g/a.lua' }, { text: '\n' }, { text: '#include b.lua', file: '/g/a.p8' }, { text: '\nq=1' },
    ]);
  });

  // The characters that PICO-8 0.2.7 counts for an #include line and its line break where it refuses a program over its
  // limit (PICO-8-LS's test of its limits): the file, its text, the tab that the line names, the count.
  const TABS = 'x=1\n-->8\ny=2\n', cart = (code: string) => cartText([['__lua__', [code.replace(/\n$/, '')]]]);
  const COUNTS: [file: string, text: string, tab: string, count: number][] = [
    ['e.lua', '', '', 3], ['e.lua', '--', '', 5], ['e.lua', '--\n', '', 6], ['e.lua', '\ufeffx=1\n', '', 7], ['e.LUA', 'x=1\n', '', 7], ['e.lua.txt', 'x=1\n', '', 7],
    ['e.lua', TABS, '', 10], ['e.lua', TABS.replace(/\n/g, '\r\n'), '', 10], ['e.lua', TABS, ':0', 4], ['e.lua', TABS, ':1', 7], ['e.lua', 'x=1\n', ':0', 7],
    ['e.txt', '', '', 2], ['e.txt', 'x=1', '', 5], ['e.txt', 'x=1\r\n', '', 6], ['e.txt', '--\r\r\r\n', '', 5], ['e.txt', '--⬅️é\n', '', 8], ['e', 'x=1\n', '', 6], ['e.p8', 'x=1\n', '', 6],
    ['e.p8', cart(''), '', 1], ['e.p8', cart('x=1\n'), '', 4], ['e.p8', cart('--⬅️é\n'), '', 6], ['e.p8', cart(TABS), '', 7], ['e.p8', cart(TABS), ':0', 4],
    ['e.p8', cart('x=1\n-->8\ny=22\nz=3\n'), ':1', 9], ['e.p8', cart('--\n-->8\n\n--\n\n'), ':1', 5], ['e.txt', cart('x=1\n'), '', 4], ['e.lua', cart(TABS), '', 7],
    ['e.p8', cart('x=1\ny=2\n').replace(/\n/g, '\r\n'), '', 8], ['e.p8', cart('x=1\n') + '__gfx__\n00\n', '', 4], ['e.p8', cart('x=1\n') + '__gfx__\n00\n__lua__\ny=2\n', '', 8],
  ];
  it('holds as many characters of a file as PICO-8 counts, for a cart, a file with .lua in its path, which has tabs too, and any other', async () => {
    const counted = async (cartLines: string[], file: string, text: string) => bytesOf(codeOf(await partsOf(lua(...cartLines), { [file]: text }))).length;
    for (const [file, text, tab, count] of COUNTS) {
      assert.equal(await counted(['a=1', `#include ${file}${tab}`, 'b=2'], file, text) - 'a=1\nb=2'.length, count, JSON.stringify([file, text, tab]));
    }
    // PICO-8 drops the last line break of a cart's code, but not the one of an #include line.
    assert.equal(await counted(['a=1', '#include e.lua'], 'e.lua', '--\n') - 'a=1'.length, 7);
    assert.equal(await counted(['a=1', '#include e.txt'], 'e.txt', '--\n') - 'a=1'.length, 6);
  });

  it('gives no part for a cart without code and for a text that is no cart', async () =>
    assert.deepStrictEqual([await partsOf(cartText([['__gfx__', ['00']]])), await partsOf(lua()), await partsOf('#include a.lua\n')], [[], [], []]));
});
