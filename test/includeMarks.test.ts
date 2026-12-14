// The stub goes first, so that the glue below finds it in place of the vscode module.
import {
  cartDisk, closeDocument, disk, Disposable, editDocument, host, openDocument, readAgain, replaceOnDisk, saveDocument, stubUri, textDocument, writeInPlace,
} from './vscodeStub';
import * as assert from 'assert';
import { CartDocuments } from '../src/view/cartDocuments';
import { CartFiles } from '../src/view/cartFiles';
import { IncludeMarks } from '../src/view/includeMarks';
import { TextRestore } from '../src/view/textRestore';
import { cart, cartHooks, encode, generated, onDisk, pico8Saves, textOn, uriOf, writes } from './cartHarness';
import { asSaved } from './helpers';

const A = stubUri('/ws/a.p8'), FILE = stubUri('/ws/a.text.lua'), NAME = 'a.text.lua', LINE = `#include ${NAME}`;
// How far apart two equal readings of a saved cart are, in milliseconds.
const STILL_MS = 8;
// The game without the line and with it where the first font puts it, after the title, and with more code after.
const TEXT = ['print("你好")', 'print("スコア")'], ASCII = ['print("hi")', '#include lib.lua'];
const game = (code: readonly string[], ...more: string[]) => cart('-- title', ...code, ...more);
const withLine = (code: readonly string[], ...more: string[]) => cart('-- title', LINE, ...code, ...more);

