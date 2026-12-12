// The stub goes first, so that the glue below finds it in place of the vscode module.
import { disk, host, installLs, StubUri, stubUri } from './vscodeStub';
import * as assert from 'assert';
import type * as vscode from 'vscode';
import { fitPixels } from '../src/art/fit';
import type { Mapping } from '../src/art/fit';
import { blockOf } from '../src/art/picture';
import { stripOf } from '../src/art/strip';
import { blankMemory, spriteFlags, spritePixel } from '../src/cart/memory';
import { DEFAULT_TRANSPARENT } from '../src/code/transparency';
import { readP8 } from '../src/cart/p8';
import type { CartViewDeps, LoadedCart } from '../src/view/cartView';
import type { HostMessage, OperationResult, ViewMessage } from '../src/view/protocol';
import { crowded, others, SPLIT, withCells } from './artHelpers';
import { basicCart, cartText, gffRows, gfxRows, lsApi, mapRows, span } from './helpers';
import {
  A, answer, B, C, clipboards, D, flush, hostHooks, lastResult, lines, open, palCallsIn, results, rowLines, textOf, View, ViewOptions, waitFor, world,
} from './hostHarness';
import { block, FLOWERS, FORTY, GARDEN, gifHeader, HIDDEN, KEY, pngHeader, rgb, STANDARD } from './imageHelpers';

const TEXT = cartText([]);
const TILES = pngHeader(16, 8, 200);
// The first bytes of a JPEG, which is none of the three formats whatever its name.
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
const MB16 = 16 * 1024 * 1024;
// Where the global state keeps the folder of the image chosen last and the method of Colour Mapping (m6 brief 9).
const FOLDER_KEY = 'pico-8-toolbox.imageFolder';
const MATCHING_KEY = 'pico-8-toolbox.colourMapping';

const images = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'image' ? [m] : []));
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
// A result as the tests compare it: its tab, its outcome, whether it has Undo, and its three lines in English.
const said = (r: OperationResult) => [r.tab, r.outcome, r.undo, ...lines(r)];
const refusal = (sentence: string) => ['sprites', 'refused', false, sentence, '', ''];
const UNREADABLE = refusal('The image cannot be read');
const TOO_LARGE = refusal('The image is larger than 4096 × 4096 pixels');
const TOO_MANY_BYTES = refusal('The image file is larger than 16 MB');

// The file at the path, with the bytes that the disk holds for it, or none where none are given.
function file(at: string, bytes?: Uint8Array): StubUri {
  const uri = stubUri(at);
  if (bytes !== undefined) disk.set(uri.toString(), bytes);
  return uri;
}

// The dialog gives the file, or is cancelled.
const dialogGives = (uri: StubUri | undefined) => { host.openDialog = () => (uri === undefined ? undefined : [uri]); };

// The clipboard's message is the last that answers a ready which brings a show.
const answered = (view: View) => waitFor(() => view.posted.some(m => m.type === 'clipboard') || undefined);

// A view of the cart, A and TEXT unless named, once it has answered its ready, with nothing posted since.
async function shownView(deps: CartViewDeps, uri = A, options: ViewOptions = {}, text = TEXT): Promise<View> {
  const view = open(deps, uri, text, options);
  await answered(view);
  view.posted.length = 0;
  return view;
}

// What the view gets for a choice through act, which reaches the tools of the view of its cart that registered last.
async function choose(view: View, uri: StubUri | undefined) {
  view.posted.length = 0;
  dialogGives(uri);
  await view.act({ type: 'chooseImage' });
  return { images: images(view.posted), results: results(view.posted).map(said) };
}

// The answer to a ready that a webview built again sends: the show, by its type, and the image messages after it.
async function readyAgain(view: View): Promise<unknown[]> {
  view.posted.length = 0;
  view.receive.fire({ type: 'ready' });
  await answered(view);
  return view.posted.flatMap((m): unknown[] => (m.type === 'show' ? ['show'] : m.type === 'image' ? [m] : []));
}

