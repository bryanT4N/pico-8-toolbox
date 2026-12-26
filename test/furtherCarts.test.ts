import * as assert from 'assert';
import * as path from 'path';
import { furtherCarts } from '../src/pico8/furtherCarts';
import { dataCart, dataName } from '../src/text/generated';
import { blankMemory } from '../src/cart/memory';
import { cartText } from './helpers';

const cart = (...code: string[]) => cartText([['__lua__', code]]);

// The further carts of /g/game.p8 with this code, by their paths from /g, where these other files are there.
async function furtherOf(code: string | string[], others: Record<string, string> | string[]) {
  const files: Record<string, string> = Array.isArray(others) ? Object.fromEntries(others.map(name => [name, cart()])) : { ...others };
  files['game.p8'] = cart(...[code].flat());
  const from = (file: string) => path.posix.relative('/g', file);
  const disk = {
    read: async (file: string) => files[from(file)],
    list: async (folder: string) => Object.keys(files).map(name => path.posix.join('/g', name)).filter(file => path.posix.dirname(file) === folder)
      .map(file => path.posix.basename(file)),
  };
  return (await furtherCarts('/g/game.p8', disk, 'linux')).map(({ path: file, ...named }) => ({ file: from(file), ...named }));
}
const filesOf = async (...args: Parameters<typeof furtherOf>) => (await furtherOf(...args)).map(({ file }) => file);