describe('the #include line of the generated file, held against a PICO-8 that had the cart open before (m7 flow Call 9)', () => {
  const { clock, window, close } = cartHooks();
  type Document = ReturnType<typeof textDocument>;

  // Whether the documents were open before the extension host began, where VS Code tells an edit in another order.
  let early = false;
  const edit = (document: Document, text: string) => editDocument(document, text, early);
  // The cart that the tool makes of one, as the Text page does with the first font and with the last: the document edited,
  // saved where it had no unsaved changes, and then told.
  async function changeLine(restore: TextRestore, document: Document, text: string, on: boolean): Promise<void> {
    const saves = !document.isDirty;
    edit(document, text);
    if (saves) await saveDocument(document);
    await restore.included(uriOf(document.uri), NAME, on);
    await clock.tick(1000);
  }

  // A window with the open cart, read.
  async function opened(text: string) {
    onDisk(FILE, generated('你好').lua);
    onDisk(A, text);
    const document = openDocument(A, text), made = window();
    await clock.tick(1000);
    return { ...made, document };
  }
  // The same once the first font is added to the game of this code.
  async function withFont(code: readonly string[]) {
    const made = await opened(game(code));
    await changeLine(made.restore, made.document, withLine(code), true);
    assert.deepStrictEqual([textOn(A), writes(A)], [withLine(code), []]);
    made.told.length = 0;
    return made;
  }
  // PICO-8 saves the cart, and what the services make of it is on the disk.
  async function saves(text: string): Promise<string | undefined> {
    pico8Saves(A, text);
    await clock.tick(1000);
    return textOn(A);
  }

  for (const [kind, code, isEarly] of [
    ['with text', TEXT, false], ['of ASCII alone', ASCII, false], ['with text, whose document was open before the extension host began', TEXT, true],
  ] as const) {
    describe(`in a cart ${kind}`, () => {
      before(() => { early = isEarly; });
      after(() => { early = false; });

      it('puts the line back into an older cart that PICO-8 saves, as soon as the text and in the same write', async () => {
        const { told } = await withFont(code);
        pico8Saves(A, game(code, 'x=1'));
        await clock.tick(STILL_MS);
        assert.deepStrictEqual([writes(A), told], [[withLine(code, 'x=1')], [[A.path, withLine(code, 'x=1')]]]);
        await clock.tick(5000);
        assert.equal(writes(A).length, 1);
      });

      it('does so at every such save, until PICO-8 saves the cart with the line, after which a save without it is the developer\'s', async () => {
        await withFont(code);
        const held = [await saves(game(code, 'x=1')), await saves(game(code, 'x=2')), await saves(game(code, 'x=3'))];
        const loaded = await saves(withLine(code, 'x=4'));
        assert.deepStrictEqual(held, [1, 2, 3].map(x => withLine(code, `x=${x}`)));
        assert.deepStrictEqual([loaded, await saves(game(code, 'x=5'))], [withLine(code, 'x=4'), game(code, 'x=5')]);
      });

      it('takes the line out again that an older cart brings back after the last font was removed, until PICO-8 saves the cart without it', async () => {
        const { restore, document } = await opened(withLine(code));
        await changeLine(restore, document, game(code), false);
        const held = [await saves(withLine(code, 'x=1')), await saves(withLine(code, 'x=2'))];
        const loaded = await saves(game(code, 'x=3'));
        assert.deepStrictEqual(held, [1, 2].map(x => game(code, `x=${x}`)));
        assert.deepStrictEqual([loaded, await saves(withLine(code, 'x=4'))], [game(code, 'x=3'), withLine(code, 'x=4')]);
      });

      it('holds nothing any more once git has put another file there, whatever that holds', async () => {
        for (const text of [game(code, 'old=1'), withLine(code, 'old=1')]) {
          close();
          host.documents = [];
          host.files = [];
          host.cartWrites = [];
          await withFont(code);
          replaceOnDisk(A, text);
          await clock.tick(1000);
          const version = textOn(A);
          assert.deepStrictEqual([version, await saves(game(code, 'x=1'))], [text, game(code, 'x=1')]);
        }
      });

      it('holds nothing any more once the developer has taken the line out in VS Code, saved or not', async () => {
        for (const saved of [true, false]) {
          close();
          host.documents = [];
          const { document } = await withFont(code);
          edit(document, game(code));
          if (saved) await saveDocument(document);
          await clock.tick(1000);
          assert.deepStrictEqual([textOn(A), await saves(game(code, 'x=1')), writes(A).some(text => text.includes(LINE))],
            [saved ? game(code) : withLine(code), game(code, 'x=1'), false], `saved: ${saved}`);
          host.cartWrites.length = 0;
        }
      });

      it('keeps holding it through the saves of VS Code, also where the developer types on while VS Code saves', async () => {
        const { document } = await withFont(code);
        edit(document, withLine(code, 'y=1'));
        await saveDocument(document);
        await clock.tick(1000);
        edit(document, withLine(code, 'y=2'));
        await saveDocument(document, async () => {
          edit(document, withLine(code, 'y=3'));
          await clock.tick(50);
        });
        await clock.tick(1000);
        assert.deepStrictEqual([textOn(A), await saves(game(code, 'x=1'))], [withLine(code, 'y=2'), withLine(code, 'x=1')]);
      });

      it('does nothing in a cart that had unsaved changes when the font was added, until it is saved', async () => {
        const { restore, document } = await opened(game(code));
        edit(document, game(code, 'y=1'));
        await changeLine(restore, document, withLine(code, 'y=1'), true);
        const before = [textOn(A), await saves(game(code, 'x=1'))];
        await saveDocument(document);
        await clock.tick(1000);
        assert.deepStrictEqual(before, [game(code), game(code, 'x=1')]);
        assert.deepStrictEqual([textOn(A), await saves(game(code, 'x=2'))], [withLine(code, 'y=1'), withLine(code, 'x=2')]);
      });

      it('outlives the window, also where PICO-8 saves the cart while VS Code is closed', async () => {
        await withFont(code);
        close();
        disk.set(A.toString(), encode(asSaved(game(code, 'x=1'))));
        window();
        await clock.tick(1000);
        const closed = textOn(A);
        close();
        window();
        await clock.tick(1000);
        assert.deepStrictEqual([closed, await saves(game(code, 'x=2'))], [withLine(code, 'x=1'), withLine(code, 'x=2')]);
      });

      it('holds nothing any more once PICO-8 has saved the cart with the line while VS Code was closed', async () => {
        await withFont(code);
        close();
        disk.set(A.toString(), encode(asSaved(withLine(code, 'x=1'))));
        window();
        await clock.tick(1000);
        assert.deepStrictEqual([textOn(A), await saves(game(code, 'x=2'))], [withLine(code, 'x=1'), game(code, 'x=2')]);
      });

      for (const [when, opens] of [['as the window opened', true], ['after a save that no watch told', false]] as const) {
        it(`holds it where VS Code read the older cart ${when}, whatever is typed into that`, async () => {
          host.watchFails = () => true;
          let { document } = await withFont(code);
          const older = asSaved(game(code, 'x=1'));
          disk.set(A.toString(), encode(older));
          if (opens) {
            close();
            closeDocument(document);
            document = openDocument(A, older);
            window();
          } else {
            readAgain(document);
            await clock.tick(STILL_MS);
          }
          edit(document, asSaved(game(code, 'x=12')));
          await clock.tick(1000);
          const held = textOn(A);
          await saveDocument(document);
          await clock.tick(1000);
          assert.deepStrictEqual([held, textOn(A)], [withLine(code, 'x=1'), withLine(code, 'x=12')]);
        });
      }

      it('holds nothing any more where the developer takes the line out as soon as the window opens', async () => {
        const { document } = await withFont(code);
        close();
        window();
        edit(document, game(code));
        await saveDocument(document);
        await clock.tick(1000);
        assert.deepStrictEqual([textOn(A), await saves(game(code, 'x=1'))], [game(code), game(code, 'x=1')]);
      });

      it('holds it in another window too, which was open when the font was added', async () => {
        const other = window();
        await clock.tick(1000);
        const { restore, cartFiles } = await withFont(code);
        restore.dispose();
        cartFiles.dispose();
        other.told.length = 0;
        // That window writes nothing without the line.
        const held = [await saves(game(code, 'x=1')), await saves(game(code, 'x=2'))];
        assert.deepStrictEqual([held, writes(A)], [[1, 2].map(x => withLine(code, `x=${x}`)), [1, 2].map(x => withLine(code, `x=${x}`))]);
      });

      it('holds it while two windows are open, of which the second sees only that the cart was written', async () => {
        // No watch tells the second window anything, so it sees what the first has made of each save.
        const second = new CartFiles({ ...cartDisk, watch: () => new Disposable(() => undefined) }, undefined, 'win32'), log = { error: assert.fail };
        const restore = new TextRestore(second, { ...cartDisk }, uriOf(stubUri('/storage')), log as never);
        second.start();
        const { document } = await withFont(code), held = [];
        for (const x of [1, 2, 3]) {
          held.push(await saves(game(code, `x=${x}`)));
          readAgain(document);
          edit(document, withLine(code, `x=${x}`, 'y=1'));
          await saveDocument(document);
          await clock.tick(1000);
        }
        assert.deepStrictEqual([...held, textOn(A)], [...[1, 2, 3].map(x => withLine(code, `x=${x}`)), withLine(code, 'x=3', 'y=1')]);
        // Once PICO-8 has the line, neither holds it any more.
        assert.deepStrictEqual([await saves(withLine(code, 'x=4')), await saves(game(code, 'x=5'))], [withLine(code, 'x=4'), game(code, 'x=5')]);
        restore.dispose();
        second.dispose();
      });

      it('gives way to the last change that another window made', async () => {
        await withFont(code);
        // Another window, of whose documents this one hears nothing, removes the last font.
        const other = window();
        await clock.tick(1000);
        writeInPlace(A, game(code));
        await other.restore.included(uriOf(A), NAME, false);
        other.restore.dispose();
        other.cartFiles.dispose();
        await clock.tick(5000);
        assert.deepStrictEqual([textOn(A), await saves(withLine(code, 'x=1')), await saves(game(code, 'x=2')), await saves(withLine(code, 'x=3'))],
          [game(code), game(code, 'x=1'), game(code, 'x=2'), withLine(code, 'x=3')]);
      });
    });
  }

  it('is not ended by a window that sees the cart as VS Code has saved it in another one, but by a save of PICO-8 with the line', async () => {
    const log = { error: assert.fail } as never, [first, second] = [1, 2].map(() => new IncludeMarks(new CartDocuments(), uriOf(stubUri('/storage')), log));
    const held = async (marks: IncludeMarks, digest: string, text: string, byEditor = false) => {
      await marks.knows(uriOf(A), true);
      return marks.held(uriOf(A), text, { id: '1', digest, saved: true, byEditor });
    };
    await first.set(uriOf(A), NAME, true);
    await held(first, 'added', withLine(ASCII), true);
    await held(second, 'added', withLine(ASCII));
    // VS Code saves in the first window what its developer has typed.
    await held(first, 'typed', withLine(ASCII, 'x=1'), true);
    await held(second, 'typed', withLine(ASCII, 'x=1'));
    const older = await Promise.all([first, second].map(marks => held(marks, 'older', game(ASCII))));
    await held(second, 'loaded', withLine(ASCII, 'x=2'));
    const later = await Promise.all([first, second].map(marks => held(marks, 'later', game(ASCII))));
    [first, second].forEach(marks => marks.dispose());
    assert.deepStrictEqual([older, later], [[withLine(ASCII), withLine(ASCII)], [game(ASCII), game(ASCII)]]);
  });

  it('leaves a cart without the line that only another editor can have written, as it holds a character that PICO-8 would have rewritten', async () => {
    await withFont(TEXT);
    writeInPlace(A, game(TEXT, 'x=1'));
    await clock.tick(1000);
    assert.deepStrictEqual([textOn(A), await saves(game(TEXT, 'x=2'))], [game(TEXT, 'x=1'), game(TEXT, 'x=2')]);
  });

  it('puts the line back where the first font puts it, in a cart with CR LF and a BOM and in one whose code starts with others', async () => {
    for (const [before, after] of [
      [`﻿${game(TEXT)}`, `﻿${withLine(TEXT)}`].map(text => text.replace(/\n/g, '\r\n')),
      [cart('#include lib.lua', ...TEXT), cart(LINE, '#include lib.lua', ...TEXT)],
      [cart('--[[ a', 'b ]]', ...TEXT), cart(LINE, '--[[ a', 'b ]]', ...TEXT)],
    ]) {
      close();
      host.documents = [];
      const { restore, document } = await opened(before);
      await changeLine(restore, document, after, true);
      const saved = before.startsWith('﻿') ? `﻿${asSaved(before.slice(1))}` : asSaved(before);
      writeInPlace(A, saved);
      await clock.tick(1000);
      assert.equal(textOn(A), after);
    }
  });

  it('takes out every line that includes the file, however it is written, and no other', async () => {
    const { restore, document } = await opened(cart(LINE, '#include lib.lua'));
    await changeLine(restore, document, cart('#include lib.lua'), false);
    assert.equal(await saves(cart('x=1', LINE, '#include lib.lua', '  #include sub/../a.text.lua', '#include b.text.lua')),
      cart('x=1', '#include lib.lua', '#include b.text.lua'));
  });

  it('leaves a cart that is not exact UTF-8 as it is, and holds the line at the next save', async () => {
    await withFont(TEXT);
    const latin1 = new Uint8Array([...encode(`${asSaved(game(TEXT))}-- caf`), 0xe9, 0x0a]);
    writeInPlace(A, latin1);
    await clock.tick(1000);
    assert.deepStrictEqual(disk.get(A.toString()), latin1);
    assert.equal(await saves(game(TEXT)), withLine(TEXT));
  });

  it('is told without a wait, and forgets a cart whose change it cannot read whole from the storage', async () => {
    const { restore, document } = await opened(game(ASCII));
    edit(document, withLine(ASCII));
    await saveDocument(document);
    // The clock of the test stands still.
    await restore.included(uriOf(A), NAME, true);
    await clock.tick(1000);
    close();
    for (const key of [...disk.keys()]) if (key.startsWith('file:///storage/')) disk.set(key, disk.get(key)!.slice(0, 20));
    closeDocument(document);
    window();
    await clock.tick(1000);
    assert.equal(await saves(game(ASCII, 'x=1')), game(ASCII, 'x=1'));
  });
});
