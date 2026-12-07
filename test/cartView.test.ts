// The stub goes first, so that the glue below finds it in place of the vscode module.
import {
  disk, EventEmitter, host, installLs, memento, Range, resetHost, StubDocument, stubUri, TabInputCustom, TabInputText, tabGroup, TextEditorRevealType,
  textDocument,
} from './vscodeStub';
import * as assert from 'assert';
import * as fs from 'fs';
import type * as vscode from 'vscode';
import { Cart } from '../src/cart/cart';
import type { PartUse } from '../src/cart/parts';
import type { CartCode } from '../src/code/ls';
import { exportCommand, showCodeCommand } from '../src/commands/cartCommands';
import type { ExportFormat } from '../src/pico8/export';
import { CartClipboard } from '../src/view/cartClipboard';
import { CartSource, CartViewDeps, LoadedCart, refreshOnSettings, showCartView } from '../src/view/cartView';
import { CodePalettes } from '../src/view/codePalettes';
import { MapFollowsStore } from '../src/view/mapFollows';
import { PaletteStore } from '../src/view/paletteStore';
import { CartPanels } from '../src/view/panels';
import { PartUsesStore } from '../src/view/partUses';
import { HostMessage, RevealTarget, ViewMessage } from '../src/view/protocol';
import { loadCart, loadP8 } from '../src/view/providers';
import { RecentCarts } from '../src/view/recent';
import { ReloadNotice } from '../src/view/reloadNotice';
import { SPLIT } from './artHelpers';
import { basicCart, cartText, codeOf, FakePlayer, fixture, lsApi } from './helpers';
import * as harness from './hostHarness';
import { GARDEN, inFile, lit, pal, tbl } from './paletteHelpers';

const uri = stubUri('/carts/basic.p8') as unknown as vscode.Uri;
const imageUri = stubUri('/carts/basic.p8.png') as unknown as vscode.Uri;
const KEY = 'pico-8-toolbox.sharedRegion:' + uri.toString();
const FOLLOWS_KEY = 'pico-8-toolbox.mapFollows:' + uri.toString();
const PALETTE_KEY = 'pico-8-toolbox.palette:' + uri.toString();
const flush = () => new Promise(resolve => setImmediate(resolve));
const cartLoad = async () => ({ kind: 'cart' as const, cart: basicCart() });
const noActions: CartViewDeps['actions'] = { run: async () => undefined, locate: async () => undefined };
// No view of these tests is expected to log an error.
const noLog: CartViewDeps['log'] = { error: (...args: unknown[]) => assert.fail(`logged: ${args.map(String).join(' ')}`) };

// The readings of the code that the tests of a suite made, which an afterEach of the suite disposes, so that a wait that
// one test starts asks nothing of the PICO-8-LS of the next.
const readers: CodePalettes[] = [];
function reader(): CodePalettes {
  const made = new CodePalettes();
  readers.push(made);
  return made;
}
const disposeReaders = () => { readers.splice(0).forEach(made => made.dispose()); };

