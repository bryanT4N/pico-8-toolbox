// The stub goes first, so that the glue below finds it in place of the vscode module.
import {
  changeOnDisk, changeWorkspaceFolders, closeDocument, disk, editDocument, host, openDocument, otherWindow, readAgain, REPORT_MS, replaceOnDisk, saveDocument,
  stubUri, TabInputTextDiff, tell, textDocument, writeInPlace,
} from './vscodeStub';
import * as assert from 'assert';
import * as fs from 'fs';
import type * as vscode from 'vscode';
import { compareKept, followKeptDiff, KEPT_SCHEME, KeptDocuments, restoreKept, tellCut, timeOf } from '../src/commands/keptCommands';
import { isSaved, restoreTokens, stateOf } from '../src/text/byBytes';
import { bytesOf, textOf } from '../src/text/p8scii';
import { CartCodes } from '../src/view/cartCodes';
import { cart, cartHooks, codeOf, decode, encode, generated, onDisk, pico8Saves, textOn, uriOf, writes } from './cartHarness';
import { asSaved, cartText, fixture, randomOf, span } from './helpers';

const A = stubUri('/ws/a.p8'), B = stubUri('/ws/b.p8'), FILE = stubUri('/ws/a.text.lua');
// A cart before and after PICO-8 0.2.7 saved it.
const BEFORE = decode(fs.readFileSync(fixture('text/saved-before.p8'))), AFTER = decode(fs.readFileSync(fixture('text/saved-after.p8')));
// A string of PICO-8's own kana, as a developer writes it: フつき has the bytes of 章, which it becomes where it is judged by
// its bytes while 章 is known. And one that keeps a code from being read as one without kana.
const KANA = 'print("ライフつき")', SCORE = 'print("スコア")';
// How long a cart that VS Code reports waits, how far apart two equal readings are, and how long a text that looks cut short
// is given, in milliseconds.
const WAIT_MS = 300, STILL_MS = 8, CUT_MS = 100;

