// The stub goes first, so that the glue below finds it in place of the vscode module.
import { changeOnDisk, closeDocument, disk, host, installLs, memento, openDocument, StubUri, stubUri, textDocument } from './vscodeStub';
import * as assert from 'assert';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type * as vscode from 'vscode';
import { readP8, sectionLines } from '../src/cart/p8';
import { includeLines } from '../src/code/includes';
import { generate } from '../src/text/generate';
import { fileText, recordLine } from '../src/text/generated';
import { CartFiles } from '../src/view/cartFiles';
import { keyOf } from '../src/view/codeReads';
import { TextRestore } from '../src/view/textRestore';
import { recordOf } from '../src/view/textSettings';
import type { TextSetting } from '../src/view/textSettings';
import { asSaved, cartText, fakeClock, fixture, fontOf, lsApi } from './helpers';
import { hostHooks, logged, stringsAnswer, stringsIn, texts } from './hostHarness';

const A = stubUri('/ws/a.p8'), B = stubUri('/ws/b.p8'), STORAGE = stubUri('/storage');
const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const uriOf = (file: StubUri) => file as unknown as vscode.Uri;
// A cart before and after PICO-8 0.2.7 saved it.
const BEFORE = decode(fs.readFileSync(fixture('text/saved-before.p8'))), AFTER = decode(fs.readFileSync(fixture('text/saved-after.p8')));
// A cart of these lines of code.
const cart = (...lines: string[]) => cartText([['__lua__', lines]]);
// The lines of __lua__ of a cart's text, joined by a line feed, as the service remembers them.
function codeOf(text: string): string {
  const read = readP8(text);
  if (read.kind !== 'cart') assert.fail('not a cart');
  return sectionLines(text, read.cart.layout!, 'lua').join('\n');
}
// The file in the storage of the cart's remembered text, and that text, or undefined where there is none.
const storedFile = (file: StubUri) => `file:///storage/text/${createHash('sha1').update(keyOf(file.fsPath)).digest('hex')}.lua`;
const stored = (file: StubUri) => {
  const bytes = disk.get(storedFile(file));
  return bytes === undefined ? undefined : decode(bytes);
};
// The texts written into a file, in order.
const writes = (file: StubUri | string) => host.fileWrites.filter(write => write.uri === file.toString()).map(write => decode(write.bytes));
const log = { error: (...args: unknown[]) => { logged.push(args); }, warn: (...args: unknown[]) => { logged.push(args); } };

