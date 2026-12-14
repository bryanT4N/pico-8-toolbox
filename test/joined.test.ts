// Stories of the services of the text joined as the extension joins them: the carts at hand, their restoration after a save
// by PICO-8, the fonts kept and the generated files.
// The stub goes first, so that the glue below finds it in place of the vscode module.
import {
  cartDisk, closeDocument, disk, editDocument, host, openDocument, readAgain, replaceOnDisk, saveDocument, StubUri, stubUri, writeInPlace,
} from './vscodeStub';
import * as assert from 'assert';
import type * as vscode from 'vscode';
import { textServices } from '../src/extension';
import type { FoundFont } from '../src/view/fontStore';
import { asSaved, cartText } from './helpers';
import { changesSince, encode, holding, logged, lua, textAt, textHooks, uriOf } from './textHarness';

const A = stubUri('/ws/lark.p8'), B = stubUri('/ws/lark2.p8'), OWN = stubUri('/ws/lark.text.lua'), FONT = '/fonts/sample-12.bdf';
const bare = (...lines: string[]) => cartText([['__lua__', ['-- lark', ...lines]]]);
const TEXT = 'print("你好")';
const log = { error: (...args: unknown[]) => { logged.push(args.map(String).join(' ')); }, warn: (...args: unknown[]) => { logged.push(args.map(String).join(' ')); } };

