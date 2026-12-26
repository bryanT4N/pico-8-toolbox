// The stub goes first, so that the glue below finds it in place of the vscode module.
import { closeDocument, disk, host, saveDocument, stubUri, textDocument } from './vscodeStub';
import * as assert from 'assert';
import type * as vscode from 'vscode';
import type { TextRecord } from '../src/text/generated';
import type { FoundFont } from '../src/view/fontStore';
import type { FontChange } from '../src/view/textFiles';
import { cartText } from './helpers';
import {
  changesSince, holding, logged, lua, opened, putFont, putText, RECORD, recordOf, TEN, textAt, textHooks, TWELVE, type, uriOf, Window, windowOn, writeCart,
} from './textHarness';

const A = stubUri('/ws/lark.p8'), OWN = stubUri('/ws/lark.text.lua');
const CODE = 'print("你好")', SPEECH = '/ws/texts/speech.json';
const naming = (record: TextRecord, ...texts: string[]): TextRecord => ({ ...record, texts });

describe('the text files of a cart', () => {
  const clock = textHooks();
  type Document = ReturnType<typeof textDocument>;
  const asDocument = (document: Document) => document as unknown as vscode.TextDocument;

  // A window with the cart open, whose generated file has this record and holds these characters, once its first step has passed.
  async function started(characters: string, record = RECORD, code = CODE): Promise<{ window: Window; document: Document }> {
    putText(A.path, lua(code));
    putText(OWN.path, holding(characters, record));
    const window = await windowOn();
    window.tell(A);
    await clock.tick(300);
    changesSince();
    return { window, document: opened(A) };
  }
  const added = async (window: Window, document: Document, ...files: string[]) => (await window.text.addTexts(asDocument(document), files.map(uriOf))).made;
  function made(change: Awaited<ReturnType<typeof added>>): FontChange {
    if (change === undefined || !('edit' in change)) throw new Error(`no change: ${JSON.stringify(change)}`);
    return change;
  }
  const without = (name: string) => (record: TextRecord): TextRecord => {
    const { texts, ...others } = record, left = texts!.filter(other => other !== name);
    return left.length === 0 ? others : { ...others, texts: left };
  };

  it('are named in the record of the generated file, which holds their characters from then on, and no more once they are taken off it', async () => {
    putText(SPEECH, '{"first": "世界", "second": "\\u4e2d\\u56fd"}\n');
    putText('/ws/credits.txt', '开当\r\n得戏\r\n');
    const { window, document } = await started('你好');
    const change = made(await added(window, document, SPEECH, '/ws/credits.txt')), record = naming(RECORD, 'credits.txt', 'texts/speech.json');
    assert.deepStrictEqual([change.before, change.after, textAt(OWN), textAt(A)], [RECORD, naming(RECORD, 'texts/speech.json', 'credits.txt'), holding('你好世界中国开当得戏', record), lua(CODE)]);
    assert.equal(await added(window, document, SPEECH), undefined);
    const removal = made(await window.text.change(asDocument(document), without('credits.txt'))), left = textAt(OWN);
    await window.text.undo(asDocument(document), removal);
    await clock.tick(3000);
    assert.deepStrictEqual([left, textAt(OWN)], [holding('你好世界中国', naming(RECORD, 'texts/speech.json')), holding('你好世界中国开当得戏', record)]);
    // The Undo of the first change leaves the file as it was.
    await window.text.change(asDocument(document), without('credits.txt'));
    await window.text.change(asDocument(document), without('texts/speech.json'));
    assert.equal(textAt(OWN), holding('你好'));
  });

  it('are none of a cart without a font, and never a generated file', async () => {
    putText(SPEECH, '"世界"');
    putText(A.path, cartText([['__lua__', ['-- lark', CODE]]]));
    const window = await windowOn(), document = opened(A);
    assert.deepStrictEqual([await added(window, document, SPEECH), textAt(OWN)], [undefined, undefined]);
    closeDocument(document);
    const { window: other, document: cart } = await started('你好');
    assert.deepStrictEqual([await added(other, cart, OWN.path), textAt(OWN)], [undefined, holding('你好')]);
  });

  it('are added but for those that are not UTF-8 or cannot be read', async () => {
    putText(SPEECH, '\ufeff"世"');
    putText('/ws/gb.txt', new Uint8Array([0xca, 0xc0, 0xbd, 0xe7]));
    const { window, document } = await started('你好'), files = [SPEECH, '/ws/gb.txt', '/ws/gone.txt'].map(uriOf);
    const { made: change, faults } = await window.text.addTexts(asDocument(document), files);
    assert.deepStrictEqual([made(change).after!.texts, [...faults]], [['texts/speech.json'], [[files[1].fsPath, 'notUtf8'], [files[2].fsPath, 'unreadable']]]);
    assert.equal(textAt(OWN), holding('你好世', naming(RECORD, 'texts/speech.json')));
    assert.equal((await window.text.addTexts(asDocument(document), files)).made, undefined);
  });

  it('take the place of one of their name that is not found, as where it was moved, and of no other', async () => {
    putText(SPEECH, '"世"');
    putText('/ws/credits.txt', '开');
    const before = naming(RECORD, 'credits.txt', 'texts/speech.json'), { window, document } = await started('你好世开', before);
    putText('/ws/speech.json', '"界"');
    made(await added(window, document, '/ws/speech.json'));
    const both = textAt(OWN);
    putText(SPEECH, undefined);
    putText('/ws/speech.json', undefined);
    putText('/ws/credits.txt', undefined);
    putText('/ws/story/speech.json', '"中"');
    const change = made(await added(window, document, '/ws/story/speech.json')), after = naming(RECORD, 'credits.txt', 'story/speech.json');
    // The credits are still not found, so nothing goes.
    assert.deepStrictEqual([both, textAt(OWN)], [holding('你好世开界', naming(before, 'credits.txt', 'speech.json', 'texts/speech.json')), holding('你好世开界中', after)]);
    putText('/ws/credits.txt', '国');
    await clock.tick(3000);
    const found = textAt(OWN);
    await window.text.undo(asDocument(document), change);
    assert.deepStrictEqual([found, textAt(OWN)?.includes('"texts":["credits.txt","speech.json","texts/speech.json"]')], [holding('你好中国', after), true]);
  });

  it('that are Lua want what their strings do, on the disk and in an editor, as the code of the cart does', async () => {
    const story = stubUri('/ws/story.lua'), code = (text: string) => `-- 界 in a note\nstory={中=1,\n [[世]],"\\^f1${text}"}\n`;
    putText(story.path, code('国'));
    const record = naming(RECORD, 'story.lua');
    await started('你好世国', record);
    const there = textAt(OWN);
    type(opened(story), code('大'));
    await clock.tick(300);
    assert.deepStrictEqual([there, textAt(OWN)], [holding('你好世国', record), holding('你好世国大', record)]);
    putText('/ws/gb.lua', new Uint8Array([0x22, 0xca, 0xc0, 0x22]));
    const { window, document } = await started('你好');
    assert.deepStrictEqual([...(await window.text.addTexts(asDocument(document), [uriOf('/ws/gb.lua')])).faults.values()], ['notUtf8']);
  });

  it('are shown by their names, each with where it lies and what is wrong with it, and are told again as that changes', async () => {
    const record = naming(RECORD, 'texts/part10.txt', 'texts/part9.txt', 'gone.txt'), gone = '/ws/gone.txt';
    for (const name of ['part9', 'part10']) putText(`/ws/texts/${name}.txt`, '世');
    putText(gone, '界');
    const { window } = await started('你好世界', record), told: string[] = [];
    window.text.onDidChange((cart: vscode.Uri) => told.push(cart.path));
    const shown = async () => (await window.text.shown(uriOf(A), textAt(A)!)).texts.map(({ file, name, path, fault }) => [file, name, path.replace(/\\/g, '/'), fault]);
    const rows = (fault?: string) => [
      ['gone.txt', 'gone.txt', gone, fault], ['texts/part9.txt', 'part9.txt', '/ws/texts/part9.txt', undefined], ['texts/part10.txt', 'part10.txt', '/ws/texts/part10.txt', undefined],
    ];
    assert.deepStrictEqual(await shown(), rows());
    for (const [change, fault] of [[() => putText(gone, undefined), 'notFound'], [() => putText(gone, new Uint8Array([0xca, 0xc0])), 'notUtf8'], [() => putText(gone, '界'), undefined]] as const) {
      change();
      await clock.tick(2300);
      assert.deepStrictEqual([await shown(), told.splice(0)], [rows(fault), [A.path]], `${fault}`);
    }
  });

  it('are shown also where a font is not found', async () => {
    putText(SPEECH, '"世"');
    putText(A.path, lua(CODE));
    putText(OWN.path, holding('你好世', naming(RECORD, 'texts/speech.json')));
    const window = await windowOn([]);
    window.tell(A);
    await clock.tick(300);
    const { fonts, texts } = await window.text.shown(uriOf(A), textAt(A)!);
    assert.deepStrictEqual([fonts.map(({ size }) => size), texts.map(({ file, name, fault }) => [file, name, fault])], [[undefined], [['texts/speech.json', 'speech.json', undefined]]]);
  });

  it('ask for characters that no font has as the code does, until the file is not found', async () => {
    putText(SPEECH, '"世😀"');
    const { window } = await started('你好世', naming(RECORD, 'texts/speech.json')), missing = async () => (await window.text.shown(uriOf(A), textAt(A)!)).fonts.map(font => font.missing);
    const there = await missing();
    putText(SPEECH, undefined);
    await clock.tick(2300);
    assert.deepStrictEqual([there, await missing(), textAt(OWN)], [[['😀']], [[]], holding('你好世', naming(RECORD, 'texts/speech.json'))]);
  });

  it('are followed as they are typed into, saved, closed without a save, and written by another program', async () => {
    const record = naming(RECORD, 'texts/speech.json'), texts: (string | undefined)[] = [];
    putText(SPEECH, '"世"');
    await started('你好世', record);
    const speech = opened(stubUri(SPEECH)), after = async (ms: number) => {
      await clock.tick(ms);
      texts.push(textAt(OWN));
    };
    type(speech, '"界"');
    await after(300);
    await saveDocument(speech, () => host.mtimes.set(speech.uri.toString(), 1000));
    await after(0);
    type(speech, '"界中"');
    await after(300);
    speech.isDirty = false;
    closeDocument(speech);
    await after(300);
    putText(SPEECH, '"国大"');
    await after(2300);
    // What another program takes out stays until a person changes something, as with the code.
    putText(SPEECH, '"国"');
    await after(2300);
    type(opened(stubUri(SPEECH)), '"国。"');
    await after(300);
    // While it is not saved, what is on the disk counts too.
    assert.deepStrictEqual(texts, ['你好世界', '你好界', '你好界中', '你好界', '你好国大', '你好国大', '你好国。'].map(characters => holding(characters, record)));
  });

  it('that are not found, not UTF-8 or not to be read for a moment take nothing out of the file, whatever else changes', async () => {
    const record = naming(RECORD, 'texts/speech.json'), both = naming(recordOf(TWELVE, TEN), 'texts/speech.json');
    const faults: [string, () => void][] = [
      ['not found', () => putText(SPEECH, undefined)],
      ['not UTF-8', () => putText(SPEECH, new Uint8Array([0xca, 0xc0]))],
      ['not to be read', () => {
        putText(SPEECH, '"界"');
        host.reading = file => { if (file.path === SPEECH) throw new Error('in use'); };
      }],
    ];
    for (const [name, fault] of faults) {
      putText(SPEECH, '"世。"');
      const { window, document } = await started('你好世。', record);
      fault();
      await clock.tick(2300);
      const alone = textAt(OWN);
      type(document, lua('print("你好界")'));
      await clock.tick(300);
      const typed = textAt(OWN);
      putFont(TEN, '/fonts/sample-10.bdf');
      made(await window.text.add(asDocument(document), uriOf('/fonts/sample-10.bdf'), await window.fonts.add(uriOf('/fonts/sample-10.bdf')) as FoundFont));
      assert.deepStrictEqual([alone, typed, textAt(OWN)], [holding('你好世。', record), holding('你好界世。', record), holding('你好界世。', both)], name);
      // The export of the cart carries them as well.
      await saveDocument(document);
      await clock.tick(100);
      await window.text.inStep(uriOf(A), true);
      const own = [...await window.text.ownTexts(uriOf(A))].map(([, text]) => text);
      assert.deepStrictEqual(own, [holding('你好界世。', both)], name);
      host.reading = () => undefined;
      putText(SPEECH, '"中"');
      await clock.tick(3000);
      assert.equal(textAt(OWN), holding('你好界中', both), name);
      // One that was not to be read is in the log once.
      assert.deepStrictEqual(logged.splice(0).map(line => /speech\.json could not be read.*in use/.test(line)), name === 'not to be read' ? [true] : []);
      window.text.dispose();
      host.documents = [];
    }
  });

  it('stay with the cart where a person takes its last font away and adds another', async () => {
    const record = naming(RECORD, 'texts/speech.json');
    putText(SPEECH, '"世"');
    const { window, document } = await started('你好世', record);
    putFont(TEN, '/fonts/sample-10.bdf');
    made(await window.text.change(asDocument(document), () => undefined));
    made(await window.text.add(asDocument(document), uriOf('/fonts/sample-10.bdf'), await window.fonts.add(uriOf('/fonts/sample-10.bdf')) as FoundFont));
    assert.equal(textAt(OWN), holding('你好世', naming(recordOf(TEN), 'texts/speech.json')));
  });

  it('outside the project have their base name in the record, as the file may be published, and are found where they lie', async () => {
    putText('/home/me/story.txt', '世');
    const { window, document } = await started('你好'), record = naming(RECORD, 'story.txt');
    made(await added(window, document, '/home/me/story.txt'));
    const first = textAt(OWN);
    window.text.dispose();
    // Another window, as after a restart.
    const next = await windowOn();
    next.tell(A);
    putText('/home/me/story.txt', '世界');
    await clock.tick(300);
    assert.deepStrictEqual([first, textAt(OWN)], [holding('你好世', record), holding('你好世界', record)]);
    // One of that name in the folder of the cart takes its place.
    putText('/ws/story.txt', '中');
    made(await next.text.change(asDocument(document), without('story.txt')));
    made(await added(next, document, '/ws/story.txt'));
    assert.equal(textAt(OWN), holding('你好中', record));
  });

  it('go with the record to a cart that PICO-8 saved elsewhere without the file, and to the own file of a copy', async () => {
    putText(SPEECH, '"世"');
    putText('/home/me/story.txt', '界');
    const { window, document } = await started('你好');
    made(await added(window, document, SPEECH, '/home/me/story.txt'));
    // The same line in another folder, whose file is not there.
    const elsewhere = stubUri('/ws/carts/lark.p8'), text = stubUri('/ws/carts/lark.text.lua');
    writeCart(window, elsewhere, lua(CODE));
    await clock.tick(1000);
    const there = naming(RECORD, '../texts/speech.json', 'story.txt');
    assert.equal(textAt(text), holding('你好世界', there));
    // A copy that names the file of the first cart gets one of its own with its first change of the fonts.
    const copy = stubUri('/ws/copies/other.p8');
    writeCart(window, copy, cartText([['__lua__', ['#include ../lark.text.lua', CODE]]]));
    await clock.tick(1000);
    putText('/ws/copies/more.txt', '中');
    made(await added(window, opened(copy), '/ws/copies/more.txt'));
    assert.equal(textAt(stubUri('/ws/copies/other.text.lua')), holding('你好世界中', naming(RECORD, '../texts/speech.json', 'more.txt', 'story.txt')));
    assert.equal(textAt(OWN), holding('你好世界', naming(RECORD, 'story.txt', 'texts/speech.json')));
  });
});