// Opens a cart view on a panel that records what the host posts and how often it is revealed, and sends ready from the
// webview unless told not to. The view is of basic.p8, or of basic.p8.png when the format says so. Its settings are kept
// by new stores on state, or by the stores given, which views share as the views of one window do.
interface OpenOptions {
  panels?: CartPanels; shared?: PartUsesStore; mapFollows?: MapFollowsStore; palette?: PaletteStore; codePalettes?: CodePalettes;
  visible?: boolean; ready?: boolean; actions?: CartViewDeps['actions']; format?: CartSource['format'];
}
function open(load: CartSource['load'], state: vscode.Memento, options: OpenOptions = {}) {
  const receive = new EventEmitter<ViewMessage>();
  const viewState = new EventEmitter<void>();
  const disposed = new EventEmitter<void>();
  const changed = new EventEmitter<void>();
  const posted: HostMessage[] = [];
  const panel = {
    active: true,
    visible: options.visible ?? true,
    revealed: 0,
    reveal() { panel.revealed++; },
    webview: {
      options: {},
      html: '',
      cspSource: 'csp',
      asWebviewUri: (resource: unknown) => resource,
      postMessage: async (message: HostMessage) => { posted.push(message); return true; },
      onDidReceiveMessage: receive.event,
    },
    onDidDispose: disposed.event,
    onDidChangeViewState: viewState.event,
  };
  const deps: CartViewDeps = {
    extensionUri: stubUri('/extension') as unknown as vscode.Uri,
    panels: options.panels ?? new CartPanels(),
    shared: options.shared ?? new PartUsesStore(state),
    mapFollows: options.mapFollows ?? new MapFollowsStore(state),
    palette: options.palette ?? new PaletteStore(state),
    codePalettes: options.codePalettes ?? reader(),
    recent: new RecentCarts(),
    actions: options.actions ?? noActions,
    clipboard: new CartClipboard(),
    notice: new ReloadNotice(memento().state),
    player: new FakePlayer(),
    log: noLog,
  };
  const format = options.format ?? 'p8';
  const source: CartSource = { uri: format === 'p8' ? uri : imageUri, format, load, onDidChange: changed.event };
  showCartView(panel as unknown as vscode.WebviewPanel, source, deps);
  if (options.ready ?? true) receive.fire({ type: 'ready' });
  const activate = () => { panel.active = true; viewState.fire(); };
  return { posted, receive, panel, activate, change: () => changed.fire(), close: () => disposed.fire() };
}

// The messages that change what the view shows, without clipboard, which says what a paste would place, and undoable,
// which says what Undo would undo.
const views = (posted: HostMessage[]) => posted.filter(m => m.type !== 'clipboard' && m.type !== 'undoable');
const shown = (posted: HostMessage[]) => views(posted).map(m => (m.type === 'reveal' ? ['reveal', m.target] : [m.type]));
// The uses of the parts that each show sends.
const usesShown = (posted: HostMessage[]) => views(posted).map(m => (m.type === 'show' ? m.data.uses : m.type));
const eight = (use: PartUse) => Array.from({ length: 8 }, () => use);

// The rejections that nothing handled while the steps ran, which VS Code would log as errors of the extension.
async function unhandledDuring(steps: () => void): Promise<unknown[]> {
  const rejections: unknown[] = [];
  const record = (reason: unknown) => { rejections.push(reason); };
  process.on('unhandledRejection', record);
  try {
    steps();
    await flush();
    await flush();
  } finally {
    process.off('unhandledRejection', record);
  }
  return rejections;
}

