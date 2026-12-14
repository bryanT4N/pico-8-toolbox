import * as assert from 'assert';
import * as p8Module from '../src/cart/p8';
import { chooseCart, findIncluders, includedFile, includedFiles, includeLines, includeNames, includesFile, recordFile } from '../src/code/includes';
import { cartText } from './helpers';

describe('includes', () => {
  const cart = ['pico-8 cartridge // http://www.pico-8.com', 'version 42', '__lua__',
    '#include lib.lua\x0b', '#include  other.p8:2', '  #include indented.lua', '\t#include tabbed.lua:1', '#include hex.p8:a',
    '#includenospace.lua', '#include\ttab.lua', '#INCLUDE upper.lua', '-- #include no.lua',
    '--[[', '#include comment.lua', ']]', 's=[==[', '#include string.lua', ']==]', 's="[[" -- [[', '#include afterstring.lua',
    '__gfx__', '#include gfx.lua', '__lua__', '#include second.lua', ''].join('\n');
  it('reads the file names of the #include lines PICO-8 reads', () =>
    assert.deepEqual(includeNames(cart), ['lib.lua', 'other.p8', 'indented.lua', 'tabbed.lua', 'hex.p8', 'afterstring.lua', 'second.lua']));
  it('gives each #include line PICO-8 reads with its name, its tab and the index of its line in the text, and none in a string or a comment', () => {
    const lines = [
      { name: 'lib.lua', line: 3 }, { name: 'other.p8', line: 4, tab: '2' }, { name: 'indented.lua', line: 5 }, { name: 'tabbed.lua', line: 6, tab: '1' },
      { name: 'hex.p8', line: 7, tab: 'a' }, { name: 'afterstring.lua', line: 19 }, { name: 'second.lua', line: 23 },
    ];
    assert.deepEqual(includeLines(cart), lines);
    assert.deepEqual(includeLines('\ufeff' + cart.replace(/\n/g, '\r\n')), lines);
    assert.deepEqual(includeLines('__lua__\n#include lib.lua\n'), []);
    // The tab is what follows the first colon.
    assert.deepEqual(includeLines(cartText([['__lua__', ['#include a.p8:', '#include a.p8: 1:2 ']]])), [{ name: 'a.p8', line: 3, tab: '' }, { name: 'a.p8', line: 4, tab: ' 1:2' }]);
  });
  it('reads an #include line after a short string that its line ends in \\z, which Lua would take on over that line, as PICO-8 does', () =>
    assert.deepEqual(includeNames(cartText([['__lua__', ['s="a\\z', '#include lib.lua', '"']]])), ['lib.lua']));
  it('names a font in the record by its path from the file\'s folder with slashes, or by its base name outside that folder', () => {
    assert.deepEqual(['C:\\g\\a.bdf', 'C:\\g\\fonts\\b.ttf', 'c:\\G\\Fonts\\b.ttf', 'C:\\g\\..x.bdf', 'C:\\h\\c.bdf', 'C:\\d.bdf', 'D:\\g\\e.bdf']
      .map(font => recordFile('C:\\g\\main.p8', font, 'win32')), ['a.bdf', 'fonts/b.ttf', 'Fonts/b.ttf', '..x.bdf', 'c.bdf', 'd.bdf', 'e.bdf']);
    assert.deepEqual(['/g/a.bdf', '/g/fonts/b.ttf', '/G/c.bdf', '/h/d.bdf', '/g/x\\e.bdf'].map(font => recordFile('/g/main.p8', font, 'linux')),
      ['a.bdf', 'fonts/b.ttf', 'c.bdf', 'd.bdf', 'x\\e.bdf']);
  });
  it('names a font outside the file\'s folder by its path with .. where both lie in the workspace folder given, else by its base name', () => {
    const fonts = ['C:\\ws\\game\\a.bdf', 'C:\\ws\\game\\sub\\b.bdf', 'C:\\ws\\fonts\\a.bdf', 'c:\\WS\\c.ttf', 'C:\\fonts\\d.bdf', 'C:\\ws2\\e.bdf', 'D:\\ws\\fonts\\f.bdf'];
    assert.deepEqual(fonts.map(font => recordFile('C:\\ws\\game\\a.text.lua', font, 'win32', 'C:\\ws')),
      ['a.bdf', 'sub/b.bdf', '../fonts/a.bdf', '../c.ttf', 'd.bdf', 'e.bdf', 'f.bdf']);
    assert.equal(recordFile('C:\\other\\a.text.lua', 'C:\\ws\\fonts\\a.bdf', 'win32', 'C:\\ws'), 'a.bdf');
    assert.deepEqual(['/ws/b.bdf', '/ws/fonts/a.bdf', '/ws/game/x/c.bdf', '/fonts/d.bdf'].map(font => recordFile('/ws/game/x/a.text.lua', font, 'linux', '/ws')),
      ['../../b.bdf', '../../fonts/a.bdf', 'c.bdf', 'd.bdf']);
  });
  it('resolves included files from the cart folder, a name that starts with a backslash included', () => {
    const text = cartText([['__lua__', ['#include sub/../lib.lua', '#include \\top.lua', '#include a\\b/c.lua:1']]]);
    assert.deepEqual(includedFiles('C:\\g\\main.p8', text, 'win32'), ['C:\\g\\lib.lua', 'C:\\g\\top.lua', 'C:\\g\\a\\b\\c.lua']);
    const posix = cartText([['__lua__', ['#include sub/../lib.lua', '#include a/b/c.lua:1']]]);
    assert.deepEqual(includedFiles('/g/main.p8', posix, 'linux'), ['/g/lib.lua', '/g/a/b/c.lua']);
  });
  it('resolves the file of an #include name as written on its line, as it resolves the names of the cart', () => {
    assert.deepEqual(['sub/../lib.lua', '\\top.lua', ' a\\b/c.lua:1\x0b', '/lib.lua', 'l\u00e9b.lua'].map(name => includedFile('C:\\g\\main.p8', name, 'win32')),
      ['C:\\g\\lib.lua', 'C:\\g\\top.lua', 'C:\\g\\a\\b\\c.lua', undefined, undefined]);
    assert.equal(includedFile('/g/main.p8', 'enemies.lua:2', 'linux'), '/g/enemies.lua');
  });
  it('drops a name that PICO-8 does not open: one that starts with /, ends with / or \\, or has a character outside ASCII', async () => {
    assert.deepEqual(namesOf(['__lua__', ['#include /lib.lua', '#include /sub/lib.lua', '#include lib.lua/', '#include lib.lua\\',
      '#include l\u00e9b.lua', '#include lib\u00a0.lua:1', '#include \u00fc/lib.lua', '#include \\lib.lua', '#include \u00e9lib.lua']]),
    ['\\lib.lua', 'lib.lua']);
    const files: Record<string, string> = { 'C:\\g\\a.p8': cartText([['__lua__', ['#include /lib.lua']]]),
      'C:\\g\\b.p8': cartText([['__lua__', ['#include \\lib.lua']]]), 'C:\\g\\c.p8': cartText([['__lua__', ['#include lib.lua\\']]]) };
    const io = { list: async () => ['a.p8', 'b.p8', 'c.p8', 'lib.lua'], read: async (p: string) => files[p] };
    assert.deepEqual(await findIncluders('C:\\g\\lib.lua', 'win32', io), ['C:\\g\\b.p8']);
  });
  it('compares paths as the platform does', () => {
    assert.equal(includesFile('C:\\g\\main.p8', cart, 'C:\\G\\LIB.lua', 'win32'), true);
    assert.equal(includesFile('/g/main.p8', cart, '/g/LIB.lua', 'linux'), false);
    assert.equal(includesFile('/g/main.p8', cart, '/g/lib.lua', 'linux'), true);
  });
  it('finds the carts in the same folder that include a file, among the files the commands take for a .p8, one named just .p8 too, and no .p8.png', async () => {
    const files: Record<string, string> = { '/g/a.p8': cart, '/g/B.P8': cart, '/g/c.p8': cart.replace('lib.lua', 'x.lua'),
      '/g/d.p8': cartText([['__lua__', ['\t#include lib.lua:1']]]), '/g/e.p8': cartText([['__lua__', ['--[[', '#include lib.lua', ']]']]]),
      '/g/.p8': cart, '/g/f.p8.png': cart, '/g/lib.lua': '' };
    const io = { list: async () => Object.keys(files).map(f => f.slice(3)), read: async (p: string) => files[p] };
    assert.deepEqual(await findIncluders('/g/lib.lua', 'linux', io), ['/g/.p8', '/g/B.P8', '/g/a.p8', '/g/d.p8']);
  });
  it('reads no cart whose text lacks "#include ", and finds the same carts', async () => {
    const files: Record<string, string> = { '/g/a.p8': cart, '/g/b.p8': cartText([['__lua__', ['spr(1)']]]),
      '/g/c.p8': cartText([['__lua__', ['#includelib.lua', '#include\tlib.lua']]]), '/g/d.p8': cart.replace('lib.lua', 'x.lua') };
    const io = { list: async () => Object.keys(files).map(f => f.slice(3)), read: async (p: string) => files[p] };
    // The test counts the reads of carts through the module object, which includes.ts calls readP8 on.
    const p8 = p8Module as unknown as { readP8: typeof p8Module.readP8 };
    const readP8 = p8.readP8;
    const parsed: string[] = [];
    p8.readP8 = text => { parsed.push(Object.keys(files).find(f => files[f] === text) ?? text); return readP8(text); };
    try {
      assert.deepEqual(await findIncluders('/g/lib.lua', 'linux', io), ['/g/a.p8']);
      assert.deepEqual(parsed.sort(), ['/g/a.p8', '/g/d.p8']);
      assert.deepEqual([includeNames(files['/g/b.p8']), includeNames(files['/g/c.p8'])], [[], []]);
    } finally {
      p8.readP8 = readP8;
    }
  });
  it('passes over a cart in the folder that cannot be read', async () => {
    const io = { list: async () => ['a.p8', 'gone.p8', 'lib.lua'], read: async (p: string) => {
      if (p === '/g/gone.p8') throw new Error('ENOENT');
      return cartText([['__lua__', ['#include lib.lua']]]);
    } };
    assert.deepEqual(await findIncluders('/g/lib.lua', 'linux', io), ['/g/a.p8']);
  });
  it('chooses the most recently viewed includer, or the first', () => {
    assert.equal(chooseCart(['/g/a.p8', '/g/b.p8'], ['/x/z.p8', '/g/b.p8'], 'linux'), '/g/b.p8');
    assert.equal(chooseCart(['/g/a.p8', '/g/b.p8'], [], 'linux'), '/g/a.p8');
    assert.equal(chooseCart([], ['/g/a.p8'], 'linux'), undefined);
  });

  const namesOf = (...sections: [string, string[]][]) => includeNames(cartText(sections));
  const gfxRow = '0'.repeat(128);
  it('steps over short strings and comments as PICO-8 does, and skips an empty file name', () =>
    assert.deepEqual(namesOf(['__lua__', ['s="a\\', '#include escaped.lua"', "s='--[['", '#include quoted.lua', '//[[',
      '#include slash.lua', '--[==[', '#include level.lua', ']]', ']==]', 'include={} n=#include -- x.lua', 't={} t[1]=1',
      '#include bracket.lua', '#include br[[.lua', '#include next.lua', '#include ', '#include :1', 's="abc',
      '#include unfinished.lua']]),
    ['quoted.lua', 'slash.lua', 'bracket.lua', 'br[[.lua', 'next.lua', 'unfinished.lua']));
  it('drops from both ends of a name the characters PICO-8 drops, which DEL is not', () =>
    assert.deepEqual(namesOf(['__lua__', ['#include \x01\u00e9lib.lua\u2605\x1f', '#include \u00a0a.lua\x7f']]), ['lib.lua', 'a.lua\x7f']));
  it('reads the #include lines after a long comment that the code does not close, as after a line comment', () => {
    assert.deepEqual(namesOf(['__lua__', ['--[[ s=[==[', '#include a.lua', ']==]']]), ['a.lua']);
    assert.deepEqual(namesOf(['__lua__', ['--[==[', ']]', '#include a.lua', 's=[[', '#include b.lua', ']]', '#include c.lua']],
      ['__gfx__', [']==]']]), ['a.lua', 'c.lua']);
    assert.deepEqual(namesOf(['__lua__', ['--[[', '#include a.lua']], ['__gfx__', [gfxRow]], ['__lua__', [']]', '#include b.lua']]),
      ['b.lua']);
  });
  it('reads no #include line after a long string that the code does not close', () => {
    assert.deepEqual(namesOf(['__lua__', ['s=[==[', ']]', '#include a.lua']], ['__gfx__', [gfxRow]], ['__lua__', ['#include b.lua']]), []);
    assert.deepEqual(namesOf(['__lua__', ['s=[[', '#include a.lua']], ['__gfx__', [gfxRow]], ['__lua__', [']]', '#include b.lua']]),
      ['b.lua']);
  });
  it('reads no #include line after ##end_p8', () => {
    assert.deepEqual(namesOf(['__lua__', ['#include a.lua', '##end_p8', '#include b.lua']]), ['a.lua']);
    assert.deepEqual(namesOf(['__lua__', ['#include a.lua']], ['__gfx__', [gfxRow]], ['##end_p8', []], ['__lua__', ['#include b.lua']]),
      ['a.lua']);
    assert.deepEqual(namesOf(['__lua__', ['--[[', '#include a.lua', '##end_p8', ']]', '#include b.lua']]), ['a.lua']);
  });
  it('reads a cart with CRLF line breaks and a BOM as it reads LF, and no names from text that is not a cart', () => {
    assert.deepEqual(includeNames('\ufeff' + cart.replace(/\n/g, '\r\n')), includeNames(cart));
    assert.deepEqual(includeNames('__lua__\n#include lib.lua\n'), []);
    assert.deepEqual(includedFiles('/g/main.p8', '#include lib.lua\n', 'linux'), []);
  });
});
