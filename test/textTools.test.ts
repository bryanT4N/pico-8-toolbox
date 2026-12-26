// The stub goes first, so that the glue below finds it in place of the vscode module.
import { cartDisk, changeOnDisk, disk, host, StubUri, stubUri } from './vscodeStub';
import * as assert from 'assert';
import * as fs from 'fs';
import { fileText, readRecord, recordLine } from '../src/text/generated';
import type { TextRecord } from '../src/text/generated';
import { CartFiles } from '../src/view/cartFiles';
import type { HostMessage, TextShown } from '../src/view/protocol';
import { cartText, fakeClock, fixture } from './helpers';
import { A, B, C, hostHooks, lastResult, lines, NOTICE, open, results, undoables, world } from './hostHarness';
import { encode, holding, putFont, RECORD, recordOf, TEN, textAt, TWELVE } from './textHarness';

const OWN = stubUri('/carts/a.text.lua');
const FONT12 = '/fonts/sample-12.bdf', FONT10 = '/fonts/sample-10.bdf';
const TEXT = 'print("你好")';
// The cart a.p8 with a title and these lines of code, without the line that includes its generated file and with it.
const bare = (...code: string[]) => cartText([['__lua__', ['-- a', ...code]]]);
const included = (...code: string[]) => cartText([['__lua__', ['-- a', '#include a.text.lua', ...code]]]);
// The text of the cart in each show, and the record of the generated file on the disk.
const texts = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'show' && m.data.text !== undefined ? [m.data.text] : []));
const record = () => readRecord(textAt(OWN) ?? '')?.record;
// A generated file that the developer did not change, as another computer wrote it, which holds no glyphs.
const written = (made: TextRecord) => fileText(recordLine(made), '', '\n');