describe('cart view host', () => {
  afterEach(disposeReaders);
  afterEach(resetHost);

  it('reads a .p8 from the document text, so the offsets of the layout are the offsets of the document', async () => {
    const text = fs.readFileSync(fixture('basic.p8'), 'latin1').replace(/\n/g, '\r\n');
    // The file on disk starts with a BOM, which VS Code leaves out of the document text.
    disk.set(uri.toString(), Buffer.from('\uFEFF' + text, 'utf8'));
    const document = { uri, getText: () => text };
    const loaded = await loadP8(document);
    assert.equal(loaded.kind, 'cart');
    const layout = (loaded as { cart: Cart }).cart.layout!;
    const starts = [0];
    for (let i = text.indexOf('\n'); i < text.length - 1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
    assert.deepEqual(layout.lines.map(line => line.start), starts);
    assert.deepEqual(layout.lines.map(line => text.slice(line.start, line.end)), text.split('\r\n').slice(0, -1));
    assert.equal(layout.bom, false);
  });
  it('stores the use that a view sets for the parts it names, and shows it in every view of the cart', async () => {
    const { stored, state } = memento();
    const settings = {
      panels: new CartPanels(), shared: new PartUsesStore(state), mapFollows: new MapFollowsStore(state), palette: new PaletteStore(state), codePalettes: reader(),
    };
    refreshOnSettings(settings);
    const both = [open(cartLoad, state, settings), open(cartLoad, state, settings)];
    await flush();
    both.forEach(({ posted }) => { posted.length = 0; });
    both[1].receive.fire({ type: 'setParts', parts: [0, 1, 2, 3], use: 'map' });
    await flush();
    const halves = ['map', 'map', 'map', 'map', 'sprites', 'sprites', 'sprites', 'sprites'];
    assert.deepStrictEqual([stored.get(KEY), both.map(({ posted }) => usesShown(posted))], [halves, [[halves], [halves]]]);
    both.forEach(({ posted }) => { posted.length = 0; });
    both[0].receive.fire({ type: 'setParts', parts: [7], use: 'other' });
    await flush();
    const lastOther = [...halves.slice(0, 7), 'other'];
    assert.deepStrictEqual([stored.get(KEY), both.map(({ posted }) => usesShown(posted))], [lastOther, [[lastOther], [lastOther]]]);
  });
  it('ignores a setParts that names no part or no use', async () => {
    const { stored, state } = memento();
    const { posted, receive } = open(cartLoad, state);
    await flush();
    posted.length = 0;
    for (const parts of [[], [8], [1, 1], [0.5], 'x']) receive.fire({ type: 'setParts', parts, use: 'map' } as unknown as ViewMessage);
    for (const use of ['undecided', 3]) receive.fire({ type: 'setParts', parts: [0], use } as unknown as ViewMessage);
    await flush();
    assert.deepStrictEqual([[...stored], posted], [[], []]);
  });
  // What milestone 4 stored reads as the uses it stood for, and a cart that never stored a use, or a value that is not
  // one, as all sprites (m5 Call 2).
  it('sends the uses of the eight parts with the cart\'s data', async () => {
    const opened = [{}, { [KEY]: 'undecided' }, { [KEY]: 'sprites' }, { [KEY]: 7 }, { [KEY]: 'map' }, { [KEY]: [...SPLIT] }]
      .map(values => open(cartLoad, memento(values).state));
    await flush();
    assert.deepStrictEqual(opened.map(({ posted }) => usesShown(posted)),
      [[eight('sprites')], [eight('sprites')], [eight('sprites')], [eight('sprites')], [eight('map')], [SPLIT]]);
  });
  it('posts a file that cannot be read as readError, and a file that is not a cart as notCart with its format', async () => {
    const gone = stubUri('/carts/gone.p8.png') as unknown as vscode.Uri;
    disk.set(imageUri.toString(), Buffer.from('pico-8 cartridge'));
    const views = [
      open(() => loadCart(gone), memento().state, { format: 'p8png' }),
      open(async () => { throw new Error('disk gone'); }, memento().state),
      open(() => loadCart(imageUri), memento().state, { format: 'p8png' }),
      open(async () => loadP8({ getText: () => 'hello\n' }), memento().state),
    ];
    await flush();
    const said = (m: HostMessage) => (m.type === 'readError' ? [m.type, m.message] : m.type === 'notCart' ? [m.type, m.message, m.format] : [m.type]);
    assert.deepEqual(views.map(({ posted }) => posted.map(said)), [
      [['readError', 'The file cannot be read: no file file:///carts/gone.p8.png']],
      [['readError', 'The file cannot be read: disk gone']],
      [['notCart', 'This file is not a PICO-8 cart image: it does not read as a PNG image.', 'p8png']],
      [['notCart', 'This file is not a PICO-8 cart: its first line does not begin with "pico-8 cartridge".', 'p8']]]);
  });
  it('ignores every message that neither the view nor its tools send', async () => {
    const { stored, state } = memento();
    const runs: unknown[] = [];
    const { posted, receive } = open(cartLoad, state, { actions: { ...noActions, run: async cart => { runs.push(cart); } } });
    await flush();
    posted.length = 0;
    for (const type of ['showCode', 'export', 'convert', 'bogus']) receive.fire({ type, format: 'html', text: 'spr(1, x, y)', line: 1 } as unknown as ViewMessage);
    await flush();
    assert.deepEqual([posted, [...stored.keys()], host.clipboard, runs, host.shownDocuments, host.executed], [[], [], [], [], [], []]);
  });
  it('copies the text of a copy message to the clipboard, and ignores one that is not a string of at most 200 characters', async () => {
    const { receive } = open(cartLoad, memento().state);
    await flush();
    const longest = 'x'.repeat(200);
    for (const text of ['spr(3, x, y)', longest, longest + 'x', 42, undefined, ['spr(3, x, y)']]) {
      receive.fire({ type: 'copy', text } as unknown as ViewMessage);
    }
    await flush();
    assert.deepEqual(host.clipboard, ['spr(3, x, y)', longest]);
  });
  it('lets the page run only its own script, by a nonce new for each page, and load only its style sheet and data images, from the dist and media folders', () => {
    const webviews = [open(cartLoad, memento().state), open(cartLoad, memento().state)].map(view => view.panel.webview);
    const nonces = webviews.map(webview => /<script nonce="([^"]*)"/.exec(webview.html)?.[1] ?? '');
    webviews.forEach((webview, i) => {
      const html = webview.html;
      // 16 random bytes in base64.
      assert.match(nonces[i], /^[A-Za-z0-9+/]{22}==$/);
      assert.deepEqual([...html.matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/g)].map(m => m[1]),
        [`default-src 'none'; img-src data:; style-src csp; script-src 'nonce-${nonces[i]}'`]);
      assert.deepEqual([...html.matchAll(/<(?:script|link)\b[^>]*>/g)].map(m => m[0]), [
        '<link rel="stylesheet" href="file:///extension/media/cart.css">',
        `<script nonce="${nonces[i]}" src="file:///extension/dist/webview.js">`]);
      // A policy in a meta tag governs only what comes after it.
      assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<link'));
      const options = webview.options as vscode.WebviewOptions;
      assert.deepEqual({ ...options, localResourceRoots: options.localResourceRoots?.map(String) },
        { enableScripts: true, localResourceRoots: ['file:///extension/dist', 'file:///extension/media'] });
    });
    assert.notEqual(nonces[0], nonces[1]);
  });
  it('sends the stored uses again when the store fails', async () => {
    const { posted, receive } = open(cartLoad, memento({ [KEY]: 'map' }, { failUpdate: true }).state);
    await flush();
    receive.fire({ type: 'setParts', parts: [0], use: 'sprites' });
    await flush();
    assert.deepStrictEqual(usesShown(posted), [eight('map'), eight('map')]);
  });
  it('shows a cart again when a tried palette that its code comes to set cannot be dropped', async () => {
    const tried = GARDEN.map((value, colour) => (colour === 11 ? 138 : value));
    const { stored, state } = memento({ [PALETTE_KEY]: tried }, { failUpdate: true });
    const settings = {
      panels: new CartPanels(), shared: new PartUsesStore(state), mapFollows: new MapFollowsStore(state), palette: new PaletteStore(state), codePalettes: reader(),
    };
    refreshOnSettings(settings);
    const { posted } = open(cartLoad, state, settings);
    await flush();
    posted.length = 0;
    installLs(lsApi({ apiVersion: 2, cartCode: async () => codeOf([uri.toString()], [inFile(uri.toString(), pal(3, tbl([0, 0], ...tried.slice(1)), lit(1)))]) }));
    await settings.codePalettes.read(uri);
    await flush();
    assert.deepStrictEqual([stored.get(PALETTE_KEY), shown(posted)], [tried, [['show']]]);
  });
  it('sends the cart\'s switch with its data, on until off is stored', async () => {
    const opened = [{}, { [FOLLOWS_KEY]: 'no' }, { [FOLLOWS_KEY]: 0 }, { [FOLLOWS_KEY]: true }, { [FOLLOWS_KEY]: false }]
      .map(values => open(cartLoad, memento(values).state));
    await flush();
    assert.deepEqual(opened.map(({ posted }) => views(posted).map(m => (m.type === 'show' ? m.data.mapFollows : m.type))),
      [[true], [true], [true], [true], [false]]);
  });
  it('stores the switch that a view sets', async () => {
    const { stored, state } = memento();
    const { receive } = open(cartLoad, state);
    for (const on of ['false', 0, null, undefined]) receive.fire({ type: 'setMapFollows', on } as unknown as ViewMessage);
    await flush();
    assert.deepEqual([...stored], []);
    receive.fire({ type: 'setMapFollows', on: false });
    await flush();
    assert.deepEqual([...stored], [[FOLLOWS_KEY, false]]);
    const failing = open(cartLoad, memento({}, { failUpdate: true }).state);
    await flush();
    failing.receive.fire({ type: 'setMapFollows', on: false });
    await flush();
    assert.deepEqual(views(failing.posted).map(m => (m.type === 'show' ? m.data.mapFollows : m.type)), [true, true]);
  });
  it('shows a setting that one view changes in every view of the cart', async () => {
    const { state } = memento();
    const settings = {
      panels: new CartPanels(), shared: new PartUsesStore(state), mapFollows: new MapFollowsStore(state), palette: new PaletteStore(state), codePalettes: reader(),
    };
    refreshOnSettings(settings);
    const both = [open(cartLoad, state, settings), open(cartLoad, state, settings)];
    await flush();
    both.forEach(({ posted }) => { posted.length = 0; });
    both[0].receive.fire({ type: 'setMapFollows', on: false });
    await flush();
    assert.deepEqual(both.map(({ posted }) => views(posted).map(m => (m.type === 'show' ? m.data.mapFollows : m.type))), [[false], [false]]);
  });
  // Nothing reads the cart's code for its use of the shared memory (m5 design 3.1).
  it('posts the first view at once and asks PICO-8-LS nothing for it', async () => {
    // An answer that never comes would hold a view that waited for one.
    let asked = 0;
    installLs(lsApi({ cartCode: () => { asked++; return new Promise<CartCode>(() => undefined); } }));
    const p8 = open(cartLoad, memento().state);
    const image = open(cartLoad, memento().state, { format: 'p8png' });
    await flush();
    // A cart without a document, as this .p8 and the .p8.png are here, shows version 0.
    const versions = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'show' ? [m.version] : []));
    assert.deepEqual([shown(p8.posted), versions(p8.posted), versions(image.posted), asked], [[['show']], [0], [0], 0]);
  });
});