describe('the restoration and the follow together', () => {
  const clock = textHooks(), made: { dispose(): void }[] = [];
  afterEach(() => made.splice(0).forEach(one => one.dispose()));
  // The services of a window as activation makes them, and the carts that its restoration tells, in order.
  function services(pico8Folder?: () => Promise<string>) {
    const { cartFiles, restore, fonts, text: files } = textServices(cartDisk, uriOf('/storage'), log, pico8Folder, 'win32'), told: string[] = [];
    restore.onDidRead(({ cart }) => told.push(cart.path));
    made.push(files, restore, fonts, cartFiles);
    return { files, fonts, told };
  }
  // A window with lark.p8 of the text open in it.
  async function start(text: string, pico8Folder?: () => Promise<string>) {
    disk.set(A.toString(), encode(text));
    host.files.push(A);
    const document = openDocument(A, text), { files, fonts, told } = services(pico8Folder);
    const font = await fonts.add(uriOf(FONT)) as FoundFont;
    await clock.tick(1000);
    const asVscode = document as unknown as vscode.TextDocument;
    return { document, files, told, add: () => files.add(asVscode, uriOf(FONT), font), remove: () => files.change(asVscode, () => undefined) };
  }
  // PICO-8 saves, and VS Code reads the document again where that has no unsaved changes.
  async function saves(file: typeof A, text: string, document?: Parameters<typeof readAgain>[0]) {
    writeInPlace(file, asSaved(text));
    await clock.tick(75);
    const shown = textAt(file);
    if (document !== undefined && !document.isDirty) readAgain(document);
    await clock.tick(1000);
    return shown;
  }

  it('first font, a stale save, typing on, a save with the line, a cart under another name, the last font', async () => {
    const { document, add, remove, told } = await start(bare(TEXT));
    await add();
    await clock.tick(1000);
    assert.deepStrictEqual([textAt(A), textAt(OWN), document.isDirty], [lua(TEXT), holding('你好'), false]);
    told.length = 0;
    assert.equal(await saves(A, bare(TEXT, 'x=1'), document), lua(TEXT, 'x=1'), 'the stale save, as VS Code reads it');
    assert.deepStrictEqual([textAt(A), textAt(OWN), document.getText(), told], [lua(TEXT, 'x=1'), holding('你好'), lua(TEXT, 'x=1'), [A.path]]);
    editDocument(document, lua(TEXT, 'x=1', 'print("世界")'));
    await clock.tick(300);
    assert.equal(textAt(OWN), holding('你好世界'), 'typed and not saved');
    await saveDocument(document);
    await clock.tick(1000);
    changesSince();
    assert.equal(await saves(A, lua(TEXT, 'x=2', 'print("世界")'), document), lua(TEXT, 'x=2', 'print("世界")'));
    told.length = 0;
    await saves(B, lua('print("世")', TEXT));
    // Under another name: told at once and left as PICO-8 wrote it, as no document holds it (m7 flow Ruling 54).
    assert.deepStrictEqual([textAt(B), told], [asSaved(lua('print("世")', TEXT)), [B.path]], 'under another name');
    assert.deepStrictEqual([textAt(OWN), changesSince()], [holding('你好世界'), []], 'the file is not touched');
    await remove();
    await clock.tick(1000);
    const off = textAt(A);
    assert.equal(off, bare(TEXT, 'x=2', 'print("世界")'));
    assert.equal(await saves(A, lua(TEXT, 'x=3', 'print("世界")'), document), bare(TEXT, 'x=3', 'print("世界")'), 'the last font, a stale save');
  });

  it('a cart that PICO-8 saves under another name into its own folder: told, its generated file made beside it, the cart written once opened', async () => {
    const { add } = await start(bare(TEXT), async () => '/pico-8/carts');
    await add();
    await clock.tick(1000);
    const copy = stubUri('/pico-8/carts/lark2.p8'), beside = stubUri('/pico-8/carts/lark.text.lua');
    await saves(copy, lua(TEXT, 'x=1'));
    const left = [textAt(copy), textAt(beside)];
    openDocument(copy, asSaved(lua(TEXT, 'x=1')));
    await clock.tick(1000);
    assert.deepStrictEqual([left, textAt(copy)], [[asSaved(lua(TEXT, 'x=1')), holding('你好')], lua(TEXT, 'x=1')]);
  });

  it('first font in a cart that PICO-8 had saved before', async () => {
    const { add, document } = await start(bare(asSaved(TEXT), asSaved('print("是")')));
    await add();
    await clock.tick(75);
    readAgain(document);
    await clock.tick(1000);
    assert.deepStrictEqual([textAt(A), textAt(OWN)], [lua(TEXT, 'print("是")'), holding('你好是')]);
  });

  it('git puts a colleague\'s version in the place of the closed cart, as PICO-8 rewrote it: the file holds its text, the cart stays as git put it', async () => {
    const { document, add, told } = await start(bare(TEXT));
    await add();
    await clock.tick(1000);
    closeDocument(document);
    told.length = 0;
    const pulled = asSaved(lua(TEXT, 'print("世界")'));
    replaceOnDisk(A, pulled);
    await clock.tick(2000);
    assert.deepStrictEqual([textAt(A), textAt(OWN), told], [pulled, holding('你好世界'), [A.path]]);
    openDocument(A, pulled);
    await clock.tick(75);
    assert.equal(textAt(A), lua(TEXT, 'print("世界")'));
  });

  // Where PICO-8 had rewritten the cart before its first font, its text comes back as the line is saved, which changes the
  // document, so that the first font can no longer be taken back by Undo; Remove Font takes it back (m7 flow Ruling 43).
  it('keeps the Undo of a first font in a cart as it was written, and not where the text that PICO-8 had rewritten comes back with the line', async () => {
    const holds: boolean[][] = [];
    for (const text of [bare(TEXT), bare(asSaved(TEXT))]) {
      const { add, document, files } = await start(text);
      const change = await add() as never;
      const before = files.holds(change);
      await clock.tick(75);
      if (textAt(A) !== document.getText()) readAgain(document);
      await clock.tick(1000);
      holds.push([before, files.holds(change)]);
      made.splice(0).forEach(one => one.dispose());
      host.documents = [];
      host.files = [];
      for (const key of [...disk.keys()]) if (!key.includes('/fonts/')) disk.delete(key);
    }
    assert.deepStrictEqual(holds, [[true, true], [true, false]]);
  });

  it('the first font where the document has unsaved changes, and PICO-8 saves before they are saved', async () => {
    const { add, document } = await start(bare(TEXT));
    editDocument(document, bare(TEXT, 'print("世")'));
    await add();
    assert.equal(document.isDirty, true);
    await saves(A, bare(TEXT, 'x=1'), document);
    assert.equal(textAt(A), bare(TEXT, 'x=1'));
    await saveDocument(document);
    await clock.tick(1000);
    assert.deepStrictEqual([textAt(A), textAt(OWN)], [lua(TEXT, 'print("世")'), holding('你好世')]);
    assert.equal(await saves(A, bare(TEXT, 'x=2'), document), lua(TEXT, 'x=2'));
    // What PICO-8 has taken out stays in the file until a change in VS Code (m7 flow Ruling 42).
    assert.equal(textAt(OWN), holding('你好世'));
  });

  // Run waits for the follow of its cart without a time limit (m7 flow Call 11).
  it('brings a cart without text in step for a run at once, while the other carts of a large workspace are still being read', async () => {
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    const others = Array.from({ length: 300 }, (_, k) => stubUri(`/ws/old-${k}.p8`)), plain = stubUri('/ws/plain.p8');
    for (const cart of others) disk.set(cart.toString(), encode(lua(TEXT)));
    disk.set(plain.toString(), encode(bare('x=1')));
    host.files.push(...others, plain);
    // Another program holds the other carts, as an antivirus or a sync of the folder can.
    host.cartReading = (uri: StubUri) => (uri.path.startsWith('/ws/old-') ? held : undefined);
    const { files, told } = services();
    let isInStep = false;
    void files.inStep(uriOf(plain), true).then(() => { isInStep = true; });
    // It has come while the other carts are held; they are let go after, so that the story ends either way.
    try {
      await clock.tick(50);
      assert.deepStrictEqual([isInStep, others.filter(cart => !told.includes(cart.path)).length], [true, 300]);
    } finally {
      release();
      await clock.tick(2000);
    }
  });
});