describe('the text tools in the host', () => {
  hostHooks();
  const clock = fakeClock();
  beforeEach(clock.install);
  afterEach(clock.uninstall);

  // A view of a.p8 with the text, open as a document in a window whose one workspace folder is /carts, once it has shown
  // the cart, with the services of its text joined as in the extension. The font files lie in /fonts, outside the folder,
  // and the dialog of Add Font… gives the files named, one at each opening. files: what the folder holds besides.
  async function viewOf(text: string, files: Record<string, string> = {}, ...fonts: string[]) {
    host.workspaceFolders = ['/carts'];
    putFont(TWELVE, FONT12);
    putFont(TEN, FONT10);
    disk.set(A.toString(), encode(text));
    for (const [name, contents] of Object.entries(files)) disk.set(`file:///carts/${name}`, encode(contents));
    host.files = [A];
    const left = [...fonts];
    host.openDialog = () => {
      const next = left.shift();
      return next === undefined ? undefined : [stubUri(next)];
    };
    const cartFiles = new CartFiles(cartDisk);
    const { deps, stored } = world({ cartFiles });
    const view = open(deps, A, text);
    host.opened.fire(view.document);
    cartFiles.start();
    await clock.tick(1000);
    return { deps, view, stored };
  }
  // What the page shows last of the fonts, after the steps that the clock lets come.
  async function shownLast(posted: HostMessage[]): Promise<TextShown | undefined> {
    await clock.tick(1000);
    return texts(posted).at(-1);
  }

  it('adds the first font at once: the generated file beside the cart and the line that includes it, saved, with Undo and no notice of a reload', async () => {
    const { view } = await viewOf(bare(TEXT), {}, FONT12);
    await view.act({ type: 'addFont' });
    const result = lastResult(view.posted)!;
    assert.deepStrictEqual([view.document.getText(), view.document.isDirty, textAt(A), textAt(OWN)], [included(TEXT), false, included(TEXT), holding('你好')]);
    assert.deepStrictEqual([lines(result), result.tab, result.outcome, result.undo, result.changed], [
      ['Added the font', 'added #include to a.p8, line 5', ''], 'text', 'done', true, [{ kind: 'include', text: 'a.p8, line 5', template: 'added #include to {0}' }],
    ]);
    const shown = await shownLast(view.posted);
    assert.deepStrictEqual([undoables(view.posted).at(-1), host.messages.includes(NOTICE)], [result.id, false]);
    assert.deepStrictEqual([shown?.fonts.map(({ code, name, size }) => [code, name, size]), shown?.file, shown?.canAdd], [[[1, 'sample-12.bdf', 12]], { name: 'a.text.lua', line: 5 }, true]);
    assert.ok(shown?.more !== undefined && shown.tokens !== undefined);
    await view.act({ type: 'undo', id: result.id });
    const undone = lastResult(view.posted)!;
    // The file stays for a PICO-8 that holds the cart with its line (m7 flow Call 5), its record marked as taken away (Ruling 82).
    assert.deepStrictEqual([view.document.getText(), textAt(A), textAt(OWN), lines(undone), undone.tab],
      [bare(TEXT), bare(TEXT), holding('你好', { ...RECORD, removed: true }), ['Undid the change', '', ''], 'text']);
    assert.deepStrictEqual([(await shownLast(view.posted))?.fonts, undoables(view.posted).at(-1)], [[], null]);
  });

  it('adds a further font to the record alone, and removes a font, the last with every line that includes the file, each with Undo', async () => {
    const { view } = await viewOf(bare(TEXT), {}, FONT12, FONT10);
    await view.act({ type: 'addFont' });
    await view.act({ type: 'addFont' });
    const second = lastResult(view.posted)!;
    await clock.tick(1000);
    assert.deepStrictEqual([lines(second), second.undo, textAt(OWN), view.document.getText()],
      [['Added the font', '', ''], true, holding('你好', recordOf(TWELVE, TEN)), included(TEXT)]);
    await view.act({ type: 'removeFont', code: 2 });
    const one = lastResult(view.posted)!;
    await clock.tick(1000);
    await view.act({ type: 'removeFont', code: 1 });
    const last = lastResult(view.posted)!;
    // The file stays with the record that it had (m7 flow Call 5), marked as taken away (Ruling 82).
    assert.deepStrictEqual([lines(one), lines(last), last.undo, view.document.getText(), textAt(A), textAt(OWN)],
      [['Removed the font', '', ''], ['Removed the font', 'removed the #include from a.p8', ''], true, bare(TEXT), bare(TEXT), holding('你好', { ...RECORD, removed: true })]);
    await clock.tick(1000);
    await view.act({ type: 'undo', id: last.id });
    assert.deepStrictEqual([view.document.getText(), textAt(A), textAt(OWN), lines(lastResult(view.posted)!)], [included(TEXT), included(TEXT), holding('你好'), ['Undid the change', '', '']]);
  });

  it('sets the default and only at once, which the page shows with no result, and ignores a code of no font', async () => {
    const { view } = await viewOf(bare(TEXT), {}, FONT12, FONT10);
    await view.act({ type: 'addFont' });
    await view.act({ type: 'addFont' });
    await clock.tick(1000);
    const count = results(view.posted).length, before = record();
    for (const message of [{ type: 'removeFont', code: 0 }, { type: 'setDefaultFont', code: 7 }, { type: 'setFontOnly', code: 2, only: 'yes' }, { type: 'setFontOnly', code: 1.5, only: true }]) {
      await view.act(message as never);
    }
    const untouched = record();
    await view.act({ type: 'setFontOnly', code: 2, only: true });
    const only = record();
    await clock.tick(1000);
    await view.act({ type: 'setDefaultFont', code: 2 });
    const shown = await shownLast(view.posted);
    const [twelve, ten] = recordOf(TWELVE, TEN).fonts;
    assert.deepStrictEqual([untouched, only, record()], [before, { fonts: [twelve, { ...ten, only: true }], default: 1 }, { fonts: [twelve, ten], default: 2 }]);
    assert.deepStrictEqual([results(view.posted).length, shown?.default, shown?.fonts.map(font => font.only), undoables(view.posted).at(-1)], [count, 2, [false, false], null]);
    assert.equal(textAt(OWN), holding('你好', { fonts: [twelve, ten], default: 2 }));
  });

  it('refuses a change that leaves a font that is not found, with the name of its file, and lets that font be removed', async () => {
    // The 12 px font lies in the project; gone.bdf, which another computer had, lies nowhere and was never seen here.
    const made: TextRecord = { fonts: [{ code: 1, file: 'gone.bdf', id: '0123abcd' }, { ...RECORD.fonts[0], code: 2 }], default: 1 };
    putFont(TWELVE, '/carts/sample-12.bdf');
    const { view } = await viewOf(included(TEXT), { 'a.text.lua': written(made) });
    const shown = await shownLast(view.posted);
    assert.deepStrictEqual(shown?.fonts.map(({ code, name, size }) => [code, name, size]), [[1, 'gone.bdf', undefined], [2, 'sample-12.bdf', 12]]);
    await view.act({ type: 'setDefaultFont', code: 2 });
    const refused = lastResult(view.posted)!;
    assert.deepStrictEqual([lines(refused), refused.tab, refused.outcome, refused.undo, record()], [['The font file gone.bdf cannot be found', '', ''], 'text', 'refused', false, made]);
    await view.act({ type: 'removeFont', code: 1 });
    assert.deepStrictEqual([lines(lastResult(view.posted)!), record(), view.document.getText()],
      [['Removed the font', '', ''], { fonts: [{ ...RECORD.fonts[0], code: 2 }], default: 2 }, included(TEXT)]);
  });

  // An Undo writes back what the files held, which needs no font, so that a font that is not found refuses none.
  it('undoes the removal of a font that is not found, which comes back as it was', async () => {
    const made: TextRecord = { fonts: [{ code: 1, file: 'gone.bdf', id: '0123abcd' }, { ...RECORD.fonts[0], code: 2 }], default: 1 };
    putFont(TWELVE, '/carts/sample-12.bdf');
    const { view } = await viewOf(included(TEXT), { 'a.text.lua': written(made) });
    await view.act({ type: 'removeFont', code: 1 });
    const removed = lastResult(view.posted)!;
    await clock.tick(1000);
    await view.act({ type: 'undo', id: removed.id });
    const undone = lastResult(view.posted)!, shown = await shownLast(view.posted);
    assert.deepStrictEqual([lines(removed), lines(undone), undone.outcome, textAt(OWN), view.document.getText(), undoables(view.posted).at(-1)],
      [['Removed the font', '', ''], ['Undid the change', '', ''], 'done', written(made), included(TEXT), null]);
    assert.deepStrictEqual(shown?.fonts.map(({ code, name, size }) => [code, name, size]), [[1, 'gone.bdf', undefined], [2, 'sample-12.bdf', 12]]);
  });

  it('opens the dialog in the cart\'s folder, then in that of the font given last, and refuses a file that is no font it can use with its sentence', async () => {
    disk.set('file:///fonts/notes.txt', encode('not a font'));
    for (const name of ['start-collection.ttc', 'sample-12.offgrid.ttf', 'sample-20.bdf']) disk.set(`file:///fonts/${name}`, fs.readFileSync(fixture(`text/${name}`)));
    disk.set('file:///fonts/huge.bdf', TWELVE.bytes);
    host.sizes.set('file:///fonts/huge.bdf', 64 * 1024 * 1024 + 1);
    const names = ['start-collection.ttc', 'sample-12.offgrid.ttf', 'sample-20.bdf', 'notes.txt', 'gone.bdf', 'huge.bdf'];
    const { view, stored } = await viewOf(bare(TEXT), {}, ...names.map(name => `/fonts/${name}`));
    for (const _ of names) await view.act({ type: 'addFont' });
    const dialogs = host.dialogs.map(dialog => dialog.options);
    assert.deepStrictEqual(dialogs.map(options => options.defaultUri.path), ['/carts', '/fonts', '/fonts', '/fonts', '/fonts', '/fonts']);
    assert.deepStrictEqual(dialogs[0], {
      canSelectMany: false, defaultUri: dialogs[0].defaultUri, openLabel: 'Add Font', filters: { Fonts: ['bdf', 'ttf', 'otf', 'otb', 'woff', 'woff2', 'pcf', 'gz', 'ttc'] },
    });
    const refused = ['This font format cannot be read', 'The font is not a pixel font', 'The font\'s line is higher than 16 pixels', 'The font file cannot be read',
      'The font file cannot be read', 'The font file is larger than 64 MB'];
    assert.deepStrictEqual(results(view.posted).map(result => [lines(result), result.tab, result.outcome, result.undo]),
      refused.map(sentence => [[sentence, '', 'Get a Pixel Font'], 'text', 'refused', false]));
    assert.deepStrictEqual([stored.get('pico-8-toolbox.fontFolder'), view.document.getText(), textAt(OWN), host.fileReads.map(String).includes('file:///fonts/huge.bdf')],
      ['file:///fonts', bare(TEXT), undefined, false]);
  });

  it('opens the guide to pixel fonts in the language of VS Code, or in English', async () => {
    const { view } = await viewOf(bare(TEXT));
    for (const language of ['zh-cn', 'zh-tw', 'en', 'de']) {
      host.language = language;
      await view.act({ type: 'showFontGuide' });
    }
    const guide = 'https://github.com/bryanT4N/pico-8-toolbox/blob/main/docs/text';
    assert.deepStrictEqual(host.external, [`${guide}.zh-CN.md#fonts`, `${guide}.zh-CN.md#fonts`, `${guide}.md#fonts`, `${guide}.md#fonts`]);
  });

  it('adds nothing for a font that the cart has, a dialog that is cancelled, or a cart of nine fonts, for which no dialog opens', async () => {
    const { view } = await viewOf(bare(TEXT), {}, FONT12, FONT12);
    await view.act({ type: 'addFont' });
    await clock.tick(1000);
    const added = textAt(OWN), count = results(view.posted).length;
    await view.act({ type: 'addFont' });
    await view.act({ type: 'addFont' });
    assert.deepStrictEqual([textAt(OWN), results(view.posted).length, host.dialogs.length], [added, count, 3]);
    const nine: TextRecord = { fonts: Array.from({ length: 9 }, (_, k) => ({ code: k + 1, file: `font-${k}.bdf` })), default: 1 };
    changeOnDisk(OWN, written(nine));
    host.dialogs = [];
    const shown = await shownLast(view.posted);
    await view.act({ type: 'addFont' });
    assert.deepStrictEqual([shown?.canAdd, host.dialogs, results(view.posted).length], [false, [], count]);
  });

  // What the dialog of Add Text File… gives.
  const choose = (...files: string[]) => { host.openDialog = () => files.map(file => stubUri(file)); };

  it('adds the text files that the dialog gives, whose characters the fonts then hold, and removes one, each with Undo', async () => {
    const { view } = await viewOf(bare(TEXT), { 'texts/one.txt': '世', 'texts/two.json': '"界"', 'story.lua': '-- 国\nstory="中"' }, FONT12);
    await view.act({ type: 'addFont' });
    await clock.tick(1000);
    host.dialogs = [];
    const naming = (...names: string[]): TextRecord => ({ ...RECORD, texts: names }), steps: unknown[][] = [];
    const after = async (message: unknown) => {
      await view.act(message as never);
      const result = lastResult(view.posted)!;
      steps.push([lines(result), result.outcome, result.undo, textAt(OWN)]);
      await clock.tick(1000);
      return result.id;
    };
    choose('/carts/texts/one.txt', '/carts/texts/two.json');
    await after({ type: 'addTexts' });
    choose('/carts/story.lua');
    const added = await after({ type: 'addTexts' });
    await after({ type: 'undo', id: added });
    const removed = await after({ type: 'removeText', file: 'texts/one.txt' });
    await after({ type: 'undo', id: removed });
    assert.deepStrictEqual(steps, [
      [['Added 2 text files', '', ''], 'done', true, holding('你好世界', naming('texts/one.txt', 'texts/two.json'))],
      [['Added the text file story.lua', '', ''], 'done', true, holding('你好世界中', naming('story.lua', 'texts/one.txt', 'texts/two.json'))],
      [['Undid the change', '', ''], 'done', false, holding('你好世界', naming('texts/one.txt', 'texts/two.json'))],
      [['Removed the text file one.txt', '', ''], 'done', true, holding('你好界', naming('texts/two.json'))],
      [['Undid the change', '', ''], 'done', false, holding('你好世界', naming('texts/one.txt', 'texts/two.json'))],
    ]);
    // The dialog takes several files of any kind, and opens where the cart has text files already.
    assert.deepStrictEqual(host.dialogs.map(({ options }) => [options.canSelectMany, options.openLabel, options.filters, options.defaultUri.path]),
      [[true, 'Add Text File', undefined, '/carts'], [true, 'Add Text File', undefined, '/carts/texts']]);
    assert.deepStrictEqual((await shownLast(view.posted))?.texts.map(({ file, name }) => [file, name]), [['texts/one.txt', 'one.txt'], ['texts/two.json', 'two.json']]);
  });

  it('tells which of the files chosen cannot be read, beside what it added or alone, and refuses what would leave a font that is not found', async () => {
    disk.set('file:///carts/gb.txt', new Uint8Array([0xca, 0xc0]));
    const { view } = await viewOf(bare(TEXT), { 'one.txt': '世' }, FONT12);
    await view.act({ type: 'addFont' });
    const steps: unknown[][] = [];
    for (const files of [['/carts/one.txt', '/carts/gb.txt'], ['/carts/one.txt', '/carts/gone.txt', '/carts/gb.txt']]) {
      choose(...files);
      await view.act({ type: 'addTexts' });
      const result = lastResult(view.posted)!;
      steps.push([lines(result), result.tab, result.outcome, result.undo, record()?.texts]);
    }
    assert.deepStrictEqual(steps, [
      [['Added the text file one.txt', '', 'gb.txt cannot be read as UTF-8'], 'text', 'done', true, ['one.txt']],
      [['gone.txt cannot be read', 'gb.txt cannot be read as UTF-8', ''], 'text', 'refused', false, ['one.txt']],
    ]);
    const made: TextRecord = { fonts: [{ code: 1, file: 'gone.bdf', id: '0123abcd' }], default: 1, texts: ['one.txt'] };
    changeOnDisk(OWN, written(made));
    await clock.tick(1000);
    await view.act({ type: 'removeText', file: 'one.txt' });
    const refused = lastResult(view.posted)!;
    assert.deepStrictEqual([lines(refused), refused.outcome, record()], [['The font file gone.bdf cannot be found', '', ''], 'refused', made]);
  });

  it('opens no dialog of text files for a cart without a font, and shows nothing for files that the cart has, for none, or for the removal of one that it has not', async () => {
    const { view } = await viewOf(bare(TEXT), { 'one.txt': '世' }, FONT12);
    await view.act({ type: 'addTexts' });
    assert.deepStrictEqual([host.dialogs, results(view.posted)], [[], []]);
    await view.act({ type: 'addFont' });
    choose('/carts/one.txt');
    await view.act({ type: 'addTexts' });
    const count = results(view.posted).length, held = textAt(OWN);
    await view.act({ type: 'addTexts' });
    host.openDialog = () => undefined;
    await view.act({ type: 'addTexts' });
    for (const file of ['two.txt', 7, undefined]) await view.act({ type: 'removeText', file } as never);
    assert.deepStrictEqual([results(view.posted).length, textAt(OWN), host.dialogs.length], [count, held, 4]);
  });

  it('keeps the Undo of a change where VS Code does not apply its edit, says so, and undoes nothing once the cart has changed', async () => {
    const { view } = await viewOf(bare(TEXT), {}, FONT12);
    await view.act({ type: 'addFont' });
    const result = lastResult(view.posted)!;
    await clock.tick(1000);
    host.applyResult = false;
    await view.act({ type: 'undo', id: result.id });
    const refused = lastResult(view.posted)!;
    assert.deepStrictEqual([lines(refused)[0], refused.tab, refused.outcome, view.document.getText(), undoables(view.posted).at(-1)],
      ['Can\'t change the cart: VS Code did not apply the edit', 'text', 'refused', included(TEXT), result.id]);
    host.applyResult = true;
    view.document.setText(included(TEXT, 'x=1'));
    host.changed.fire({ document: view.document, contentChanges: [] });
    await clock.tick(1000);
    await view.act({ type: 'undo', id: result.id });
    assert.deepStrictEqual([lastResult(view.posted), view.document.getText(), undoables(view.posted).at(-1)], [refused, included(TEXT, 'x=1'), null]);
  });

  it('opens the cart at the line that includes its generated file, and nothing where it includes none', async () => {
    const { view } = await viewOf(bare(TEXT), {}, FONT12);
    await view.act({ type: 'showInclude' });
    assert.equal(host.shownDocuments.length, 0);
    await view.act({ type: 'addFont' });
    await view.act({ type: 'showInclude' });
    const [shown] = host.shownDocuments;
    assert.deepStrictEqual([shown.target, (shown.options as { selection: { startLine: number } }).selection.startLine], [view.document, 4]);
  });

  it('waits for the generated files of the cart before the first show, 300 ms at most, shows it as soon as they are in step, and asks for them not as a run', async () => {
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    // Another program holds the cart, so that it cannot be read before the program lets it go.
    host.cartReading = (uri: StubUri) => (uri.path === A.path ? held : undefined);
    host.workspaceFolders = ['/carts'];
    for (const cart of [A, B]) disk.set(cart.toString(), encode(bare(TEXT)));
    const shows = (posted: HostMessage[]) => posted.filter(m => m.type === 'show').length;
    const slow = open(world({ cartFiles: new CartFiles(cartDisk) }).deps, A, bare(TEXT));
    await clock.tick(299);
    const before = shows(slow.posted);
    await clock.tick(1);
    const after = shows(slow.posted);
    release();
    const quick = open(world({ cartFiles: new CartFiles(cartDisk) }).deps, B, bare(TEXT));
    await clock.tick(20);
    // Only Run and an export make the records of the files the ones used last (m7 flow Call 5).
    const asked: unknown[][] = [], { deps } = world();
    deps.text.inStep = async (...args) => { asked.push(args); };
    open(deps, C, bare(TEXT));
    await clock.tick(0);
    assert.deepStrictEqual([before, after, shows(quick.posted), asked], [0, 1, 1, [[C]]]);
  });

  it('has no text for a .p8.png, and takes no message of the text', async () => {
    const { deps } = world();
    const png = open(deps, stubUri('/carts/a.p8.png'), bare(TEXT), { format: 'p8png' });
    await clock.tick(1000);
    host.openDialog = () => [stubUri(FONT12)];
    for (const message of [{ type: 'addFont' }, { type: 'removeFont', code: 1 }, { type: 'setDefaultFont', code: 1 }, { type: 'addTexts' }, { type: 'removeText', file: 'a.txt' }, { type: 'showInclude' }]) {
      await png.act(message as never);
    }
    assert.deepStrictEqual([texts(png.posted), host.dialogs, host.fileWrites, host.workspaceEdits, results(png.posted)], [[], [], [], [], []]);
  });
});
