// The stub goes first, so that the glue below finds it in place of the vscode module.
import { changeOnDisk, disk, host, saveDocument, stubUri, textDocument } from './vscodeStub';
import * as assert from 'assert';
import type * as vscode from 'vscode';
import { recordLine } from '../src/text/generated';
import type { TextRecord } from '../src/text/generated';
import type { FoundFont } from '../src/view/fontStore';
import type { FontChange } from '../src/view/textFiles';
import { asSaved, cartText } from './helpers';
import {
  bytesAdded, changesSince, EIGHT, encode, gameOf, holding, holdingBeside, logged, lua, opened, putFont, RECORD, recordOf, Sample, TEN, textAt, textHooks,
  TWELVE, type, uriOf, Window, windowOn, writeCart,
} from './textHarness';

const A = stubUri('/ws/lark.p8'), B = stubUri('/ws/lark-2.p8'), OWN = stubUri('/ws/lark.text.lua'), DATA = stubUri('/ws/lark.text.p8');
// The cart of lua without the line.
const bare = (...lines: string[]) => cartText([['__lua__', ['-- lark', ...lines]]]);
const TEXT = 'print("你好")', CHARACTERS = TEXT.slice('print("'.length, -'")'.length);

describe('the changes of a cart\'s fonts', () => {
  const clock = textHooks();
  type Document = ReturnType<typeof textDocument>;
  const asDocument = (document: Document) => document as unknown as vscode.TextDocument;

  // A window to which the carts of these files of /ws have been told, with lark.p8 open, or the cart named, once their first step
  // has passed.
  async function started(files: Record<string, string>, window?: Window, cart = A): Promise<{ window: Window; document: Document }> {
    for (const [file, text] of Object.entries(files)) disk.set(`file:///ws/${file}`, encode(text));
    const told = window ?? await windowOn();
    told.tell(...Object.keys(files).filter(file => /\.p8$/.test(file)).map(file => stubUri(`/ws/${file}`)));
    const document = opened(cart);
    await clock.tick(300);
    changesSince();
    return { window: told, document };
  }
  function close(window: Window): void {
    window.text.dispose();
    host.documents = [];
  }
  async function add(window: Window, document: Document, file: string, sample?: Sample) {
    if (sample !== undefined) putFont(sample, file);
    return window.text.add(asDocument(document), uriOf(file), await window.fonts.add(uriOf(file)) as FoundFont);
  }
  // A change that was made, for which a refusal or none at all is an error.
  function made(change: Awaited<ReturnType<Window['text']['add']>>): FontChange {
    if (change === undefined || !('edit' in change)) throw new Error(`no change: ${JSON.stringify(change)}`);
    return change;
  }
  const texts = () => [textAt(A), textAt(OWN), textAt(DATA)];
  const PLACED: [string, string, boolean] = [A.path, 'lark.text.lua', true], TAKEN: [string, string, boolean] = [A.path, 'lark.text.lua', false];
  const two = recordOf(TWELVE, TEN), none = () => undefined;
  // A file of RECORD whose record says that a person took its fonts away (m7 flow Ruling 82).
  const marked = (text: string) => text.replace(recordLine(RECORD), recordLine({ ...RECORD, removed: true }));
  const withoutCode = (code: number) => (record: TextRecord): TextRecord => {
    const fonts = record.fonts.filter(font => font.code !== code);
    return { fonts, default: fonts.some(font => font.code === record.default) ? record.default : fonts[0].code };
  };

  describe('the first font', () => {
    it('makes the file, then puts the line into the document, tells it and saves the document, as a removal and an Undo do', async () => {
      const { window, document } = await started({ 'lark.p8': bare(TEXT) }), seen: (string | undefined)[] = [], marked: (string | undefined)[] = [];
      host.changed.event(() => seen.push(textAt(OWN)));
      // Another window that looks at the saved cart has to know of the line.
      window.hooks.marking = () => marked.push(textAt(A), document.getText());
      const change = made(await add(window, document, '/fonts/sample-12.bdf'));
      assert.deepStrictEqual([seen[0], texts(), document.getText(), document.isDirty], [holding('你好'), [lua(TEXT), holding('你好'), undefined], lua(TEXT), false]);
      assert.deepStrictEqual([change.before, change.after, change.include], [undefined, RECORD, { kind: 'added', line: 5 }]);
      assert.deepStrictEqual([uriOf(change.file).path.replace(/\\/g, '/'), window.marks, window.text.holds(change)], [OWN.path, [PLACED], true]);
      await clock.tick(1000);
      assert.deepStrictEqual([changesSince(), window.text.holds(change)], [['lark.text.lua'], true]);
      // The file follows the cart from then on.
      type(document, lua('print("你好世")'));
      await clock.tick(300);
      assert.deepStrictEqual([textAt(OWN), window.text.holds(change)], [holding('你好世'), false]);
      await document.save();
      const removal = made(await window.text.change(asDocument(document), none)), typed = [bare('print("你好世")'), lua('print("你好世")')];
      await window.text.undo(asDocument(document), removal);
      assert.deepStrictEqual(marked, [bare(TEXT), lua(TEXT), typed[1], typed[0], typed[0], typed[1]]);
    });

    it('holds the text of an included cart that PICO-8 has just saved, or that another program holds for a moment', async () => {
      const SHARED = stubUri('/ws/lib.p8'), shared = cartText([['__lua__', ['y="世界"']]]), cart = ['#include lib.p8', TEXT];
      for (const isHeld of [false, true]) {
        const { window, document } = await started({ 'lark.p8': bare(...cart), 'lib.p8': shared });
        if (isHeld) host.reading = file => { if (file.path === SHARED.path) throw new Error('in use'); };
        else {
          window.restored.set(SHARED.path, shared);
          changeOnDisk(SHARED, asSaved(shared));
        }
        await clock.tick(120);
        made(await add(window, document, '/fonts/sample-12.bdf'));
        await clock.tick(3000);
        host.reading = () => undefined;
        await clock.tick(1000);
        assert.deepStrictEqual([texts(), logged.splice(0).map(line => /lib\.p8 could not be read.*in use/.test(line))], [[lua(...cart), holding('你好世界'), undefined], isHeld ? [true] : []]);
        close(window);
      }
    });

    it('is the one in the file in every window, where another window knows an older font of its file name', async () => {
      putFont(TEN, '/fonts/v1/sample-12.bdf');
      const old: TextRecord = { fonts: [{ code: 1, file: 'sample-12.bdf', id: TEN.id }], default: 1 }, next = [RECORD, { ...old, fonts: [...old.fonts, { code: 2, file: 'sample-12.bdf', id: TWELVE.id }] }];
      for (const [k, isRemoved] of [true, false].entries()) {
        const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark.text.lua': holding('你好', old) }, await windowOn(['/fonts/v1/sample-12.bdf'])), other = await windowOn([]);
        other.tell(A);
        await clock.tick(1000);
        if (isRemoved) made(await window.text.change(asDocument(document), none));
        await clock.tick(1000);
        // Added from another folder, which the other window has not heard of.
        const change = made(await add(window, document, '/fonts/sample-12.bdf'));
        for (const { tell } of [window, other]) tell(A);
        await clock.tick(5000);
        assert.deepStrictEqual([texts(), window.text.holds(change)], [[lua(TEXT), holding('你好', next[k]), undefined], true]);
        other.text.dispose();
        close(window);
        for (const file of [...disk.keys()]) if (file.startsWith('file:///storage/')) disk.delete(file);
      }
    });

    it('holds what is typed and not saved, and leaves the document to the developer\'s next save', async () => {
      const { window, document } = await started({ 'lark.p8': bare(TEXT) });
      type(document, bare('print("你好世")'));
      made(await add(window, document, '/fonts/sample-12.bdf'));
      assert.deepStrictEqual([texts(), document.getText(), document.isDirty, window.marks],
        [[bare(TEXT), holding('你好世'), undefined], lua('print("你好世")'), true, [PLACED]]);
      await saveDocument(document);
      await clock.tick(1000);
      assert.deepStrictEqual([texts(), changesSince()], [[lua('print("你好世")'), holding('你好世'), undefined], ['lark.text.lua']]);
    });

    it('goes beside the code at once where the cart is large', async () => {
      const game = gameOf(15500 - bytesAdded('你好'), [TEXT]), { window, document } = await started({ 'lark.p8': bare(...game) });
      made(await add(window, document, '/fonts/sample-12.bdf'));
      const { lua: code, data } = holdingBeside('你好');
      assert.deepStrictEqual([texts(), changesSince()], [[lua(...game), code, data], ['lark.text.p8', 'lark.text.lua']]);
    });

    it('takes a number where the developer wrote the file of the cart\'s name or another cart uses it, and takes up the record of one that no cart uses', async () => {
      const byHand = '-- by hand\n', other = cartText([['__lua__', ['#include lark-2.text.lua', 'print("世")']]]);
      const { window, document } = await started({
        'lark.p8': bare(TEXT), 'b.p8': other, 'lark.text.lua': byHand, 'lark-2.text.lua': holding('世'), 'lark-3.text.lua': holding('国'),
      });
      const change = made(await add(window, document, '/fonts/sample-12.bdf'));
      const at = (name: string) => textAt(stubUri(`/ws/${name}`));
      assert.deepStrictEqual([at('lark.text.lua'), at('lark-2.text.lua'), at('lark-3.text.lua'), document.getText()],
        [byHand, holding('世'), holding('你好'), lua(TEXT).replace('lark.text.lua', 'lark-3.text.lua')]);
      assert.deepStrictEqual(window.marks, [[A.path, 'lark-3.text.lua', true]]);
      // The numbered file is the cart's own, as no cart lark-3.p8 is there: a change of the fonts and its Undo keep it, its line and
      // its record (m7 review F2, Ruling 13).
      const next = made(await add(window, document, '/fonts/sample-10.bdf', TEN)), line = lua(TEXT).replace('lark.text.lua', 'lark-3.text.lua');
      const changed = [uriOf(next.file).path.replace(/\\/g, '/'), at('lark-3.text.lua'), document.getText(), window.marks.length];
      assert.equal(await window.text.undo(asDocument(document), next), undefined);
      assert.deepStrictEqual([changed, at('lark-3.text.lua'), document.getText(), window.marks.length],
        [['/ws/lark-3.text.lua', holding('你好', two), line, 1], holding('你好'), line, 1]);
      // The Undo gives the unused file back what it held.
      assert.equal(await window.text.undo(asDocument(document), change), undefined);
      assert.deepStrictEqual([at('lark-3.text.lua'), textAt(A)], [holding('国'), bare(TEXT)]);
    });

    it('passes over a number that gives the name of another cart of the folder, whose own file that would be (m7 review F2, Ruling 13)', async () => {
      const { window, document } = await started({ 'lark.p8': bare(TEXT), 'lark.text.lua': '-- by hand\n', 'lark-2.p8': bare('print("世界")') });
      const change = made(await add(window, document, '/fonts/sample-12.bdf'));
      assert.deepStrictEqual([uriOf(change.file).path.replace(/\\/g, '/'), textAt(stubUri('/ws/lark-2.text.lua')), document.getText()],
        ['/ws/lark-3.text.lua', undefined, lua(TEXT).replace('lark.text.lua', 'lark-3.text.lua')]);
    });

    it('takes the line that the cart has already, where its file is not there and nothing is remembered of it, and its Undo takes the file away again', async () => {
      const { window, document } = await started({ 'lark.p8': lua(TEXT) });
      const change = made(await add(window, document, '/fonts/sample-12.bdf'));
      assert.deepStrictEqual([texts(), change.include, window.marks], [[lua(TEXT), holding('你好'), undefined], undefined, []]);
      await window.text.undo(asDocument(document), change);
      await clock.tick(1000);
      assert.deepStrictEqual(texts(), [lua(TEXT), undefined, undefined]);
    });

    describe('where the cart lost the line by another route, as a deletion by hand, a merge or a mark that was let go (m7 flow Ruling 78)', () => {
      // The record that the file holds: other codes, another default and a restriction.
      const left: TextRecord = { fonts: [{ code: 2, file: 'sample-12.bdf', id: TWELVE.id }, { code: 5, file: 'sample-10.bdf', id: TEN.id, only: true }], default: 2 };
      const added: TextRecord = { ...left, fonts: [{ code: 1, file: 'sample-8.bdf', id: EIGHT.id }, ...left.fonts] };
      async function withoutLine() {
        putFont(TEN, '/fonts/sample-10.bdf');
        return started({ 'lark.p8': bare(TEXT), 'lark.text.lua': holding(CHARACTERS, left) }, await windowOn(['/fonts/sample-12.bdf', '/fonts/sample-10.bdf']));
      }

      it('takes up the record of its file, with its codes, default and restriction, adds itself to it and puts the line back', async () => {
        const { window, document } = await withoutLine(), change = made(await add(window, document, '/fonts/sample-8.bdf', EIGHT));
        assert.deepStrictEqual([change.before, recordLine(change.after!), change.include, texts(), window.marks],
          [left, recordLine(added), { kind: 'added', line: 5 }, [lua(TEXT), holding(CHARACTERS, added), undefined], [PLACED]]);
      });

      it('takes back with its Undo the line and its own font alone, so that the next first font takes up the record again', async () => {
        const { window, document } = await withoutLine();
        assert.equal(await window.text.undo(asDocument(document), made(await add(window, document, '/fonts/sample-8.bdf', EIGHT))), undefined);
        await clock.tick(1000);
        const undone = texts(), again = made(await add(window, document, '/fonts/sample-8.bdf'));
        assert.deepStrictEqual([undone, again.before, recordLine(again.after!), texts()],
          [[bare(TEXT), holding(CHARACTERS, left), undefined], left, recordLine(added), [lua(TEXT), holding(CHARACTERS, added), undefined]]);
      });

      it('starts anew where the fonts of the record were taken away by the Undo of a first font that made the file', async () => {
        const { window, document } = await started({ 'lark.p8': bare(TEXT) });
        assert.equal(await window.text.undo(asDocument(document), made(await add(window, document, '/fonts/sample-12.bdf'))), undefined);
        await clock.tick(1000);
        const again = made(await add(window, document, '/fonts/sample-10.bdf', TEN));
        assert.deepStrictEqual([again.before, again.after, texts()], [undefined, recordOf(TEN), [lua(TEXT), holding(CHARACTERS, recordOf(TEN)), undefined]]);
      });

      // m7 flow Ruling 82: the mark goes where the file goes, as to another computer with the project, whose storage knows
      // nothing of the removal.
      it('starts anew after the last font was removed, on this computer and on another, with the font of the record outside the project or in it', async () => {
        for (const [where, isElsewhere] of [['outside', false], ['outside', true], ['in the project', true]] as const) {
          const font = where === 'outside' ? '/fonts/sample-12.bdf' : '/ws/sample-12.bdf';
          if (where !== 'outside') putFont(TWELVE, font);
          const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark.text.lua': holding(CHARACTERS) }, await windowOn([font]));
          made(await window.text.change(asDocument(document), none));
          await clock.tick(1000);
          if (isElsewhere) for (const key of [...disk.keys()]) if (key.startsWith('file:///storage/')) disk.delete(key);
          const again = made(await add(window, document, '/fonts/sample-10.bdf', TEN));
          assert.deepStrictEqual([again.before, again.after, texts()], [undefined, recordOf(TEN), [lua(TEXT), holding(CHARACTERS, recordOf(TEN)), undefined]],
            `${where}, ${isElsewhere ? 'on another computer' : 'on this one'}`);
          close(window);
        }
      });

      it('starts anew where a font of the record is not found', async () => {
        // Neither font of the record lies in the project, and the store knows neither.
        const { window, document } = await started({ 'lark.p8': bare(TEXT), 'lark.text.lua': holding(CHARACTERS, left) }, await windowOn([]));
        const again = made(await add(window, document, '/fonts/sample-8.bdf', EIGHT));
        assert.deepStrictEqual([again.before, again.after, texts()], [undefined, recordOf(EIGHT), [lua(TEXT), holding(CHARACTERS, recordOf(EIGHT)), undefined]]);
      });
    });

    it('goes into the text as it is once the files are written', async () => {
      const { window, document } = await started({ 'lark.p8': bare(TEXT) }), { writing } = host;
      host.writing = file => {
        writing(file);
        if (file.path === OWN.path && document.version === 1) type(document, bare('-- a game', TEXT, 'x=1'));
      };
      const change = made(await add(window, document, '/fonts/sample-12.bdf'));
      const text = cartText([['__lua__', ['-- lark', '-- a game', '#include lark.text.lua', TEXT, 'x=1']]]);
      assert.deepStrictEqual([document.getText(), textAt(A), change.include], [text, bare(TEXT), { kind: 'added', line: 6 }]);
    });

    it('leaves everything as it was where VS Code does not make the edit, and can be added again', async () => {
      for (const old of [undefined, holding('国')]) {
        const { window, document } = await started({ 'lark.p8': bare(TEXT), ...(old === undefined ? {} : { 'lark.text.lua': old }) });
        host.applyResult = false;
        const refused = await add(window, document, '/fonts/sample-12.bdf');
        assert.deepStrictEqual([refused, texts(), window.marks], [{ refusal: { kind: 'notApplied' } }, [bare(TEXT), old, undefined], []]);
        host.applyResult = true;
        made(await add(window, document, '/fonts/sample-12.bdf'));
        assert.deepStrictEqual(texts(), [lua(TEXT), holding('你好'), undefined]);
        close(window);
      }
    });

    it('is refused where the files cannot be written, which the log says, and leaves none of them', async () => {
      const game = gameOf(15500 - bytesAdded('你好'), [TEXT]), { window, document } = await started({ 'lark.p8': bare(...game) });
      const { writing } = host;
      host.writing = file => { if (file.path === OWN.path) throw new Error('the disk is full'); };
      const refused = await add(window, document, '/fonts/sample-12.bdf');
      host.writing = writing;
      assert.deepStrictEqual([refused, texts(), document.version], [{ refusal: { kind: 'unexpected' } }, [bare(...game), undefined, undefined], 1]);
      assert.ok(logged.length === 1 && /lark\.p8.*the disk is full/.test(logged[0]), logged.join('\n'));
      logged.length = 0;
    });
  });

  describe('a cart that has one', () => {
    const files = { 'lark.p8': lua(TEXT), 'lark.text.lua': holding('你好') };
    async function withTwo(more: Record<string, string> = {}) {
      putFont(TEN, '/fonts/sample-10.bdf');
      return started({ ...files, 'lark.text.lua': holding('你好', two), ...more }, await windowOn(['/fonts/sample-12.bdf', '/fonts/sample-10.bdf']));
    }

    it('takes another in the file alone, with the lowest free code, nine at most', async () => {
      const { window, document } = await started(files), version = document.version;
      const change = made(await add(window, document, '/fonts/sample-10.bdf', TEN));
      assert.deepStrictEqual([texts(), change.before, change.after, change.include, change.edit.inverse],
        [[lua(TEXT), holding('你好', two), undefined], RECORD, two, undefined, []]);
      assert.deepStrictEqual([document.version, window.marks, window.text.holds(change)], [version, [], true]);
      const eight = { fonts: [1, 2, 4, 5, 6, 7, 8, 9].map(code => ({ code, file: 'sample-12.bdf', id: TWELVE.id })), default: 2 };
      changeOnDisk(OWN, holding('你好', eight));
      await clock.tick(300);
      const { after } = made(await add(window, document, '/fonts/sample-10.bdf')), last = { code: 3, file: 'sample-10.bdf', id: TEN.id };
      const byCode = (record: TextRecord) => [...record.fonts].sort((a, b) => a.code - b.code);
      assert.deepStrictEqual([byCode(after!), after!.default, textAt(OWN)], [byCode({ ...eight, fonts: [...eight.fonts, last] }), 2, holding('你好', after)]);
      changesSince();
      assert.deepStrictEqual([await add(window, document, '/fonts/sample-8.bdf', EIGHT), changesSince()], [undefined, []]);
    });

    it('is not changed by a font whose id it has, at the path of its font or as another file', async () => {
      putFont(TEN, '/ws/fonts/sample-10.bdf');
      const record = { fonts: [RECORD.fonts[0], { code: 2, file: 'fonts/sample-10.bdf', id: TEN.id }], default: 1 };
      const { window, document } = await started({ ...files, 'lark.text.lua': holding('你好', record) });
      const same = [await add(window, document, '/fonts/sample-12.bdf'), await add(window, document, '/ws/fonts/sample-10.bdf'),
        await add(window, document, '/other/ten.bdf', TEN)];
      assert.deepStrictEqual([same, changesSince()], [[undefined, undefined, undefined], []]);
    });

    it('gives the place, code, default and restriction of its font to the file at that font\'s path where that is another font', async () => {
      // The font came from outside the project, where an older file of its name lies beside the generated file.
      putFont(TEN, '/ws/sample-12.bdf');
      putFont(EIGHT, '/fonts/sample-8.bdf');
      const record: TextRecord = { fonts: [{ code: 2, file: 'sample-12.bdf', id: TWELVE.id, only: true }, { code: 5, file: 'sample-8.bdf', id: EIGHT.id }], default: 5 };
      const { window, document } = await started({ ...files, 'lark.text.lua': holding('你好', record) }, await windowOn(['/fonts/sample-12.bdf', '/fonts/sample-8.bdf']));
      const change = made(await add(window, document, '/ws/sample-12.bdf'));
      const next: TextRecord = { ...record, fonts: [{ ...record.fonts[0], id: TEN.id }, record.fonts[1]] };
      const shown = (await window.text.shown(uriOf(A), document.getText())).fonts.map(({ code, name, size }) => [code, name, size]);
      assert.deepStrictEqual([change.after, textAt(OWN), shown], [next, holding('你好', next), [[2, 'sample-12.bdf', 10], [5, 'sample-8.bdf', 8]]]);
      // Taken back, the cart has the font from outside again.
      assert.equal(await window.text.undo(asDocument(document), change), undefined);
      await clock.tick(1000);
      assert.equal(textAt(OWN), holding('你好', record));
    });

    it('names a font of its project by the path from the generated file, and one outside by its name', async () => {
      const { window, document } = await started({ 'levels/a.p8': bare(TEXT), 'lark.p8': bare(TEXT) }), level = opened(stubUri('/ws/levels/a.p8'));
      const inside = made(await add(window, level, '/ws/fonts/sample-10.bdf', TEN)), outside = made(await add(window, document, '/fonts/sample-12.bdf'));
      assert.deepStrictEqual([inside.after!.fonts[0].file, outside.after!.fonts[0].file], ['../fonts/sample-10.bdf', 'sample-12.bdf']);
    });

    it('changes its record and nothing else with a change of it, and not at all where the record stays', async () => {
      const { window, document } = await withTwo();
      const change = made(await window.text.change(asDocument(document), record => ({ ...record, default: 2 })));
      const next: TextRecord = { ...two, default: 2 };
      assert.deepStrictEqual([change.before, change.after, texts(), window.marks], [two, next, [lua(TEXT), holding('你好', next), undefined], []]);
      changesSince();
      assert.deepStrictEqual([await window.text.change(asDocument(document), record => ({ ...record })), changesSince()], [undefined, []]);
      const only = made(await window.text.change(asDocument(document), ({ fonts }) => ({ fonts: [{ ...fonts[0], only: true }, fonts[1]], default: 2 })));
      const onlyText = textAt(OWN), last = made(await window.text.change(asDocument(document), withoutCode(1)));
      assert.deepStrictEqual([onlyText, textAt(OWN), last.after], [holding('你好', only.after), holding('你好', last.after), { fonts: [two.fonts[1]], default: 2 }]);
    });

    it('is not changed where the document includes no generated file', async () => {
      const { window, document } = await started({ 'lark.p8': bare(TEXT) });
      assert.deepStrictEqual([await window.text.change(asDocument(document), none), changesSince()], [undefined, []]);
    });

    it('is asked for its record as another program left it last', async () => {
      const { window, document } = await withTwo(), asked: TextRecord[] = [];
      changeOnDisk(OWN, holding('你好'));
      await window.text.change(asDocument(document), record => {
        asked.push(record);
        return record;
      });
      assert.deepStrictEqual(asked, [RECORD]);
    });
  });

  describe('the last font', () => {
    const LINES = ['#include lark.text.lua', TEXT, '#include ./lark.text.lua', 'x=1', '#include lib.lua'];
    const cart = cartText([['__lua__', LINES]]), without = cartText([['__lua__', [TEXT, 'x=1', '#include lib.lua']]]);

    it('goes with every line that includes the file, and both files stay, with the mark in the record that the fonts were taken away', async () => {
      const game = gameOf(15500 - bytesAdded('你好'), [TEXT]), { lua: code, data } = holdingBeside('你好');
      for (const [text, left, file, beside] of [[cart, without, holding('你好'), undefined], [lua(...game), bare(...game), code, data]] as const) {
        const { window, document } = await started({ 'lark.p8': text, 'lark.text.lua': file, ...(beside === undefined ? {} : { 'lark.text.p8': beside }) });
        const change = made(await window.text.change(asDocument(document), none));
        assert.deepStrictEqual([texts(), document.getText(), document.isDirty], [[left, marked(file), beside], left, false]);
        assert.deepStrictEqual([change.before, change.after, change.include, window.marks, window.text.holds(change)],
          [RECORD, undefined, { kind: 'removed' }, [TAKEN], true]);
        await clock.tick(1000);
        assert.deepStrictEqual([changesSince(), texts()], [['lark.text.lua'], [left, marked(file), beside]]);
        close(window);
      }
    });

    it('leaves the files to the next first font of the cart, which writes over them', async () => {
      const game = gameOf(15500 - bytesAdded('你好'), [TEXT]), inCode = (record: TextRecord) => [holding('你好', record), undefined];
      for (const [lines, form] of [[[TEXT], inCode], [game, (record: TextRecord) => Object.values(holdingBeside('你好', false, record))]] as const) {
        const [file, beside] = form(RECORD);
        const { window, document } = await started({ 'lark.p8': lua(...lines), 'lark.text.lua': file!, ...(beside === undefined ? {} : { 'lark.text.p8': beside }) });
        made(await window.text.change(asDocument(document), none));
        changesSince();
        const again = made(await add(window, document, '/fonts/sample-10.bdf', TEN));
        assert.deepStrictEqual([uriOf(again.file).path.replace(/\\/g, '/'), again.include, texts()],
          [OWN.path, { kind: 'added', line: 5 }, [lua(...lines), ...form(recordOf(TEN))]]);
        close(window);
      }
    });

    it('leaves the files where another cart uses them, without the characters of this one', async () => {
      const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark-2.p8': lua('print("世")'), 'lark.text.lua': holding('你好世') });
      const change = made(await window.text.change(asDocument(document), none));
      await clock.tick(1000);
      assert.deepStrictEqual([texts(), window.text.holds(change)], [[bare(TEXT), holding('世'), undefined], true]);
      // Another record in the file that is still there, as git puts it there.
      changeOnDisk(OWN, holding('世', two));
      await clock.tick(300);
      assert.equal(window.text.holds(change), false);
    });

    it('leaves the files for a PICO-8 that holds the cart, before and after the save of a document that had unsaved changes', async () => {
      const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark.text.lua': holding('你好') });
      type(document, lua(TEXT, 'x=1'));
      const change = made(await window.text.change(asDocument(document), none));
      await clock.tick(1000);
      assert.deepStrictEqual([document.getText(), document.isDirty, texts(), changesSince()],
        [bare(TEXT, 'x=1'), true, [lua(TEXT), marked(holding('你好')), undefined], ['lark.text.lua']]);
      await saveDocument(document);
      await clock.tick(1000);
      assert.deepStrictEqual([texts(), changesSince(), window.text.holds(change), window.marks],
        [[bare(TEXT, 'x=1'), marked(holding('你好')), undefined], [], true, [TAKEN]]);
      assert.equal(await window.text.undo(asDocument(document), change), undefined);
      assert.deepStrictEqual(texts(), [lua(TEXT, 'x=1'), holding('你好'), undefined]);
    });

    it('leaves everything where VS Code does not make the edit', async () => {
      const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark.text.lua': holding('你好') });
      host.applyResult = false;
      assert.deepStrictEqual([await window.text.change(asDocument(document), none), texts(), changesSince(), window.marks],
        [{ refusal: { kind: 'notApplied' } }, [lua(TEXT), holding('你好'), undefined], [], []]);
    });
  });

  describe('a font that is not found', () => {
    // Neither sample-10 nor the other font is in the project, and no store knows their ids.
    const entry = (code: number, name: string, id: string) => ({ code, file: `fonts/${name}`, id });
    const one: TextRecord = { fonts: [RECORD.fonts[0], { ...entry(2, 'sample-10.bdf', TEN.id), only: true }], default: 1 };
    const both: TextRecord = { fonts: [RECORD.fonts[0], entry(2, 'sample-10.bdf', TEN.id), entry(3, 'gone.bdf', 'ffffffff')], default: 1 };
    // The text of a file that was made when they were there, with another record.
    const there: TextRecord = { ...both, fonts: both.fonts.map(font => (font.code === 3 ? { ...font, id: EIGHT.id } : font)) };
    const withRecord = (record: TextRecord) => holding('你', there).replace(recordLine(there), recordLine(record));

    it('refuses a change that leaves it there, with its name, and writes nothing', async () => {
      const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark.text.lua': holding('你', one) });
      const refused = [await add(window, document, '/fonts/sample-8.bdf', EIGHT), await window.text.change(asDocument(document), withoutCode(1)),
        await window.text.change(asDocument(document), record => ({ ...record, default: 2 }))];
      assert.deepStrictEqual([refused, texts(), changesSince()],
        [Array.from({ length: 3 }, () => ({ notFound: 'sample-10.bdf' })), [lua(TEXT), holding('你', one), undefined], []]);
    });

    it('can be taken away', async () => {
      const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark.text.lua': holding('你', one) });
      const change = made(await window.text.change(asDocument(document), withoutCode(2)));
      assert.deepStrictEqual([change.after, textAt(OWN)], [RECORD, holding('你好')]);
      // Its glyphs cannot be drawn again, so the Undo puts the file back as it was.
      assert.deepStrictEqual([window.text.holds(change), await window.text.undo(asDocument(document), change), textAt(OWN)], [true, undefined, holding('你', one)]);
    });

    it('gives its place, code and restriction to a font of its file name', async () => {
      const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark.text.lua': holding('你', one) });
      const change = made(await add(window, document, '/other/sample-10.bdf', EIGHT));
      const next: TextRecord = { fonts: [RECORD.fonts[0], { code: 2, file: 'sample-10.bdf', id: EIGHT.id, only: true }], default: 1 };
      assert.deepStrictEqual([change.after, textAt(OWN)], [next, holding('你好', next)]);
      // Taken back it is missing again, until the right file is added.
      assert.equal(await window.text.undo(asDocument(document), change), undefined);
      const undone = textAt(OWN), [, missing] = (await window.text.shown(uriOf(A), document.getText())).fonts;
      await clock.tick(2000);
      assert.deepStrictEqual([undone, textAt(OWN), missing, window.text.holds(change)],
        [holding('你', one), holding('你', one), { code: 2, name: 'sample-10.bdf', only: true, missing: [] }, false]);
      assert.equal(await add(window, document, '/right/sample-10.bdf', TEN), undefined);
      await clock.tick(0);
      assert.equal(textAt(OWN), holding('你好', one));
    });

    it('leaves a file that the developer puts in the place of the generated one while the record alone is changed', async () => {
      const byHand = '-- written by hand\nx=1\n', { writing } = host;
      let puts = 0;
      for (let nth = 1, isPut = true; isPut; nth++) {
        const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark.text.lua': withRecord(both) });
        let reads = 0;
        isPut = false;
        // At each reading of what the store knows, one after the other.
        host.reading = file => {
          if (!file.path.startsWith('/storage/fontPaths/') || ++reads !== nth) return;
          disk.set(OWN.toString(), encode(byHand));
          isPut = true;
          puts++;
        };
        await window.text.change(asDocument(document), withoutCode(3));
        host.reading = () => undefined;
        if (isPut) assert.equal(textAt(OWN), byHand, `${nth}`);
        host.writing = writing;
        close(window);
      }
      assert.ok(puts > 0);
    });

    it('can be taken away or replaced where another one is not found either, with the record alone', async () => {
      const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark.text.lua': withRecord(both) });
      const first = made(await window.text.change(asDocument(document), withoutCode(3))), rest: TextRecord = { fonts: both.fonts.slice(0, 2), default: 1 };
      assert.deepStrictEqual([first.after, textAt(OWN), window.text.holds(first)], [rest, withRecord(rest), true]);
      assert.deepStrictEqual([await window.text.undo(asDocument(document), first), textAt(OWN)], [undefined, withRecord(both)]);
      const replaced: TextRecord = { fonts: [both.fonts[0], { code: 2, file: 'sample-10.bdf', id: EIGHT.id }, both.fonts[2]], default: 1 };
      assert.deepStrictEqual([made(await add(window, document, '/other/sample-10.bdf', EIGHT)).after, textAt(OWN)], [replaced, withRecord(replaced)]);
      const last = made(await window.text.change(asDocument(document), withoutCode(3))), now: TextRecord = { fonts: replaced.fonts.slice(0, 2), default: 1 };
      assert.deepStrictEqual([last.after, textAt(OWN)], [now, holding('你好', now)]);
    });

    it('is found again in every cart once its file is added to one from anywhere, which changes no record', async () => {
      const other = cartText([['__lua__', ['#include menu.text.lua', 'print("世界")']]]), menu = stubUri('/ws/menu.text.lua');
      const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark.text.lua': holding('你', one), 'menu.p8': other, 'menu.text.lua': holding('世', one) });
      assert.equal(await add(window, document, '/other/ten.bdf', TEN), undefined);
      await clock.tick(0);
      assert.deepStrictEqual([textAt(OWN), textAt(menu)], [holding('你好', one), holding('世界', one)]);
    });
  });

  describe('taken back', () => {
    const undone = async (window: Window, document: Document, change: FontChange) => {
      assert.equal(window.text.holds(change), true);
      assert.equal(await window.text.undo(asDocument(document), change), undefined);
      assert.equal(window.text.holds(change), false);
      const now = texts();
      await clock.tick(1000);
      assert.deepStrictEqual(texts(), now);
      return now;
    };

    it('the first font goes with its line and leaves its file, saved or left unsaved as the document was', async () => {
      const { window, document } = await started({ 'lark.p8': bare(TEXT) });
      const change = made(await add(window, document, '/fonts/sample-12.bdf'));
      const clean = [await undone(window, document, change), document.isDirty, window.marks.splice(0)];
      type(document, bare(TEXT, 'x=1'));
      const dirty = await undone(window, document, made(await add(window, document, '/fonts/sample-12.bdf')));
      assert.deepStrictEqual([clean, dirty, document.getText(), document.isDirty, window.marks], [[[bare(TEXT), marked(holding('你好')), undefined], false, [PLACED, TAKEN]],
        [bare(TEXT), marked(holding('你好')), undefined], bare(TEXT, 'x=1'), true, [PLACED, TAKEN]]);
    });

    it('the first font leaves the files where a copy of the cart has come to use them', async () => {
      const { window, document } = await started({ 'lark.p8': bare(TEXT) }), change = made(await add(window, document, '/fonts/sample-12.bdf'));
      writeCart(window, B, lua('print("世")'));
      await clock.tick(0);
      assert.equal(await window.text.undo(asDocument(document), change), undefined);
      await clock.tick(1000);
      assert.deepStrictEqual(texts(), [bare(TEXT), holding('世'), undefined]);
    });

    it('another font gives the file as it was, to which the next step adds what the code wants since', async () => {
      const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark-2.p8': lua('x=1'), 'lark.text.lua': holding('你好') });
      const change = made(await add(window, document, '/fonts/sample-10.bdf', TEN));
      writeCart(window, B, lua('print("世")'));
      await clock.tick(0);
      const added = textAt(OWN), refused = await window.text.undo(asDocument(document), change), undone = textAt(OWN);
      await clock.tick(1000);
      assert.deepStrictEqual([added, refused, undone, textAt(OWN), document.version], [holding('你好世', two), undefined, holding('你好'), holding('你好世'), 1]);
    });

    it('each change gives the files back as they were, also those that hold more than the cart wants', async () => {
      const FONTS = ['/fonts/sample-12.bdf', '/fonts/sample-10.bdf'], changed = (next: (record: TextRecord) => TextRecord | undefined) =>
        (window: Window, document: Document) => window.text.change(asDocument(document), next);
      const kinds: [string, TextRecord, (window: Window, document: Document) => ReturnType<Window['text']['add']>][] = [
        ['another font', RECORD, (window, document) => add(window, document, '/fonts/sample-10.bdf')],
        ['the default', two, changed(record => ({ ...record, default: 2 }))],
        ['a restriction', two, changed(({ fonts, ...record }) => ({ ...record, fonts: [{ ...fonts[0], only: true }, fonts[1]] }))],
        ['one of two fonts removed', two, changed(withoutCode(1))],
        ['the last font removed', RECORD, changed(none)],
      ];
      putFont(TEN, '/fonts/sample-10.bdf');
      for (const [name, record, run] of kinds) {
        for (const { lua: code, data } of [{ lua: holding('你好世界', record), data: undefined }, holdingBeside('你好世界', true, record)]) {
          const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark.text.lua': code, ...(data === undefined ? {} : { 'lark.text.p8': data }) }, await windowOn(FONTS));
          const before = texts(), change = made(await run(window, document));
          await clock.tick(1000);
          assert.notDeepStrictEqual(texts(), before, name);
          assert.deepStrictEqual([await undone(window, document, change), document.isDirty], [[lua(TEXT), code, data], false], name);
          close(window);
          for (const file of [OWN, DATA]) disk.delete(file.toString());
        }
      }
    });

    it('the first font leaves its file, and what PICO-8 needs to save the cart with its line under another name, beside it or elsewhere', async () => {
      for (const folder of ['/ws', '/ws/other']) {
        const { window, document } = await started({ 'lark.p8': bare(TEXT) });
        const change = made(await add(window, document, '/fonts/sample-12.bdf'));
        assert.equal(await window.text.undo(asDocument(document), change), undefined);
        await clock.tick(3000);
        const left = texts(), other = await windowOn([]), saved = stubUri(`${folder}/lark2.p8`);
        for (const told of [window, other]) writeCart(told, saved, lua(TEXT));
        await clock.tick(1000);
        // The file beside the cart keeps the mark, and one made elsewhere has the record that is remembered.
        assert.deepStrictEqual([left, textAt(stubUri(`${folder}/lark.text.lua`))],
          [[bare(TEXT), marked(holding('你好')), undefined], folder === '/ws' ? marked(holding('你好')) : holding('你好')], folder);
        other.text.dispose();
        close(window);
        for (const file of [saved, OWN]) disk.delete(file.toString());
      }
    });

    it('the last font comes back with every line where it stood, beside the files that stayed', async () => {
      const LINES = ['#include lark.text.lua', TEXT, '#include ./lark.text.lua', 'x=1'], crlf = cartText([['__lua__', LINES]]).replace(/\n/g, '\r\n');
      const game = gameOf(15500 - bytesAdded('你好'), [TEXT]), { lua: code, data } = holdingBeside('你好');
      for (const [text, ...files] of [[crlf, holding('你好', RECORD, '\r\n'), undefined], [lua(...game), code, data]] as const) {
        const { window, document } = await started({ 'lark.p8': text, 'lark.text.lua': files[0], ...(files[1] === undefined ? {} : { 'lark.text.p8': files[1] }) });
        const change = made(await window.text.change(asDocument(document), none));
        changesSince();
        assert.deepStrictEqual([await undone(window, document, change), document.isDirty, window.marks], [[text, ...files], false, [TAKEN, PLACED]]);
        // The record without the mark.
        assert.deepStrictEqual(changesSince(), ['lark.text.lua']);
        close(window);
      }
    });

    it('is refused and changes nothing where VS Code does not make the edit', async () => {
      const { window, document } = await started({ 'lark.p8': bare(TEXT) }), change = made(await add(window, document, '/fonts/sample-12.bdf'));
      host.applyResult = false;
      const refused = [await window.text.undo(asDocument(document), change), texts()];
      host.applyResult = true;
      await undone(window, document, change);
      const again = made(await add(window, document, '/fonts/sample-12.bdf')), last = made(await window.text.change(asDocument(document), none));
      host.applyResult = false;
      assert.deepStrictEqual([refused, await window.text.undo(asDocument(document), last), texts(), window.text.holds(last), window.text.holds(again)],
        [[{ refusal: { kind: 'notApplied' } }, [lua(TEXT), holding('你好'), undefined]], { refusal: { kind: 'notApplied' } }, [bare(TEXT), marked(holding('你好')), undefined], true, false]);
    });

    it('is refused where the document or the record is another since, which holds tells', async () => {
      const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark.text.lua': holding('你好') });
      const isAnother = { refusal: { kind: 'changedMeanwhile', file: A.toString() } };
      const first = made(await add(window, document, '/fonts/sample-10.bdf', TEN));
      const second = made(await window.text.change(asDocument(document), record => ({ ...record, default: 2 })));
      const holds = [window.text.holds(first), window.text.holds(second)];
      // git puts a file with another record there, of which the service knows once it has looked.
      changeOnDisk(OWN, holding('你好'));
      const refused = await window.text.undo(asDocument(document), second);
      await clock.tick(300);
      assert.deepStrictEqual([holds, refused, textAt(OWN), window.text.holds(second)], [[false, true], isAnother, holding('你好'), false]);
      const third = made(await add(window, document, '/fonts/sample-10.bdf'));
      type(document, lua(TEXT, 'x=1'));
      assert.deepStrictEqual([window.text.holds(third), await window.text.undo(asDocument(document), third)], [false, isAnother]);
    });

    it('leaves a file that the developer wrote in the place of the generated one', async () => {
      const { window, document } = await started({ 'lark.p8': bare(TEXT) });
      const change = made(await add(window, document, '/fonts/sample-12.bdf')), byHand = '-- the text of the game\n';
      changeOnDisk(OWN, byHand);
      const refused = await window.text.undo(asDocument(document), change);
      await clock.tick(300);
      const later = await window.text.undo(asDocument(document), change);
      assert.deepStrictEqual([refused, later, texts()],
        [...Array.from({ length: 2 }, () => ({ refusal: { kind: 'changedMeanwhile', file: A.toString() } })), [lua(TEXT), byHand, undefined]]);
    });

    it('works where VS Code took spaces off the ends of lines as it saved the document, and not where the save changed more', async () => {
      const spaced = bare(`${TEXT}  `, '\tx=1 \t', ''), tidy = (text: string) => text.replace(/[ \t]+$/gm, '');
      for (const [tidied, works] of [[tidy, true], [(text: string) => tidy(text).replace('x=1', 'x = 1'), false]] as const) {
        const { window, document } = await started({ 'lark.p8': spaced });
        document.save = async () => {
          if (tidied(document.getText()) !== document.getText()) type(document, tidied(document.getText()));
          saveDocument(document);
          return true;
        };
        const change = made(await add(window, document, '/fonts/sample-12.bdf'));
        assert.equal(window.text.holds(change), works);
        if (works) assert.deepStrictEqual(await undone(window, document, change), [tidy(spaced), marked(holding('你好')), undefined]);
        close(window);
      }
    });
  });

  // m7 review F2: a cart's own file lies in its folder under the cart's name, with or without a number; any other that its line
  // names is another cart's, also where no other cart includes it now.
  describe('of a copy that includes the file of another cart', () => {
    const COPY = stubUri('/ws/lark-2.text.lua'), copied = lua('print("世界")'), renamed = copied.replace('lark.text.lua', 'lark-2.text.lua');
    const removedFrom = (text: string, record: TextRecord) => text.replace(recordLine(record), recordLine({ ...record, removed: true }));

    it('give it a file of its own, which its line then names, and leave the file of the other cart as it was', async () => {
      const others: Record<string, string>[] = [{ 'lark.p8': lua(TEXT), 'lark.text.lua': holding('你好世界') }, { 'lark.text.lua': holding('世界') }];
      for (const [k, files] of others.entries()) {
        const { window, document: copy } = await started({ ...files, 'lark-2.p8': copied }, undefined, B), old = textAt(OWN);
        const change = made(await add(window, copy, '/fonts/sample-10.bdf', TEN));
        assert.deepStrictEqual([copy.getText(), textAt(B), copy.isDirty, textAt(COPY), textAt(OWN)], [renamed, renamed, false, holding('世界', two), old], `${k}`);
        assert.deepStrictEqual([uriOf(change.file).path.replace(/\\/g, '/'), change.before, change.after, change.include, window.marks],
          [COPY.path, RECORD, two, undefined, [[B.path, 'lark-2.text.lua', true, 'lark.text.lua']]], `${k}`);
        // A PICO-8 that had the copy runs it with the line before, so the file of the other cart keeps the copy's characters until
        // the mark of the line goes, and then the follow takes them out, where that cart still uses the file (Ruling 12).
        await clock.tick(1000);
        const held = [textAt(OWN), textAt(COPY), window.text.holds(change)];
        window.letGo(B);
        await clock.tick(1000);
        assert.deepStrictEqual([held, textAt(OWN), textAt(COPY)], [[old, holding('世界', two), true], k === 0 ? holding('你好') : old, holding('世界', two)], `${k}`);
        close(window);
        for (const file of [A, B, OWN, COPY]) disk.delete(file.toString());
      }
    });

    it('count for the file of the other cart with its strings of the split while the mark holds, and take a later character into its own file alone', async () => {
      const { window, document: copy } = await started({ 'lark.p8': lua(TEXT), 'lark-2.p8': copied, 'lark.text.lua': holding('你好世界') }, undefined, B);
      made(await add(window, copy, '/fonts/sample-10.bdf', TEN));
      await clock.tick(1000);
      // The copy takes a character after the split, and then the file of the other cart takes a step (Ruling 14).
      type(copy, renamed.replace('世界', '世界国'));
      await saveDocument(copy);
      await clock.tick(1000);
      writeCart(window, A, lua(TEXT, 'x=1'));
      await clock.tick(1000);
      const held = [textAt(OWN), textAt(COPY)];
      window.letGo(B);
      await clock.tick(1000);
      assert.deepStrictEqual([held, textAt(OWN)], [[holding('你好世界'), holding('世界国', two)], holding('你好')]);
    });

    it('give it back the name of the file of the other cart with the Undo, which leaves its own file as the Undo of a first font does', async () => {
      const { window, document: copy } = await started({ 'lark.p8': lua(TEXT), 'lark-2.p8': copied, 'lark.text.lua': holding('你好世界') }, undefined, B);
      const change = made(await add(window, copy, '/fonts/sample-10.bdf', TEN));
      await clock.tick(1000);
      assert.equal(await window.text.undo(asDocument(copy), change), undefined);
      await clock.tick(1000);
      assert.deepStrictEqual([copy.getText(), textAt(B), textAt(OWN), textAt(COPY), window.marks.at(-1), window.text.holds(change)],
        [copied, copied, holding('你好世界'), removedFrom(holding('世界', two), two), [B.path, 'lark.text.lua', true, 'lark-2.text.lua'], false]);
    });

    it('name the fonts in its own file by their paths from its folder, where the file of the other cart lies in another', async () => {
      putFont(TEN, '/ws/fonts/sample-10.bdf');
      const record: TextRecord = { fonts: [{ code: 1, file: 'fonts/sample-10.bdf', id: TEN.id }], default: 1 };
      const level = stubUri('/ws/levels/lark.p8'), own = stubUri('/ws/levels/lark.text.lua'), text = cartText([['__lua__', ['#include ../lark.text.lua', TEXT]]]);
      const { window, document } = await started({ 'levels/lark.p8': text, 'lark.text.lua': holding(CHARACTERS, record) }, await windowOn(['/ws/fonts/sample-10.bdf']), level);
      const change = made(await add(window, document, '/fonts/sample-12.bdf'));
      const next: TextRecord = { fonts: [{ code: 1, file: '../fonts/sample-10.bdf', id: TEN.id }, { code: 2, file: 'sample-12.bdf', id: TWELVE.id }], default: 1 };
      assert.deepStrictEqual([document.getText(), change.after, textAt(own), textAt(OWN)],
        [text.replace('../lark.text.lua', 'lark.text.lua'), next, holding(CHARACTERS, next), holding(CHARACTERS, record)]);
    });

    it('give it the glyphs of the file of the other cart, in the form in the code, where its record alone changes as a font is not found', async () => {
      // Neither sample-10 nor gone.bdf is found; the file was made where they were, its data beside it.
      const entry = (code: number, name: string, id: string) => ({ code, file: `fonts/${name}`, id });
      const both: TextRecord = { fonts: [RECORD.fonts[0], entry(2, 'sample-10.bdf', TEN.id), entry(3, 'gone.bdf', 'ffffffff')], default: 1 };
      const drawn: TextRecord = { ...both, fonts: both.fonts.map(font => (font.code === 3 ? { ...font, id: EIGHT.id } : font)) };
      const rest: TextRecord = { fonts: both.fonts.slice(0, 2), default: 1 }, { lua: code, data } = holdingBeside('世界', false, drawn);
      const shared = code.replace(recordLine(drawn), recordLine(both));
      const { window, document: copy } = await started({ 'lark-2.p8': copied, 'lark.text.lua': shared, 'lark.text.p8': data }, undefined, B);
      made(await window.text.change(asDocument(copy), withoutCode(3)));
      assert.deepStrictEqual([copy.getText(), textAt(COPY), textAt(stubUri('/ws/lark-2.text.p8')), textAt(OWN), textAt(DATA)],
        [renamed, holding('世界', drawn).replace(recordLine(drawn), recordLine(rest)), undefined, shared, data]);
    });

    it('count a numbered file as the own file of the cart of its name without the number where that cart is there, and not of the other one', async () => {
      // PICO-8 saved lark-2.p8, which has lark-2.text.lua as its own, under the name lark.p8 too (Ruling 13).
      const named = (text: string) => text.replace('lark.text.lua', 'lark-2.text.lua'), second = named(copied);
      const { window, document } = await started({ 'lark.p8': named(lua(TEXT)), 'lark-2.p8': second, 'lark-2.text.lua': holding('你好世界') });
      // lark.p8 is the copy, which gets a file of its own.
      const split = made(await add(window, document, '/fonts/sample-10.bdf', TEN));
      const first = [uriOf(split.file).path.replace(/\\/g, '/'), document.getText(), textAt(OWN), textAt(COPY)];
      // lark-2.p8 changes its own file.
      const owner = made(await add(window, opened(B), '/fonts/sample-8.bdf', EIGHT));
      assert.deepStrictEqual([first, uriOf(owner.file).path.replace(/\\/g, '/'), textAt(B), textAt(COPY), textAt(stubUri('/ws/lark-2-2.text.lua'))],
        [[OWN.path, lua(TEXT), holding('你好', two), holding('你好世界')], COPY.path, second, holding('你好世界', recordOf(TWELVE, EIGHT)), undefined]);
    });

    it('take its last font out with its line alone, and leave the file of the other cart without a mark, also where no other cart includes it now', async () => {
      const { window, document: copy } = await started({ 'lark-2.p8': copied, 'lark.text.lua': holding('世界') }, undefined, B);
      const change = made(await window.text.change(asDocument(copy), none));
      await clock.tick(1000);
      assert.deepStrictEqual([copy.getText(), textAt(OWN), textAt(COPY), change.include, window.text.holds(change)],
        [bare('print("世界")'), holding('世界'), undefined, { kind: 'removed' }, true]);
    });

    it('put its line back alone with the Undo of that, whatever the file of the other cart holds by then', async () => {
      const { window, document: copy } = await started({ 'lark-2.p8': copied, 'lark.text.lua': holding('世界') }, undefined, B);
      const change = made(await window.text.change(asDocument(copy), none));
      // The other cart takes another font meanwhile.
      changeOnDisk(OWN, holding('世界', two));
      await clock.tick(1000);
      const holds = window.text.holds(change);
      assert.deepStrictEqual([holds, await window.text.undo(asDocument(copy), change), copy.getText(), textAt(OWN), window.marks.at(-1)],
        [true, undefined, copied, holding('世界', two), [B.path, 'lark.text.lua', true]]);
    });
  });

  it('run one after the other, also with the steps of the follow', async () => {
    const { window, document } = await started({ 'lark.p8': bare(TEXT) });
    putFont(TEN, '/fonts/sample-10.bdf');
    const [twelve, ten] = [await window.fonts.add(uriOf('/fonts/sample-12.bdf')), await window.fonts.add(uriOf('/fonts/sample-10.bdf'))] as FoundFont[];
    await Promise.all([
      window.text.add(asDocument(document), uriOf('/fonts/sample-12.bdf'), twelve), window.text.add(asDocument(document), uriOf('/fonts/sample-10.bdf'), ten),
      window.text.inStep(uriOf(A)), window.text.change(asDocument(document), record => ({ ...record, default: 2 })),
    ]);
    assert.deepStrictEqual(texts(), [lua(TEXT), holding('你好', { ...two, default: 2 }), undefined]);
  });

  it('start from the file as it is where another program writes it meanwhile', async () => {
    putFont(TEN, '/fonts/sample-10.bdf');
    putFont(EIGHT, '/fonts/sample-8.bdf');
    for (const count of [2, 3]) {
      const { window, document } = await started({ 'lark.p8': lua(TEXT), 'lark.text.lua': holding('你好') });
      const [, font] = [await window.fonts.add(uriOf('/fonts/sample-10.bdf')), await window.fonts.add(uriOf('/fonts/sample-8.bdf'))] as FoundFont[];
      let reads = 0;
      host.reading = file => {
        // Between one reading of the file and the next.
        if (file.path === OWN.path && ++reads === count) disk.set(OWN.toString(), encode(holding('你好', two)));
      };
      const { before, after } = made(await window.text.add(asDocument(document), uriOf('/fonts/sample-8.bdf'), font));
      assert.deepStrictEqual([before, after!.fonts.map(({ id }) => id), textAt(OWN)], [two, [TWELVE.id, TEN.id, EIGHT.id], holding('你好', after)], `${count}`);
      host.reading = () => undefined;
      close(window);
    }
  });
});