describe('the further carts of a game', () => {
  it('are those that the code names whole, in a string of its own or in a list, and none of a comment or of a part of a word', async () => {
    const code = ['reload(0,0,0x2000,"art.p8")', 'cstore(0,0,256,[[save.p8]])', 'for n in all(split"a.p8,b.p8") do reload(0,0,1,n) end', 'names=\'c.p8\\nd.p8\'',
      'reload(0,0,1,"label.p8.png")', '-- reload(0,0,1,"old.p8")', '--[[ "older.p8" ]]', 'print"apart.p8s"'];
    const there = ['a.p8', 'art.p8', 'b.p8', 'c.p8', 'd.p8', 'label.p8.png', 'save.p8'];
    assert.deepEqual(await filesOf(code, [...there, 'old.p8', 'older.p8', 'part.p8', 'unnamed.p8', 'art.p8.png', 'art.lua']), there);
    assert.deepEqual(await furtherOf(code, []), []);
  });

  it('are those whose names the code puts together of its words, numbers and single letters, in the order of the numbers, without the copies kept beside them', async () => {
    const levels = ['level1.p8', 'level2.p8', 'level10.p8'], copies = ['level1_old.p8', 'level2 copy.p8', 'levels.p8.png'];
    assert.deepEqual(await filesOf('reload(0,0,1,"level"..n..".p8")', [...levels, ...copies].reverse()), levels);
    assert.deepEqual(await filesOf(['kinds=split"cave,sea"', 'reload(0,0,1,kinds[k]..\n (n+1)..".p8")'], ['cave1.p8', 'sea2.p8', 'sky1.p8', 'sea.p8']), ['cave1.p8', 'sea.p8', 'sea2.p8']);
    assert.deepEqual(await filesOf('return "act_"..sub("abc",n,n)..".p8"', ['act_a.p8', 'act_c.p8', 'act_ab.p8']), ['act_a.p8', 'act_c.p8']);
    assert.deepEqual(await filesOf('print("a"..b) reload(0,0,1,f(x..",(")..".p8")', ['a1.p8', 'bb.p8']), ['a1.p8']);
  });

  it('are those that load brings in, with their extensions or without, unless load is a function of the game', async () => {
    const files = ['menu.p8', 'cave.p8', 'cave.p8.png', '1.p8', 'end.p8', 'other.p8'];
    const loaded = async (...code: string[]) => (await furtherOf(code, files)).map(({ file, isLoaded }) => [file, isLoaded]);
    assert.deepEqual(await loaded('load"menu"', 'load( "cave.p8" ,nil,"x")', 'reload(0,0,1,"end.p8")'), [['cave.p8', true], ['end.p8', false], ['menu.p8', true]]);
    assert.deepEqual(await loaded('names={"cave","menu"}', 'load(names[i],"back",p)'), [['1.p8', true], ['cave.p8', true], ['menu.p8', true]]);
    assert.deepEqual(await loaded('load("ca".."ve")', 'load("#menu")'), [['cave.p8', true]]);
    assert.deepEqual(await loaded('function load(n) print(n) end', 'load("menu")', 'load(1)'), []);
    assert.deepEqual(await loaded('load()', 'game.load("menu")', 'game:load("cave")', 'preload"end"'), []);
  });

  it('are the .p8.png of a name that load has without its extension, where there is no .p8 of that name', async () => {
    const code = ['load("cave")', 'load("levels/"..n) n="sea"', 'reload(0,0,1,"menu")'];
    assert.deepEqual(await furtherOf(code, ['cave.p8.png', 'levels/sea.p8.png', 'menu.p8.png', 'cave2.p8.png']), [
      { file: 'cave.p8.png', name: 'cave.p8.png', isLoaded: true },
      { file: 'levels/sea.p8.png', name: 'levels/sea.p8.png', isLoaded: true },
    ]);
    assert.deepEqual(await filesOf(code, ['Cave.p8', 'cave.p8.png', 'levels/sea.p8.png', 'levels/sea.p8', 'sea.p8']), ['Cave.p8', 'levels/sea.p8']);
    assert.deepEqual(await filesOf('load("cave.p8.png") load("cave")', ['cave.p8', 'cave.p8.png']), ['cave.p8', 'cave.p8.png']);
  });

  it('have the names by which the code calls them, in its case and with its folders', async () => {
    const files = { 'Art.p8': cart(), 'data/maps/one.p8': cart(), 'data/two.p8': cart(), 'my data/three.p8': cart(), '../shared/four.p8': cart(), 'two.p8': cart() };
    const code = ['reload(0,0,1,"./art.P8")', 'reload(0,0,1,"data/maps/"..n..".p8") n="one"', 'dir="data/" reload(0,0,1,dir.."Two.p8")', 'reload(0,0,1,"my data/three.p8")',
      'load("../shared/four")', 'reload(0,0,1,"/data/two.p8")'];
    assert.deepEqual((await furtherOf(code, files)).sort((a, b) => (a.file < b.file ? -1 : 1)), [
      { file: '../shared/four.p8', name: '../shared/four.p8', isLoaded: true },
      { file: 'Art.p8', name: 'art.P8', isLoaded: false },
      { file: 'data/maps/one.p8', name: 'data/maps/one.p8', isLoaded: false },
      { file: 'data/two.p8', name: 'data/Two.p8', isLoaded: false },
      { file: 'my data/three.p8', name: 'my data/three.p8', isLoaded: false },
      { file: 'two.p8', name: 'Two.p8', isLoaded: false },
    ]);
  });

  it('are named in the files that a cart includes and in the further carts too, from their folders and from that of the game, which is none of them', async () => {
    const files = {
      'lib/draw.lua': 'function art() reload(0,0,1,"art.p8") end', 'art.p8': cart(), 'sub/cave.p8': cart('#include tools.lua', 'reload(0,0,1,"rocks.p8")'),
      'sub/tools.lua': 'load("game.p8") load("end")', 'sub/rocks.p8': cart(), 'end.p8': cart('load("sub/cave.p8")'), 'rest.p8': cart(),
    };
    assert.deepEqual(await filesOf(['#include lib/draw.lua', 'load("sub/cave.p8")'], files), ['art.p8', 'sub/cave.p8', 'sub/rocks.p8', 'end.p8']);
  });

  it('are none of the files that hold the glyphs of a cart, which the export writes itself', async () => {
    const glyphs = dataName('game.text.lua');
    assert.deepEqual(await filesOf([`reload(0,0,1,"${glyphs}")`, 'reload(0,0,1,"art.p8")'], { [glyphs]: dataCart(blankMemory()), 'art.p8': cart() }), ['art.p8']);
  });
});