describe('the palette of a cart view', () => {
  harness.hostHooks();
  const cart = harness.A as unknown as vscode.Uri;
  const text = cartText([['__lua__', ['pal({[0]=0,129,2,131,4,5,6,7,8,9,10,139,12,13,14,15},1)']]]);
  // GARDEN with entry 11 at 138.
  const tried = GARDEN.map((value, colour) => (colour === 11 ? 138 : value));
  const shows = (posted: HostMessage[]) => posted.filter(m => m.type === 'show').length;
  // PICO-8-LS, whose answer for A sets the palette by one table call.
  const setting = (values: readonly number[]) => installLs(lsApi({
    apiVersion: 2, cartCode: async () => harness.answer([harness.A], [pal(3, tbl([0, values[0]], ...values.slice(1)), lit(1))]),
  }));
  // Views of A once each has shown the cart, with nothing posted since.
  async function viewsOfA(deps: CartViewDeps, count: number) {
    const views = Array.from({ length: count }, () => harness.open(deps, harness.A, text));
    await harness.waitFor(() => views.every(view => shows(view.posted) === 1) || undefined);
    views.forEach(view => { view.posted.length = 0; });
    return views;
  }

  it('drops a tried palette once the code sets the same', async () => {
    const { deps } = harness.world();
    await deps.palette.set(cart, tried);
    const [view] = await viewsOfA(deps, 1);
    setting(tried);
    await deps.codePalettes.read(cart);
    await harness.waitFor(() => shows(view.posted) === 1 || undefined);
    await flush();
    assert.deepStrictEqual([deps.palette.get(cart), shows(view.posted)], [undefined, 1]);
  });
  it('shows a cart again when the reading of its code changes, and keeps a tried palette that differs', async () => {
    const { deps } = harness.world();
    await deps.palette.set(cart, tried);
    const views = await viewsOfA(deps, 2);
    setting(GARDEN);
    await deps.codePalettes.read(cart);
    await harness.waitFor(() => views.every(view => shows(view.posted) === 1) || undefined);
    await flush();
    assert.deepStrictEqual([deps.palette.get(cart), views.map(view => shows(view.posted))], [tried, [1, 1]]);
  });
});