describe('the image of a cart view', () => {
  hostHooks();

  it('asks for an image of the three formats and gives the view the file', async function () {
    this.timeout(4000);
    const view = await shownView(world().deps);
    const got = await choose(view, file('/art/tiles.png', TILES));
    const dialogs = host.dialogs.map(({ kind, options }) => [kind, { ...options, defaultUri: options.defaultUri.path }]);
    assert.deepStrictEqual(dialogs, [['open', { canSelectMany: false, defaultUri: '/carts', filters: { Images: ['png', 'gif', 'bmp'] } }]]);
    const id = got.images[0]?.id;
    assert.deepStrictEqual(got, { images: [{ type: 'image', id, name: 'tiles.png', data: base64(TILES) }], results: [] });
  });

  it('changes nothing where the dialog is cancelled', async function () {
    this.timeout(4000);
    const view = await shownView(world().deps);
    assert.deepStrictEqual([await choose(view, undefined), host.dialogs.length], [{ images: [], results: [] }, 1]);
  });

  it('refuses a file that is no image of the three, one too large and one that cannot be read', async function () {
    this.timeout(4000);
    const view = await shownView(world().deps);
    // Each file, and what the view gets for it: the name of the image, or the refusal.
    const rows: [string, Uint8Array | undefined, unknown[]][] = [
      ['/art/photo.png', JPEG, [UNREADABLE]],
      ['/art/wide.png', pngHeader(4097, 8), [TOO_LARGE]],
      ['/art/high.gif', gifHeader(8, 4097), [TOO_LARGE]],
      ['/art/largest.png', pngHeader(4096, 4096), ['largest.png']],
      ['/art/heavy.png', pngHeader(8, 8, MB16 + 1), [TOO_MANY_BYTES]],
      ['/art/heaviest.png', pngHeader(8, 8, MB16), ['heaviest.png']],
      ['/art/gone.png', undefined, [UNREADABLE]],
    ];
    for (const [at, bytes, expected] of rows) {
      const got = await choose(view, file(at, bytes));
      assert.deepStrictEqual([...got.images.map(m => m.name), ...got.results], expected, at);
    }
    // A file over the limit is not read, and one at the limit is.
    const read = host.fileReads.map(String);
    assert.deepStrictEqual([read.includes('file:///art/heavy.png'), read.includes('file:///art/heaviest.png')], [false, true]);
    // A file that grows past the limit after its size was asked is refused for the bytes read.
    host.reading = uri => { disk.set(uri.toString(), pngHeader(8, 8, MB16 + 1)); };
    assert.deepStrictEqual(await choose(view, file('/art/growing.png', pngHeader(8, 8))), { images: [], results: [TOO_MANY_BYTES] });
    // A file whose size can be asked and whose bytes cannot be read, as one that another program locks on Windows, is
    // refused as one that cannot be read, and nothing is logged.
    host.reading = uri => { disk.delete(uri.toString()); };
    assert.deepStrictEqual(await choose(view, file('/art/locked.png', TILES)), { images: [], results: [UNREADABLE] });
  });

  it('keeps the image it has where the next choice is refused or cancelled', async function () {
    this.timeout(4000);
    const view = await shownView(world().deps);
    const [kept] = (await choose(view, file('/art/tiles.png', TILES))).images;
    const answers: unknown[][] = [];
    for (const next of [file('/art/photo.png', JPEG), undefined]) {
      await choose(view, next);
      answers.push(await readyAgain(view));
    }
    assert.deepStrictEqual(answers, [['show', kept], ['show', kept]]);
  });

  it('gives the image again to a view that is built again', async function () {
    this.timeout(4000);
    const { deps } = world();
    // Its webview built again can find the cart unreadable, and the reply to its ready is then no show.
    let unreadable = false;
    const load = async (): Promise<LoadedCart> => (unreadable ? { kind: 'readError', message: 'disk gone' } : { kind: 'cart', cart: basicCart() });
    const view = await shownView(deps, A, { load });
    const [chosen] = (await choose(view, file('/art/tiles.png', TILES))).images;
    const again = await readyAgain(view);
    // What a step brings once a reply of the kind given has come: the replies by their kinds, and the image messages.
    const brings = async (step: () => void, reply: HostMessage['type']) => {
      view.posted.length = 0;
      step();
      await waitFor(() => view.posted.some(m => m.type === reply) || undefined);
      await flush();
      return view.posted.flatMap((m): unknown[] => (m.type === 'image' ? [m] : m.type === 'show' || m.type === 'readError' ? [m.type] : []));
    };
    // A change of the cart, as the editor tells it.
    const change = () => host.changed.fire({ document: view.document, contentChanges: [] });
    unreadable = true;
    const notices = [await brings(() => view.receive.fire({ type: 'ready' }), 'readError'), await brings(change, 'readError')];
    unreadable = false;
    const shows = [await brings(change, 'show'), await brings(change, 'show')];
    const other = await shownView(deps, B);
    assert.deepStrictEqual([again, notices, shows, await readyAgain(other)],
      [['show', chosen], [['readError'], ['readError']], [['show', chosen], ['show']], ['show']]);
  });

  it('forgets an image that the view could not decode', async function () {
    this.timeout(4000);
    const view = await shownView(world().deps);
    const [chosen] = (await choose(view, file('/art/tiles.png', TILES))).images;
    view.posted.length = 0;
    for (const named of [{ id: chosen.id + 1 }, { id: 'x' }, {}]) await view.act({ type: 'imageFailed', ...named } as unknown as ViewMessage);
    const ignored = [view.posted.length, await readyAgain(view)];
    view.posted.length = 0;
    await view.act({ type: 'imageFailed', id: chosen.id });
    const failed = results(view.posted).map(said);
    assert.deepStrictEqual([ignored, failed, await readyAgain(view)], [[0, ['show', chosen]], [UNREADABLE], ['show']]);
  });

  it('gives each choice an id of its own, and each view its own image', async function () {
    this.timeout(4000);
    const { deps } = world();
    const first = await shownView(deps);
    const tiles = file('/art/tiles.png', TILES);
    const ids = [(await choose(first, tiles)).images[0].id, (await choose(first, tiles)).images[0].id];
    const isId = (id: number) => Number.isInteger(id) && id >= 0 && id < 2 ** 48;
    assert.deepStrictEqual([ids[0] !== ids[1], ids.every(isId)], [true, true]);

    // act now reaches the second view's tools, so the first view's choice goes through its own receive.
    const second = await shownView(deps);
    first.posted.length = 0;
    dialogGives(file('/art/other.png', pngHeader(8, 8)));
    first.receive.fire({ type: 'chooseImage' });
    const [other] = await waitFor(() => (images(first.posted).length > 0 ? images(first.posted) : undefined));
    assert.deepStrictEqual([other.name, [...second.posted], await readyAgain(second)], ['other.png', [], ['show']]);

    // The first choice of this view has an id other than the first of the view of A, which a count of each view's choices
    // would give it. Its dialog opens in the folder of the image chosen last in the other views.
    const png = await shownView(deps, stubUri('/carts/a.p8.png'), { format: 'p8png' });
    const fromPng = await choose(png, tiles);
    const startsIn = host.dialogs.at(-1)!.options.defaultUri.path;
    assert.deepStrictEqual([fromPng.images.map(m => m.name), fromPng.results, startsIn, fromPng.images[0]?.id !== ids[0]], [['tiles.png'], [], '/art', true]);
  });

  // VS Code shows one file dialog with the same options at a time in a window, and answers a dialog asked for while it
  // shows at once with no file (import fixes brief 1).
  it('counts a choice once its dialog has given a file', async function () {
    this.timeout(4000);
    const tiles = file('/art/tiles.png', TILES);
    const view = await shownView(world().deps);
    let answer: (uris: StubUri[]) => void = () => assert.fail('the dialog did not open');
    let opened = false;
    host.openDialog = () => new Promise(resolve => { opened = true; answer = resolve; });
    const first = view.act({ type: 'chooseImage' });
    // The host gives a message to each of the tools of the view in turn, so the dialog opens some turns later.
    await waitFor(() => opened || undefined);
    const second = await choose(view, undefined);
    answer([tiles]);
    await first;
    const [image] = images(view.posted);
    assert.deepStrictEqual([second, images(view.posted).map(m => m.name), results(view.posted), await readyAgain(view)],
      [{ images: [], results: [] }, ['tiles.png'], [], ['show', image]]);
    // A dialog that is cancelled while the file of the last is read drops nothing either.
    const other = await shownView(world().deps), before = host.dialogs.length;
    host.reading = () => {
      host.reading = () => undefined;
      dialogGives(undefined);
      return other.act({ type: 'chooseImage' });
    };
    const got = await choose(other, tiles);
    assert.deepStrictEqual([got.images.map(m => m.name), got.results, host.dialogs.length - before], [['tiles.png'], [], 2]);
  });

  it('counts only the choice whose dialog gave its file last, of those whose files are read', async function () {
    this.timeout(4000);
    const tiles = file('/art/tiles.png', TILES);
    // The earlier dialog gives a file, and while that file is read the later dialog gives tiles.png, which the view gets;
    // the earlier file then neither shows nor is refused.
    for (const early of [file('/art/other.png', pngHeader(8, 8)), file('/art/photo.png', JPEG)]) {
      const view = await shownView(world().deps);
      let later: ReturnType<typeof choose> | undefined;
      host.reading = uri => {
        if (uri.toString() !== early.toString()) return undefined;
        host.reading = () => undefined;
        later = choose(view, tiles);
        return later;
      };
      dialogGives(early);
      await view.act({ type: 'chooseImage' });
      const got = await later!;
      assert.deepStrictEqual([got.images.map(m => m.name), images(view.posted), results(view.posted), await readyAgain(view)],
        [['tiles.png'], got.images, [], ['show', ...got.images]], early.path);
    }
  });

  // The folder of the file that a dialog gave last is kept for every cart, whether or not the file is then read, and the
  // next dialog opens there while it is a folder, else in the cart's folder (import fixes brief 1).
  it('opens the dialog in the folder of the image chosen last, while it is a folder', async function () {
    this.timeout(4000);
    const { deps, stored } = world();
    const a = await shownView(deps);
    const startsIn = () => String(host.dialogs.at(-1)!.options.defaultUri);
    // Nothing kept, and a file over the limit, which is not read.
    await choose(a, undefined);
    const first = startsIn();
    await choose(a, file('/art/heavy.png', pngHeader(8, 8, MB16 + 1)));
    // The view of another cart, in another folder.
    const b = await shownView(deps, stubUri('/games/b.p8'));
    await choose(b, file('/art/tiles.png', TILES));
    const kept = [startsIn(), stored.get(FOLDER_KEY)];
    await choose(b, file('/pictures/tiles.png', TILES));
    await choose(a, undefined);
    const moved = startsIn();
    // The folder is gone, as its last file is deleted.
    disk.delete('file:///pictures/tiles.png');
    await choose(a, undefined);
    const gone = startsIn();
    assert.deepStrictEqual([first, kept, moved, gone], ['file:///carts', ['file:///art', 'file:///art'], 'file:///pictures', 'file:///carts']);
  });

  it('opens the dialog in the cart\'s folder where what is kept is no folder', async function () {
    this.timeout(4000);
    // A file, a value that is no uri, and one that is no string.
    const opens: string[] = [];
    for (const kept of ['file:///art/tiles.png', '::', 7]) {
      const { deps, state } = world();
      file('/art/tiles.png', TILES);
      await state.update(FOLDER_KEY, kept);
      await choose(await shownView(deps), undefined);
      opens.push(String(host.dialogs.at(-1)!.options.defaultUri));
    }
    assert.deepStrictEqual(opens, ['file:///carts', 'file:///carts', 'file:///carts']);
  });

  it('shows the image chosen where the folder cannot be kept', async function () {
    this.timeout(4000);
    const view = await shownView(world({ failGlobal: true }).deps);
    const got = await choose(view, file('/art/tiles.png', TILES));
    await choose(view, undefined);
    assert.deepStrictEqual([got.images.map(m => m.name), got.results, String(host.dialogs.at(-1)!.options.defaultUri)], [['tiles.png'], [], 'file:///carts']);
  });

  it('sends the method of Colour Mapping with each show, CIEDE2000 unless PICO-8\'s is kept', async function () {
    this.timeout(4000);
    const methods: unknown[] = [];
    for (const kept of [undefined, 'pico8', 'ciede2000', 'custom', 'oklab', 1]) {
      const { deps, state } = world();
      await state.update(MATCHING_KEY, kept);
      const view = open(deps, A, TEXT);
      await answered(view);
      methods.push(view.posted.flatMap(m => (m.type === 'show' ? [m.data.matching] : [])));
    }
    assert.deepStrictEqual(methods, [['ciede2000'], ['pico8'], ['ciede2000'], ['ciede2000'], ['ciede2000'], ['ciede2000']]);
  });

  it('keeps the method that a view sets, and shows every view of every cart again', async function () {
    this.timeout(4000);
    const { deps, stored } = world();
    const views = [await shownView(deps, A), await shownView(deps, A), await shownView(deps, B)];
    const shown = () => views.map(view => view.posted.flatMap(m => (m.type === 'show' ? [m.data.matching] : [])));
    for (const matching of ['oklab', undefined, 'PICO8']) views[0].receive.fire({ type: 'setMatching', matching } as unknown as ViewMessage);
    await flush();
    const ignored = [[...stored.keys()], shown()];
    views[2].receive.fire({ type: 'setMatching', matching: 'pico8' });
    await waitFor(() => shown().every(methods => methods.length > 0) || undefined);
    assert.deepStrictEqual([ignored, stored.get(MATCHING_KEY), shown()], [[[], [[], [], []]], 'pico8', [['pico8'], ['pico8'], ['pico8']]]);
  });

  it('shows the kept method again where the store fails', async function () {
    this.timeout(4000);
    const view = await shownView(world({ failGlobal: true }).deps);
    view.receive.fire({ type: 'setMatching', matching: 'pico8' });
    await waitFor(() => view.posted.some(m => m.type === 'show') || undefined);
    assert.deepStrictEqual(view.posted.flatMap(m => (m.type === 'show' ? [m.data.matching] : [])), ['ciede2000']);
  });
});

