// The stub goes first, so that the glue below finds it in place of the vscode module.
import { stubUri } from './vscodeStub';
import * as assert from 'assert';
import type { TextRecord } from '../src/text/generated';
import { GeneratedFiles } from '../src/view/generatedFiles';
import type { KeptFile } from '../src/view/generatedFiles';
import type { CartUse, Code } from '../src/view/textCarts';
import { gameOf, holding, RECORD, textHooks, uriOf, windowOn } from './textHarness';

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