describe('the text after a save by PICO-8, written back', () => {
  hostHooks();
  const clock = fakeClock();
  const made: vscode.Disposable[] = [];
  beforeEach(() => clock.install());
  afterEach(() => {
    made.splice(0).forEach(disposable => disposable.dispose());
    clock.uninstall();
  });

  // The service and the CartFiles it listens to, made as the extension makes them and not started.
  function restoring() {
    const cartFiles = new CartFiles();
    const restore = new TextRestore(cartFiles, uriOf(STORAGE), log);
    made.push(restore, cartFiles);
    return { restore, cartFiles };
  }

  // A cart of the workspace folder /ws on the disk.
  function onDisk(file: StubUri, contents: string | Uint8Array): void {
    host.workspaceFolders = ['/ws'];
    host.files.push(file);
    disk.set(file.toString(), typeof contents === 'string' ? encode(contents) : contents);
  }

  const edit = (document: ReturnType<typeof textDocument>, text: string) => {
    document.setText(text);
    host.changed.fire({ document, contentChanges: [] });
  };

  it('remembers the code of a cart found at activation and writes back once the text that PICO-8 saved, whose change on disk writes nothing', async () => {
    onDisk(A, BEFORE);
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    const remembered = stored(A);
    changeOnDisk(A, AFTER);
    await clock.tick(299);
    const waiting = writes(A).length;
    await clock.tick(1);
    await clock.tick(1000);
    assert.deepStrictEqual([remembered, waiting], [codeOf(BEFORE), 0]);
    assert.deepStrictEqual([writes(A), writes(storedFile(A)).length], [[BEFORE], 1]);
    assert.deepStrictEqual(disk.get(A.toString()), new Uint8Array(fs.readFileSync(fixture('text/saved-before.p8'))));
  });

  it('makes the storage folder that does not exist yet, works the carts found at activation one after the other, and nothing waits for them at activation', async () => {
    const carts = [A, B, stubUri('/ws/c.p8')];
    for (const file of carts) onDisk(file, BEFORE);
    let reading = 0, most = 0;
    host.reading = async uri => {
      if (!uri.path.endsWith('.p8')) return;
      most = Math.max(most, ++reading);
      await new Promise(resolve => setImmediate(resolve));
      reading--;
    };
    const { cartFiles } = restoring();
    cartFiles.start();
    const atStart = host.fileReads.length;
    for (let turn = 0; turn < 20 && carts.some(file => stored(file) === undefined); turn++) await clock.tick(0);
    assert.deepStrictEqual([atStart, most, [...host.directories]], [0, 1, ['file:///storage/text']]);
    assert.deepStrictEqual(carts.map(stored), carts.map(() => codeOf(BEFORE)));
  });

  it('remembers nothing for a cart without a character outside PICO-8\'s set, and forgets a cart that no longer has one', async () => {
    onDisk(A, cart('print("♥ hello ⬅️")', asSaved('-- 你好')));
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    const none = [stored(A), host.fileWrites.length];
    changeOnDisk(A, cart('print("你好")'));
    await clock.tick(300);
    const one = stored(A);
    changeOnDisk(A, cart('print("hello")'));
    await clock.tick(300);
    assert.deepStrictEqual([none, one, stored(A), host.fileDeletes, writes(A)], [[undefined, 0], 'print("你好")', undefined, [storedFile(A)], []]);
  });

  describe('forgetting at once a cart without a byte of 0x80 or more', () => {
    // The files of the storage that workspace.fs.readFile read.
    const storageReads = () => host.fileReads.filter(uri => uri.path.startsWith('/storage/')).map(String);

    it('forgets a cart of plain ASCII without a remembered text: nothing remembered or written, the storage not read, no delete, and nothing logged', async () => {
      onDisk(A, cart('print("hello")'));
      const deleting: string[] = [];
      host.deleting = uri => { deleting.push(uri.toString()); };
      const { cartFiles } = restoring();
      cartFiles.start();
      await clock.tick(0);
      assert.deepStrictEqual([stored(A), host.fileWrites, storageReads(), deleting, host.fileDeletes, logged], [undefined, [], [], [], [], []]);
    });

    it('forgets a cart that lost its last character outside PICO-8\'s set, the storage not read', async () => {
      onDisk(A, cart('print("你好")'));
      const { cartFiles } = restoring();
      cartFiles.start();
      await clock.tick(0);
      const remembered = stored(A);
      host.fileReads.splice(0);
      changeOnDisk(A, cart('print("hello")'));
      await clock.tick(300);
      assert.deepStrictEqual([remembered, stored(A), host.fileDeletes, storageReads(), writes(A)], ['print("你好")', undefined, [storedFile(A)], [], []]);
    });

    it('logs nothing where another window deleted the remembered text between the question and the delete, whatever error the delete gives', async () => {
      onDisk(A, cart('print("你好")'));
      const { cartFiles } = restoring();
      cartFiles.start();
      await clock.tick(0);
      const remembered = stored(A), deleting: string[] = [];
      host.deleting = uri => {
        deleting.push(uri.toString());
        disk.delete(uri.toString());
        throw new Error('no such file');
      };
      changeOnDisk(A, cart('print("hello")'));
      await clock.tick(300);
      assert.deepStrictEqual([remembered, deleting, logged, stored(A)], ['print("你好")', [storedFile(A)], [], undefined]);
    });

    it('logs once a failure to forget a cart whose remembered text is still there, in the words of the storage', async () => {
      onDisk(A, cart('print("你好")'));
      const { cartFiles } = restoring();
      cartFiles.start();
      await clock.tick(0);
      host.deleting = () => { throw new Error('storage locked'); };
      changeOnDisk(A, cart('print("hello")'));
      await clock.tick(300);
      const failed = logged.splice(0).map(([message, error]) => [message, String(error)]);
      assert.deepStrictEqual([failed, stored(A)], [[['The text of /ws/a.p8 could not be remembered:', 'Error: storage locked']], 'print("你好")']);
    });

    it('reads in full a cart whose only such bytes are PICO-8\'s own characters, and remembers nothing for it', async () => {
      onDisk(A, cart('print("♥ hello")'));
      const { cartFiles } = restoring();
      cartFiles.start();
      await clock.tick(0);
      assert.deepStrictEqual([stored(A), host.fileWrites, storageReads(), host.fileDeletes], [undefined, [], [storedFile(A)], []]);
    });
  });

  it('reads no .p8 over 1,048,576 bytes', async () => {
    onDisk(A, BEFORE);
    onDisk(B, BEFORE);
    host.sizes.set(A.toString(), 1_048_577);
    host.sizes.set(B.toString(), 1_048_576);
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    changeOnDisk(A, AFTER);
    await clock.tick(300);
    assert.deepStrictEqual([host.fileReads.some(uri => uri.toString() === A.toString()), stored(A), writes(A)], [false, undefined, []]);
    assert.equal(stored(B), codeOf(BEFORE));
  });

  it('leaves a cart that is not UTF-8 or that has no __lua__, and remembers it as before', async () => {
    onDisk(A, BEFORE);
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    // A comment written as Latin-1 by another editor.
    const latin1 = new Uint8Array([...encode(`${AFTER}-- caf`), 0xe9, 0x0a]);
    changeOnDisk(A, latin1);
    await clock.tick(300);
    changeOnDisk(A, 'pico-8 cartridge // http://www.pico-8.com\nversion 43\n__gfx__\n');
    await clock.tick(300);
    const left = [writes(A), stored(A)];
    changeOnDisk(A, AFTER);
    await clock.tick(300);
    assert.deepStrictEqual(left, [[], codeOf(BEFORE)]);
    assert.deepStrictEqual(writes(A), [BEFORE]);
  });

  it('writes back only the lines of __lua__, with every line break and a BOM as they were', async () => {
    const bom = (text: string) => new Uint8Array([0xef, 0xbb, 0xbf, ...encode(text)]);
    const crlf = (text: string) => text.replace(/\n/g, '\r\n');
    onDisk(A, bom(crlf(BEFORE)));
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    changeOnDisk(A, bom(crlf(AFTER)));
    await clock.tick(300);
    assert.deepStrictEqual([stored(A), host.fileWrites.filter(write => write.uri === A.toString()).map(write => write.bytes)], [codeOf(BEFORE), [bom(crlf(BEFORE))]]);
  });

  it('leaves a cart saved by PICO-8 while its document has unsaved changes as PICO-8 wrote it, remembered as before, and writes it back once the document is reverted to the file', async () => {
    onDisk(A, BEFORE);
    const document = openDocument(A, BEFORE);
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    edit(document, `${BEFORE}-- typed in VS Code\n`);
    changeOnDisk(A, AFTER);
    await clock.tick(300);
    // A change of the document that leaves unsaved changes, and one of another cart's document, try nothing again.
    edit(document, `${BEFORE}-- typed in VS Code, more\n`);
    edit(openDocument(B, BEFORE), `${BEFORE}--\n`);
    await clock.tick(300);
    const left = [writes(A), stored(A)];
    // VS Code reverts the document to the file: its text is the file's, and it has no unsaved changes.
    document.setText(AFTER);
    document.isDirty = false;
    host.changed.fire({ document, contentChanges: [] });
    await clock.tick(299);
    const waiting = writes(A).length;
    await clock.tick(1);
    await clock.tick(1000);
    assert.deepStrictEqual([left, waiting], [[[], codeOf(BEFORE)], 0]);
    assert.deepStrictEqual(writes(A), [BEFORE]);
  });

  it('writes back a cart left for unsaved changes once its document closes without being saved', async () => {
    onDisk(A, BEFORE);
    const document = openDocument(A, BEFORE);
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    edit(document, `${BEFORE}-- typed in VS Code\n`);
    changeOnDisk(A, AFTER);
    await clock.tick(300);
    const left = writes(A).length;
    closeDocument(document);
    await clock.tick(299);
    const waiting = writes(A).length;
    await clock.tick(1);
    await clock.tick(1000);
    assert.deepStrictEqual([left, waiting, writes(A)], [0, 0, [BEFORE]]);
  });

  it('asks again after its second read whether a document of the cart has unsaved changes, and writes nothing where it has', async () => {
    onDisk(A, BEFORE);
    const document = openDocument(A, BEFORE);
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    // Typing starts in VS Code while the step reads the file the second time.
    let reads = 0;
    host.reading = uri => {
      if (uri.toString() === A.toString() && ++reads === 2) edit(document, `${BEFORE}-- typing\n`);
    };
    changeOnDisk(A, AFTER);
    await clock.tick(300);
    const typing = writes(A).length;
    document.setText(AFTER);
    document.isDirty = false;
    host.changed.fire({ document, contentChanges: [] });
    await clock.tick(300);
    assert.deepStrictEqual([typing, writes(A)], [0, [BEFORE]]);
  });

  it('reads the cart once more before it writes, writes nothing where it changed meanwhile, and the step of that change writes it', async () => {
    onDisk(A, BEFORE);
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    const again = `${AFTER}?"again"\n`;
    let reads = 0;
    host.reading = uri => {
      if (uri.toString() === A.toString() && ++reads === 2) changeOnDisk(A, again);
    };
    changeOnDisk(A, AFTER);
    await clock.tick(300);
    const meanwhile = writes(A).length;
    await clock.tick(300);
    assert.deepStrictEqual([meanwhile, writes(A)], [0, [`${BEFORE}?"again"\n`]]);
  });

  it('says whether the restoration would leave a code as it is: false for the code PICO-8 saved, true for the code remembered, with a line changed, and where nothing is remembered', async () => {
    onDisk(A, BEFORE);
    const { restore, cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    const changed = codeOf(BEFORE).replace('s="你好，', 's="你们好，');
    assert.deepStrictEqual(await Promise.all([codeOf(AFTER), codeOf(BEFORE), changed].map(code => restore.settled(uriOf(A), code))), [false, true, true]);
    assert.equal(await restore.settled(uriOf(B), codeOf(AFTER)), true);
  });

  it('answers settled after a step that writes the storage, never while it writes', async () => {
    onDisk(A, BEFORE);
    const { restore, cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    const file = storedFile(A);
    let open: () => void = () => undefined, writing = false, readWhileWriting = false;
    const gate = new Promise<void>(resolve => { open = resolve; });
    host.writing = async uri => {
      if (uri.toString() !== file) return;
      writing = true;
      await gate;
      writing = false;
    };
    host.reading = uri => {
      if (uri.toString() === file && writing) readWhileWriting = true;
    };
    const typed = `${BEFORE}print("新")\n`;
    changeOnDisk(A, typed);
    await clock.tick(300);
    const answer = restore.settled(uriOf(A), codeOf(typed));
    await clock.tick(0);
    const stepWrote = writing;
    open();
    assert.deepStrictEqual([await answer, stepWrote, readWhileWriting, stored(A)], [true, true, false, codeOf(typed)]);
  });

  it('does not delete a remembered text that it read without a character outside PICO-8\'s set, as one caught while another window wrote it', async () => {
    onDisk(A, cart('print("♥ hello")'));
    disk.set(storedFile(A), encode(''));
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    assert.deepStrictEqual([host.fileDeletes, stored(A)], [[], '']);
  });

  it('reads and writes back a cart that is a symbolic link to a file', async () => {
    onDisk(A, BEFORE);
    host.links.add(A.toString());
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    changeOnDisk(A, AFTER);
    await clock.tick(300);
    assert.deepStrictEqual([stored(A), writes(A)], [codeOf(BEFORE), [BEFORE]]);
  });

  it('writes back a cart in which PICO-8 brought an arrow and a U+FE0F together, with that line as PICO-8 wrote it and the others restored, and remembers it', async () => {
    // In PICO-8, the heart deleted from between the arrow and its U+FE0F, which written back side by side would read as
    // one byte.
    const arrows = 'print("\u{2b05}\u{2764}\u{fe0f}")', cut = asSaved(arrows).replace(asSaved('\u{2764}'), '');
    onDisk(A, cart(arrows, 'print("你好")'));
    const { restore, cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    changeOnDisk(A, cart(cut, asSaved('print("你好")')));
    await clock.tick(1000);
    const restored = cart(cut, 'print("你好")');
    assert.deepStrictEqual([writes(A), stored(A), await restore.settled(uriOf(A), codeOf(restored))], [[restored], codeOf(restored), true]);
  });

  it('remembers and restores a cart outside the workspace folders while its document is open, in a window without a folder', async () => {
    const D = stubUri('/out/d.p8');
    disk.set(D.toString(), encode(BEFORE));
    const document = openDocument(D, BEFORE);
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    changeOnDisk(D, AFTER);
    await clock.tick(300);
    const whileOpen = writes(D);
    closeDocument(document);
    changeOnDisk(D, AFTER);
    await clock.tick(300);
    assert.deepStrictEqual([whileOpen, writes(D), disk.get(D.toString()) && decode(disk.get(D.toString())!)], [[BEFORE], [BEFORE], AFTER]);
  });

  it('writes back whole, in one write, a cart with a line of 30,000 bytes that PICO-8 saved without a change, and the line but for a character changed in PICO-8', async () => {
    const hanzi = Array.from({ length: 10000 }, (_, k) => String.fromCodePoint(0x4e00 + (k * 7919) % 20000));
    const long = `s="${hanzi.join('')}"`, text = cart('-- 标题', long, 'print("你好")');
    onDisk(A, text);
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    changeOnDisk(A, asSaved(text));
    await clock.tick(1000);
    // The texts are compared as a whole, so that a failure does not print them.
    const whole = [writes(A).length, writes(A)[0] === text, Buffer.from(disk.get(A.toString())!).equals(Buffer.from(encode(text))), stored(A) === codeOf(text)];
    const typed = long.replace(hanzi[5000], 'x'), changed = cart('-- 标题', typed, 'print("你好")');
    changeOnDisk(A, asSaved(changed));
    await clock.tick(1000);
    assert.deepStrictEqual([whole, writes(A).length, writes(A)[1] === changed, stored(A) === codeOf(changed)], [[1, true, true, true], 2, true, true]);
  });

  it('does not turn a text restored by hand back, and brings back a line that PICO-8 rewrote since', async () => {
    // A cart that PICO-8 saved before it was known, and a cart whose second line PICO-8 had rewritten: neither is restored
    // as they are found.
    onDisk(A, cart(asSaved('-- 标题'), asSaved('print("你好")')));
    onDisk(B, cart('-- 标题', asSaved('print("你好")')));
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    const found = [stored(A), stored(B)];
    // A restored by hand and saved, then saved by PICO-8; in B the first line was rewritten by PICO-8 since, and the second
    // restored by hand.
    changeOnDisk(A, cart('-- 标题', 'print("你好")'));
    await clock.tick(300);
    const byHand = writes(A).length;
    changeOnDisk(A, cart(asSaved('-- 标题'), asSaved('print("你好")')));
    changeOnDisk(B, cart(asSaved('-- 标题'), 'print("你好")'));
    await clock.tick(300);
    assert.deepStrictEqual([found, byHand], [[undefined, `-- 标题\n${asSaved('print("你好")')}`], 0]);
    assert.deepStrictEqual([writes(A), writes(B)], [[cart('-- 标题', 'print("你好")')], [cart('-- 标题', 'print("你好")')]]);
  });

  it('keeps the 512 texts changed last at activation and deletes the others', async () => {
    const files = Array.from({ length: 515 }, (_, k) => `file:///storage/text/${k.toString(16).padStart(40, '0')}.lua`);
    files.forEach((file, k) => {
      disk.set(file, encode('print("你")'));
      // Changed in an order other than that of their names.
      host.mtimes.set(file, (k * 7) % 515);
    });
    restoring();
    await clock.tick(0);
    const oldest = files.filter((_, k) => (k * 7) % 515 < 3);
    assert.deepStrictEqual([[...host.directories], [...host.fileDeletes].sort()], [['file:///storage/text'], oldest.sort()]);
  });

  it('logs a failed write, and the next change tries again', async () => {
    onDisk(A, BEFORE);
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    host.writing = uri => {
      if (uri.toString() === A.toString()) throw new Error('disk full');
    };
    changeOnDisk(A, AFTER);
    await clock.tick(300);
    const failed = logged.splice(0).map(([message, error]) => [message, String(error)]);
    host.writing = () => undefined;
    changeOnDisk(A, AFTER);
    await clock.tick(300);
    assert.deepStrictEqual(failed, [['The text of /ws/a.p8 could not be restored after a save by PICO-8:', 'Error: disk full']]);
    assert.deepStrictEqual(writes(A), [BEFORE]);
  });

  it('logs a failure of the storage in its own words', async () => {
    onDisk(A, BEFORE);
    host.writing = uri => {
      if (uri.toString() === storedFile(A)) throw new Error('storage full');
    };
    const { cartFiles } = restoring();
    cartFiles.start();
    await clock.tick(0);
    const failed = logged.splice(0).map(([message, error]) => [message, String(error)]);
    assert.deepStrictEqual(failed, [['The text of /ws/a.p8 could not be remembered:', 'Error: storage full']]);
  });

  describe('with the keeping in step of the generated file', () => {
    const FONT12 = '/fonts/sample-12.bdf', OWN = stubUri('/ws/a.text.lua');
    const SETTING: TextSetting = { fonts: [{ code: 1, file: FONT12 }], default: 1 };
    const MARK = '-- generated by pico-8 toolbox. changes made to this file are lost.';
    const F12 = fontOf('sample-12.bdf');
    // The text of the generated file in step with the cart's text.
    function inStep(text: string): string {
      const literals = stringsIn(A, text).map(({ raw, value }) => ({ raw, value }));
      return fileText(recordLine(recordOf(SETTING, A.fsPath, process.platform)!), generate([{ code: 1, font: F12, only: false }], literals).code, '\n');
    }

    // PICO-8-LS of version 4, which answers for a cart with the strings of the cart and of the files that its #include
    // lines name, each as the disk holds it.
    function answering() {
      const ls = { asked: 0 };
      installLs(lsApi({
        apiVersion: 4,
        cartStrings: async (uri: string) => {
          ls.asked++;
          const file = stubUri(decodeURI(uri.slice('file://'.length)));
          const textOf = (of: StubUri) => decode(disk.get(of.toString()) ?? new Uint8Array());
          const included = includeLines(textOf(file)).map(({ name }) => stubUri(path.posix.join(path.posix.dirname(file.path), name)));
          const files = [file, ...included];
          return stringsAnswer(files, files.flatMap(of => stringsIn(of, textOf(of))));
        },
      }));
      return ls;
    }

    it('restores the cart that PICO-8 saved and leaves its generated file unwritten, also while the file is open in an editor', async () => {
      const text = cart('-- 标题', '#include a.text.lua', 'print("你好，世界")');
      onDisk(A, text);
      disk.set(OWN.toString(), encode(inStep(text)));
      disk.set(`file://${FONT12}`, new Uint8Array(fs.readFileSync(fixture('text/sample-12.bdf'))));
      const ls = answering();
      const cartFiles = new CartFiles();
      const service = texts(memento().state, cartFiles);
      await service.settings.set(uriOf(A), SETTING);
      const restore = new TextRestore(cartFiles, uriOf(STORAGE), log);
      made.push(restore);
      service.settled = restore.settled;
      const generated = openDocument(OWN, `${MARK}\n-- by hand\n`);
      generated.isDirty = true;
      cartFiles.start();
      await clock.tick(0);
      const atStart = ls.asked;
      changeOnDisk(A, asSaved(text));
      await clock.tick(2000);
      // The keeping in step asks nothing for the text that PICO-8 saved, and once for the text restored.
      assert.deepStrictEqual([atStart, ls.asked, writes(A), writes(OWN), decode(disk.get(OWN.toString())!) === inStep(text)], [1, 2, [text], [], true]);
    });

    it('restores whole a cart whose line of dialogue was cut and pasted two lines further down in PICO-8, and leaves its generated file unwritten', async () => {
      const code = codeOf(BEFORE).split('\n'), [said, menu] = ['s=', 'menu='].map(start => code.find(line => line.startsWith(start))!);
      const text = cart('#include a.text.lua', said, 'a=1', 'b=2', menu), moved = cart('#include a.text.lua', 'a=1', 'b=2', said, menu);
      onDisk(A, text);
      disk.set(OWN.toString(), encode(inStep(text)));
      disk.set(`file://${FONT12}`, new Uint8Array(fs.readFileSync(fixture('text/sample-12.bdf'))));
      answering();
      const cartFiles = new CartFiles();
      const service = texts(memento().state, cartFiles);
      await service.settings.set(uriOf(A), SETTING);
      const restore = new TextRestore(cartFiles, uriOf(STORAGE), log);
      made.push(restore);
      service.settled = restore.settled;
      cartFiles.start();
      await clock.tick(0);
      changeOnDisk(A, asSaved(moved));
      await clock.tick(2000);
      assert.deepStrictEqual([writes(A), stored(A) === codeOf(moved), writes(OWN), logged], [[moved], true, [], []]);
    });
  });
});
