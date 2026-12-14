// The stub goes first, so that the glue below finds it in place of the vscode module.
import { changeOnDisk, closeDocument, disk, host, saveDocument, stubUri } from './vscodeStub';
import * as assert from 'assert';
import { asSaved, cartText } from './helpers';
import { encode, holding, logged, lua, opened, textAt, textHooks, type, uriOf, Window, windowOn, writeCart, writes } from './textHarness';

const A = stubUri('/ws/lark.p8'), B = stubUri('/ws/lark-2.p8'), OWN = stubUri('/ws/lark.text.lua');
const LIB = stubUri('/ws/lib.lua'), SHARED = stubUri('/ws/lib.p8'), FAR = stubUri('/shared/far.lua');
const shared = (text: string) => cartText([['__lua__', [`x="${text}"`]]]);

describe('the texts of the carts that the generated files follow', () => {
  const clock = textHooks();

  // A window to which the carts of these files of /ws have been told, once their first step has passed.
  async function started(files: Record<string, string>): Promise<Window> {
    for (const [file, text] of Object.entries(files)) disk.set(`file:///ws/${file}`, encode(text));
    const window = await windowOn();
    window.tell(...Object.keys(files).filter(file => /\.p8$/.test(file)).map(file => stubUri(`/ws/${file}`)));
    await clock.tick(300);
    return window;
  }

  it('are those that are told after a save in VS Code, where the text came out of PICO-8\'s editor and is back on the disk', async () => {
    // What stands in the editor after the paste, and what the restoration makes of it on the disk.
    const texts: [string, string][] = [
      [asSaved(lua('print("你好世界")')), lua('print("你好世界")')], [asSaved(lua('print("你好世界")', 'x=1')), lua('print("你好世界")', 'x=1')],
      [lua('print("你好世界")', 'print("\\^i中")', asSaved('print("世界")')), lua('print("你好世界")', 'print("\\^i中")', 'print("世界")')],
    ];
    for (const [pasted, restored] of texts) {
      const window = await started({ 'lark.p8': lua('print("你好世界")'), 'lark.text.lua': holding('你好世界') }), document = opened(A);
      window.restored.set(A.path, restored);
      type(document, pasted);
      saveDocument(document);
      await clock.tick(5000);
      const own = textAt(OWN);
      // As the restoration gives it, whatever stood there for a moment.
      disk.delete(OWN.toString());
      await window.text.inStep(uriOf(A));
      assert.equal(own, textAt(OWN));
      window.text.dispose();
      host.documents = [];
    }
  });

  it('change for a file that holds more only where a person changes them in VS Code, by typing, an Undo, a close without a save or a save', async () => {
    const code = (text: string, ...more: string[]) => lua('#include lib.lua', `print("${text}")`, ...more);
    const window = await started({ 'lark.p8': code('你好中'), 'lib.lua': 'x="国"\n', 'lark-2.p8': lua('print("世")'), 'lark.text.lua': holding('你') });
    const made = textAt(OWN);
    // PICO-8 saves the cart with less text, and git takes a backup and text of an included file away.
    writeCart(window, A, code('你好'));
    writeCart(window, B, undefined);
    changeOnDisk(LIB, 'x=1\n');
    await clock.tick(2000);
    assert.deepStrictEqual([made, textAt(OWN), writes().length], [holding('你好中国世'), holding('你好中国世'), 1]);
    const document = opened(A), library = opened(LIB);
    // Each change with the characters of the file after it. Another program writes less text beside unsaved changes, too.
    const changes: [string, string, () => void][] = [
      ['code alone', '你好中国世', () => type(document, code('你好', 'y=1'))],
      ['a save by PICO-8 beside it', '你好中国世', () => writeCart(window, A, code('你'))],
      ['a character typed', '你好大', () => type(document, code('你好大', 'y=1'))],
      ['an Undo of it', '你好', () => type(document, code('你好', 'y=1'))],
      ['a close without a save', '你', () => {
        document.isDirty = false;
        closeDocument(document);
      }],
      ['a character in an included file', '你小', () => type(library, 'x="小"\n')],
      ['a save of the cart by PICO-8 beside that', '你小', () => writeCart(window, A, code('小'))],
      ['a save there', '你小', () => saveDocument(library)],
      ['another save by PICO-8', '你小', () => writeCart(window, A, code('你'))],
      ['less text there', '你小', () => type(library, 'x=2\n')],
      ['which is saved too', '你', () => saveDocument(library)],
    ];
    for (const [name, characters, change] of changes) {
      change();
      await clock.tick(1000);
      assert.equal(textAt(OWN), holding(characters), name);
    }
  });

  it('let a character go with the save that takes it out, also where typing goes on at once', async () => {
    await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') });
    const document = opened(A);
    type(document, lua('print("你")'));
    await clock.tick(300);
    const unsaved = textAt(OWN);
    saveDocument(document);
    type(document, lua('print("你")', 'x=1'));
    await clock.tick(1000);
    assert.deepStrictEqual([unsaved, textAt(OWN)], [holding('你好'), holding('你')]);
  });

  it('keep what an included file held while another program holds it, which the log says once, and take it up within a second after', async () => {
    disk.set(FAR.toString(), encode('z="国"\n'));
    const code = (text: string) => lua('#include lib.lua', '#include lib.p8', '#include ../shared/far.lua', `print("${text}")`);
    const window = await started({ 'lark.p8': code('你好'), 'lib.lua': 'x="世"\n', 'lib.p8': shared('中'), 'lark.text.lua': holding('你好世中国') });
    const held = [LIB, SHARED, FAR].map(({ path }) => path), document = opened(A), texts: (string | undefined)[] = [];
    host.reading = file => { if (held.includes(file.path)) throw new Error('in use'); };
    const after = async (ms: number) => {
      await clock.tick(ms);
      texts.push(textAt(OWN));
    };
    type(document, code('你好界'));
    await after(300);
    saveDocument(document);
    await after(5000);
    await window.text.inStep(uriOf(A));
    await after(5000);
    const lines = logged.splice(0).map(line => line.replace(/\\/g, '/')).sort(), files = [...held].sort();
    assert.ok(lines.length === 3 && files.every((file, k) => lines[k].startsWith(`${file} could not be read`) && lines[k].includes('in use')), lines.join('\n'));
    // What the other program has written there meanwhile.
    disk.set(FAR.toString(), encode('z="大国"\n'));
    host.reading = () => undefined;
    await after(1000);
    assert.deepStrictEqual(texts, [...Array.from({ length: 3 }, () => holding('你好界世中国')), holding('你好界世中国大')]);
  });

  it('come without the text of an included file that is gone or that is a folder, of which the log says nothing', async () => {
    disk.set('file:///ws/lib/tiles.lua', encode('x=1\n'));
    const window = await started({ 'lark.p8': lua('#include lib', '#include gone.lua', 'print("你好")'), 'lark.text.lua': holding('你') });
    await window.text.inStep(uriOf(A));
    assert.equal(textAt(OWN), holding('你好'));
  });

  it('are asked for only where a cart includes another that was not told since, and once for all that include it', async () => {
    const names = Array.from({ length: 20 }, (_, k) => `lark-${k}.p8`), asked: string[] = [];
    host.reading = file => { if (file.path.endsWith('.p8')) asked.push(file.path); };
    const window = await started({
      ...Object.fromEntries(names.map((name, k) => [name, lua('#include lib.p8', `x=${k}`)])), 'lib.p8': shared('你好'), 'lark.text.lua': holding('你好'),
    });
    const first = asked.splice(0);
    writeCart(window, SHARED, shared('你好世'));
    await clock.tick(1000);
    assert.deepStrictEqual([first, asked, textAt(OWN)], [[SHARED.path], [], holding('你好世')]);
  });
});
