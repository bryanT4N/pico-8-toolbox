// The stub goes first, so that the glue below finds it in place of the vscode module.
import { disk, host } from './vscodeStub';
import * as assert from 'assert';
import { blankMemory } from '../src/cart/memory';
import { beside } from '../src/text/forms';
import { dataCart, dataName, fileText, recordLine } from '../src/text/generated';
import type { TextRecord } from '../src/text/generated';
import type { FileTexts } from '../src/text/fileTexts';
import { GeneratedFiles, sweep, textsAt, writeTexts } from '../src/view/generatedFiles';
import type { KeptFile } from '../src/view/generatedFiles';
import type { CartUse, Code } from '../src/view/textCarts';
import { TextSources } from '../src/view/textSources';
import { cartText } from './helpers';
import { changesSince, gameOf, generatedFor, holding, RECORD, textHooks, uriOf, windowOn } from './textHarness';

const sourcesOf = () => new TextSources(uriOf('/storage'), { error: () => {} });

describe('the sizes that the form of a generated file waits for', () => {
  textHooks();
  // The codes of games that differ in a line: with the generated code they are far from the limit, or over it.
  const textOf = (bytes: number) => ['-- lark', '', ...gameOf(bytes, ['print("你好")'])].join('\n'), SMALL = textOf(11000), LARGE = textOf(15600);
  const codeOf = (line: number, game = SMALL): Code => ({ text: `${game}\nx=${line}`, strings: ['"你好"'], reloads: false, stores: false });
  const codes = (count: number, first: number) => Array.from({ length: count }, (_, k) => codeOf(first + k));
  const used = (all: readonly Code[]): CartUse[] => all.map((code, k) => {
    const uri = uriOf(`/ws/lark-${k}.p8`);
    return { cart: { uri, key: uri.path, eol: '\n' }, states: [{ code, uses: [], files: new Set<string>() }] };
  });
  const sized = (all: readonly Code[]) => all.filter(({ size }) => size !== undefined).length;

  // A step of the file for these codes, which is as a step leaves it then.
  async function step(files: GeneratedFiles, kept: KeptFile, all: readonly Code[], record: TextRecord = RECORD): Promise<void> {
    const work = await files.work(kept, record, used(all), { lua: holding('你好', record), data: [] }, false);
    assert.ok(!('missing' in work));
    files.took(kept, work);
  }
  // The sizes are worked out until a file is given or none waits.
  function measured(files: GeneratedFiles): KeptFile | undefined {
    for (let kept = files.unsized(); kept !== undefined; kept = files.unsized()) if (files.measure(kept)) return kept;
    return undefined;
  }

  it('are worked out at once for four carts, and one after the other for more, of which those that a cart has no more are left out', async () => {
    const window = await windowOn(), files = new GeneratedFiles(window.fonts, sourcesOf(), uriOf('/storage'), { error: () => {} }), kept = files.at('/ws/lark.text.lua');
    const few = codes(4, 1);
    await step(files, kept, few);
    const atOnce = [sized(few), files.unsized()];
    // Three pauses in a file that all of them include make three codes of each.
    const pauses = [codes(6, 10), codes(6, 20), codes(6, 30)];
    for (const all of pauses) await step(files, kept, all);
    const before = pauses.map(sized), given = measured(files);
    assert.deepStrictEqual([atOnce, before, given === kept, pauses.map(sized), files.unsized()], [[4, undefined], [0, 0, 0], true, [0, 0, 6], undefined]);
  });

  it('are waited for by each file alone, and no longer once one tells the form', async () => {
    const window = await windowOn(), files = new GeneratedFiles(window.fonts, sourcesOf(), uriOf('/storage'), { error: () => {} });
    const first = files.at('/ws/lark.text.lua'), second = files.at('/ws/menu.text.lua');
    const own = codes(5, 1), others = [...codes(5, 10), codeOf(20, LARGE)];
    await step(files, first, own);
    await step(files, second, others);
    const given = [measured(files), sized(others), measured(files), sized(others), files.unsized()];
    // The largest code is the first one worked out.
    assert.deepStrictEqual(given, [first, 0, second, 1, undefined]);
  });
});