// A cart in CRLF whose rows of __gfx__, __gff__ and __map__ hold the memory, all of them, after the code given, so that
// each edit of its sprites, flags or map replaces whole row lines.
const cartWith = (memory: Uint8Array, lua: string[] = []) =>
  cartText([['__lua__', lua], ['__gfx__', gfxRows(memory)], ['__gff__', gffRows(memory)], ['__map__', mapRows(memory)]]).replace(/\n/g, '\r\n');
const BLANK = cartWith(blankMemory());
// The image of the copies and the drops, of 256 × 192 pixels.
const IMAGE = pngHeader(256, 192);
const EMPTY_COPY = refusal('Can\'t copy: the selected sprites are empty');
// A palette whose entry 0 shows colour 129, #111d35.
const DARK = STANDARD.map((value, entry) => (entry === 0 ? 129 : value));

const uriOf = (uri: StubUri) => uri as unknown as vscode.Uri;
const memoryIn = (view: View) => {
  const read = readP8(view.document.getText());
  return read.kind === 'cart' ? read.cart.memory : assert.fail('not a cart');
};
// The 64 pixels of a sprite, row by row.
const pixelsOf = (memory: Uint8Array, sprite: number) => Array.from({ length: 64 }, (_, i) => spritePixel(memory, sprite, i % 8, Math.floor(i / 8)));
// A block of one square of one colour.
const square = (hex: string) => block(1, 1, () => rgb(hex));
// The pixels of the square of FLOWERS at the column and row given under the standard palette, which by PICO-8's rule
// gives its five colours entries 3, 5, 4, 10 and 7.
const flowerSquare = (column: number, row: number) =>
  Array.from({ length: 64 }, (_, i) => [3, 5, 4, 10, 7][(8 * column + i % 8 + 2 * (8 * row + Math.floor(i / 8))) % 5]);