describe('the buttons of the notices and the empty label', () => {
  afterEach(disposeReaders);
  afterEach(resetHost);

  it('runs the cart for a run message', async () => {
    const runs: unknown[][] = [];
    const actions: CartViewDeps['actions'] = { ...noActions, run: async cart => { runs.push([String(cart.uri), cart.format]); } };
    const views = [open(cartLoad, memento().state, { actions }), open(cartLoad, memento().state, { actions, format: 'p8png' })];
    await flush();
    for (const view of views) view.receive.fire({ type: 'run' });
    await flush();
    assert.deepEqual(runs, [['file:///carts/basic.p8', 'p8'], ['file:///carts/basic.p8.png', 'p8png']]);
  });
  it('selects the line of a goToLine message in the text of a .p8, and ignores it for a .p8.png or a line outside the document', async () => {
    const cart = stubUri('/carts/basic.p8');
    // Line 4 has 129 digits, and the text ends in a line break, so that its last line, 5, is empty.
    const document = textDocument(cart, cartText([['__gfx__', ['0'.repeat(129)]]]));
    host.documents = [document];
    host.tabGroups = [tabGroup(1, [new TabInputCustom(cart, 'pico-8-toolbox.cart')])];
    const view = open(cartLoad, memento().state);
    const image = open(cartLoad, memento().state, { format: 'p8png' });
    await flush();
    const rejected = await unhandledDuring(() => {
      for (const line of [0, 6, 2.5, '4', undefined]) view.receive.fire({ type: 'goToLine', line } as unknown as ViewMessage);
      image.receive.fire({ type: 'goToLine', line: 4 });
    });
    const ignored = [...host.shownDocuments];
    view.receive.fire({ type: 'goToLine', line: 4 });
    await flush();
    host.tabGroups.push(tabGroup(3, [new TabInputText(cart)]));
    view.receive.fire({ type: 'goToLine', line: 5 });
    await flush();
    const line4 = new Range(3, 0, 3, 129), line5 = new Range(4, 0, 4, 0);
    assert.deepEqual([ignored, rejected], [[], []]);
    assert.deepEqual(host.shownDocuments.map(({ target, options }) => [target === document, options]),
      [[true, { viewColumn: -2, selection: line4 }], [true, { viewColumn: 3, selection: line5 }]]);
    assert.deepEqual(host.revealed, [{ range: line4, type: TextEditorRevealType.InCenter }, { range: line5, type: TextEditorRevealType.InCenter }]);
  });
  it('reopens a .p8 in the text editor for openAsText', async () => {
    const notCart = async () => ({ kind: 'notCart' as const, message: 'not a cart' });
    const views = [open(notCart, memento().state), open(notCart, memento().state, { format: 'p8png' })];
    await flush();
    for (const view of views) view.receive.fire({ type: 'openAsText' });
    await flush();
    assert.deepEqual(host.executed, [['vscode.openWith', uri, 'default']]);
  });
});

