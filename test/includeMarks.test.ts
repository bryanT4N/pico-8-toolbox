// The stub goes first, so that the glue below finds it in place of the vscode module.
import {
  cartDisk, closeDocument, disk, Disposable, editDocument, host, openDocument, otherWindow, readAgain, replaceOnDisk, saveDocument, stubUri, textDocument,
  writeInPlace,
} from './vscodeStub';
import * as assert from 'assert';
import { CartDocuments } from '../src/view/cartDocuments';
import { CartFiles, keyOf } from '../src/view/cartFiles';
import { IncludeMarks } from '../src/view/includeMarks';
import { TextRestore } from '../src/view/textRestore';
import { cart, cartHooks, encode, generated, onDisk, pico8Saves, textOn, uriOf, writes } from './cartHarness';
import { asSaved } from './helpers';

const A = stubUri('/ws/a.p8'), FILE = stubUri('/ws/a.text.lua'), NAME = 'a.text.lua', LINE = `#include ${NAME}`;
// The strings of the cart's code as it stood when the tool renamed its line.
const STRINGS = ['"你好"'];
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
  // The cart that the tool makes of one, as the Text page does with the first font and with the last: the document edited, the
  // change told, and then the document saved where it had no unsaved changes. within: the window in which that is done.
  async function changeLine(restore: TextRestore, document: Document, text: string, on: boolean, within = <T>(use: () => T): T => use()): Promise<void> {
    const saves = !document.isDirty;
    within(() => edit(document, text));
    await restore.included(uriOf(document.uri), NAME, on);
    if (saves) await within(() => saveDocument(document));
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

      // m7 review F2: a change of the fonts of a copy gives it its own file, whose name the tool writes on the line.
      it('names the file again that the tool renamed the line to, in an older cart that PICO-8 saves, until PICO-8 saves the cart so', async () => {
        const OTHER = 'b.text.lua', renamed = (...more: string[]) => cart('-- title', `#include ${OTHER}`, ...code, ...more);
        onDisk(stubUri(`/ws/${OTHER}`), generated('你好').lua);
        const { restore, document } = await opened(withLine(code)), told: string[] = [];
        restore.onDidChangeRenamed(file => told.push(file));
        edit(document, renamed());
        await restore.included(uriOf(A), OTHER, true, NAME, STRINGS);
        await saveDocument(document);
        await clock.tick(1000);
        const held = [await saves(withLine(code, 'x=1')), await saves(withLine(code, 'x=2'))];
        // Until then PICO-8 runs its older cart with the file of the name before, which keeps the characters of the strings of the
        // cart as it was then (Rulings 12 and 14).
        const from = restore.renamedFrom(uriOf(A)), loaded = await saves(renamed('x=3')), file = keyOf(uriOf(FILE).fsPath);
        assert.deepStrictEqual(held, [1, 2].map(x => renamed(`x=${x}`)));
        assert.deepStrictEqual([loaded, await saves(withLine(code, 'x=4'))], [renamed('x=3'), withLine(code, 'x=4')]);
        assert.deepStrictEqual([from, restore.renamedFrom(uriOf(A)), told], [{ file, strings: STRINGS }, undefined, [file, file]]);
      });

      it('takes the line of the name before a rename out of an older cart that PICO-8 saves, where the tool took out the renamed line, and renames it with the Undo', async () => {
        const OTHER = 'b.text.lua', renamed = (...more: string[]) => cart('-- title', `#include ${OTHER}`, ...code, ...more);
        onDisk(stubUri(`/ws/${OTHER}`), generated('你好').lua);
        const { restore, document } = await opened(withLine(code));
        // The tool changes the line in the document, tells it and saves the document.
        const changes = async (text: string, on: boolean, was?: string) => {
          edit(document, text);
          await restore.included(uriOf(A), OTHER, on, was, was === undefined ? undefined : STRINGS);
          await saveDocument(document);
          await clock.tick(1000);
        };
        await changes(renamed(), true, NAME);
        // The last font of the copy goes, while PICO-8 still has the cart with the line of the name before the rename.
        await changes(game(code), false);
        const removed = [await saves(withLine(code, 'x=1')), restore.renamedFrom(uriOf(A))];
        // The Undo of that puts the renamed line back, which takes the place of that line in PICO-8's older cart again.
        await changes(renamed('x=1'), true);
        const undone = [await saves(withLine(code, 'x=2')), restore.renamedFrom(uriOf(A))];
        assert.deepStrictEqual([removed, undone], [[game(code, 'x=1'), undefined], [renamed('x=2'), { file: keyOf(uriOf(FILE).fsPath), strings: STRINGS }]]);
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

      // Sonnet's assessment, R3 (m7 flow Task 10): after a restart, the mark holds the cart as the window before left it, so that
      // the developer's next save in VS Code finds a digest that is not that of the file it writes.
      it('keeps holding it through a save in VS Code after the window restarts, as the window opens or later', async () => {
        for (const [on, atOnce] of [[true, true], [true, false], [false, true], [false, false]] as const) {
          close();
          disk.clear();
          host.documents = [];
          host.cartWrites = [];
          const [held, older] = on ? [withLine, game] : [game, withLine];
          const { restore, document } = on ? await withFont(code) : await opened(withLine(code));
          if (!on) await changeLine(restore, document, game(code), false);
          close();
          window();
          if (!atOnce) await clock.tick(1000);
          edit(document, held(code, 'y=1'));
          await saveDocument(document);
          await clock.tick(1000);
          assert.deepStrictEqual([textOn(A), await saves(older(code, 'x=1'))], [held(code, 'y=1'), held(code, 'x=1')], `on: ${on}, as it opens: ${atOnce}`);
        }
      });

      it('holds it in another window too, which was open when the font was added', async () => {
        const other = otherWindow()(() => window());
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
        const restore = otherWindow()(() => {
          const made = new TextRestore(second, { ...cartDisk }, uriOf(stubUri('/storage')), log as never);
          second.start();
          return made;
        });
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

      describe('and in two windows, each with a document of its own for the cart', () => {
        // The cart in both, and what is done in the second.
        async function twoWindows(text: string) {
          const first = await opened(text), inSecond = otherWindow();
          const document = inSecond(() => openDocument(A, text)), { restore } = inSecond(() => window());
          await clock.tick(1000);
          // VS Code reads each document again after a save in the other window.
          const readThere = () => inSecond(() => readAgain(document)), readHere = () => readAgain(first.document);
          return { first, second: { document, restore }, inSecond, readThere, readHere };
        }

        it('puts back no line that a person takes out in the second, after the first font came in the first', async () => {
          const { first, second, inSecond, readThere, readHere } = await twoWindows(game(code));
          await changeLine(first.restore, first.document, withLine(code), true);
          readThere();
          await clock.tick(1000);
          inSecond(() => edit(second.document, game(code)));
          await inSecond(() => saveDocument(second.document));
          await clock.tick(1000);
          readHere();
          await clock.tick(1000);
          assert.deepStrictEqual([textOn(A), writes(A), await saves(game(code, 'x=1'))], [game(code), [], game(code, 'x=1')]);
        });

        for (const [on, what] of [
          [false, 'removes the last font in the second after the first was added'], [true, 'adds the first font in the second after the last was removed'],
        ] as const) {
          it(`holds the last change, where the tool ${what} in the first`, async () => {
            const [before, after] = on ? [withLine, game] : [game, withLine];
            const { first, second, inSecond, readThere, readHere } = await twoWindows(before(code));
            await changeLine(first.restore, first.document, after(code), !on);
            readThere();
            await clock.tick(1000);
            await changeLine(second.restore, second.document, before(code), on, inSecond);
            readHere();
            await clock.tick(1000);
            const changed = [textOn(A), writes(A).length];
            // PICO-8 has the cart of the first change still, and then that of the second.
            const held = [await saves(after(code, 'x=1')), await saves(after(code, 'x=2')), await saves(before(code, 'x=3')), await saves(after(code, 'x=4'))];
            assert.deepStrictEqual([changed, held], [[before(code), 0], [before(code, 'x=1'), before(code, 'x=2'), before(code, 'x=3'), after(code, 'x=4')]]);
          });
        }
      });
    });
  }

  // The live story windows-line-file (m7 flow Task 10, round 3). The code is ASCII alone, so that the save of VS Code in the
  // second window has the bytes that a save by PICO-8 of its older cart would have: only the storage tells the two apart. Here
  // the second window's storage takes its time to forget the mark, and the first looks at the cart meanwhile.
  it('puts back no line that a person takes out of a cart of ASCII alone in a second window and saves at once, however quickly the first looks', async () => {
    const first = await opened(game(ASCII)), inSecond = otherWindow();
    const document = inSecond(() => openDocument(A, game(ASCII)));
    inSecond(() => window());
    await clock.tick(1000);
    await changeLine(first.restore, first.document, withLine(ASCII), true);
    inSecond(() => readAgain(document));
    await clock.tick(1000);
    let forget!: () => void;
    const forgotten = new Promise<void>(resolve => { forget = resolve; });
    host.deleting = async uri => { if (uri.path.startsWith('/storage/includes/')) await forgotten; };
    inSecond(() => edit(document, game(ASCII)));
    const saving = inSecond(() => saveDocument(document));
    await clock.tick(1000);
    forget();
    await saving;
    await clock.tick(1000);
    readAgain(first.document);
    await clock.tick(1000);
    assert.deepStrictEqual([textOn(A), writes(A), await saves(game(ASCII, 'x=1'))], [game(ASCII), [], game(ASCII, 'x=1')]);
  });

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

  it('holds it through a comment that stands around the line while one is typed above it, and puts no second one beside it', async () => {
    const below = ['print("你好")', '--[[ notes', ']]'], { document } = await withFont(below);
    const typed = ['--[', '--[[', '--[[ a', '--[[ a ]', '--[[ a ]]'].map(line => cart(line, '-- title', LINE, ...below));
    const held: (string | undefined)[] = [];
    for (const text of typed) {
      edit(document, text);
      await saveDocument(document);
      await clock.tick(1000);
      held.push(textOn(A));
    }
    assert.deepStrictEqual([held, writes(A), await saves(game(below, 'x=1'))], [typed, [], withLine(below, 'x=1')]);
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
    // The clock of the test stands still.
    await restore.included(uriOf(A), NAME, true);
    await saveDocument(document);
    await clock.tick(1000);
    close();
    for (const key of [...disk.keys()]) if (key.startsWith('file:///storage/')) disk.set(key, disk.get(key)!.slice(0, 20));
    closeDocument(document);
    window();
    await clock.tick(1000);
    assert.equal(await saves(game(ASCII, 'x=1')), game(ASCII, 'x=1'));
  });
});