describe('the text after a save by PICO-8, written back', () => {
  const { clock, logged, window, close } = cartHooks();
  // A window whose carts have all been found and read.
  async function opened(...args: Parameters<typeof window>) {
    const made = window(...args);
    await clock.tick(1000);
    return made;
  }
  const byPath = (told: readonly [string, string | undefined][]) => [...told].sort(([a], [b]) => a.localeCompare(b));
  // Nothing is remembered any more.
  const forget = () => { for (const key of [...disk.keys()]) if (key.startsWith('file:///storage/')) disk.delete(key); };

  describe('at once, for an open cart', () => {
    // An open cart that the service has read, and the window.
    async function open(text: string) {
      onDisk(A, text);
      const document = openDocument(A, text), made = await opened();
      host.cartReads.length = made.told.length = 0;
      return { ...made, document };
    }

    it('after two equal readings 8 ms apart, before VS Code looks at the file, whose report of the change does nothing more, as the write itself', async () => {
      const { told } = await open(BEFORE);
      writeInPlace(A, AFTER);
      await clock.tick(STILL_MS - 1);
      const waiting = [host.cartReads.length, writes(A).length];
      await clock.tick(1);
      const answered = [writes(A).slice(), textOn(A)];
      await clock.tick(REPORT_MS - STILL_MS);
      const reported = textOn(A);
      await clock.tick(5000);
      assert.deepStrictEqual([waiting, answered, reported], [[1, 0], [[BEFORE], BEFORE], BEFORE]);
      assert.deepStrictEqual([writes(A).length, host.fileWrites.filter(write => write.uri === A.toString()), told], [1, [], []]);
    });

    it('once a file that still grows stands still, and writes nothing before', async () => {
      await open(BEFORE);
      // What lies on the disk at each reading: the file emptied, two parts of it, and the whole twice.
      const parts = ['', AFTER.slice(0, 200), AFTER.slice(0, 300), AFTER, AFTER];
      host.cartReading = file => {
        const part = file.path === A.path ? parts.shift() : undefined;
        if (part !== undefined) disk.set(A.toString(), encode(part));
      };
      tell(A);
      await clock.tick(4 * STILL_MS - 1);
      const growing = [parts.length, writes(A).length];
      await clock.tick(1);
      assert.deepStrictEqual([growing, writes(A), textOn(A)], [[1, 0], [BEFORE], BEFORE]);
    });

    it('100 ms later where the text does not end in a line break, if it is there as a whole then', async () => {
      await open(BEFORE);
      disk.set(A.toString(), encode(AFTER.slice(0, -20)));
      tell(A);
      await clock.tick(STILL_MS + CUT_MS - 1);
      const waiting = writes(A).length;
      disk.set(A.toString(), encode(AFTER));
      await clock.tick(1 + STILL_MS);
      assert.deepStrictEqual([waiting, writes(A)], [0, [BEFORE]]);
    });

    it('100 ms later, as it is, where the text has no last line break at all', async () => {
      await open(BEFORE);
      writeInPlace(A, AFTER.slice(0, -1));
      await clock.tick(STILL_MS + CUT_MS - 1);
      const waiting = writes(A).length;
      await clock.tick(1);
      assert.deepStrictEqual([waiting, writes(A)], [0, [BEFORE.slice(0, -1)]]);
    });

    it('100 ms later where a section is missing that the cart had, and no more once the cart has been read without it', async () => {
      const sections: [string, string[]][] = [['__lua__', ['print("你好")']], ['__gfx__', ['0'.repeat(128)]], ['__sfx__', ['0'.repeat(168)]]];
      const whole = cartText(sections), less = cartText(sections.slice(0, 2));
      await open(whole);
      // What PICO-8 has written so far ends where the section before ends.
      disk.set(A.toString(), encode(asSaved(less)));
      tell(A);
      await clock.tick(STILL_MS + CUT_MS - 1);
      const part = writes(A).length;
      disk.set(A.toString(), encode(asSaved(whole)));
      await clock.tick(1 + STILL_MS);
      const then = writes(A).slice();
      await clock.tick(1000);
      // The cart has lost the section.
      pico8Saves(A, less);
      await clock.tick(STILL_MS + CUT_MS - 1);
      const lost = writes(A).length;
      await clock.tick(1);
      const without = writes(A).length;
      await clock.tick(1000);
      pico8Saves(A, less);
      await clock.tick(STILL_MS);
      assert.deepStrictEqual([part, then, lost, without, writes(A)], [0, [whole], 1, 2, [whole, less, less]]);
    });

    // PICO-8 leaves out a section that holds only what a blank cart holds, and the next save is compared with what PICO-8 wrote
    // (m7 flow Ruling 68): the live story rich.
    it('at the first save too, where PICO-8 leaves out the sections of the opened cart that hold only what a blank cart holds', async () => {
      const blank: [string, string[]][] = [
        ['__gfx__', ['0'.repeat(128)]], ['__gff__', ['0'.repeat(256)]], ['__map__', ['0'.repeat(256)]], ['__sfx__', [`00010000${'0'.repeat(160)}`]], ['__music__', ['00 41424344']],
      ];
      const saved = cartText([['__lua__', ['print("你好")', 'x=1']]]);
      await open(cartText([['__lua__', ['print("你好")']], ...blank]));
      pico8Saves(A, saved);
      await clock.tick(STILL_MS);
      assert.deepStrictEqual(writes(A), [saved]);
    });

    // A cart opened before in this window, closed, put there again by git as another editor wrote it, and opened again (m7 flow
    // Ruling 73).
    it('at the first save too of a cart opened again, which git replaced while it was closed', async () => {
      const blank: [string, string[]][] = [['__gfx__', ['0'.repeat(128)]]];
      const other = cartText([['__lua__', ['print("你好")', 'y=2']], ...blank]), saved = cartText([['__lua__', ['print("你好")', 'y=2', 'x=1']]]);
      const { document } = await open(cartText([['__lua__', ['print("你好")']], ...blank]));
      closeDocument(document);
      await clock.tick(1000);
      replaceOnDisk(A, other);
      await clock.tick(2000);
      openDocument(A, other);
      await clock.tick(1000);
      const before = writes(A).length;
      pico8Saves(A, saved);
      await clock.tick(STILL_MS);
      assert.deepStrictEqual(writes(A).slice(before), [saved]);
    });

    it('also while the document has unsaved changes, which it leaves alone', async () => {
      const { document } = await open(BEFORE);
      const typed = `${BEFORE}-- 还在输入\n`;
      editDocument(document, typed);
      const { version } = document;
      writeInPlace(A, AFTER);
      await clock.tick(STILL_MS);
      const answered = writes(A).slice();
      editDocument(document, `${typed}--\n`);
      await clock.tick(5000);
      assert.deepStrictEqual([answered, writes(A).length, document.getText(), document.version, document.isDirty], [[BEFORE], 1, `${typed}--\n`, version + 1, true]);
      assert.deepStrictEqual([host.workspaceEdits, host.fileWrites.filter(write => write.uri === A.toString())], [[], []]);
    });

    it('where no watch tells the change, once VS Code has read the document again, and not for an edit', async () => {
      host.watchFails = () => true;
      const { document } = await open(BEFORE);
      editDocument(document, `${BEFORE}--\n`);
      await clock.tick(5000);
      host.cartReads.length = 0;
      editDocument(document, `${BEFORE}---\n`);
      await clock.tick(5000);
      const edited = host.cartReads.length;
      disk.set(A.toString(), encode(AFTER));
      readAgain(document);
      await clock.tick(STILL_MS);
      assert.deepStrictEqual([edited, writes(A)], [0, [BEFORE]]);
    });

    it('from what VS Code saved last, which itself changes nothing on the disk', async () => {
      const { document, told } = await open(BEFORE);
      const typed = `${BEFORE}print("再见")\n`;
      editDocument(document, typed);
      await saveDocument(document);
      await clock.tick(5000);
      pico8Saves(A, typed);
      await clock.tick(STILL_MS);
      assert.deepStrictEqual([told, writes(A)], [[[A.path, typed]], [typed]]);
    });

    it('and then a second save that comes during the work, over which nothing of the first is written', async () => {
      const { told } = await open(BEFORE);
      const second = `${BEFORE}?"again"\n`;
      // The second save lands while the service reads what it remembers of the cart.
      let saves = 0;
      host.reading = () => { if (saves++ === 0) pico8Saves(A, second); };
      writeInPlace(A, AFTER);
      await clock.tick(5000);
      assert.ok(saves > 0);
      assert.deepStrictEqual([writes(A), textOn(A), told], [[second], second, [[A.path, second]]]);
    });

    it('and then a second save that comes as soon as the first is written back', async () => {
      const { restore } = await open(BEFORE);
      const [first, second] = [`${BEFORE}?"once"\n`, `${BEFORE}?"again"\n`];
      let told = 0;
      restore.onDidRead(() => { if (told++ === 0) pico8Saves(A, second); });
      pico8Saves(A, first);
      await clock.tick(REPORT_MS - 1);
      assert.deepStrictEqual([writes(A), textOn(A), told], [[first, second], second, 2]);
    });

    it('first with what is remembered of the cart, before it asks what the generated file and other carts tell of a new line', async () => {
      const known = ['#include a.text.lua', 'print("你好")', SCORE], line = 'print("森のおくへ")';
      onDisk(FILE, generated('你好').lua);
      onDisk(B, cart('#include a.text.lua', line));
      const { told } = await open(cart(...known));
      // The storage takes its time over the codes of all the carts, which are asked after that of the cart.
      let answer = () => undefined as void, asked = 0;
      const slow = new Promise<void>(resolve => { answer = resolve; });
      host.reading = file => (file.path.startsWith('/storage/codes/') && asked++ > 0 ? slow : undefined) as void;
      pico8Saves(A, cart(...known, line, KANA));
      await clock.tick(STILL_MS);
      const first = [writes(A).slice(), told.length];
      answer();
      await clock.tick(0);
      const whole = cart(...known, line, KANA);
      assert.deepStrictEqual([first, writes(A).slice(1), told], [[[cart(...known, asSaved(line), KANA)], 0], [whole], [[A.path, whole]]]);
    });

    it('without waiting for the thousands of carts that are read at the start, and so does a cart that is opened among them', async () => {
      const many = Array.from({ length: 30 }, (_, k) => stubUri(`/ws/many/${k}.p8`));
      many.forEach(file => onDisk(file, AFTER));
      onDisk(A, BEFORE);
      openDocument(A, BEFORE);
      // No cart of the folder is read to its end.
      host.cartReading = file => (file.path.startsWith('/ws/many/') ? new Promise(() => undefined) : undefined);
      const { told } = window();
      await clock.tick(0);
      const atStart = told.slice();
      writeInPlace(A, AFTER);
      await clock.tick(STILL_MS);
      const saved = writes(A).slice();
      host.cartReading = () => undefined;
      openDocument(many[29], AFTER);
      await clock.tick(0);
      assert.deepStrictEqual([atStart, saved, told.slice(1)], [[[A.path, BEFORE]], [BEFORE], [[many[29].path, AFTER]]]);
    });
  });

  describe('for every other cart', () => {
    it('300 ms after the last change that VS Code reports', async () => {
      onDisk(A, BEFORE);
      await opened();
      changeOnDisk(A, AFTER.slice(0, 250));
      await clock.tick(WAIT_MS - 1);
      changeOnDisk(A, AFTER);
      await clock.tick(WAIT_MS - 1);
      const waiting = writes(A).length;
      await clock.tick(1 + STILL_MS);
      await clock.tick(5000);
      assert.deepStrictEqual([waiting, writes(A), textOn(A)], [0, [BEFORE], BEFORE]);
    });

    it('at once where VS Code reports it as new, also in the place of one that was deleted', async () => {
      const text = cart('#include a.text.lua', 'print("你好")');
      onDisk(B, text);
      const { told } = await opened();
      told.length = 0;
      changeOnDisk(A, asSaved(text));
      await clock.tick(STILL_MS - 1);
      const waiting = told.length;
      await clock.tick(1);
      const answered = told.slice();
      changeOnDisk(A, undefined);
      await clock.tick(5000);
      changeOnDisk(A, asSaved(text));
      await clock.tick(STILL_MS);
      // No git tracks it, so both are written, as where PICO-8 saves under another name (m7 flow Ruling 64).
      assert.deepStrictEqual([waiting, answered, writes(A)], [0, [[A.path, text]], [text, text]]);
      assert.deepStrictEqual(told, [[A.path, text], [A.path, undefined], [A.path, text]]);
    });

    it('eight at a time, changed ones and new ones, where git changes many at once', async () => {
      const carts = Array.from({ length: 40 }, (_, k) => stubUri(`/ws/many/${k}.p8`)), [old, added] = [carts.slice(0, 20), carts.slice(20)];
      old.forEach(file => onDisk(file, cart('x=1')));
      const { told } = await opened();
      told.length = 0;
      const seen = [];
      for (const [files, text] of [[old, cart('x=2')], [added, cart('x=3')]] as const) {
        // No reading ends before all the changes are told.
        const readings: (() => void)[] = [];
        host.cartReading = () => new Promise<void>(resolve => { readings.push(resolve); });
        files.forEach(file => changeOnDisk(file, text));
        await clock.tick(WAIT_MS);
        const begun = readings.length;
        host.cartReading = () => undefined;
        readings.forEach(end => end());
        await clock.tick(1000);
        seen.push([begun, told.splice(0).length]);
      }
      assert.deepStrictEqual(seen, [[8, 20], [8, 20]]);
    });

    it('outside the workspace folders while a cart of its folder is open', async () => {
      const D = stubUri('/out/d.p8'), E = stubUri('/out/e.p8');
      onDisk(D, BEFORE);
      onDisk(E, BEFORE);
      const document = openDocument(D, BEFORE);
      const { told } = await opened();
      writeInPlace(D, AFTER);
      changeOnDisk(E, AFTER);
      await clock.tick(5000);
      const whileOpen = [writes(D).slice(), writes(E).slice()];
      closeDocument(document);
      writeInPlace(D, AFTER);
      await clock.tick(5000);
      assert.deepStrictEqual([byPath(told), whileOpen], [[[D.path, BEFORE], [E.path, BEFORE]], [[BEFORE], [BEFORE]]]);
      assert.deepStrictEqual([writes(D).length, textOn(D)], [1, AFTER]);
    });

    it('when the window opens, where PICO-8 saved it while VS Code was closed', async () => {
      onDisk(A, BEFORE);
      await opened();
      close();
      disk.set(A.toString(), encode(AFTER));
      const { told } = window();
      await clock.tick(STILL_MS);
      assert.deepStrictEqual([writes(A), told], [[BEFORE], [[A.path, BEFORE]]]);
    });
  });

  describe('where git puts another file in the place of a cart', () => {
    const name = '#include a.text.lua', now = cart(name, 'print("你好")', SCORE, 'x=2'), old = cart(name, 'print("你好")', SCORE, 'x=1');
    beforeEach(() => { host.isTracked = path => [A.path, B.path].includes(path); });
    // The window in which git has put an older version there, as PICO-8 had saved it, in the place of a closed cart that was read.
    async function replaced() {
      onDisk(FILE, generated('你好').lua);
      onDisk(A, now);
      const made = await opened();
      made.told.length = 0;
      replaceOnDisk(A, asSaved(old));
      await clock.tick(1000);
      return made;
    }

    it('tells its text restored and leaves the file as it is, in this window and in the next', async () => {
      const { told, restore } = await replaced();
      const first = told.splice(0);
      // Reported once more, as it stands.
      changeOnDisk(A, asSaved(old));
      const read = restore.read(uriOf(A));
      await clock.tick(1000);
      const again = [told.length, decode((await read)!)];
      close();
      const next = await opened();
      assert.deepStrictEqual([first, again, next.told], [[[A.path, old]], [0, old], [[A.path, old]]]);
      assert.deepStrictEqual([writes(A), textOn(A)], [[], asSaved(old)]);
    });

    for (const reopens of [false, true]) {
      const when = reopens ? ', in the next window' : '';
      it(`writes it back once a document holds the cart${when}`, async () => {
        await replaced();
        if (reopens) {
          close();
          await opened();
        }
        openDocument(A, asSaved(old));
        await clock.tick(STILL_MS);
        assert.deepStrictEqual([writes(A), textOn(A)], [[old], old]);
      });

      it(`writes it back once PICO-8 saves it there${reopens ? ', while VS Code is closed' : ''}`, async () => {
        await replaced();
        const next = old.replace('x=1', 'x=3');
        if (reopens) {
          close();
          disk.set(A.toString(), encode(asSaved(next)));
          await opened();
        } else {
          pico8Saves(A, next);
          await clock.tick(5000);
        }
        assert.deepStrictEqual([writes(A), textOn(A)], [[next], next]);
      });

      it(`follows a file with the same code, as with another sheet, so that a save by PICO-8 after it is written back${when}`, async () => {
        const painted = now + cartText([['__gfx__', ['1'.repeat(128)]]]).split('\n').slice(2).join('\n');
        onDisk(A, now);
        await opened();
        // The second time the bytes are the same, in another file.
        for (const text of [painted, painted]) {
          replaceOnDisk(A, text);
          await clock.tick(1000);
        }
        if (reopens) {
          close();
          await opened();
        }
        pico8Saves(A, painted.replace('x=2', 'x=3'));
        await clock.tick(5000);
        assert.deepStrictEqual(writes(A), [painted.replace('x=2', 'x=3')]);
      });
    }

    it('follows one whose code is ASCII too, over which PICO-8 then saves the cart that it has still open', async () => {
      onDisk(A, now);
      await opened();
      replaceOnDisk(A, cart('x=0'));
      await clock.tick(1000);
      pico8Saves(A, now);
      await clock.tick(5000);
      assert.deepStrictEqual(writes(A), [now]);
    });

    it('writes back at once a cart that a document holds, and tells a new one restored as it leaves it', async () => {
      onDisk(FILE, generated('你好').lua);
      onDisk(A, now);
      openDocument(A, now);
      const { told } = await opened();
      told.length = 0;
      replaceOnDisk(A, asSaved(old));
      replaceOnDisk(B, asSaved(old));
      await clock.tick(5000);
      assert.deepStrictEqual([writes(A), writes(B), byPath(told)], [[old], [], [[A.path, old], [B.path, old]]]);
    });

    it('tries a write that failed again, also in the next window', async () => {
      onDisk(A, now);
      await opened();
      host.cartWriting = () => { throw new Error('locked'); };
      pico8Saves(A, old);
      await clock.tick(5000);
      close();
      host.cartWriting = () => undefined;
      const failed = logged.splice(0).length;
      await opened();
      assert.deepStrictEqual([failed, writes(A)], [1, [old]]);
    });
  });

  describe('where nothing is remembered of a cart that is found or new, as in a fresh clone or after a pull', () => {
    // A colleague without the tool saved the game in PICO-8 and pushed it with its generated file, which alone tells the 是 that
    // stands by itself in a line.
    const game = cart('-- 云雀谷', '#include a.text.lua', 'print("你好，冒险者")', 'print("是",1,1)'), saved = asSaved(game);
    // The carts that git tracks. isTracked: git tracks the cart, as in a clone; else it lies in a folder without a repository.
    const clone = new Set<string>();
    beforeEach(() => {
      clone.clear();
      host.isTracked = path => clone.has(path);
    });
    const cloned = (file: typeof A, isTracked = true) => {
      onDisk(stubUri(file.path.replace(/[^/]+$/, 'a.text.lua')), generated('云雀谷你好，冒险者是').lua);
      onDisk(file, saved);
      if (isTracked) clone.add(file.path);
    };

    it('tells its text whole and leaves the file as it is, also where it is asked for, in this window and in the next', async () => {
      cloned(A);
      const { told, restore } = await opened();
      const read = restore.read(uriOf(A));
      await clock.tick(1000);
      const first = [told.splice(0), decode((await read)!)];
      close();
      const next = await opened();
      assert.deepStrictEqual([first, next.told], [[[[A.path, game]], game], [[A.path, game]]]);
      assert.deepStrictEqual([writes(A), textOn(A)], [[], saved]);
    });

    for (const reopens of [false, true]) {
      it(`writes it whole once a document holds it${reopens ? ', in the next window' : ''}`, async () => {
        cloned(A);
        await opened();
        if (reopens) {
          close();
          await opened();
        }
        openDocument(A, saved);
        await clock.tick(STILL_MS);
        assert.deepStrictEqual([writes(A), textOn(A)], [[game], game]);
      });

      it(`writes it once PICO-8 saves it there${reopens ? ', while VS Code is closed' : ''}`, async () => {
        cloned(A);
        await opened();
        const next = game.replace('-- 云雀谷', '-- 云雀谷\nx=2');
        if (reopens) {
          close();
          disk.set(A.toString(), encode(asSaved(next)));
          await opened();
        } else {
          pico8Saves(A, next);
          await clock.tick(5000);
        }
        assert.deepStrictEqual([writes(A), textOn(A)], [[next], next]);
      });
    }

    it('leaves it so also in a workspace folder that is added and beside a cart outside the workspace folders that is opened', async () => {
      const added = stubUri('/more/a.p8'), beside = stubUri('/out/a.p8'), opens = stubUri('/out/b.p8');
      cloned(added);
      host.files.push(added);
      cloned(beside);
      onDisk(opens, cart('x=1'));
      const { told } = await opened();
      changeWorkspaceFolders(['/more']);
      openDocument(opens, cart('x=1'));
      await clock.tick(5000);
      assert.deepStrictEqual([byPath(told), host.cartWrites], [[[added.path, game], [beside.path, game], [opens.path, cart('x=1')]], []]);
    });

    it('writes it in PICO-8\'s own folder when that comes to hand, where no git tracks it, as the cart that PICO-8 saves there under another name', async () => {
      const kept = stubUri('/pico-8/carts/old.p8'), copy = stubUri('/pico-8/carts/copy.p8');
      cloned(kept, false);
      // A cart at hand with a generated file, after which PICO-8's folder is watched.
      onDisk(FILE, generated('云雀谷你好，冒险者是').lua);
      onDisk(B, game);
      const { told } = await opened(async () => '/pico-8/carts');
      told.length = 0;
      writeInPlace(copy, saved);
      await clock.tick(5000);
      assert.deepStrictEqual([writes(copy), writes(kept), byPath(told)], [[game], [game], [[copy.path, game], [kept.path, game]]]);
    });

    // A cart that PICO-8 saves under a new name is not tracked, and a folder without a repository has nothing that git would
    // see (m7 flow Ruling 64).
    it('writes at once one that git does not track, also where there is no repository, and asks git only of a cart that it would leave as it is', async () => {
      const open = stubUri('/ws/open.p8'), plain = stubUri('/ws/plain.p8');
      cloned(A);
      cloned(B, false);
      cloned(open, false);
      onDisk(plain, cart('x=1'));
      openDocument(open, saved);
      const { told } = await opened();
      assert.deepStrictEqual([writes(A), writes(B), writes(open), host.gitAsks.sort()], [[], [game], [game], [A.path, B.path]]);
      assert.deepStrictEqual(byPath(told).filter(([path]) => path !== plain.path), [[A.path, game], [B.path, game], [open.path, game]]);
    });

    it('leaves it so where a pull brings it as a new cart while the window is open', async () => {
      onDisk(B, cart('x=1'));
      clone.add(A.path);
      const { told } = await opened();
      changeOnDisk(FILE, generated('云雀谷你好，冒险者是').lua);
      changeOnDisk(A, saved);
      await clock.tick(5000);
      assert.deepStrictEqual([told.filter(([path]) => path === A.path), writes(A)], [[[A.path, game]], []]);
    });

    // git writes the files of a pull or a clone first and its index last, so that it cannot tell yet that it tracks a cart that it
    // has just put there; nor can a git that does not answer in time (m7 flow Ruling 71). More carts wait than are worked at once.
    for (const isTracked of [true, false]) {
      it(`leaves it as it is while git cannot tell, holding up no other cart, and ${isTracked ? 'so' : 'writes it'} once git is done`, async () => {
        let done = () => {};
        const again = new Promise<void>(resolve => { done = resolve; });
        const pulled = Array.from({ length: 9 }, (_, k) => stubUri(`/ws/level${k}.p8`)), fresh = stubUri('/ws/fresh.p8');
        const open = cart('print("你好")'), next = cart('print("你好")', 'x=1');
        onDisk(B, open);
        openDocument(B, open);
        await opened();
        host.isTracked = path => (path === fresh.path ? false : { again });
        changeOnDisk(FILE, generated('云雀谷你好，冒险者是').lua);
        [...pulled, fresh].forEach(file => changeOnDisk(file, saved));
        pico8Saves(B, next);
        await clock.tick(STILL_MS);
        const atOnce = writes(B).slice();
        await clock.tick(5000);
        const meanwhile = [...pulled, fresh].map(file => writes(file).length);
        host.isTracked = () => isTracked;
        done();
        await clock.tick(1000);
        assert.deepStrictEqual([atOnce, meanwhile], [[next], [...pulled.map(() => 0), 1]]);
        assert.deepStrictEqual(pulled.map(file => writes(file)), pulled.map(() => (isTracked ? [] : [game])));
      });
    }
  });

  describe('from what is remembered of the cart', () => {
    it('reads no cart before the start of the window is over, and then every one', async () => {
      const carts = Array.from({ length: 40 }, (_, k) => stubUri(`/ws/${k}.p8`));
      carts.forEach(file => onDisk(file, BEFORE));
      const { told } = window();
      const atStart = [host.cartReads.length, host.fileReads.length];
      await clock.tick(0);
      assert.deepStrictEqual([atStart, told.map(([path]) => path).sort()], [[0, 0], carts.map(({ path }) => path).sort()]);
    });

    it('costs a cart of plain ASCII its one reading and nothing of the storage', async () => {
      onDisk(A, cart('print("hello")', '#include lib.lua'));
      const { told } = await opened();
      assert.deepStrictEqual([host.cartReads, host.fileReads, host.fileWrites, writes(A), told.length], [[A.path], [], [], [], 1]);
    });

    it('remembers nothing of a cart without a character outside PICO-8\'s set, whatever PICO-8 rewrote in it, and changes nothing in it', async () => {
      onDisk(A, cart('print("♥ hello ⬅️")', asSaved('-- 你好')));
      await opened();
      assert.deepStrictEqual([host.fileWrites, writes(A)], [[], []]);
    });

    it('brings the text back also where the cart has held none since, as PICO-8 still has the older cart', async () => {
      const older = cart('print("你好")', 'x=1');
      onDisk(A, older);
      openDocument(A, older);
      await opened();
      writeInPlace(A, cart('print("hello")', 'x=1'));
      await clock.tick(5000);
      pico8Saves(A, cart('print("你好")', 'x=2'));
      await clock.tick(STILL_MS);
      assert.deepStrictEqual(writes(A), [cart('print("你好")', 'x=2')]);
    });

    it('brings back the lines that the cart held before it was changed, as PICO-8 still has the older cart, also in a window opened since', async () => {
      const older = cart('-- 标题', 'print("ゲームの設定")', SCORE), newer = cart('-- 标题', 'print("音楽を聴く")', SCORE);
      onDisk(A, older);
      openDocument(A, older);
      await opened();
      for (const reopen of [false, true]) {
        writeInPlace(A, newer);
        await clock.tick(5000);
        if (reopen) {
          close();
          await opened();
        }
        pico8Saves(A, older);
        await clock.tick(5000);
      }
      assert.deepStrictEqual(writes(A), [older, older]);
    });

    it('takes no file over 1,048,576 bytes for a cart', async () => {
      onDisk(A, BEFORE);
      onDisk(B, BEFORE);
      host.sizes.set(A.toString(), 1_048_577);
      host.sizes.set(B.toString(), 1_048_576);
      const { told } = await opened();
      changeOnDisk(A, AFTER);
      changeOnDisk(B, AFTER);
      await clock.tick(5000);
      assert.deepStrictEqual([writes(A), writes(B), told], [[], [BEFORE], [[B.path, BEFORE]]]);
    });

    it('leaves a cart that is not exact UTF-8 or that has no __lua__, and remembers it as before', async () => {
      onDisk(A, BEFORE);
      await opened();
      // A comment written as Latin-1 by another editor.
      changeOnDisk(A, new Uint8Array([...encode(`${AFTER}-- caf`), 0xe9, 0x0a]));
      await clock.tick(1000);
      changeOnDisk(A, 'pico-8 cartridge // http://www.pico-8.com\nversion 43\n__gfx__\n');
      await clock.tick(1000);
      const left = writes(A).length;
      changeOnDisk(A, AFTER);
      await clock.tick(1000);
      assert.deepStrictEqual([left, writes(A)], [0, [BEFORE]]);
    });

    it('writes back only the lines of __lua__, with every line break, a BOM and every other byte as they were', async () => {
      const of = (first: string, last: string) => `﻿${cartText([
        ['__lua__', first.split('\n')], ['__gfx__', ['0123456789abcdef'.repeat(8)]], ['__label__', ['v'.repeat(128)]], ['__meta:title__', ['你好']], ['__lua__', [last]],
      ]).replace(/\n/g, '\r\n').replace('v\r\n', 'v\n')}`;
      const text = of(codeOf(BEFORE), '-- 再见');
      onDisk(A, text);
      await opened();
      changeOnDisk(A, of(codeOf(AFTER), asSaved('-- 再见')));
      await clock.tick(1000);
      assert.deepStrictEqual(writes(A), [text]);
    });

    it('counts a file of the storage that is not whole, as one that another window writes, as nothing remembered', async () => {
      onDisk(A, BEFORE);
      await opened();
      const kept = [...disk.keys()].filter(key => key.startsWith('file:///storage/'));
      assert.equal(kept.length, 1);
      const whole = disk.get(kept[0])!;
      for (const part of [whole.slice(0, 0), whole.slice(0, whole.length >> 1), encode('{}'), encode('null'), encode('{"cart":1,"code":2}')]) {
        close();
        disk.set(kept[0], part);
        disk.set(A.toString(), encode(AFTER));
        await opened();
      }
      const none = writes(A).length;
      close();
      disk.set(kept[0], whole);
      await opened();
      assert.deepStrictEqual([none, writes(A)], [0, [BEFORE]]);
    });

    it('writes back a cart in which PICO-8 brought an arrow and a U+FE0F together, with that line as PICO-8 wrote it and the others restored', async () => {
      // In PICO-8, the heart deleted from between the arrow and its U+FE0F, which written back side by side would read as
      // one byte.
      const arrows = 'print("\u{2b05}\u{2764}\u{fe0f}")', cut = asSaved(arrows).replace(asSaved('\u{2764}'), '');
      onDisk(A, cart(arrows, 'print("你好")'));
      await opened();
      changeOnDisk(A, cart(cut, asSaved('print("你好")')));
      await clock.tick(1000);
      assert.deepStrictEqual(writes(A), [cart(cut, 'print("你好")')]);
    });

    it('writes back whole, in one write, a cart with a line of 30,000 bytes that PICO-8 saved without a change, and the line but for a character changed in PICO-8', async () => {
      const hanzi = Array.from({ length: 10000 }, (_, k) => String.fromCodePoint(0x4e00 + (k * 7919) % 20000));
      const long = `s="${hanzi.join('')}"`, text = cart('-- 标题', long, 'print("你好")');
      onDisk(A, text);
      await opened();
      changeOnDisk(A, asSaved(text));
      await clock.tick(1000);
      const changed = cart('-- 标题', long.replace(hanzi[5000], 'x'), 'print("你好")');
      changeOnDisk(A, asSaved(changed));
      await clock.tick(1000);
      // The texts are compared as a whole, so that a failure does not print them.
      assert.deepStrictEqual([writes(A).length, writes(A)[0] === text, writes(A)[1] === changed, textOn(A) === changed], [2, true, true, true]);
    });

    it('does not turn a text restored by hand back, and brings back a line that PICO-8 rewrote since', async () => {
      // A cart that PICO-8 saved before it was known, and a cart whose second line PICO-8 had rewritten: neither is restored
      // as they are found.
      onDisk(A, cart(asSaved('-- 标题'), asSaved('print("你好")')));
      onDisk(B, cart('-- 标题', asSaved('print("你好")')));
      await opened();
      // A restored by hand and saved, then saved by PICO-8; in B the first line was rewritten by PICO-8 since, and the second
      // restored by hand.
      changeOnDisk(A, cart('-- 标题', 'print("你好")'));
      await clock.tick(1000);
      const byHand = [writes(A).length, writes(B).length];
      changeOnDisk(A, cart(asSaved('-- 标题'), asSaved('print("你好")')));
      changeOnDisk(B, cart(asSaved('-- 标题'), 'print("你好")'));
      await clock.tick(1000);
      assert.deepStrictEqual([byHand, writes(A), writes(B)], [[0, 0], [cart('-- 标题', 'print("你好")')], [cart('-- 标题', 'print("你好")')]]);
    });

    it('restores whole a cart whose line of dialogue was cut and pasted two lines further down in PICO-8', async () => {
      const [said, menu] = ['s=', 'menu='].map(start => codeOf(BEFORE).split('\n').find(line => line.startsWith(start))!);
      onDisk(A, cart(said, 'a=1', 'b=2', menu));
      await opened();
      changeOnDisk(A, asSaved(cart('a=1', 'b=2', said, menu)));
      await clock.tick(1000);
      assert.deepStrictEqual(writes(A), [cart('a=1', 'b=2', said, menu)]);
    });

    it('keeps the 512 carts remembered last', async () => {
      const files = Array.from({ length: 515 }, (_, k) => `file:///storage/codes/${k.toString(16).padStart(40, '0')}`);
      files.forEach((file, k) => {
        disk.set(file, encode('{}'));
        // Written in an order other than that of their names.
        host.mtimes.set(file, (k * 7) % 515);
      });
      await opened();
      assert.deepStrictEqual([...host.fileDeletes].sort(), files.filter((_, k) => (k * 7) % 515 < 3).sort());
    });
  });

  describe('from what is remembered of carts with a generated file of the same name', () => {
    // A game with single characters, and with kana of PICO-8's own that its bytes alone would make 章, which the game has.
    const LARK = stubUri('/ws/lark.p8'), MADE = stubUri('/ws/lark.text.lua');
    const game = cart('-- 云雀谷', '#include lark.text.lua', 'print("是",1,1)', 'print("章")', KANA, 'print("はじめから")', 'print("森のおくへ")', 'print("café")');

    for (const [where, path] of [['beside it', '/ws/lark2.p8'], ['in a folder below', '/ws/old/lark2.p8'], ['in PICO-8\'s own folder', '/pico-8/carts/lark2.p8']]) {
      it(`tells whole and writes at once a cart that PICO-8 saves under another name ${where}, which git does not track`, async () => {
        const copy = stubUri(path);
        onDisk(LARK, game);
        onDisk(MADE, generated('章是').lua);
        openDocument(LARK, game);
        const { told } = await opened(async () => '/pico-8/carts');
        told.length = 0;
        writeInPlace(copy, asSaved(game));
        await clock.tick(REPORT_MS + STILL_MS);
        const atOnce = [told.slice(), writes(copy)];
        await clock.tick(5000);
        assert.deepStrictEqual([atOnce, told.length, writes(copy), writes(LARK).length], [[[[copy.path, game]], [game]], 1, [game], 0]);
      });
    }

    for (const reopens of [false, true]) {
      it(`writes a cart that PICO-8 saved under another name again once PICO-8 saves over it${reopens ? ', while VS Code is closed' : ''}`, async () => {
        const copy = stubUri('/ws/lark2.p8'), next = game.replace('-- 云雀谷', '-- 云雀谷\nx=1');
        onDisk(LARK, game);
        onDisk(MADE, generated('章是').lua);
        openDocument(LARK, game);
        await opened();
        writeInPlace(copy, asSaved(game));
        await clock.tick(5000);
        if (reopens) {
          close();
          // The search of the next window finds it.
          host.files.push(copy);
          disk.set(copy.toString(), encode(asSaved(next)));
          await opened();
        } else {
          pico8Saves(copy, next);
          await clock.tick(5000);
        }
        assert.deepStrictEqual([writes(copy), textOn(copy)], [[game, next], next]);
      });
    }

    it('takes a line as a cart of the same folder writes it, else as those of other folders do', async () => {
      // The same bytes: ハなし as its author wrote it, and 宥.
      const [kana, hanzi] = ['print("你ハなし")', 'print("你宥")'], far = 'print("远")', name = '#include lark.text.lua';
      onDisk(stubUri('/ws/two/lark.p8'), cart('#include ../x/LARK.text.lua', kana));
      const { told } = await opened();
      changeOnDisk(stubUri('/ws/one/lark.p8'), cart(name, hanzi, far));
      await clock.tick(1000);
      const copies = ['one', 'two'].map(folder => stubUri(`/ws/${folder}/copy.p8`));
      for (const copy of copies) changeOnDisk(copy, asSaved(cart(name, kana, far)));
      await clock.tick(1000);
      const last = new Map(told);
      assert.deepStrictEqual(copies.map(({ path }) => last.get(path)), [cart(name, hanzi, far), cart(name, kana, far)]);
    });

    it('takes nothing from a cart with a generated file of another name or without one, and gives nothing to a cart without', async () => {
      const line = 'print("森のおくへ")';
      onDisk(stubUri('/ws/other.p8'), cart('#include other.text.lua', line));
      onDisk(stubUri('/ws/none.p8'), cart(line));
      onDisk(LARK, cart('#include lark.text.lua', 'print("你好")'));
      const { told } = await opened();
      const [named, unnamed] = [cart('#include lark.text.lua', asSaved(line), SCORE), cart(asSaved('print("你好")'), SCORE)];
      changeOnDisk(A, named);
      changeOnDisk(B, unnamed);
      await clock.tick(1000);
      const last = new Map(told);
      assert.deepStrictEqual([last.get(A.path), last.get(B.path)], [named, unnamed]);
    });
  });

  describe('by its bytes, where nothing is remembered', () => {
    // As in a clone, git tracks every cart, which is then written only once a document holds it or PICO-8 saves over it.
    beforeEach(() => { host.isTracked = () => true; });
    const whole = cart('#include a.text.lua', 'print("是")', 'print("はじめから")', 'print("森のおくへ")', 'print("café")', SCORE, '-- 云雀谷');

    // So many characters before them that the data of the ones asked for lies in the second cart.
    const many = String.fromCodePoint(...span(0x3400, 0x3400 + 3000));
    for (const [form, file, before, carts] of [['its code', undefined, '', []], ['the cart beside it', 'a.text.lua', '', ['a.text.p8']],
      ['two carts beside it', 'a.text.lua', many, ['a.text.p8', 'a.text2.p8']]] as const) {
      it(`with the characters known that the generated file holds, its data in ${form}`, async () => {
        const { lua, data } = generated(`${before}是森é云雀谷你`, file);
        assert.strictEqual(data.length, carts.length);
        onDisk(A, asSaved(whole));
        onDisk(FILE, lua);
        carts.forEach((name, k) => disk.set(stubUri(`/ws/${name}`).toString(), encode(data[k])));
        const { told } = await opened();
        assert.deepStrictEqual([writes(A), told], [[], [[A.path, whole]]]);
      });
    }

    it('with a generated file that is not there or cannot be read, what its bytes alone tell', async () => {
      const saved = codeOf(asSaved(whole)), none = new Set<string>(), alone = cart(...restoreTokens(saved, none, () => false, stateOf(saved, none)).split('\n'));
      const { lua } = generated('是森é'), beside = generated('是森é', 'a.text.lua').lua;
      onDisk(A, '');
      for (const text of [undefined, '', lua.slice(0, -200), lua.replace('\n', '\n<<<<<<< HEAD\n'), beside]) {
        forget();
        disk.set(A.toString(), encode(asSaved(whole)));
        if (text !== undefined) disk.set(FILE.toString(), encode(text));
        const { told } = await opened();
        close();
        assert.deepStrictEqual(told, [[A.path, alone]], text?.slice(0, 80));
      }
      assert.ok(alone.includes('はじめから') && alone.includes('云雀谷') && !alone.includes('森'));
    });

    it('leaves a cart alone that includes no generated file and of which nothing is remembered, whatever its bytes', async () => {
      const texts = [cart(asSaved('print("你好")')), cart('#include lib.lua', asSaved('-- 你好')), cart('#include a.text.lua', asSaved('print("你好")'))];
      // A file of the name of a generated one that the developer wrote.
      onDisk(FILE, 'function text() end\n');
      const carts = texts.map((text, k) => {
        const file = stubUri(`/ws/${k}.p8`);
        onDisk(file, text);
        return file;
      });
      const { told } = await opened();
      assert.deepStrictEqual([carts.map(textOn), host.cartWrites, told.length], [texts, [], 3]);
    });

    it('goes by the first generated file that the cart includes, past one of such a name that the developer wrote', async () => {
      onDisk(stubUri('/ws/mine.text.lua'), 'function text() end\n');
      onDisk(FILE, generated('森').lua);
      const text = cart('#include mine.text.lua', '#include a.text.lua', 'print("森のおくへ")');
      onDisk(A, asSaved(text));
      const { told } = await opened();
      assert.deepStrictEqual(told, [[A.path, text]]);
    });

    it('brings back, in a cart whose author went on writing after the save, what can be nothing else, and leaves their text as it stands', async () => {
      // Two texts that PICO-8 rewrote, of which the second alone can be nothing else, and one that its author wrote since.
      const [unsure, sure, typed] = ['print("森のおくへ")', 'print("你好")', 'print("世界森")'];
      const now = ['#include a.text.lua', asSaved(unsure), asSaved(sure), typed, SCORE].join('\n');
      const known = new Set('世界森'), back = restoreTokens(now, known, () => false, stateOf(now, known));
      onDisk(A, cart(now));
      onDisk(FILE, generated('森').lua);
      const { told } = await opened();
      assert.ok(!isSaved(now) && back.includes(sure) && back.includes(asSaved(unsure)) && back.includes(typed));
      assert.deepStrictEqual(told, [[A.path, cart(back)]]);
    });

    it('asks of the code as it was read whether PICO-8 wrote it, not of what the steps before have made of it', async () => {
      const [own, other, unsure] = ['print("你好")', 'print("再见")', 'print("森のおくへ")'], name = '#include a.text.lua';
      onDisk(A, cart(name, own, SCORE));
      onDisk(B, cart(name, other, SCORE));
      onDisk(FILE, generated('森').lua);
      const { told } = await opened();
      // Saved by PICO-8, with a line of its own, one of the other cart and one that only its bytes tell: all come back.
      const all = cart(name, own, other, unsure, SCORE);
      changeOnDisk(A, asSaved(all));
      await clock.tick(1000);
      // The same with a character that only its author can have written, in a new cart: the last stays as it stands.
      const C = stubUri('/ws/c.p8');
      changeOnDisk(C, cart(name, asSaved(own), asSaved(other), asSaved('print("森の国へ")'), 'print("新")', SCORE));
      await clock.tick(1000);
      const toldC = told.filter(([path]) => path === C.path);
      assert.deepStrictEqual([writes(A), toldC], [[all], [[C.path, cart(name, own, other, asSaved('print("森の国へ")'), 'print("新")', SCORE)]]]);
    });

    it('asks it too whether its text is in a language with kana, so that a character alone in a new line comes back to a Chinese cart that is remembered', async () => {
      // 是 has no glyph yet and stands in no code that is remembered.
      const known = ['-- 云雀谷', '#include a.text.lua', 'print("你好，冒险者")', 'print("欢迎来到云雀谷")'], text = cart(...known, 'print("是",1,1)');
      onDisk(FILE, generated('你好').lua);
      onDisk(A, cart(...known));
      await opened();
      changeOnDisk(A, asSaved(text));
      await clock.tick(1000);
      assert.deepStrictEqual(writes(A), [text]);
    });

    describe('but for the lines of a remembered code that includes a generated file itself', () => {
      it('leaves a line of PICO-8\'s own kana as its author wrote it through every later save, whatever the generated file holds', async () => {
        const text = cart('#include a.text.lua', KANA, 'print("你好")');
        onDisk(FILE, generated('你好').lua);
        onDisk(A, text);
        openDocument(A, text);
        await opened();
        // Another cart that includes the file has brought 章 into it since.
        disk.set(FILE.toString(), encode(generated('你好章').lua));
        for (let k = 1; k <= 3; k++) {
          pico8Saves(A, `${text}x=${k}\n`);
          await clock.tick(5000);
        }
        // In a window that opens then too, and in a cart under another name.
        close();
        disk.set(A.toString(), encode(asSaved(text)));
        const { told } = await opened();
        changeOnDisk(B, asSaved(text));
        await clock.tick(1000);
        assert.deepStrictEqual([writes(A), told.filter(([path]) => path === B.path)], [[`${text}x=1\n`, `${text}x=2\n`, `${text}x=3\n`, text], [[B.path, text]]]);
      });

      it('leaves it also where PICO-8 brings it back from an older cart, after its author has taken it out', async () => {
        const older = cart('#include a.text.lua', KANA, 'print("你好")'), newer = cart('#include a.text.lua', 'print("你好")');
        onDisk(FILE, generated('你好').lua);
        onDisk(A, older);
        const { told } = await opened();
        changeOnDisk(A, newer);
        await clock.tick(1000);
        disk.set(FILE.toString(), encode(generated('你好章').lua));
        changeOnDisk(A, asSaved(older));
        await clock.tick(1000);
        // The same from another cart of the generated file, which has held the line too.
        changeOnDisk(B, asSaved(cart('#include a.text.lua', 'x=1', KANA)));
        await clock.tick(1000);
        const last = new Map(told);
        assert.deepStrictEqual([textOn(A), last.get(B.path)], [older, cart('#include a.text.lua', 'x=1', KANA)]);
      });

      it('leaves it also where the cart holds nothing but kana of PICO-8\'s own', async () => {
        const text = cart('#include a.text.lua', KANA);
        onDisk(FILE, generated('你').lua);
        onDisk(A, text);
        openDocument(A, text);
        await opened();
        disk.set(FILE.toString(), encode(generated('你章').lua));
        pico8Saves(A, `${text}x=1\n`);
        await clock.tick(5000);
        assert.deepStrictEqual([writes(A), textOn(A)], [[], `${text}x=1\n`]);
      });

      it('judges the lines of a cart remembered before its first font, so that the text that PICO-8 had rewritten comes back with that font', async () => {
        const code = [`a=${asSaved('"你好"')} b="世界"`, 'x=1'], text = cart(...code);
        onDisk(A, text);
        const document = openDocument(A, text);
        const { told } = await opened();
        const before = [writes(A).length, told.splice(0)];
        // The line of the first font is put into the document, which is saved.
        disk.set(FILE.toString(), encode(generated('世界').lua));
        editDocument(document, cart('#include a.text.lua', ...code));
        await saveDocument(document);
        await clock.tick(5000);
        const both = cart('#include a.text.lua', 'a="你好" b="世界"', 'x=1');
        assert.deepStrictEqual([before, writes(A), textOn(A), told], [[0, [[A.path, text]]], [both], both, [[A.path, both]]]);
      });
    });

    describe('but for the lines typed in VS Code', () => {
      const FONT_LINE = '#include a.text.lua';
      // What has the bytes of 卍卍, and a text that PICO-8 rewrote, as one copied out of its editor, which comes back wherever
      // it is judged.
      const SIGNS = 'print("ハ♪♪ハ♪♪")', COPIED = asSaved('print("你好")');
      const edits = async (document: ReturnType<typeof textDocument>, ...lines: string[]) => {
        editDocument(document, cart(...lines));
        await saveDocument(document);
        await clock.tick(1000);
      };
      // An open cart of these lines, read, whose document is then changed to others and saved.
      async function open(...lines: string[]) {
        onDisk(FILE, generated('世界').lua);
        onDisk(A, cart(...lines));
        const document = openDocument(A, cart(...lines)), made = await opened();
        return { ...made, document, change: (...next: string[]) => edits(document, ...next) };
      }

      it('leaves one that is saved to a cart with a font, then and at every later save, also in a window opened since', async () => {
        const none = new Set<string>();
        assert.notEqual(restoreTokens(COPIED, none, () => false, stateOf(COPIED, none)), COPIED);
        for (const line of [SIGNS, COPIED]) {
          close();
          host.documents = [];
          const { change } = await open(FONT_LINE, 'x=1');
          await change(FONT_LINE, 'x=1', line);
          const typed = textOn(A);
          pico8Saves(A, cart(FONT_LINE, 'x=2', line));
          await clock.tick(1000);
          close();
          disk.set(A.toString(), encode(cart(FONT_LINE, 'x=3', line)));
          await opened();
          assert.deepStrictEqual([typed, textOn(A), writes(A)], [cart(FONT_LINE, 'x=1', line), cart(FONT_LINE, 'x=3', line), []]);
        }
      });

      it('leaves one that was typed before the first font, and judges what the file held before as if that were not there', async () => {
        // PICO-8 saved the cart before it had a font. Kana or Chinese beside a single character would keep it from coming back.
        const rewritten = ['print("是")', 'print("菜单")'], typed = [SIGNS, COPIED, 'print("スコア")', 'print("世界")'];
        const { change } = await open(...rewritten.map(asSaved));
        await change(...rewritten.map(asSaved), ...typed);
        const before = writes(A).length;
        await change(FONT_LINE, ...rewritten.map(asSaved), ...typed);
        assert.deepStrictEqual([before, textOn(A)], [0, cart(FONT_LINE, ...rewritten, ...typed)]);
      });

      it('leaves one whoever writes the cart after that, also once its document is closed and opened again', async () => {
        for (const closes of [false, true]) {
          close();
          host.documents = [];
          const { document, change } = await open('x=1');
          await change('x=1', COPIED);
          let again = document;
          if (closes) {
            closeDocument(document);
            again = openDocument(A, cart('x=1', COPIED));
          } else {
            pico8Saves(A, cart('x=1', COPIED, 'x=2'));
            await clock.tick(REPORT_MS);
            readAgain(document);
          }
          await clock.tick(1000);
          await edits(again, FONT_LINE, 'x=1', COPIED);
          assert.equal(textOn(A), cart(FONT_LINE, 'x=1', COPIED), `closed: ${closes}`);
        }
      });

      it('judges what the file held before also where VS Code opened the document with unsaved changes, and leaves what was typed there', async () => {
        onDisk(FILE, generated('世界').lua);
        onDisk(A, cart('x=1', COPIED));
        const document = textDocument(A, cart('x=12', COPIED, SIGNS));
        document.isDirty = true;
        host.documents.push(document);
        await opened();
        await edits(document, FONT_LINE, 'x=12', COPIED, SIGNS);
        assert.equal(textOn(A), cart(FONT_LINE, 'x=12', 'print("你好")', SIGNS));
      });

      it('leaves one whose author indents it later, in the same window and in the next, where nothing has it typed any more', async () => {
        for (const line of [SIGNS, COPIED]) {
          close();
          host.documents = [];
          const { document, change } = await open(FONT_LINE, 'x=1');
          await change(FONT_LINE, 'x=1', line);
          await change(FONT_LINE, 'x=1', ` ${line}`);
          const first = textOn(A);
          close();
          await opened();
          await edits(document, FONT_LINE, 'x=1', `  ${line}`);
          assert.deepStrictEqual([first, textOn(A)], [cart(FONT_LINE, 'x=1', ` ${line}`), cart(FONT_LINE, 'x=1', `  ${line}`)]);
        }
      });

      it('takes a line for none that the file held at any look before, as one that is cut and pasted with a save between, or indented', async () => {
        const { change } = await open('x=1', COPIED, 'y=1');
        await change('x=1', 'y=1');
        await change('x=1', 'y=1', ` ${COPIED}`);
        await change(FONT_LINE, 'x=1', 'y=1', ` ${COPIED}`);
        assert.equal(textOn(A), cart(FONT_LINE, 'x=1', 'y=1', ' print("你好")'));
      });

      for (const [what, start] of [['the empty file of New File', ''], ['a new file with only a cart\'s header', cart('x=0')]]) {
        for (const later of [false, true]) {
          it(`leaves one typed and one pasted into ${what} and saved ${later ? 'after a save without them' : 'in its first save'}, when the first font comes later in the same window`, async () => {
            onDisk(FILE, generated('世界').lua);
            await opened();
            changeOnDisk(B, start);
            const document = openDocument(B, start);
            await clock.tick(1000);
            const head = ['-- my game', 'x=1'];
            if (later) await edits(document, ...head);
            await edits(document, ...head, SIGNS, COPIED);
            await edits(document, FONT_LINE, ...head, SIGNS, COPIED);
            assert.deepStrictEqual([textOn(B), writes(B)], [cart(FONT_LINE, ...head, SIGNS, COPIED), []]);
          });
        }
      }

      it('leaves as it stands the text of a copy by Save As, saved into the empty file that VS Code makes, whether or not that file was read first', async () => {
        for (const waits of [0, 1000]) {
          close();
          host.documents = [];
          onDisk(FILE, generated('世界').lua);
          await opened();
          // VS Code makes an empty file and opens it, and then saves the text of the other cart into it.
          changeOnDisk(B, '');
          const document = openDocument(B, '');
          await clock.tick(waits);
          await edits(document, 'x=1', COPIED);
          await edits(document, FONT_LINE, 'x=1', COPIED);
          assert.equal(textOn(B), cart(FONT_LINE, 'x=1', COPIED), `read: ${waits > 0}`);
          changeOnDisk(B, undefined);
        }
      });

      it('leaves one that its author types on while VS Code saves it', async () => {
        const { document } = await open(FONT_LINE, 'x=1');
        editDocument(document, cart(FONT_LINE, 'x=1', COPIED));
        await saveDocument(document, () => editDocument(document, cart(FONT_LINE, 'x=1', `${COPIED} -- `)));
        await clock.tick(1000);
        assert.equal(textOn(A), cart(FONT_LINE, 'x=1', COPIED));
      });

      it('leaves one whose document is closed as soon as it is saved', async () => {
        const { document } = await open(FONT_LINE, 'x=1');
        editDocument(document, cart(FONT_LINE, 'x=1', COPIED));
        await saveDocument(document);
        closeDocument(document);
        await clock.tick(1000);
        assert.equal(textOn(A), cart(FONT_LINE, 'x=1', COPIED));
      });

      it('brings back in them all the same what is remembered of the cart', async () => {
        const { change } = await open(FONT_LINE, 'print("是")', 'print("スコア")');
        await change(FONT_LINE, 'print("スコア")', asSaved('print("是")'), 'x=1');
        assert.equal(textOn(A), cart(FONT_LINE, 'print("スコア")', 'print("是")', 'x=1'));
      });
    });

    describe('in a cart that another one includes', () => {
      const LIB = stubUri('/ws/lib.p8'), MAIN = stubUri('/ws/main.p8'), MADE = stubUri('/ws/main.text.lua');
      const lib = cart('print("森のおくへ")', SCORE), main = cart('#include main.text.lua', '#include lib.p8:1', 'print("你好")');

      for (const [order, carts] of [['before', [LIB, MAIN]], ['after', [MAIN, LIB]]] as const) {
        it(`as if it included the generated file itself, where it is read ${order} the one that does`, async () => {
          onDisk(MADE, generated('森你好').lua);
          const { told } = await opened();
          for (const file of carts) {
            changeOnDisk(file, asSaved(file === LIB ? lib : main));
            await clock.tick(1000);
          }
          const last = new Map(told);
          assert.deepStrictEqual([last.get(LIB.path), last.get(MAIN.path), host.cartWrites], [lib, main, []]);
        });
      }

      it('with the kana of PICO-8\'s own that were judged there once, whatever the generated file holds later and whichever is read first', async () => {
        const kana = cart(KANA);
        onDisk(LIB, kana);
        onDisk(MAIN, main);
        onDisk(MADE, generated('你').lua);
        await opened();
        close();
        disk.set(MADE.toString(), encode(generated('你章').lua));
        host.files.reverse();
        await opened();
        close();
        await opened();
        changeOnDisk(LIB, cart('x=1', KANA));
        await clock.tick(1000);
        assert.deepStrictEqual([writes(LIB), textOn(LIB)], [[], cart('x=1', KANA)]);
      });

      it('also where the one that was read first names a file that the developer wrote', async () => {
        onDisk(stubUri('/ws/mine.text.lua'), 'function text() end\n');
        onDisk(MADE, generated('森').lua);
        onDisk(stubUri('/ws/first.p8'), cart('#include mine.text.lua', '#include lib.p8'));
        onDisk(LIB, asSaved(lib));
        const { told } = await opened();
        changeOnDisk(MAIN, main);
        await clock.tick(1000);
        assert.deepStrictEqual([told.filter(([path]) => path === LIB.path), writes(LIB)], [[[LIB.path, asSaved(lib)], [LIB.path, lib]], []]);
      });

      it('as soon as the other has its first font, and no more once the other includes it no longer', async () => {
        onDisk(LIB, asSaved(lib));
        onDisk(MAIN, cart('#include lib.p8'));
        onDisk(MADE, generated('森').lua);
        const { told } = await opened();
        changeOnDisk(MAIN, cart('#include main.text.lua', '#include lib.p8'));
        await clock.tick(1000);
        changeOnDisk(MAIN, cart('#include main.text.lua'));
        await clock.tick(1000);
        const other = cart(asSaved('print("音の中へ")'), SCORE);
        disk.set(MADE.toString(), encode(generated('森音中').lua));
        changeOnDisk(LIB, other);
        await clock.tick(1000);
        const ofLib = told.filter(([path]) => path === LIB.path).map(([, text]) => text);
        assert.deepStrictEqual([ofLib, writes(LIB)], [[asSaved(lib), lib, other], []]);
      });
    });

    it('keeps the bytes that PICO-8 holds, and every byte outside __lua__, in 300 random carts, as they are found and as PICO-8 saves them again', async function () {
      this.timeout(60000);
      const random = randomOf(57), pick = <T>(of: readonly T[]) => of[random.below(of.length)];
      const words = ['你好', '是', 'ゲームの設定', 'はじめから', 'café', 'ライフつき', 'Привет', '한글', '\u{2b05}\u{fe0f}', '\u{2b05}❤\u{fe0f}', '👾', 'ハ……', 'あいうえお', '♥♥', 'x'];
      const text = () => (random.chance(0.3) ? textOf(Array.from({ length: random.below(12) }, () => 0x80 + random.below(128))) : pick(words));
      const lines = [() => `print("${text()}${text()}")`, () => `-- ${text()}`, () => `x=${random.below(99)}`, () => `s=[[${text()}]]`, () => `?'${text()}'`, () => `--[[ ${text()}`];
      const made = () => {
        const code = Array.from({ length: 1 + random.below(6) }, () => pick(lines)()).map(line => (random.chance(0.5) ? asSaved(line) : line));
        if (random.chance(0.6)) code.splice(random.below(code.length), 0, `#include ${pick(['a', 'b', 'none'])}.text.lua`);
        return pick(['', '﻿']) + cartText([['__lua__', code], ['__gfx__', ['你'.repeat(random.below(3))]]]).replace(/\n/g, pick(['\n', '\r\n']));
      };
      onDisk(FILE, generated('是設定é章').lua);
      onDisk(stubUri('/ws/b.text.lua'), '-- of the developer\n');
      const carts = Array.from({ length: 300 }, (_, k) => stubUri(`/ws/${k}.p8`)), found = carts.map(made);
      carts.forEach((file, k) => onDisk(file, found[k]));
      const { told } = await opened();
      const around = (all: string) => all.slice(0, all.indexOf('__lua__')) + all.slice(all.indexOf('__gfx__'));
      const isSame = (before: string, after: string, k: number) => {
        const held = [after, before].map(text => [bytesOf(codeOf(text)), around(text)]);
        assert.deepStrictEqual(held[0], held[1], `cart ${k}: ${JSON.stringify([before, after])}`);
      };
      // Found, a cart is told with its text restored and its file stays as it is.
      const toldOf = new Map(told);
      found.forEach((before, k) => isSame(before, toldOf.get(carts[k].path)!, k));
      const restored = found.filter((before, k) => toldOf.get(carts[k].path) !== before).length, atStart = host.cartWrites.length;
      // What PICO-8 makes of each, in every other with a line more.
      const saved = carts.map(textOn).map((all, k) => {
        const [bom, head, rest] = [all!.startsWith('﻿') ? '﻿' : '', all!.replace('﻿', '').split('__gfx__')[0], all!.slice(all!.indexOf('__gfx__'))];
        return bom + asSaved(k % 2 === 0 ? head : head.replace('__lua__', '__lua__\nx=0')) + rest;
      });
      carts.forEach((file, k) => changeOnDisk(file, saved[k]));
      await clock.tick(3000);
      saved.forEach((before, k) => isSame(before, textOn(carts[k])!, k));
      assert.ok(restored > 40 && atStart === 0 && host.cartWrites.length > 120, `${restored} restored, ${atStart} and ${host.cartWrites.length} writes`);
    });
  });

  describe('told to the follow of the generated files', () => {
    it('once for each cart when it is found, with its text restored, and again only where its bytes differ', async () => {
      onDisk(A, BEFORE);
      onDisk(B, cart('x=1'));
      const { told } = await opened();
      const found = told.splice(0);
      changeOnDisk(B, cart('x=1'));
      changeOnDisk(A, AFTER);
      await clock.tick(5000);
      const same = told.splice(0);
      changeOnDisk(B, cart('x=2'));
      changeOnDisk(A, `${AFTER}x=2\n`);
      await clock.tick(5000);
      assert.deepStrictEqual([byPath(found), same, byPath(told)],
        [[[A.path, BEFORE], [B.path, cart('x=1')]], [], [[A.path, `${BEFORE}x=2\n`], [B.path, cart('x=2')]]]);
    });

    it('again after each save in VS Code, also where the cart is then as it was told', async () => {
      onDisk(A, BEFORE);
      const document = openDocument(A, BEFORE), { told } = await opened(), seen: unknown[] = [];
      for (const text of [`${BEFORE}x=1\n`, `${BEFORE}x=1\n`, asSaved(`${BEFORE}x=1\n`)]) {
        told.length = 0;
        editDocument(document, text);
        await saveDocument(document);
        await clock.tick(1000);
        seen.push(told.slice());
      }
      assert.deepStrictEqual(seen, Array(3).fill([[A.path, `${BEFORE}x=1\n`]]));
    });

    it('at once where it is open, before the search of the workspace comes to it, and not again then', async () => {
      let found = () => undefined as void;
      host.searching = () => new Promise<void>(resolve => { found = resolve; });
      onDisk(A, BEFORE);
      onDisk(B, AFTER);
      openDocument(A, BEFORE);
      const { told } = window();
      openDocument(B, AFTER);
      await clock.tick(1000);
      const before = byPath(told.splice(0));
      found();
      await clock.tick(1000);
      assert.deepStrictEqual([before, told], [[[A.path, BEFORE], [B.path, AFTER]], []]);
    });

    it('once as gone, where the cart is gone for longer than git takes to put another in its place', async () => {
      onDisk(A, BEFORE);
      const { told } = await opened();
      told.length = 0;
      changeOnDisk(A, undefined);
      // A cart that comes and goes at once was never there.
      changeOnDisk(B, cart('x=1'));
      changeOnDisk(B, undefined);
      await clock.tick(5000);
      const gone = told.splice(0);
      changeOnDisk(A, BEFORE);
      await clock.tick(1000);
      told.length = 0;
      changeOnDisk(A, undefined);
      replaceOnDisk(A, BEFORE);
      await clock.tick(5000);
      assert.deepStrictEqual([gone, told], [[[A.path, undefined]], []]);
    });

    it('with its bytes also where the file cannot be read as a cart', async () => {
      const latin1 = new Uint8Array([...encode(`${AFTER}-- caf`), 0xe9, 0x0a]);
      onDisk(A, latin1);
      const { restore } = window(), bytes: (Uint8Array | undefined)[] = [];
      restore.onDidRead(read => bytes.push(read.bytes));
      await clock.tick(1000);
      for (const text of ['no cart', '']) {
        changeOnDisk(A, text);
        await clock.tick(1000);
      }
      assert.deepStrictEqual(bytes, [latin1, encode('no cart'), encode('')]);
    });

    it('with the restored text where writing it failed, which goes to the log, and the next change tries again', async () => {
      onDisk(A, BEFORE);
      openDocument(A, BEFORE);
      const { told } = await opened();
      told.length = 0;
      let fails = 2;
      host.cartWriting = () => { if (fails-- > 0) throw new Error('disk full'); };
      const saved = `${BEFORE}x=2\n`;
      pico8Saves(A, saved);
      await clock.tick(STILL_MS);
      const failed = [told.slice(), logged.splice(0), textOn(A)];
      // VS Code's report of the same change is the next try, and then a further save.
      await clock.tick(REPORT_MS + WAIT_MS + STILL_MS);
      const again = logged.splice(0).length;
      pico8Saves(A, saved);
      await clock.tick(5000);
      const line = 'The text of /ws/a.p8 could not be written back after a save by PICO-8: Error: disk full';
      assert.deepStrictEqual([failed, again], [[[[A.path, saved]], [line], asSaved(saved)], 1]);
      assert.deepStrictEqual([writes(A), textOn(A), told.length], [[saved], saved, 1]);
    });

    it('not at all where the cart could not be read, which goes to the log, until the next change', async () => {
      onDisk(A, BEFORE);
      const { told } = await opened();
      told.length = 0;
      host.cartReading = () => { throw new Error('locked'); };
      changeOnDisk(A, `${AFTER}x=2\n`);
      await clock.tick(1000);
      const failed = [logged.splice(0), told.length];
      host.cartReading = () => undefined;
      changeOnDisk(A, `${AFTER}x=2\n`);
      await clock.tick(1000);
      assert.deepStrictEqual([failed, told], [[['/ws/a.p8 could not be read: Error: locked'], 0], [[A.path, `${BEFORE}x=2\n`]]]);
    });

    it('and given when it is asked for, read then by two equal readings, also a cart that PICO-8 is just writing and one that waits with thousands', async () => {
      const many = Array.from({ length: 30 }, (_, k) => stubUri(`/ws/many/${k}.p8`));
      many.forEach(file => onDisk(file, cart('x=1')));
      onDisk(A, BEFORE);
      await opened();
      // No cart of the folder is read to its end, and what lies on the disk of the other at each reading: part of it, then all.
      const parts = [AFTER.slice(0, 200), AFTER, AFTER];
      host.cartReading = file => {
        if (file.path.startsWith('/ws/many/')) return new Promise(() => undefined);
        const part = parts.shift();
        if (part !== undefined) disk.set(A.toString(), encode(part));
        return undefined;
      };
      many.forEach(file => changeOnDisk(file, cart('x=2')));
      await clock.tick(WAIT_MS);
      const { restore, told } = window();
      const given = restore.read(uriOf(A)).then(bytes => bytes && decode(bytes));
      await clock.tick(2 * STILL_MS);
      assert.deepStrictEqual([await given, writes(A), told], [BEFORE, [BEFORE], [[A.path, BEFORE]]]);
    });

    it('and given as gone where it is gone or not at hand, while the giving rejects where the cart cannot be read', async () => {
      onDisk(A, BEFORE);
      onDisk(stubUri('/out/d.p8'), BEFORE);
      const { restore } = await opened(), read = async (path: string) => {
        const given = restore.read(uriOf(stubUri(path))).then(bytes => bytes && decode(bytes), (error: Error) => error.message);
        await clock.tick(1000);
        return given;
      };
      disk.delete(A.toString());
      const gone = [await read(A.path), await read('/ws/none.p8'), await read('/out/d.p8'), await read('/ws/a.lua')];
      host.cartReading = () => { throw new Error('locked'); };
      const locked = await read(A.path);
      assert.deepStrictEqual([gone, locked, logged.splice(0)], [[undefined, undefined, undefined, undefined], 'locked', ['/ws/a.p8 could not be read: Error: locked']]);
    });

    it('anew when it comes to hand again, and no more once the window has closed', async () => {
      const D = stubUri('/out/d.p8'), E = stubUri('/out/e.p8');
      onDisk(D, BEFORE);
      onDisk(E, cart('x=1'));
      const { told } = await opened();
      const open = openDocument(D, BEFORE);
      await clock.tick(1000);
      const first = byPath(told.splice(0));
      closeDocument(open);
      openDocument(D, BEFORE);
      await clock.tick(1000);
      const again = byPath(told.splice(0));
      writeInPlace(D, AFTER);
      close();
      await clock.tick(5000);
      const both = [[D.path, BEFORE], [E.path, cart('x=1')]];
      assert.deepStrictEqual([first, again, told, writes(D)], [both, both, [], []]);
    });
  });

  describe('safely: keeping the bytes that each write replaces, checked before the cart is locked, and put back where it was cut off (m7 flow Task 10)', () => {
    const entries = () => [...disk.keys()].filter(key => key.startsWith('file:///storage/kept/open/'));
    const shown = () => host.notifications.splice(0).map(({ kind, message, items }) => [kind, message, items]);
    // The diffs that were opened, with the uri of the version as its scheme, path and query.
    const diffs = () => host.executed.filter(([id]) => id === 'vscode.diff').map(([, kept, file, title]) => {
      const { scheme, path, query } = kept as vscode.Uri;
      return [scheme, path, query, (file as vscode.Uri).path, title];
    });
    // An open cart that the service has read, and the window.
    async function open(text: string) {
      onDisk(A, text);
      const document = openDocument(A, text), made = await opened();
      host.diskCalls.length = 0;
      return { ...made, document };
    }
    // The window ends as it writes the text back after a save by PICO-8, and leaves the cart so; the log said that the write failed.
    async function cutOff(left: Uint8Array): Promise<void> {
      await open(BEFORE);
      host.cartWriting = () => {
        disk.set(A.toString(), left);
        throw new Error('the window ended');
      };
      writeInPlace(A, AFTER);
      await clock.tick(STILL_MS);
      close();
      host.cartWriting = () => undefined;
      assert.deepStrictEqual(logged.splice(0), ['The text of /ws/a.p8 could not be written back after a save by PICO-8: Error: the window ended']);
    }
    // The text of the version after the start, of PICO-8's save, and the start of the text after: what a write cut off leaves.
    const mix = () => new Uint8Array([...encode(BEFORE).subarray(0, 100), ...encode(AFTER).subarray(100)]);

    it('keeps the cart as PICO-8 saved it in an entry before the text goes back, and makes the version and closes the entry after the cart is flushed', async () => {
      const { restore } = await open(BEFORE);
      writeInPlace(A, AFTER);
      await clock.tick(STILL_MS);
      const [version, ...more] = await restore.versions(uriOf(A));
      const calls = host.diskCalls.map(call => call.replace(/\/storage\/kept\/open\/.*/, 'entry').replace(/\/storage\/kept\/.*/, 'version'));
      assert.deepStrictEqual([textOn(A), more, decode((await restore.keptBytes(version.name))!), calls, entries()],
        [BEFORE, [], AFTER, ['create entry', 'write /ws/a.p8', 'flush /ws/a.p8', 'touch version', 'save version', 'remove entry'], []]);
    });

    // Ruling 83: on Windows the lock compares the file with the reading that the text was made of.
    it('where the write locks the cart, as on Windows, writes the text back at the first reading, without waiting for the cart to stand still', async () => {
      host.locks = true;
      await open(BEFORE);
      host.cartReads.length = 0;
      const readings: number[] = [];
      host.cartWriting = () => { readings.push(host.cartReads.length); };
      writeInPlace(A, AFTER);
      await clock.tick(0);
      assert.deepStrictEqual([readings, writes(A), textOn(A)], [[1], [BEFORE], BEFORE]);
    });

    it('where the write locks the cart, writes nothing over a reading made while PICO-8 still wrote, and looks again', async () => {
      host.locks = true;
      await open(BEFORE);
      // The first reading finds the first half of the save, and PICO-8 writes the rest before the lock is taken.
      let isFirst = true;
      host.cartWriting = () => {
        if (isFirst) disk.set(A.toString(), encode(AFTER));
        isFirst = false;
      };
      writeInPlace(A, AFTER.slice(0, AFTER.length / 2));
      await clock.tick(0);
      assert.deepStrictEqual([host.diskCalls.filter(call => call === 'write /ws/a.p8').length, writes(A), textOn(A)], [2, [BEFORE], BEFORE]);
    });

    it('where the write locks the cart, looks at once at the next reading of one that needs no write, as where PICO-8 had only begun its save', async () => {
      host.locks = true;
      await open(BEFORE);
      // The first reading finds the file emptied as the save begins, and the next one the whole save.
      const parts = ['', AFTER];
      host.cartReading = file => {
        const part = file.path === A.path ? parts.shift() : undefined;
        if (part !== undefined) disk.set(A.toString(), encode(part));
      };
      tell(A);
      await clock.tick(STILL_MS);
      assert.deepStrictEqual([writes(A), textOn(A)], [[BEFORE], BEFORE]);
    });

    it('where the write locks the cart, tells a reading that needs no write only once the cart stands still, and never a part of a save', async () => {
      host.locks = true;
      const { told } = await open(cart('x=1'));
      told.length = 0;
      const whole = cart('x=1', 'y=2');
      writeInPlace(A, whole.slice(0, 20));
      await clock.tick(STILL_MS / 2);
      writeInPlace(A, whole);
      await clock.tick(1000);
      assert.deepStrictEqual([told, writes(A)], [[[A.path, whole]], []]);
    });

    // Opus D1. On Windows no program writes the cart between the reading under the lock and the write, so that a second save can
    // come only before that reading, as here.
    it('writes nothing over a second save by PICO-8 that comes just before it writes, and writes the text of that save back', async () => {
      await open(BEFORE);
      const line = '?"a line typed in pico-8"';
      let isFirst = true;
      host.cartWriting = () => {
        if (isFirst) writeInPlace(A, `${AFTER}${line}\n`);
        isFirst = false;
      };
      writeInPlace(A, AFTER);
      await clock.tick(5000);
      assert.deepStrictEqual([writes(A), textOn(A)], [[`${BEFORE}${line}\n`], `${BEFORE}${line}\n`]);
    });

    // A restoration whose code has a character more than the reading.
    function withFault(): () => void {
      const { restored } = CartCodes.prototype;
      const fault = <T extends { code: string }>(made: T): T => ({ ...made, code: made.code.replace('?s', '?s2').replace('print("你好")', 'print("你好!")') });
      CartCodes.prototype.restored = async function (this: CartCodes, ...args: Parameters<CartCodes['restored']>) {
        const made = await restored.apply(this, args);
        return 'rest' in made ? { ...fault(made), rest: async () => fault(await made.rest()) } : fault(made);
      };
      return () => { CartCodes.prototype.restored = restored; };
    }

    // Minor 1 of the review: the first write of a cart that uses a generated file, the write of the rest, and the look after
    // VS Code reads the file again meet the same fault.
    it('says once for the reading that a write-back was refused, or met another program\'s hold of the cart, and takes no lock for one that it refuses', async () => {
      const known = ['#include a.text.lua', 'print("你好")', SCORE], line = 'print("森のおくへ")';
      onDisk(FILE, generated('你好').lua);
      onDisk(B, cart('#include a.text.lua', line));
      onDisk(A, cart(...known));
      openDocument(A, cart(...known));
      window();
      await clock.tick(1000);
      host.diskCalls.length = 0;
      const said = [];
      const undo = withFault();
      try {
        pico8Saves(A, cart(...known, line, KANA));
        await clock.tick(5000);
        said.push([host.diskCalls.filter(call => call === 'write /ws/a.p8').length, logged.splice(0)]);
      } finally {
        undo();
      }
      host.cartWriting = () => 'busy';
      pico8Saves(A, cart(...known, line, SCORE));
      await clock.tick(5000);
      said.push([textOn(A) === asSaved(cart(...known, line, SCORE)), logged.splice(0)]);
      assert.deepStrictEqual(said, [
        [0, ['The text of /ws/a.p8 was not written back: it differs from the file in more than the characters that PICO-8 rewrote.']],
        [true, ['The text of /ws/a.p8 could not be written back after a save by PICO-8: another program kept the file open.']],
      ]);
    });

    it('writes nothing, and says so in the log, where the text differs from the file in more than the characters that PICO-8 rewrote', async () => {
      await open(BEFORE);
      const undo = withFault();
      try {
        writeInPlace(A, AFTER);
        await clock.tick(STILL_MS);
        assert.deepStrictEqual([writes(A), textOn(A), entries(), logged.splice(0)],
          [[], AFTER, [], ['The text of /ws/a.p8 was not written back: it differs from the file in more than the characters that PICO-8 rewrote.']]);
      } finally {
        undo();
      }
    });

    it('puts a cart whose write was cut off back as PICO-8 saved it when the next window starts, and writes its text back, which only the log tells', async () => {
      await cutOff(mix());
      await opened();
      assert.deepStrictEqual([textOn(A), writes(A), entries(), shown()], [BEFORE, [AFTER, BEFORE], [], []]);
      assert.deepStrictEqual(logged.splice(0), ['Writing back the text of /ws/a.p8 was cut off; the file is as it was before.']);
    });

    it('tells once, in one of two windows, of a cut write whose cart another program has written since, which stays, and shows the version before', async () => {
      await cutOff(mix());
      writeInPlace(A, cart('x=1'));
      host.answer = (message, items) => items[0];
      const inOther = otherWindow();
      for (const { restore } of [window(), inOther(() => window())]) restore.onDidCut(cut => void tellCut(cut));
      await clock.tick(1000);
      const told = [shown(), diffs(), logged.splice(0)];
      close();
      await opened();
      const [version] = await window().restore.versions(uriOf(A));
      assert.deepStrictEqual(told, [
        [['warning', 'Writing back the text of a.p8 was cut off, and the file has changed since.', ['Compare with the Version Before']]],
        [[KEPT_SCHEME, A.path, version.name, A.path, `a.p8 (${timeOf(version.time)}) ↔ a.p8`]],
        ['Writing back the text of /ws/a.p8 was cut off, and the file has changed since; the version before it is kept.'],
      ]);
      assert.deepStrictEqual([textOn(A), shown(), entries()], [cart('x=1'), [], []]);
    });

    it('lists the versions of the cart, the one kept last first, and shows the one picked beside the file, or says that none is kept', async () => {
      const { restore } = await open(BEFORE);
      await compareKept(restore, uriOf(A));
      const none = shown();
      writeInPlace(A, AFTER);
      await clock.tick(1000);
      const [first] = await restore.versions(uriOf(A));
      host.mtimes.set(`file:///storage/kept/${first.name}`, 1000);
      pico8Saves(A, `${BEFORE}x=2\n`);
      await clock.tick(1000);
      host.pick = items => items[1];
      await compareKept(restore, uriOf(A));
      const [{ items, options }] = host.quickPicks, [second] = await restore.versions(uriOf(A));
      assert.deepStrictEqual(none, [['information', 'No version of a.p8 from before the toolbox\'s changes is kept.', []]]);
      assert.deepStrictEqual([(items as { label: string }[]).map(({ label }) => label), options],
        [[timeOf(second.time), timeOf(1000)], { placeHolder: 'Select a version of a.p8 to compare with the file' }]);
      assert.match(timeOf(second.time), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
      assert.deepStrictEqual(diffs(), [[KEPT_SCHEME, A.path, first.name, A.path, `a.p8 (${timeOf(1000)}) ↔ a.p8`]]);
      const kept = host.executed.find(([id]) => id === 'vscode.diff')![1] as vscode.Uri, documents = new KeptDocuments(restore);
      assert.deepStrictEqual([await documents.provideTextDocumentContent(kept), decode((await restore.keptBytes(second.name))!)], [AFTER, asSaved(`${BEFORE}x=2\n`)]);
    });

    it('writes the version over the cart, keeping the cart as it was, and its text back as after a save by PICO-8, and says so, but not while the document has unsaved changes, nor from another group', async () => {
      const { restore, document } = await open(BEFORE);
      writeInPlace(A, AFTER);
      await clock.tick(1000);
      host.pick = items => items[0];
      await compareKept(restore, uriOf(A));
      const [version] = await restore.versions(uriOf(A));
      host.activeTab = new TabInputTextDiff(host.executed.find(([id]) => id === 'vscode.diff')![1] as never, A);
      editDocument(document, `${BEFORE}x=2\n`);
      await restoreKept(restore, uriOf(A));
      const refused = [shown(), textOn(A)];
      await saveDocument(document);
      await clock.tick(1000);
      // The button in the title of another group, whose editor shows another file.
      await restoreKept(restore, uriOf(B));
      const elsewhere = [shown(), textOn(A)];
      await restoreKept(restore, uriOf(A));
      await clock.tick(1000);
      const versions = await Promise.all((await restore.versions(uriOf(A))).map(async ({ name }) => decode((await restore.keptBytes(name))!)));
      assert.deepStrictEqual([refused, elsewhere], [[[['error', 'Save or revert the changes of a.p8 first.', []]], BEFORE], [[], `${BEFORE}x=2\n`]]);
      assert.deepStrictEqual([textOn(A), versions.sort(), shown()],
        [BEFORE, [AFTER, `${BEFORE}x=2\n`].sort(), [['information', `a.p8 is restored to the version of ${timeOf(version.time)}.`, []]]]);
    });

    it('says that a version could not be restored where it is gone', async () => {
      const { restore } = await open(BEFORE);
      writeInPlace(A, AFTER);
      await clock.tick(1000);
      host.pick = items => items[0];
      await compareKept(restore, uriOf(A));
      host.activeTab = new TabInputTextDiff(host.executed.find(([id]) => id === 'vscode.diff')![1] as never, A);
      const [version] = await restore.versions(uriOf(A));
      disk.delete(`file:///storage/kept/${version.name}`);
      await restoreKept(restore, undefined);
      assert.deepStrictEqual([shown(), textOn(A)], [[['error', 'a.p8 could not be restored. Try again in a moment.', []]], BEFORE]);
    });

    it('shows Restore This Version while the active tab is a diff of a version kept', async () => {
      const subscriptions = followKeptDiff(), kept = { scheme: KEPT_SCHEME, path: A.path, query: 'v', fsPath: A.path, toString: () => `${KEPT_SCHEME}:${A.path}?v` };
      for (const tab of [new TabInputTextDiff(kept, A), new TabInputTextDiff(kept, A), new TabInputTextDiff(stubUri('/ws/b.p8'), A), undefined, new TabInputTextDiff(kept, A)]) {
        host.activeTab = tab;
        host.tabsChanged.fire();
      }
      subscriptions.forEach(subscription => subscription.dispose());
      assert.deepStrictEqual(host.executed.filter(([id]) => id === 'setContext'), [true, false, true].map(isShown => ['setContext', 'pico-8-toolbox.keptDiff', isShown]));
    });
  });
});