describe('reveal in the cart view', () => {
  afterEach(disposeReaders);
  const key = uri.toString();
  const sfx8: RevealTarget = { tab: 'sfx', sfx: 8 };
  const pattern4: RevealTarget = { tab: 'music', selection: { kind: 'pattern', pattern: 4 } };

  it('reveals a target in the most recently active panel of the cart, and reports a cart that has no panel', async () => {
    const panels = new CartPanels();
    const first = open(cartLoad, memento().state, { panels });
    const second = open(cartLoad, memento().state, { panels });
    await flush();
    first.posted.length = 0;
    second.posted.length = 0;
    assert.equal(panels.reveal(key, sfx8), true);
    assert.deepEqual([shown(first.posted), first.panel.revealed, shown(second.posted), second.panel.revealed], [[], 0, [['reveal', sfx8]], 1]);
    second.panel.active = false;
    first.activate();
    assert.equal(panels.reveal(key, pattern4), true);
    assert.deepEqual([shown(first.posted), first.panel.revealed, second.panel.revealed], [[['reveal', pattern4]], 1, 1]);
    assert.equal(panels.reveal('file:///carts/other.p8', sfx8), false);
  });
  it('stops revealing in a panel once it is closed', async () => {
    const panels = new CartPanels();
    const view = open(cartLoad, memento().state, { panels });
    await flush();
    view.close();
    assert.equal(panels.reveal(key, sfx8), false);
  });
  it('ignores a target out of range or of another kind', async () => {
    const panels = new CartPanels();
    const view = open(cartLoad, memento().state, { panels });
    await flush();
    view.posted.length = 0;
    const bad = [{ tab: 'sfx', sfx: 64 }, { tab: 'music', selection: { kind: 'pattern', pattern: -1 } }, { tab: 'sprites', sprite: 1.5 }, { tab: 'map', sprite: 1 }] as unknown as RevealTarget[];
    assert.deepEqual(bad.map(target => panels.reveal(key, target)), [false, false, false, false]);
    assert.deepEqual([view.posted, view.panel.revealed], [[], 0]);
    panels.revealWhenReady(key, sfx8);
    bad.forEach(target => panels.revealWhenReady(key, target));
    assert.deepEqual(panels.takePendingReveal(key), sfx8);
  });
  it('keeps a pending target while the cart has a panel, and forgets it when the last panel closes', async () => {
    const panels = new CartPanels();
    const first = open(cartLoad, memento().state, { panels });
    const second = open(cartLoad, memento().state, { panels });
    await flush();
    panels.revealWhenReady(key, sfx8);
    first.close();
    second.posted.length = 0;
    second.receive.fire({ type: 'ready' });
    await flush();
    assert.deepEqual(shown(second.posted), [['show'], ['reveal', sfx8]]);
    panels.revealWhenReady(key, pattern4);
    second.close();
    assert.equal(panels.takePendingReveal(key), undefined);
  });
  it('keeps the target for a hidden panel, which has no live webview, and posts it after the show that answers its next ready', async () => {
    const panels = new CartPanels();
    const view = open(cartLoad, memento().state, { panels, visible: false });
    await flush();
    view.posted.length = 0;
    assert.equal(panels.reveal(key, sfx8), true);
    assert.deepEqual([shown(view.posted), view.panel.revealed], [[], 1]);
    view.panel.visible = true;
    view.receive.fire({ type: 'ready' });
    await flush();
    assert.deepEqual(shown(view.posted), [['show'], ['reveal', sfx8]]);
  });
  it('posts the last target given before ready once, after the show that answers ready', async () => {
    const panels = new CartPanels();
    panels.revealWhenReady(key, sfx8);
    panels.revealWhenReady(key, pattern4);
    const view = open(cartLoad, memento().state, { panels });
    await flush();
    view.change();
    await flush();
    assert.deepEqual(shown(view.posted), [['show'], ['reveal', pattern4], ['show']]);
    assert.equal(panels.takePendingReveal(key), undefined);
  });
  it('posts the pending target after the show of a later load when that load overtakes the answer to ready', async () => {
    const panels = new CartPanels();
    panels.revealWhenReady(key, sfx8);
    let finishFirst: () => void = () => undefined;
    let loads = 0;
    const load = () => (++loads === 1
      ? new Promise<{ kind: 'cart'; cart: Cart }>(resolve => { finishFirst = () => resolve({ kind: 'cart', cart: basicCart() }); })
      : cartLoad());
    const view = open(load, memento().state, { panels });
    view.change();
    await flush();
    finishFirst();
    await flush();
    assert.deepEqual(shown(view.posted), [['show'], ['reveal', sfx8]]);
  });
  it('forgets the pending target when the answer to ready says the file is not a cart or cannot be read', async () => {
    const answers: [string, CartSource['load']][] = [
      ['notCart', async () => ({ kind: 'notCart', message: 'not a cart' })],
      ['readError', async () => ({ kind: 'readError', message: 'The file cannot be read: gone' })],
    ];
    for (const [type, load] of answers) {
      const panels = new CartPanels();
      panels.revealWhenReady(key, sfx8);
      const view = open(load, memento().state, { panels });
      await flush();
      assert.deepEqual(shown(view.posted), [[type]]);
      assert.equal(panels.takePendingReveal(key), undefined);
    }
  });
  it('posts a target to a visible panel that has not sent ready, and drops the target that was waiting for ready', async () => {
    const panels = new CartPanels();
    panels.revealWhenReady(key, sfx8);
    const view = open(cartLoad, memento().state, { panels, ready: false });
    assert.equal(panels.reveal(key, pattern4), true);
    view.receive.fire({ type: 'ready' });
    await flush();
    assert.deepEqual(shown(view.posted), [['reveal', pattern4], ['show']]);
  });
});