// m7 review F2: the page and the export of a cart that shares its file count the cart's own characters alone.
describe('the text of a cart\'s own strings', () => {
  textHooks();
  const codeOf = (strings: string[]): Code => ({ text: strings.map(text => `print(${text})`).join('\n'), strings, reloads: false, stores: false });
  const used = (codes: readonly Code[]): CartUse[] => codes.map((code, k) => {
    const uri = uriOf(`/ws/lark-${k}.p8`);
    return { cart: { uri, key: uri.path, eol: '\n' }, states: [{ code, uses: [], files: new Set<string>() }] };
  });

  it('is worked out once while the cart\'s strings stay the same, and is the file\'s own where they want all of it', async () => {
    const window = await windowOn(), files = new GeneratedFiles(window.fonts, sourcesOf(), uriOf('/storage'), { error: () => {} }), kept = files.at('/ws/lark.text.lua');
    const work = await files.work(kept, RECORD, used([codeOf(['"你好"']), codeOf(['"世界"'])]), { lua: holding('你好世界'), data: [] }, true);
    assert.ok(!('missing' in work));
    files.took(kept, work);
    // A show and a step of the same cart give new codes of the same strings.
    const [first, again, other] = [codeOf(['"你好"']), codeOf(['"你好"']), codeOf(['"世"'])].map(code => files.ownOf(kept, 'a', code));
    const all = files.ownOf(kept, 'b', codeOf(['"你好世界"']));
    assert.ok(first !== undefined && again === first && other !== first && all === kept.exact);
    assert.deepStrictEqual([first.generated.text.stream, other!.generated.text.stream], ['"你好"', '"世"'].map(text => generatedFor(RECORD, [text]).text.stream));
  });
});

