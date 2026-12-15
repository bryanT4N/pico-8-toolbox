// The stub goes first, so that the glue below finds it in place of the vscode module.
import { disk, host } from './vscodeStub';
import * as assert from 'assert';
import { fileText, recordLine } from '../src/text/generated';
import type { TextRecord } from '../src/text/generated';
import { GeneratedFiles, sweep, writeTexts } from '../src/view/generatedFiles';
import type { KeptFile } from '../src/view/generatedFiles';
import type { CartUse, Code } from '../src/view/textCarts';
import { gameOf, generatedFor, holding, RECORD, textHooks, uriOf, windowOn } from './textHarness';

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
    const work = await files.work(kept, record, used(all), { lua: holding('你好', record) }, false);
    assert.ok(!('missing' in work));
    files.took(kept, work);
  }
  // The sizes are worked out until a file is given or none waits.
  function measured(files: GeneratedFiles): KeptFile | undefined {
    for (let kept = files.unsized(); kept !== undefined; kept = files.unsized()) if (files.measure(kept)) return kept;
    return undefined;
  }

  it('are worked out at once for four carts, and one after the other for more, of which those that a cart has no more are left out', async () => {
    const window = await windowOn(), files = new GeneratedFiles(window.fonts, uriOf('/storage'), { error: () => {} }), kept = files.at('/ws/lark.text.lua');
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
    const window = await windowOn(), files = new GeneratedFiles(window.fonts, uriOf('/storage'), { error: () => {} });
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
    const window = await windowOn(), files = new GeneratedFiles(window.fonts, uriOf('/storage'), { error: () => {} }), kept = files.at('/ws/lark.text.lua');
    const work = await files.work(kept, RECORD, used([codeOf(['"你好"']), codeOf(['"世界"'])]), { lua: holding('你好世界') }, true);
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
    await writeTexts(LUA, {}, { lua: 'code', data: 'data' });
    assert.deepStrictEqual([host.fileWrites.map(({ uri }) => uri.slice('file:///ws/'.length)), at('/ws/lark.text.lua'), at('/ws/lark.text.p8'), temps()],
      [['lark.text.p8.tmp', 'lark.text.p8', 'lark.text.lua.tmp', 'lark.text.lua'], 'code', 'data', []]);
  });

  it('are renamed into their place again every 10 ms where Windows refuses it, as while PICO-8 reads the file', async () => {
    before();
    for (const error of [() => Object.assign(new Error('EBUSY: resource busy or locked, rename'), { code: 'EBUSY' }),
      () => Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' })]) {
      refused(3, error);
      const writes = writeTexts(LUA, { lua: BEFORE }, { lua: AFTER });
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
    const writes = assert.rejects(writeTexts(LUA, { lua: BEFORE }, { lua: AFTER }), /EBUSY/);
    await clock.tick(490);
    await writes;
    refused(1, () => new Error('the disk is full'));
    await assert.rejects(writeTexts(LUA, { lua: BEFORE }, { lua: AFTER }), /the disk is full/);
    assert.deepStrictEqual([at('/ws/lark.text.lua'), temps()], [BEFORE, []]);
  });

  it('take away a temporary file of their names that a window left as it ended, and not one that a write may still be making, nor one of another file', async () => {
    const left = (name: string, age: number) => {
      disk.set(`file:///ws/${name}`, new TextEncoder().encode('x=1'));
      host.mtimes.set(`file:///ws/${name}`, Date.now() - age);
    };
    for (const name of ['lark.text.lua.tmp', 'lark.text.p8.tmp', 'other.text.lua.tmp']) left(name, 2 * 60 * 1000);
    await sweep(LUA);
    const old = temps();
    left('lark.text.lua.tmp', 1000);
    await sweep(LUA);
    assert.deepStrictEqual([old, temps()], [['file:///ws/other.text.lua.tmp'], ['file:///ws/other.text.lua.tmp', 'file:///ws/lark.text.lua.tmp']]);
  });
});