describe('Export from the title bar', () => {
  afterEach(resetHost);

  it('loads the cart of the uri, with the unsaved text of its open document', async () => {
    const image = stubUri('/carts/basic.p8.png');
    disk.set(uri.toString(), Buffer.from(cartText([['__label__', []]])));
    disk.set(image.toString(), fs.readFileSync(fixture('basic.p8.png')));
    const asked: unknown[][] = [];
    const actions = {
      export: async (cart: Pick<CartSource, 'uri' | 'format' | 'load'>, format: ExportFormat) => {
        const loaded = await cart.load();
        asked.push([String(cart.uri), cart.format, format, loaded.kind === 'cart' ? loaded.cart.hasLabel : loaded.message]);
      },
    };
    host.documents = [{ uri: stubUri('/carts/basic.p8'), getText: () => cartText([['__label__', ['']]]) }];
    await exportCommand(actions, uri, 'html');
    host.documents = [];
    await exportCommand(actions, uri, 'bin');
    host.activeTab = new TabInputCustom(image, 'pico-8-toolbox.cartImage');
    await exportCommand(actions, undefined, 'sheet');
    assert.deepEqual(asked, [
      ['file:///carts/basic.p8', 'p8', 'html', true],
      ['file:///carts/basic.p8', 'p8', 'bin', false],
      ['file:///carts/basic.p8.png', 'p8png', 'sheet', true]]);
  });
  it('loads a .p8 or a .p8.png that cannot be read as a read error that says why', async () => {
    const loads: LoadedCart[] = [];
    const actions = { export: async (cart: Pick<CartSource, 'load'>) => { loads.push(await cart.load()); } };
    for (const file of ['/carts/gone.p8', '/carts/gone.p8.png']) await exportCommand(actions, stubUri(file) as unknown as vscode.Uri, 'html');
    assert.deepEqual(loads, [
      { kind: 'readError', message: 'The file cannot be read: no file file:///carts/gone.p8' },
      { kind: 'readError', message: 'The file cannot be read: no file file:///carts/gone.p8.png' }]);
  });
});

describe('Show Code', () => {
  afterEach(resetHost);

  it('opens the .p8 text in the group where it is open, else beside', async () => {
    const cart = stubUri('/carts/basic.p8');
    const document: StubDocument = { uri: cart, getText: () => '' };
    host.documents = [document];
    host.tabGroups = [tabGroup(1, [new TabInputCustom(cart, 'pico-8-toolbox.cart'), new TabInputText(stubUri('/carts/other.p8'))])];
    await showCodeCommand(uri);
    host.tabGroups.push(tabGroup(3, [new TabInputText(cart)]));
    host.activeTab = new TabInputCustom(cart, 'pico-8-toolbox.cart');
    await showCodeCommand(undefined);
    assert.deepEqual(host.shownDocuments.map(({ target, options }) => [target === document, options]),
      [[true, { viewColumn: -2 }], [true, { viewColumn: 3 }]]);
  });
});