describe('the generated files, written whole (m7 flow Task 10)', () => {
  const clock = textHooks();
  const LUA = uriOf('/ws/lark.text.lua');
  const at = (path: string) => { const bytes = disk.get(`file://${path}`); return bytes && new TextDecoder().decode(bytes); };
  const temps = () => [...disk.keys()].filter(key => key.endsWith('.tmp'));
  // A generated file as it is and as it is to be.
  const [BEFORE, AFTER] = ['x=1\n', 'x=2\n'].map(code => fileText(recordLine(RECORD), code, '\n'));
  const before = () => disk.set(LUA.toString(), new TextEncoder().encode(BEFORE));
  // The rename into the Lua file's place fails so often, with this error.
  function refused(times: number, error: () => Error): void {
    const { writing } = host;
    host.writing = file => {
      if (file.path === '/ws/lark.text.lua' && times-- > 0) throw error();
      writing(file);
    };
  }

  it('are written beside their place under a name of their own and renamed there, the data file first', async () => {
    await writeTexts(LUA, { data: [] }, { lua: 'code', data: ['data'] });
    assert.deepStrictEqual([host.fileWrites.map(({ uri }) => uri.slice('file:///ws/'.length)), at('/ws/lark.text.lua'), at('/ws/lark.text.p8'), temps()],
      [['lark.text.p8.tmp', 'lark.text.p8', 'lark.text.lua.tmp', 'lark.text.lua'], 'code', 'data', []]);
  });

  // The texts of a data file that differ in one byte.
  const [ONE, TWO, THREE, OTHER] = [1, 2, 3, 4].map(byte => dataCart(blankMemory().fill(byte, 0, 1)));
  const CART = cartText([['__lua__', ['print("hi")']]]);
  const put = (name: string, text: string | undefined) => text === undefined ? disk.delete(`file:///ws/${name}`) : disk.set(`file:///ws/${name}`, new TextEncoder().encode(text));
  const place = ({ lua, data }: FileTexts) => {
    put('lark.text.lua', lua);
    data.forEach((text, k) => put(dataName('lark.text.lua', k + 1), text));
  };
  const there = () => ['lark.text.lua', 'lark.text.p8', 'lark.text2.p8', 'lark.text3.p8'].map(name => at(`/ws/${name}`));

  it('are the data files in the order of their numbers, then the Lua, and then those go that it reads no more, the last first', async () => {
    const changes = async (before: FileTexts, next: FileTexts) => {
      place(before);
      changesSince();
      await writeTexts(LUA, before, next);
      return [changesSince(), there()];
    };
    assert.deepStrictEqual(await changes({ data: [] }, { lua: BEFORE, data: [ONE, TWO, THREE] }),
      [['lark.text.p8', 'lark.text2.p8', 'lark.text3.p8', 'lark.text.lua'], [BEFORE, ONE, TWO, THREE]]);
    assert.deepStrictEqual(await changes({ lua: BEFORE, data: [ONE, TWO, THREE] }, { lua: AFTER, data: [ONE, OTHER, THREE] }), [['lark.text2.p8', 'lark.text.lua'], [AFTER, ONE, OTHER, THREE]]);
    assert.deepStrictEqual(await changes({ lua: BEFORE, data: [ONE, TWO, THREE] }, { lua: AFTER, data: [] }),
      [['lark.text.lua', '-lark.text3.p8', '-lark.text2.p8', '-lark.text.p8'], [AFTER, undefined, undefined, undefined]]);
    // One that was missing comes back, and one that the developer wrote stays.
    assert.deepStrictEqual(await changes({ lua: BEFORE, data: [ONE, undefined, THREE] }, { lua: BEFORE, data: [ONE, TWO] }), [['lark.text2.p8', '-lark.text3.p8'], [BEFORE, ONE, TWO, undefined]]);
    assert.deepStrictEqual(await changes({ lua: BEFORE, data: [ONE, CART] }, { lua: AFTER, data: [OTHER] }), [['lark.text.p8', 'lark.text.lua'], [AFTER, OTHER, CART, undefined]]);
  });

  it('are put back where one of them or the Lua cannot be written, so that the Lua that stays has its data', async () => {
    for (const failing of ['/ws/lark.text3.p8', '/ws/lark.text.lua']) {
      const before: FileTexts = { lua: BEFORE, data: [ONE, TWO] }, { writing } = host;
      place(before);
      host.writing = file => {
        if (file.path === failing) throw new Error('the disk is full');
        writing(file);
      };
      await assert.rejects(writeTexts(LUA, before, { lua: AFTER, data: [OTHER, TWO, THREE] }), /the disk is full/);
      host.writing = writing;
      assert.deepStrictEqual([there(), temps()], [[BEFORE, ONE, TWO, undefined], []], failing);
    }
  });

  it('are read as many as the Lua reads, whichever is missing, and those after them as long as one is there', async () => {
    const text = { ...generatedFor(RECORD, ['"你好"']).text, stream: new Uint8Array(40000) };
    const { code } = beside(text, number => dataName('lark.text.lua', number), false), lua = fileText(recordLine(RECORD), code, '\n');
    const read = async (texts: FileTexts) => {
      disk.clear();
      place(texts);
      return textsAt(LUA);
    };
    for (const texts of [{ lua, data: [ONE, TWO, THREE] }, { lua, data: [undefined, TWO, undefined] }, { lua, data: [ONE, TWO, THREE, OTHER] }, { lua: BEFORE, data: [ONE, TWO] },
      { lua: undefined, data: [ONE] }, { lua: BEFORE, data: [] }]) assert.deepStrictEqual(await read(texts), texts);
    assert.deepStrictEqual([await read({ lua, data: [] }), await read({ lua: BEFORE, data: [undefined, TWO] })],
      [{ lua, data: [undefined, undefined, undefined] }, { lua: BEFORE, data: [] }]);
  });

  it('are renamed into their place again every 10 ms where Windows refuses it, as while PICO-8 reads the file', async () => {
    before();
    for (const error of [() => Object.assign(new Error('EBUSY: resource busy or locked, rename'), { code: 'EBUSY' }),
      () => Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' })]) {
      refused(3, error);
      const writes = writeTexts(LUA, { lua: BEFORE, data: [] }, { lua: AFTER, data: [] });
      await clock.tick(29);
      const waiting = at('/ws/lark.text.lua');
      await clock.tick(1);
      await writes;
      assert.deepStrictEqual([waiting, at('/ws/lark.text.lua'), temps()], [BEFORE, AFTER, []]);
      before();
    }
  });

  it('are left as they were, without a file beside, where the rename is refused for half a second or fails otherwise', async () => {
    before();
    refused(50, () => Object.assign(new Error('EBUSY: resource busy or locked, rename'), { code: 'EBUSY' }));
    const writes = assert.rejects(writeTexts(LUA, { lua: BEFORE, data: [] }, { lua: AFTER, data: [] }), /EBUSY/);
    await clock.tick(490);
    await writes;
    refused(1, () => new Error('the disk is full'));
    await assert.rejects(writeTexts(LUA, { lua: BEFORE, data: [] }, { lua: AFTER, data: [] }), /the disk is full/);
    assert.deepStrictEqual([at('/ws/lark.text.lua'), temps()], [BEFORE, []]);
  });

  it('take away a temporary file of their names that a window left as it ended, and not one that a write may still be making, nor one of another file', async () => {
    const left = (name: string, age: number) => {
      disk.set(`file:///ws/${name}`, new TextEncoder().encode('x=1'));
      host.mtimes.set(`file:///ws/${name}`, Date.now() - age);
    };
    for (const name of ['lark.text.lua.tmp', 'lark.text.p8.tmp', 'lark.text2.p8.tmp', 'other.text.lua.tmp']) left(name, 2 * 60 * 1000);
    await sweep(LUA, 0);
    const none = temps();
    await sweep(LUA, 1);
    const one = temps();
    left('lark.text.lua.tmp', 1000);
    await sweep(LUA, 1);
    assert.deepStrictEqual([none, one, temps()], [['file:///ws/lark.text2.p8.tmp', 'file:///ws/other.text.lua.tmp'], ['file:///ws/other.text.lua.tmp'],
      ['file:///ws/other.text.lua.tmp', 'file:///ws/lark.text.lua.tmp']]);
  });
});
