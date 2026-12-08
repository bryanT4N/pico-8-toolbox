// The stub goes first, so that the glue below finds it in place of the vscode module.
import { disk, host, StubUri, stubUri } from './vscodeStub';
import * as assert from 'assert';
import * as path from 'path';
import type { CartViewDeps, LoadedCart } from '../src/view/cartView';
import type { HostMessage, OperationResult, ViewMessage } from '../src/view/protocol';
import { basicCart, cartText } from './helpers';
import { A, B, flush, hostHooks, lines, open, results, View, ViewOptions, waitFor, world } from './hostHarness';
import { gifHeader, pngHeader } from './imageHelpers';

const TEXT = cartText([]);
const TILES = pngHeader(16, 8, 200);
// The first bytes of a JPEG, which is none of the three formats whatever its name.
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
const MB16 = 16 * 1024 * 1024;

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

// A view of the cart, A unless named, once it has answered its ready, with nothing posted since.
async function shownView(deps: CartViewDeps, uri = A, options: ViewOptions = {}): Promise<View> {
  const view = open(deps, uri, TEXT, options);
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
    const dialogs = host.dialogs.map(({ kind, options }) => [kind, { ...options, defaultUri: path.posix.normalize(options.defaultUri.path) }]);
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
    // would give it.
    const png = await shownView(deps, stubUri('/carts/a.p8.png'), { format: 'p8png' });
    const fromPng = await choose(png, tiles);
    const startsIn = path.posix.normalize(host.dialogs.at(-1)!.options.defaultUri.path);
    assert.deepStrictEqual([fromPng.images.map(m => m.name), fromPng.results, startsIn, fromPng.images[0]?.id !== ids[0]], [['tiles.png'], [], '/carts', true]);
  });

  it('counts only the later of two choices under way', async function () {
    this.timeout(4000);
    const tiles = file('/art/tiles.png', TILES);
    // The earlier choice's dialog stays open until the later choice has given the view its image, and then gives a file,
    // which the earlier does not read.
    for (const late of [file('/art/other.png', pngHeader(8, 8)), file('/art/photo.png', JPEG)]) {
      const view = await shownView(world().deps);
      let answer: (uris: StubUri[]) => void = () => assert.fail('the dialog did not open');
      let opened = false;
      host.openDialog = () => new Promise(resolve => { opened = true; answer = resolve; });
      const earlier = view.act({ type: 'chooseImage' });
      // The host gives a message to each of the tools of the view in turn, so the dialog opens some turns later.
      await waitFor(() => opened || undefined);
      const later = await choose(view, tiles);
      answer([late]);
      await earlier;
      const read = host.fileReads.map(String).includes(late.toString());
      assert.deepStrictEqual([images(view.posted), results(view.posted), read, await readyAgain(view)], [later.images, [], false, ['show', ...later.images]], late.path);
    }
    // The later begins while the earlier reads its file, and its dialog is cancelled: the view keeps no image.
    const view = await shownView(world().deps);
    const before = host.dialogs.length;
    host.reading = () => {
      host.reading = () => undefined;
      dialogGives(undefined);
      return view.act({ type: 'chooseImage' });
    };
    const got = await choose(view, tiles);
    assert.deepStrictEqual([got, host.dialogs.length - before, await readyAgain(view)], [{ images: [], results: [] }, 2, ['show']]);
  });
});