describe('a copy from the image of a cart view, and its paste', () => {
  hostHooks();
  // PICO-8-LS answers each cart with the pal calls of its text, which only one cart of these tests has, so that line 3
  // of a result holds nothing about code.
  beforeEach(() => {
    installLs(lsApi({
      apiVersion: 3,
      cartCode: async (cart: string) => {
        const uri = stubUri(cart.slice('file://'.length));
        return answer([uri], palCallsIn(uri, textOf(uri)));
      },
    }));
  });

  // A view of the cart, blank unless given, with IMAGE chosen in it as tiles.png, and the id of that image.
  async function withImage(deps: CartViewDeps, uri: StubUri, text = BLANK, options: ViewOptions = {}): Promise<{ view: View; id: number }> {
    const view = await shownView(deps, uri, options, text);
    const [image] = (await choose(view, file('/art/tiles.png', IMAGE))).images;
    return { view, id: image.id };
  }

  it('copies a selection of the image with its pixels', async function () {
    this.timeout(4000);
    const { deps } = world();
    const b = await shownView(deps, B, {}, BLANK);
    const { view: a, id } = await withImage(deps, A);
    await a.act({ type: 'copyImage', id, x: 16, y: 0, ...FLOWERS });
    const copied = lastResult(a.posted)!;
    await waitFor(() => (clipboards(a.posted).length > 0 && clipboards(b.posted).length > 0) || undefined);
    const holds = { id: copied.id, kind: 'image', sprites: 4, file: 'tiles.png' };
    assert.deepStrictEqual([said(copied), host.clipboardText, clipboards(a.posted), clipboards(b.posted)], [
      ['sprites', 'done', false, 'Copied 4 sprites from the image', 'tiles.png: 2 × 2 sprites from pixel 16, 0', ''],
      'PICO-8 Toolbox: 4 sprites at pixel 16,0 from tiles.png', [holds], [holds]]);
    // The copy holds the pixels as the view sent them, not fitted.
    const held = await deps.clipboard.current();
    assert.deepStrictEqual(held?.kind === 'image' ? { ...held, pixels: Buffer.from(held.pixels).toString('base64') } : held,
      { kind: 'image', uri: '', file: 'tiles.png', x: 16, y: 0, ...FLOWERS, sprites: 4 });
    await a.act({ type: 'copyImage', id, x: 19, y: 34, ...KEY });
    assert.equal(host.clipboardText, 'PICO-8 Toolbox: 1 sprite at pixel 19,34 from tiles.png');
    // FLOWERS is 16 pixels each way, so these blocks end on the last column and on the last row of the image.
    a.posted.length = 0;
    await a.act({ type: 'copyImage', id, x: 240, y: 0, ...FLOWERS });
    await a.act({ type: 'copyImage', id, x: 0, y: 176, ...FLOWERS });
    assert.deepStrictEqual(results(a.posted).map(said), [
      ['sprites', 'done', false, 'Copied 4 sprites from the image', 'tiles.png: 2 × 2 sprites from pixel 240, 0', ''],
      ['sprites', 'done', false, 'Copied 4 sprites from the image', 'tiles.png: 2 × 2 sprites from pixel 0, 176', '']]);
    // A .p8.png, which takes no paste, gives a copy as well.
    const { view: png, id: pngId } = await withImage(deps, stubUri('/carts/c.p8.png'), BLANK, { format: 'p8png' });
    await png.act({ type: 'copyImage', id: pngId, x: 16, y: 0, ...FLOWERS });
    assert.deepStrictEqual([lines(lastResult(png.posted)!)[0], host.clipboardText], ['Copied 4 sprites from the image', 'PICO-8 Toolbox: 4 sprites at pixel 16,0 from tiles.png']);
  });

  it('counts the squares that are not empty under the palette of its cart', async function () {
    this.timeout(4000);
    const { deps } = world();
    const { view: a, id } = await withImage(deps, A);
    // The squares at the top left and at the bottom right are #00e436, and the other two are transparent.
    await a.act({ type: 'copyImage', id, x: 0, y: 0, ...block(2, 2, (x, y) => ((x < 8) === (y < 8) ? rgb('#00e436') : [0, 0, 0, 0])) });
    assert.deepStrictEqual([lines(lastResult(a.posted)!), host.clipboardText],
      [['Copied 2 sprites from the image', 'tiles.png: 2 × 2 sprites from pixel 0, 0', ''], 'PICO-8 Toolbox: 2 sprites at pixel 0,0 from tiles.png']);
    // A square of #111d35 is empty under the palette tried in B, whose entry 0 shows it, and not under A's.
    await deps.palette.set(uriOf(B), DARK);
    const { view: b, id: other } = await withImage(deps, B);
    const halves = block(2, 1, x => rgb(x < 8 ? '#111d35' : '#00e436'));
    await b.act({ type: 'copyImage', id: other, x: 0, y: 0, ...halves });
    await a.act({ type: 'copyImage', id, x: 0, y: 0, ...halves });
    assert.deepStrictEqual([lines(lastResult(b.posted)!)[0], lines(lastResult(a.posted)!)[0]], ['Copied 1 sprite from the image', 'Copied 2 sprites from the image']);
  });

  it('refuses a copy of nothing', async function () {
    this.timeout(4000);
    const { deps } = world();
    const { view: a, id } = await withImage(deps, A);
    await a.act({ type: 'copyImage', id, x: 16, y: 0, ...FLOWERS });
    const held = await deps.clipboard.current();
    await flush();
    a.posted.length = 0;
    // No pixel is opaque, and an opaque black takes colour 0 of the standard palette.
    await a.act({ type: 'copyImage', id, x: 0, y: 0, ...block(1, 1, () => [255, 0, 77, 127]) });
    await a.act({ type: 'copyImage', id, x: 0, y: 0, ...square('#000000') });
    await flush();
    assert.deepStrictEqual([results(a.posted).map(said), clipboards(a.posted), host.clipboardText, await deps.clipboard.current() === held],
      [[EMPTY_COPY, EMPTY_COPY], [], 'PICO-8 Toolbox: 4 sprites at pixel 16,0 from tiles.png', true]);
  });

  it('ignores a copy without an image and a block that is none', async function () {
    this.timeout(4000);
    const { deps } = world();
    const b = await shownView(deps, B, {}, BLANK);
    const { view: a, id } = await withImage(deps, A);
    await a.act({ type: 'copyImage', id, x: 19, y: 34, ...KEY });
    const held = await deps.clipboard.current();
    await flush();
    a.posted.length = 0;
    b.posted.length = 0;
    // B's view has no image.
    await b.act({ type: 'copyImage', id, x: 16, y: 0, ...FLOWERS });
    const green = () => rgb('#00e436');
    const cannot: object[] = [
      { id: id + 1, x: 16, y: 0, ...FLOWERS },
      ...[0, 17, 1.5].map(w => ({ id, x: 0, y: 0, ...block(w, 1, green) })),
      { id, x: -1, y: 0, ...KEY },
      { id, x: 1e21, y: 0, ...KEY },
      // FLOWERS is 2 squares wide and 2 high, and the image 256 × 192 pixels.
      { id, x: 241, y: 0, ...FLOWERS },
      { id, x: 0, y: 177, ...FLOWERS },
      { id, x: 16, y: 0, ...FLOWERS, pixels: KEY.pixels },
      // As long as the base64 of the pixels of one square, with no character of base64.
      { id, x: 0, y: 0, ...KEY, pixels: '*'.repeat(KEY.pixels.length) },
      { id, x: 0, y: 0, ...KEY, pixels: [...Buffer.from(KEY.pixels, 'base64')] },
      // A strip that is none (m6 Call 11): missing, empty for a block that has opaque pixels, of 33 colours, with a colour
      // twice, with a colour past 24 bits, below 0, not whole or not a number.
      ...[undefined, 7, [], span(0, 32), [0, 0], [0x1000000], [-1], [1.5], ['0']].map(strip => ({ id, x: 0, y: 0, ...KEY, strip })),
    ];
    for (const message of cannot) await a.act({ type: 'copyImage', ...message } as unknown as ViewMessage);
    await flush();
    assert.deepStrictEqual([results(a.posted), results(b.posted), clipboards(a.posted), host.clipboardText, await deps.clipboard.current() === held],
      [[], [], [], 'PICO-8 Toolbox: 1 sprite at pixel 19,34 from tiles.png', true]);
  });

  it('pastes a copy as sprites fitted to the palette of the cart it goes into', async function () {
    this.timeout(4000);
    const { deps } = world();
    await deps.matching.set('pico8');
    await deps.palette.set(uriOf(B), [...HIDDEN]);
    const b = await shownView(deps, B, {}, BLANK);
    const { view: a, id } = await withImage(deps, A);
    await a.act({ type: 'copyImage', id, x: 0, y: 0, ...square('#00e436') });
    await b.act({ type: 'paste', tab: 'sprites', replace: false });
    const pasted = lastResult(b.posted)!;
    // One edit, of B's rows alone.
    const rows = rowLines(BLANK, ['gfx', 'gff', 'map']);
    const entries = host.workspaceEdits[0]?.entries() ?? [];
    assert.deepStrictEqual([host.workspaceEdits.length, entries.map(([uri]) => uri.toString())], [1, [B.toString()]]);
    for (const { range } of entries[0][1]) {
      assert.ok(range.start.line === range.end.line && range.start.character === 0 && rows.has(range.start.line), `${JSON.stringify(range)} is no row`);
    }
    const memory = memoryIn(b);
    // The hidden colours lack #00e436, which PICO-8's rule gives #00b543, their entry 11.
    assert.deepStrictEqual([pixelsOf(memory, 1), spriteFlags(memory, 1)], [Array(64).fill(11), 0]);
    assert.deepStrictEqual([said(pasted), pasted.select], [
      ['sprites', 'done', true, 'Pasted spr(1, x, y)', 'added sprite 1', ''],
      { tab: 'sprites', rect: { x: 1, y: 0, w: 1, h: 1 } }]);
    await b.act({ type: 'undo', id: pasted.id });
    assert.equal(b.document.getText(), BLANK);
    // Nothing is tried in C, whose code sets GARDEN by one table call: #3a9d4a takes its entry 11, where the standard
    // palette gives it 3.
    const c = await shownView(deps, C, {}, cartWith(blankMemory(), [`pal({[0]=${GARDEN.join(',')}},1)`]));
    await a.act({ type: 'copyImage', id, x: 0, y: 0, ...square('#3a9d4a') });
    await c.act({ type: 'paste', tab: 'sprites', replace: false });
    assert.deepStrictEqual([lines(lastResult(c.posted)!)[0], pixelsOf(memoryIn(c), 1)], ['Pasted spr(1, x, y)', Array(64).fill(11)]);
  });

  it('places a block as a paste of sprites does', async function () {
    this.timeout(6000);
    const { deps } = world();
    await deps.matching.set('pico8');
    const { view: a, id } = await withImage(deps, A);
    await a.act({ type: 'copyImage', id, x: 16, y: 0, ...FLOWERS });
    const paste = async (view: View, more: Partial<Pick<Extract<ViewMessage, { type: 'paste' }>, 'at' | 'replace'>> = {}) => {
      await view.act({ type: 'paste', tab: 'sprites', replace: false, ...more });
      return lastResult(view.posted)!;
    };
    const b = await shownView(deps, B, {}, BLANK);
    const placed = await paste(b);
    const again = await paste(b);
    const at64 = await paste(b, { at: { tab: 'sprites', rect: { x: 0, y: 4, w: 1, h: 1 } } });
    assert.deepStrictEqual([lines(placed), lines(again), lines(at64), host.workspaceEdits.length], [
      ['Pasted spr(1, x, y, 2, 2)', 'added sprites 1–2, 17–18', ''],
      ['Already here spr(1, x, y, 2, 2)', 'sprites 1–2, 17–18 are the same as the copy; nothing changed', ''],
      ['Pasted spr(64, x, y, 2, 2)', 'added sprites 64–65, 80–81', ''], 2]);
    // Sprites 3 and 4 of C are painted, and its cell 0, 0 names sprite 3.
    const c = await shownView(deps, C, {}, cartWith(withCells(others(3, 4), { x: 0, y: 0 }, [[3]])));
    const replaced = await paste(c, { at: { tab: 'sprites', rect: { x: 3, y: 0, w: 1, h: 1 } }, replace: true });
    assert.deepStrictEqual(lines(replaced), ['Replaced spr(3, x, y, 2, 2)', 'changed sprites 3–4, 19–20', 'affected: the map']);
    // D has four free sprites and no free place of 2 × 2. Its palette is the standard one when the paste stops, and the
    // hidden colours are tried there before the button, which places the four as the stop's fit had them.
    const d = await shownView(deps, D, {}, cartWith(crowded(15, 16, 31, 32)));
    const stop = await paste(d);
    assert.deepStrictEqual(said(stop), ['sprites', 'refused', false, 'No room: no free place of 2 × 2', '4 free sprites · the largest free place is 1 × 2, at sprite 15', 'Place One by One']);
    await deps.palette.set(uriOf(D), [...HIDDEN]);
    await d.act({ type: 'fix', id: stop.id });
    const memory = memoryIn(d);
    assert.deepStrictEqual([lines(lastResult(d.posted)!), [15, 16, 31, 32].map(sprite => pixelsOf(memory, sprite))], [
      ['Pasted 4 sprites', 'added sprites 15, 16, 31, 32', ''], [flowerSquare(0, 0), flowerSquare(1, 0), flowerSquare(0, 1), flowerSquare(1, 1)]]);
    // A copy from an image is no copy of the cart it was made in, which finds the block the second time.
    const own = [await paste(a), await paste(a)];
    assert.deepStrictEqual(own.map(r => lines(r)[0]), ['Pasted spr(1, x, y, 2, 2)', 'Already here spr(1, x, y, 2, 2)']);
  });

  it('stops a paste of a block that is empty under the palette it meets', async function () {
    this.timeout(4000);
    const { deps } = world();
    await deps.palette.set(uriOf(B), DARK);
    const b = await shownView(deps, B, {}, BLANK);
    const { view: a, id } = await withImage(deps, A);
    // #111d35 takes entry 1 under A's standard palette, and entry 0, which shows it, under B's.
    await a.act({ type: 'copyImage', id, x: 0, y: 0, ...square('#111d35') });
    await b.act({ type: 'paste', tab: 'sprites', replace: false });
    assert.deepStrictEqual([lines(lastResult(a.posted)!)[0], said(lastResult(b.posted)!), host.workspaceEdits.length, b.document.getText()],
      ['Copied 1 sprite from the image', refusal('Can\'t paste: the selected sprites are empty'), 0, BLANK]);
  });

  // A transparent pixel takes the lowest transparent colour of the cart that a paste or a drop goes into, else colour 0,
  // and a square of only transparent pixels is empty whatever colour they take (m6 design 2.7, m6 Call 10).
  it('fits transparent pixels to the lowest transparent colour of the cart pasted into', async function () {
    this.timeout(6000);
    const { deps } = world();
    // B makes colours 3 and 14 transparent and 0 opaque, C no colour, and A keeps the default, colour 0 alone.
    const clear = (...colours: number[]) => STANDARD.map(colour => colours.includes(colour));
    await deps.transparency.set(uriOf(B), clear(3, 14));
    await deps.transparency.set(uriOf(C), clear());
    const b = await shownView(deps, B, {}, BLANK);
    const c = await shownView(deps, C, {}, BLANK);
    const { view: a, id } = await withImage(deps, A);
    // A square of a red outline, colour 8, round transparent pixels, and the sprite that it gives where those take the
    // colour given.
    const edge = (x: number, y: number) => x === 0 || x === 7 || y === 0 || y === 7;
    const ring = block(1, 1, (x, y) => (edge(x, y) ? rgb('#ff004d') : [0, 0, 0, 0]));
    const ringOf = (inside: number) => Array.from({ length: 64 }, (_, i) => (edge(i % 8, Math.floor(i / 8)) ? 8 : inside));
    await a.act({ type: 'copyImage', id, x: 0, y: 0, ...ring });
    await b.act({ type: 'paste', tab: 'sprites', replace: false });
    await c.act({ type: 'paste', tab: 'sprites', replace: false });
    await a.act({ type: 'pasteImage', id, x: 0, y: 0, ...ring, to: 64 });
    // Under colour 14 alone, a square of only transparent pixels is all 14 and still no sprite to copy.
    await deps.transparency.set(uriOf(A), clear(14));
    await a.act({ type: 'copyImage', id, x: 0, y: 0, ...block(1, 1, () => [0, 0, 0, 0]) });
    assert.deepStrictEqual([pixelsOf(memoryIn(b), 1), pixelsOf(memoryIn(c), 1), pixelsOf(memoryIn(a), 64), said(lastResult(a.posted)!)],
      [ringOf(3), ringOf(0), ringOf(0), EMPTY_COPY]);
  });

  // The squares of a copy are counted, and a paste or a drop is fitted, by the method of Colour Mapping kept when each
  // runs (import fixes brief 1, m6 Call 13). Under the standard palette #00001e is colour 0 by red, green and blue and
  // colour 1 by CIEDE2000, and #6cc24a colour 5 by red, green and blue and colour 11 by CIEDE2000.
  it('counts a copy and fits a paste or a drop by the method kept when each runs', async function () {
    this.timeout(6000);
    const { deps } = world();
    const b = await shownView(deps, B, {}, BLANK);
    const { view: a, id } = await withImage(deps, A);
    const copied = [];
    for (const matching of ['pico8', 'ciede2000'] as const) {
      await deps.matching.set(matching);
      await a.act({ type: 'copyImage', id, x: 0, y: 0, ...square('#00001e') });
      copied.push(said(lastResult(a.posted)!));
    }
    // A copy made under PICO-8's rule is pasted under CIEDE2000, and again under PICO-8's.
    await deps.matching.set('pico8');
    await a.act({ type: 'copyImage', id, x: 0, y: 0, ...square('#6cc24a') });
    const pasted = [];
    for (const matching of ['ciede2000', 'pico8'] as const) {
      await deps.matching.set(matching);
      await b.act({ type: 'paste', tab: 'sprites', replace: false });
      pasted.push(lines(lastResult(b.posted)!)[0]);
    }
    await deps.matching.set('ciede2000');
    await a.act({ type: 'pasteImage', id, x: 0, y: 0, ...square('#6cc24a'), to: 64 });
    assert.deepStrictEqual([copied, pasted, pixelsOf(memoryIn(b), 1), pixelsOf(memoryIn(b), 2), pixelsOf(memoryIn(a), 64)], [
      [EMPTY_COPY, ['sprites', 'done', false, 'Copied 1 sprite from the image', 'tiles.png: 1 sprite from pixel 0, 0', '']],
      ['Pasted spr(1, x, y)', 'Pasted spr(2, x, y)'], Array(64).fill(11), Array(64).fill(5), Array(64).fill(11)]);
  });

  // A picture of more than 32 colours goes through its strip of 32 colours. The view sends with a copy or a drop the strip
  // of the whole picture, and the host fits the block through it to the cart that the block goes into, so that each
  // pixel takes the entry that the view shows for it in the whole picture fitted to that cart (m6 Calls 11 and 12). The
  // block of FORTY from 32, 0 holds squares 4, 5, 12 and 13, of which 4, 5 and 12 take other entries through the strip
  // than by their own colours, so a fit of the block by its own colours would show.
  it('fits a block of a picture of more than 32 colours through the strip of the whole picture', async function () {
    this.timeout(6000);
    const { deps } = world();
    await deps.matching.set('pico8');
    await deps.palette.set(uriOf(C), [...HIDDEN]);
    const b = await shownView(deps, B, {}, BLANK);
    const c = await shownView(deps, C, {}, BLANK);
    const { view: a, id } = await withImage(deps, A);
    const strip = stripOf(FORTY), part = blockOf(FORTY, 32, 0, 16, 16), sent = { w: 2, h: 2, pixels: Buffer.from(part.data).toString('base64'), strip };
    await a.act({ type: 'copyImage', id, x: 32, y: 0, ...sent });
    await b.act({ type: 'paste', tab: 'sprites', replace: false });
    await c.act({ type: 'paste', tab: 'sprites', replace: false });
    await a.act({ type: 'pasteImage', id, x: 32, y: 0, ...sent, to: 64 });
    // The four squares of the block in the whole picture as the view fits it to a palette, each row by row.
    const pico8: Mapping = { matching: 'pico8', picks: new Map() };
    const shown = (palette: readonly number[]) => {
      const { values } = fitPixels(FORTY, palette, { mapping: pico8, strip, transparent: DEFAULT_TRANSPARENT });
      return [0, 1, 2, 3].map(square => Array.from({ length: 64 }, (_, i) => values[(8 * (square >> 1) + (i >> 3)) * 64 + 32 + 8 * (square & 1) + (i & 7)]));
    };
    const sprites = (view: View, at: number) => [at, at + 1, at + 16, at + 17].map(sprite => pixelsOf(memoryIn(view), sprite));
    assert.deepStrictEqual([sprites(b, 1), sprites(c, 1), sprites(a, 64)], [shown(STANDARD), shown(HIDDEN), shown(STANDARD)]);
    const own = fitPixels(part, STANDARD, { mapping: pico8, strip: stripOf(part), transparent: DEFAULT_TRANSPARENT }).values;
    assert.notDeepStrictEqual(Array.from({ length: 4 }, (_, square) => Array.from({ length: 64 }, (_, i) => own[(8 * (square >> 1) + (i >> 3)) * 16 + 8 * (square & 1) + (i & 7)])),
      shown(STANDARD));
  });

  // A colour takes the entry set by hand for it in the cart that a paste or a drop goes into, and not the one set in
  // the cart the copy was made in, under either method (m6 brief 9). #00e436 is colour 11 of the standard palette, for
  // which A has 9 set by hand and B 12, and C nothing.
  it('fits by the colours set by hand in the cart that a paste or a drop goes into', async function () {
    this.timeout(6000);
    const { deps } = world();
    await deps.picks.set(uriOf(A), [[0x00e436, 9]]);
    await deps.picks.set(uriOf(B), [[0x00e436, 12]]);
    const b = await shownView(deps, B, {}, BLANK);
    const c = await shownView(deps, C, {}, BLANK);
    const { view: a, id } = await withImage(deps, A);
    await a.act({ type: 'copyImage', id, x: 0, y: 0, ...square('#00e436') });
    await b.act({ type: 'paste', tab: 'sprites', replace: false });
    await c.act({ type: 'paste', tab: 'sprites', replace: false });
    await a.act({ type: 'pasteImage', id, x: 0, y: 0, ...square('#00e436'), to: 64 });
    await deps.matching.set('pico8');
    await a.act({ type: 'pasteImage', id, x: 0, y: 0, ...square('#00e436'), to: 66 });
    assert.deepStrictEqual([pixelsOf(memoryIn(b), 1), pixelsOf(memoryIn(c), 1), pixelsOf(memoryIn(a), 64), pixelsOf(memoryIn(a), 66)],
      [Array(64).fill(12), Array(64).fill(11), Array(64).fill(9), Array(64).fill(9)]);
  });

  it('pastes on any tab, and not into a .p8.png', async function () {
    this.timeout(4000);
    const { deps } = world();
    const b = await shownView(deps, B, {}, BLANK);
    const png = await shownView(deps, stubUri('/carts/b.p8.png'), { format: 'p8png' }, BLANK);
    const { view: a, id } = await withImage(deps, A);
    await a.act({ type: 'copyImage', id, x: 16, y: 0, ...FLOWERS });
    await b.act({ type: 'paste', tab: 'sfx', replace: false });
    const pasted = lastResult(b.posted)!;
    await png.act({ type: 'paste', tab: 'sprites', replace: false });
    assert.deepStrictEqual([lines(pasted)[0], pasted.tab, results(png.posted), host.workspaceEdits.length], ['Pasted spr(1, x, y, 2, 2)', 'sprites', [], 1]);
  });

  it('drops a block at the sprite named', async function () {
    this.timeout(6000);
    const { deps } = world();
    const drop = async (view: View, id: number, to: number) => {
      await view.act({ type: 'pasteImage', id, x: 16, y: 0, ...FLOWERS, to });
      return lastResult(view.posted)!;
    };
    const { view: a, id } = await withImage(deps, A);
    const dropped = await drop(a, id, 64);
    assert.deepStrictEqual([said(dropped), dropped.select, host.workspaceEdits.length], [
      ['sprites', 'done', true, 'Pasted spr(64, x, y, 2, 2)', 'added sprites 64–65, 80–81', ''], { tab: 'sprites', rect: { x: 0, y: 4, w: 2, h: 2 } }, 1]);
    await a.act({ type: 'undo', id: dropped.id });
    assert.equal(a.document.getText(), BLANK);
    // The block from sprite 14 ends on the last column of the sheet, and the one from sprite 224 on its last row.
    a.posted.length = 0;
    await drop(a, id, 14);
    await drop(a, id, 224);
    assert.deepStrictEqual(results(a.posted).map(said), [
      ['sprites', 'done', true, 'Pasted spr(14, x, y, 2, 2)', 'added sprites 14–15, 30–31', ''],
      ['sprites', 'done', true, 'Pasted spr(224, x, y, 2, 2)', 'added sprites 224–225, 240–241', '']]);
    const edits = host.workspaceEdits.length;
    // Each cart has a view of its own with the image. Sprite 65 of B is painted. Sprite 64 of C is empty and cell 3, 0 of
    // its map names it, which keeps a paste that names no exact place from it. D's parts are split, so that the block
    // from sprite 120 comes on sprites 136 and 137 as well, which are map rows.
    const stopAt = async (uri: StubUri, text: string, to: number) => {
      const { view, id: own } = await withImage(deps, uri, text);
      return said(await drop(view, own, to));
    };
    await deps.shared.set(uriOf(D), SPLIT);
    assert.deepStrictEqual([
      await stopAt(B, cartWith(others(65)), 64),
      await stopAt(C, cartWith(withCells(blankMemory(), { x: 3, y: 0 }, [[64]])), 64),
      await stopAt(D, BLANK, 120),
      host.workspaceEdits.length - edits,
    ], [
      ['sprites', 'refused', false, 'No room: no free place of 2 × 2 from sprite 64', 'sprite 65 is taken', ''],
      ['sprites', 'refused', false, 'No room: no free place of 2 × 2 from sprite 64', 'sprite 64 is taken', ''],
      refusal('Can\'t paste: this cart uses sprites 128–143 as map rows'),
      0,
    ]);
  });

  it('ignores a drop that a view cannot ask for', async function () {
    this.timeout(6000);
    const { deps } = world();
    await deps.shared.set(uriOf(B), SPLIT);
    const { view: a, id } = await withImage(deps, A);
    const { view: b, id: split } = await withImage(deps, B);
    const { view: png, id: fromPng } = await withImage(deps, stubUri('/carts/a.p8.png'), BLANK, { format: 'p8png' });
    const c = await shownView(deps, C, {}, BLANK);
    const drop = (view: View, to: number, more: object = {}) => view.act({ type: 'pasteImage', id, x: 16, y: 0, ...FLOWERS, to, ...more });
    // FLOWERS is 2 squares wide and 2 high.
    for (const to of [15, 240, 256, -1, 1.5]) await drop(a, to);
    await drop(a, 64, { id: id + 1 });
    await drop(a, 64, { version: a.document.version + 1 });
    // Sprite 136 lies in a row that is map under SPLIT, which no view can select. Such a target is ignored before the block
    // is fitted, so a block that is empty under B's palette gets no stop there either.
    await drop(b, 136, { id: split });
    await drop(b, 136, { id: split, ...square('#000000') });
    await drop(png, 64, { id: fromPng });
    // A strip that is none, as one empty for a block that has opaque pixels (m6 Call 11).
    await drop(a, 64, { strip: [] });
    await drop(a, 64, { strip: span(0, 32) });
    // C's view has no image.
    await drop(c, 64);
    assert.deepStrictEqual([[a, b, png, c].map(view => results(view.posted)), host.workspaceEdits.length], [[[], [], [], []], 0]);
  });
});
