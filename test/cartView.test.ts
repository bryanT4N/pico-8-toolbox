// The stub goes first, so that the glue below finds it in place of the vscode module.
import {
  disk, EventEmitter, host, installLs, memento, Range, resetHost, StubDocument, StubUri, stubUri, TabInputCustom, TabInputText, tabGroup,
  TextEditorRevealType, textDocument, uninstallLs,
} from './vscodeStub';
import * as assert from 'assert';
import * as fs from 'fs';
import type * as vscode from 'vscode';
import type { ArtClip } from '../src/art/clip';
import { Cart } from '../src/cart/cart';
import { blankMemory } from '../src/cart/memory';
import { HIDDEN_COLOURS, STANDARD_PALETTE } from '../src/cart/palette';
import type { PartUse } from '../src/cart/parts';
import type { Call, CartCode, LsRange } from '../src/code/ls';
import { exportCommand, showCodeCommand } from '../src/commands/cartCommands';
import type { ExportFormat } from '../src/pico8/export';
import { CartClipboard, clipMarker } from '../src/view/cartClipboard';
import { CartSetting } from '../src/view/cartSetting';
import { CartSource, CartViewDeps, LoadedCart, refreshOnSettings, showCartView } from '../src/view/cartView';
import type { CodePalettes } from '../src/view/codePalettes';
import { GlobalSetting } from '../src/view/globalSetting';
import { ImageFolderStore } from '../src/view/imageFolder';
import { MapFollowsStore } from '../src/view/mapFollows';
import { MatchingStore } from '../src/view/matching';
import { PaletteStore } from '../src/view/paletteStore';
import { CartPanels } from '../src/view/panels';
import { PartUsesStore } from '../src/view/partUses';
import { PicksStore } from '../src/view/picksStore';
import { PresetStore } from '../src/view/presets';
import { HostMessage, RevealTarget, ViewData, ViewMessage } from '../src/view/protocol';
import { loadCart, loadP8 } from '../src/view/providers';
import { RecentCarts } from '../src/view/recent';
import { ReloadNotice } from '../src/view/reloadNotice';
import { SheetPanelsStore } from '../src/view/sheetPanels';
import { ShowTransparencyStore } from '../src/view/showTransparency';
import { FontFolderStore } from '../src/view/textSettings';
import { TransparencyStore } from '../src/view/transparencyStore';
import { SPLIT } from './artHelpers';
import { basicCart, cartText, codeOf, delay, FakePlayer, fixture, lsApi, settle } from './helpers';
import * as harness from './hostHarness';
import { GARDEN, inFile, lit, pal, palt, tbl, unsure } from './paletteHelpers';

const uri = stubUri('/carts/basic.p8') as unknown as vscode.Uri;
const imageUri = stubUri('/carts/basic.p8.png') as unknown as vscode.Uri;
const KEY = 'pico-8-toolbox.sharedRegion:' + uri.toString();
const FOLLOWS_KEY = 'pico-8-toolbox.mapFollows:' + uri.toString();
const PALETTE_KEY = 'pico-8-toolbox.palette:' + uri.toString();
const TRANSPARENCY_KEY = 'pico-8-toolbox.transparency:' + uri.toString();
const flush = () => new Promise(resolve => setImmediate(resolve));
const cartLoad = async () => ({ kind: 'cart' as const, cart: basicCart() });
const noActions: CartViewDeps['actions'] = { run: async () => undefined, locate: async () => undefined };
// No view of these tests is expected to log an error.
const noLog: CartViewDeps['log'] = { error: (...args: unknown[]) => assert.fail(`logged: ${args.map(String).join(' ')}`) };

// Opens a cart view on a panel that records what the host posts and how often it is revealed, and sends ready from the
// webview unless told not to. The view is of basic.p8, or of basic.p8.png when the format says so. Its settings are kept
// by new stores on state, or by the stores given, which views share as the views of one window do, and so is the
// clipboard of the window.
interface OpenOptions {
  panels?: CartPanels; shared?: PartUsesStore; mapFollows?: MapFollowsStore; palette?: PaletteStore; transparency?: TransparencyStore;
  codePalettes?: CodePalettes;
  sheetPanels?: SheetPanelsStore; matching?: MatchingStore; picks?: PicksStore; showTransparency?: ShowTransparencyStore; visible?: boolean; ready?: boolean; actions?: CartViewDeps['actions']; format?: CartSource['format'];
  clipboard?: CartClipboard;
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
    transparency: options.transparency ?? new TransparencyStore(state),
    codePalettes: options.codePalettes ?? harness.reader(),
    sheetPanels: options.sheetPanels ?? new SheetPanelsStore(state),
    matching: options.matching ?? new MatchingStore(state),
    picks: options.picks ?? new PicksStore(state),
    showTransparency: options.showTransparency ?? new ShowTransparencyStore(state),
    presets: new PresetStore(state),
    imageFolder: new ImageFolderStore(state),
    text: harness.texts(state),
    fontFolder: new FontFolderStore(state),
    recent: new RecentCarts(),
    actions: options.actions ?? noActions,
    clipboard: options.clipboard ?? new CartClipboard(),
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
  afterEach(harness.disposeReaders);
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
      panels: new CartPanels(), shared: new PartUsesStore(state), mapFollows: new MapFollowsStore(state), palette: new PaletteStore(state),
      transparency: new TransparencyStore(state), codePalettes: harness.reader(), sheetPanels: new SheetPanelsStore(state), matching: new MatchingStore(state), picks: new PicksStore(state),
      showTransparency: new ShowTransparencyStore(state), presets: new PresetStore(state), text: harness.texts(state),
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
  // A text that is no copy of the window leaves nothing to paste, which every view is told (m5 palette Call 19).
  it('copies the text of a copy message to the clipboard, and ignores one that is not a string of at most 200 characters', async () => {
    // Two views of the window, while its clipboard holds a copy of sprites.
    const clipboard = new CartClipboard();
    const views = [open(cartLoad, memento().state, { clipboard }), open(cartLoad, memento().state, { clipboard })];
    await flush();
    const copy: ArtClip = { kind: 'sprites', uri: 'file:///carts/other.p8', file: 'other.p8', memory: blankMemory(), rect: { x: 1, y: 0, w: 1, h: 1 }, sprites: [1] };
    const holds = await clipboard.set(copy, 7);
    await flush();
    const held = () => views.map(({ posted }) => posted.flatMap(m => (m.type === 'clipboard' ? [m.holds] : [])).at(-1));
    const copied = held();
    const longest = 'x'.repeat(200);
    for (const text of [longest + 'x', 42, undefined, ['spr(3, x, y)']]) views[0].receive.fire({ type: 'copy', text } as unknown as ViewMessage);
    await flush();
    const ignored = held();
    for (const text of ['spr(3, x, y)', longest]) views[0].receive.fire({ type: 'copy', text });
    await flush();
    assert.deepEqual(host.clipboard, [clipMarker(copy), 'spr(3, x, y)', longest]);
    assert.deepStrictEqual([copied, ignored, held()], [[holds, holds], [holds, holds], [null, null]]);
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
      panels: new CartPanels(), shared: new PartUsesStore(state), mapFollows: new MapFollowsStore(state), palette: new PaletteStore(state),
      transparency: new TransparencyStore(state), codePalettes: harness.reader(), sheetPanels: new SheetPanelsStore(state), matching: new MatchingStore(state), picks: new PicksStore(state),
      showTransparency: new ShowTransparencyStore(state), presets: new PresetStore(state), text: harness.texts(state),
    };
    refreshOnSettings(settings);
    const { posted } = open(cartLoad, state, settings);
    await flush();
    posted.length = 0;
    installLs(lsApi({ apiVersion: 3, cartCode: async () => codeOf([uri.toString()], [inFile(uri.toString(), pal(3, tbl([0, 0], ...tried.slice(1)), lit(1)))]) }));
    await settings.codePalettes.read(uri);
    await flush();
    assert.deepStrictEqual([stored.get(PALETTE_KEY), shown(posted)], [tried, [['show']]]);
  });
  // m6 Call 4.
  it('shows a cart again when tried transparent colours that its code comes to set cannot be dropped', async () => {
    const tried = Array.from({ length: 16 }, (_, colour) => colour === 0 || colour === 3);
    const { stored, state } = memento({ [TRANSPARENCY_KEY]: tried }, { failUpdate: true });
    const settings = {
      panels: new CartPanels(), shared: new PartUsesStore(state), mapFollows: new MapFollowsStore(state), palette: new PaletteStore(state),
      transparency: new TransparencyStore(state), codePalettes: harness.reader(), sheetPanels: new SheetPanelsStore(state), matching: new MatchingStore(state), picks: new PicksStore(state),
      showTransparency: new ShowTransparencyStore(state), presets: new PresetStore(state), text: harness.texts(state),
    };
    refreshOnSettings(settings);
    const { posted } = open(cartLoad, state, settings);
    await flush();
    posted.length = 0;
    installLs(lsApi({ apiVersion: 3, cartCode: async () => codeOf([uri.toString()], [inFile(uri.toString(), palt(3, 3, true))]) }));
    await settings.codePalettes.read(uri);
    await flush();
    assert.deepStrictEqual([stored.get(TRANSPARENCY_KEY), shown(posted)], [tried, [['show']]]);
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
      panels: new CartPanels(), shared: new PartUsesStore(state), mapFollows: new MapFollowsStore(state), palette: new PaletteStore(state),
      transparency: new TransparencyStore(state), codePalettes: harness.reader(), sheetPanels: new SheetPanelsStore(state), matching: new MatchingStore(state), picks: new PicksStore(state),
      showTransparency: new ShowTransparencyStore(state), presets: new PresetStore(state), text: harness.texts(state),
    };
    refreshOnSettings(settings);
    const both = [open(cartLoad, state, settings), open(cartLoad, state, settings)];
    await flush();
    both.forEach(({ posted }) => { posted.length = 0; });
    both[0].receive.fire({ type: 'setMapFollows', on: false });
    await flush();
    assert.deepEqual(both.map(({ posted }) => views(posted).map(m => (m.type === 'show' ? m.data.mapFollows : m.type))), [[false], [false]]);
  });
  // Only the code of a .p8 open as a document is read (m5 palette Call 9), and nothing reads it for the use of the shared
  // memory (m5 design 3.1).
  it('asks PICO-8-LS nothing for a .p8.png or a cart without a document', async () => {
    // An answer that never comes would hold a view that waited for one.
    let asked = 0;
    installLs(lsApi({ apiVersion: 3, cartCode: () => { asked++; return new Promise<CartCode>(() => undefined); } }));
    const p8 = open(cartLoad, memento().state);
    const image = open(cartLoad, memento().state, { format: 'p8png' });
    await flush();
    // A cart without a document, as this .p8 and the .p8.png are here, shows version 0.
    const said = (posted: HostMessage[]) => views(posted).map(m => (m.type === 'show' ? [m.version, m.data.palette.code.kind] : [m.type]));
    assert.deepEqual([said(p8.posted), said(image.posted), asked], [[[0, 'notRead']], [[0, 'notRead']], 0]);
  });
});

describe('a cart view when its window gets the focus (m7 flow Ruling 8)', () => {
  harness.hostHooks();
  const shows = ({ posted }: harness.View) => posted.flatMap(m => (m.type === 'show' ? [m.data] : []));
  // For each store of a setting that a view shows, by its name in the deps: what another window stores there, under the
  // setting of cart A or of every cart, and where a show has it. VS Code puts it into the state of this window, whose
  // stores tell nothing of it.
  const ELSEWHERE: Record<string, { of: 'cart' | 'every cart'; key: string; value: unknown; shown: (data: ViewData) => unknown }> = {
    shared: { of: 'cart', key: 'pico-8-toolbox.sharedRegion:file:///carts/a.p8', value: [...SPLIT], shown: data => data.uses },
    mapFollows: { of: 'cart', key: 'pico-8-toolbox.mapFollows:file:///carts/a.p8', value: false, shown: data => data.mapFollows },
    palette: { of: 'cart', key: 'pico-8-toolbox.palette:file:///carts/a.p8', value: [...GARDEN], shown: data => data.palette.current },
    transparency: {
      of: 'cart', key: 'pico-8-toolbox.transparency:file:///carts/a.p8', value: GARDEN.map((_, entry) => entry === 3), shown: data => data.palette.transparent,
    },
    sheetPanels: { of: 'cart', key: 'pico-8-toolbox.sheetPanels:file:///carts/a.p8', value: ['image'], shown: data => data.expanded },
    picks: { of: 'cart', key: 'pico-8-toolbox.picks:file:///carts/a.p8', value: [[0xff004d, 9]], shown: data => data.picks },
    matching: { of: 'every cart', key: 'pico-8-toolbox.colourMapping', value: 'pico8', shown: data => data.matching },
    showTransparency: { of: 'every cart', key: 'pico-8-toolbox.showTransparency', value: true, shown: data => data.showTransparency },
    presets: { of: 'every cart', key: 'pico-8-toolbox.palettePresets', value: [[...GARDEN], null, null, null], shown: data => data.presets },
  };
  // A world with a view of A and one of B, once each has shown its cart, and what the two show after a step.
  async function twoCarts() {
    const world = harness.world();
    const views = [harness.A, harness.B].map(uri => harness.open(world.deps, uri, cartText([])));
    await harness.waitFor(() => views.every(view => shows(view).length === 1) || undefined);
    const after = async (step: () => void) => {
      views.forEach(view => { view.posted.length = 0; });
      step();
      await settle();
      return views.map(shows);
    };
    return { world, after };
  }
  const focus = (focused: boolean) => host.windowStateChanged.fire({ focused });

  it('shows its cart again where another window has changed a setting that it shows, whichever it is, once and with what the stores give now', async () => {
    const { world, after } = await twoCarts();
    // A store that is new in the deps of a view fails here until it stands above. A view shows nothing of the folders
    // in which the two dialogs open.
    const stores = Object.entries(world.deps).filter(([, dep]) => dep instanceof CartSetting || dep instanceof GlobalSetting).map(([name]) => name);
    assert.deepStrictEqual(stores.sort(), [...Object.keys(ELSEWHERE), 'imageFolder', 'fontFolder'].sort());
    for (const [name, { of, key, value, shown }] of Object.entries(ELSEWHERE)) {
      const told = await after(() => { (of === 'cart' ? world.settings : world.stored).set(key, value); });
      const focused = await after(() => focus(true));
      const again = await after(() => focus(true));
      // What the views of A and of B show after each of the three steps.
      const once = [value], none: unknown[] = [];
      assert.deepStrictEqual([told, focused, again].map(views => views.map(data => data.map(shown))),
        [[none, none], [once, of === 'cart' ? none : once], [none, none]], name);
    }
  });

  // A show closes an open menu.
  it('is left alone where its settings are those that it shows, and while the window loses the focus', async () => {
    const { world, after } = await twoCarts();
    const unchanged = await after(() => focus(true));
    // What this window changes is shown at once, and a focus after it has nothing to show.
    await after(() => { void world.deps.mapFollows.set(harness.A as unknown as vscode.Uri, false); });
    const own = await after(() => focus(true));
    const lost = await after(() => {
      world.settings.set(ELSEWHERE.shared.key, ELSEWHERE.shared.value);
      focus(false);
    });
    assert.deepStrictEqual([unchanged, own, lost], [[[], []], [[], []], [[], []]]);
  });

  it('is left alone while it shows a notice, which no setting changes, as that of a file that is not a cart', async () => {
    const world = harness.world(), { posted } = harness.open(world.deps, harness.A, 'hello\n');
    await harness.waitFor(() => posted.find(m => m.type === 'notCart'));
    posted.length = 0;
    world.settings.set(ELSEWHERE.shared.key, ELSEWHERE.shared.value);
    focus(true);
    await settle();
    assert.deepStrictEqual(posted, []);
  });
});

describe('the palette of a cart view', () => {
  harness.hostHooks();
  const cart = harness.A as unknown as vscode.Uri;
  const text = cartText([['__lua__', ['pal({[0]=0,129,2,131,4,5,6,7,8,9,10,139,12,13,14,15},1)']]]);
  // GARDEN with entry 11 at 138.
  const tried = GARDEN.map((value, colour) => (colour === 11 ? 138 : value));
  const shows = (posted: HostMessage[]) => posted.filter(m => m.type === 'show').length;
  // A table call that sets the palette, on line 3 of A.
  const tableCall = (values: readonly number[]) => pal(3, tbl([0, values[0]], ...values.slice(1)), lit(1));
  // PICO-8-LS, whose answer for A, the first of the files, holds these calls.
  const answering = (files: StubUri[], calls: Call[]) => installLs(lsApi({ apiVersion: 3, cartCode: async () => harness.answer(files, calls) }));
  // PICO-8-LS, whose answer for A sets the palette by one table call.
  const setting = (values: readonly number[]) => answering([harness.A], [tableCall(values)]);
  // Views of A, of the text given or of text, once each has shown the cart, with nothing posted since.
  async function viewsOfA(deps: CartViewDeps, count: number, body = text) {
    const views = Array.from({ length: count }, () => harness.open(deps, harness.A, body));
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
  it('drops the standard palette tried once a reading without PICO-8-LS, or of code that sets none, comes', async () => {
    setting(GARDEN);
    const { deps } = harness.world();
    const [view] = await viewsOfA(deps, 1);
    // What the store holds after the step, the kind of the reading then, and how many shows the step brought.
    const after = async (step: () => PromiseLike<unknown>) => {
      view.posted.length = 0;
      await step();
      await harness.waitFor(() => shows(view.posted) > 0 || undefined);
      await flush();
      return [deps.palette.get(cart), deps.codePalettes.last(cart)?.kind, shows(view.posted)];
    };
    const standard = [...STANDARD_PALETTE];
    const tryStandard = () => deps.palette.set(cart, standard);
    const read = () => deps.codePalettes.read(cart);
    const overGarden = await after(tryStandard);
    uninstallLs();
    const withoutLs = await after(read);
    setting(GARDEN);
    await after(read);
    await after(tryStandard);
    answering([harness.A], []);
    const setsNone = await after(read);
    assert.deepStrictEqual([overGarden, withoutLs, setsNone], [[standard, 'set', 1], [undefined, 'needsLs', 1], [undefined, 'none', 1]]);
  });
  it('waits for the reading of the code before the first view, 300 ms at most', async function () {
    this.timeout(3000);
    const drawn = (posted: HostMessage[]) => harness.palettes(posted).map(palette => [palette.current, palette.code.kind]);
    // Without PICO-8-LS the show comes at once.
    const without = harness.open(harness.world().deps, harness.A, text);
    await flush();
    const atOnce = drawn(without.posted);
    // An answer at once is in the one show that answers ready.
    setting(GARDEN);
    const quick = harness.open(harness.world().deps, harness.A, text);
    await harness.waitFor(() => shows(quick.posted) > 0 || undefined);
    await flush();
    assert.deepStrictEqual([atOnce, drawn(quick.posted)], [[[STANDARD_PALETTE, 'needsLs']], [[GARDEN, 'set']]]);

    // An answer that takes a second, which the test waits for before it ends, comes in a show of its own.
    const answers: Promise<CartCode>[] = [];
    installLs(lsApi({
      apiVersion: 3,
      cartCode: () => {
        const later = delay(1000).then(() => harness.answer([harness.A], [tableCall(GARDEN)]));
        answers.push(later);
        return later;
      },
    }));
    const slow = harness.open(harness.world().deps, harness.A, text);
    await delay(200);
    const before = drawn(slow.posted);
    await delay(200);
    const after = drawn(slow.posted);
    await harness.waitFor(() => shows(slow.posted) === 2 || undefined);
    await Promise.all(answers);
    await flush();
    assert.deepStrictEqual([before, after, drawn(slow.posted)],
      [[], [[STANDARD_PALETTE, 'notRead']], [[STANDARD_PALETTE, 'notRead'], [GARDEN, 'set']]]);
  });
  it('shows a number typed into a pal call once, when the typing has stopped', async function () {
    this.timeout(3000);
    let asked = 0;
    installLs(lsApi({
      apiVersion: 3,
      cartCode: async () => {
        asked++;
        return harness.answer([harness.A], harness.callsIn(harness.A, harness.textOf(harness.A), ['pal']));
      },
    }));
    const [view] = await viewsOfA(harness.world().deps, 1, cartText([['__lua__', ['pal(1,1,1)']]]));
    asked = 0;
    // A change of the text as typing makes it, which the editor tells.
    const type = (from: string, to: string) => {
      view.document.setText(view.document.getText().replace(from, to));
      host.changed.fire({ document: view.document, contentChanges: [] });
    };
    // Entry 1 of each show, with the kind of the reading that it shows: entry 1 alone would read 1 under the standard
    // palette as well.
    const entry1 = () => harness.palettes(view.posted).map(palette => [palette.current[1], palette.code.kind]);
    type('pal(1,1,1)', 'pal(1,13,1)');
    await flush();
    const first = entry1();
    await delay(100);
    type('pal(1,13,1)', 'pal(1,139,1)');
    await flush();
    const second = entry1();
    await harness.waitFor(() => harness.palettes(view.posted).some(palette => palette.current[1] === 139) || undefined);
    // Long enough for a second read, had the second change not started the wait of the first anew.
    await delay(150);
    assert.deepStrictEqual([first, second, entry1(), asked],
      [[[1, 'set']], [[1, 'set'], [1, 'set']], [[1, 'set'], [1, 'set'], [139, 'set']], 1]);
  });
  it('tries a colour, a whole row and a revert for the cart, in every view of it', async () => {
    const { deps } = harness.world();
    const views = await viewsOfA(deps, 2);
    // What the store holds after the message that the second view posts, and what each view shows then.
    const after = async (message: ViewMessage) => {
      views.forEach(view => { view.posted.length = 0; });
      views[1].receive.fire(message);
      await flush();
      return [deps.palette.get(cart), views.map(view => harness.palettes(view.posted).map(palette => [palette.current, palette.tried]))];
    };
    const eleven = STANDARD_PALETTE.map((value, entry) => (entry === 11 ? 139 : value));
    assert.deepStrictEqual(await after({ type: 'tryColour', entry: 11, colour: 139 }), [eleven, [[[eleven, true]], [[eleven, true]]]]);
    assert.deepStrictEqual(await after({ type: 'tryAll', hidden: true }), [HIDDEN_COLOURS, [[[HIDDEN_COLOURS, true]], [[HIDDEN_COLOURS, true]]]]);
    assert.deepStrictEqual(await after({ type: 'revertPalette' }), [undefined, [[[STANDARD_PALETTE, false]], [[STANDARD_PALETTE, false]]]]);
    // A second try sent before the show of the first comes back keeps the first, since each is applied to the palette
    // that the host has, not to the one last shown (m5 palette Call 8).
    views.forEach(view => { view.posted.length = 0; });
    views[1].receive.fire({ type: 'tryColour', entry: 1, colour: 129 });
    views[1].receive.fire({ type: 'tryColour', entry: 2, colour: 130 });
    await flush();
    const both = STANDARD_PALETTE.map((value, entry) => (entry === 1 ? 129 : entry === 2 ? 130 : value));
    assert.deepStrictEqual([deps.palette.get(cart), views.map(view => harness.palettes(view.posted).at(-1)?.current)], [both, [both, both]]);
  });
  it('starts a try from the palette that the code sets', async () => {
    setting(GARDEN);
    const { deps } = harness.world();
    const [view] = await viewsOfA(deps, 1);
    view.receive.fire({ type: 'tryColour', entry: 1, colour: 1 });
    await flush();
    assert.deepStrictEqual(deps.palette.get(cart), GARDEN.map((value, entry) => (entry === 1 ? 1 : value)));
  });
  it('keeps no tried palette that equals what shows without it', async () => {
    setting(GARDEN);
    const { deps } = harness.world();
    const [view] = await viewsOfA(deps, 1);
    // What the store holds after the message, and how many shows it brought.
    const after = async (message: ViewMessage) => {
      view.posted.length = 0;
      view.receive.fire(message);
      await flush();
      return [deps.palette.get(cart), shows(view.posted)];
    };
    const same = await after({ type: 'tryColour', entry: 11, colour: 139 });
    const away = await after({ type: 'tryColour', entry: 11, colour: 138 });
    const back = await after({ type: 'tryColour', entry: 11, colour: 139 });
    // Under a code that sets none, what shows without a try is the standard palette.
    answering([harness.A], []);
    await deps.codePalettes.read(cart);
    await flush();
    const standard = await after({ type: 'tryAll', hidden: false });
    assert.deepStrictEqual([same, away, back, standard], [[undefined, 0], [tried, 1], [undefined, 1], [undefined, 0]]);
  });
  it('ignores a try that names no entry or no colour', async () => {
    const { deps } = harness.world();
    const [view] = await viewsOfA(deps, 1);
    for (const entry of [16, -1, 0.5, 'x']) view.receive.fire({ type: 'tryColour', entry, colour: 139 } as unknown as ViewMessage);
    for (const colour of [16, 127, 144, 1.5]) view.receive.fire({ type: 'tryColour', entry: 11, colour } as unknown as ViewMessage);
    view.receive.fire({ type: 'tryAll', hidden: 'x' } as unknown as ViewMessage);
    await flush();
    assert.deepStrictEqual([deps.palette.get(cart), view.posted], [undefined, []]);
  });
  it('sends the stored palette again when the store fails', async () => {
    const { deps } = harness.world();
    const palette = new PaletteStore(memento({ ['pico-8-toolbox.palette:' + harness.A.toString()]: tried }, { failUpdate: true }).state);
    const [view] = await viewsOfA({ ...deps, palette }, 1);
    for (const message of [{ type: 'tryColour', entry: 11, colour: 139 }, { type: 'tryAll', hidden: true }, { type: 'revertPalette' }] as const) {
      view.receive.fire(message);
      await flush();
    }
    assert.deepStrictEqual(harness.palettes(view.posted).map(shown => [shown.current, shown.tried]), [[tried, true], [tried, true], [tried, true]]);
  });
  it('stores which panels a view expands, for the cart, and shows it in every view of it', async () => {
    const { deps, settings } = harness.world();
    const views = await viewsOfA(deps, 2);
    // What is stored under the key of the cart's panels after the message that the second view posts, and the panels
    // that each view shows then (m5 palette Call 10).
    const after = async (message: ViewMessage) => {
      views.forEach(view => { view.posted.length = 0; });
      views[1].receive.fire(message);
      await flush();
      return [
        settings.get('pico-8-toolbox.sheetPanels:' + harness.A.toString()),
        views.map(view => view.posted.flatMap(m => (m.type === 'show' ? [m.data.expanded] : []))),
      ];
    };
    assert.deepStrictEqual(await after({ type: 'setPanel', panel: 'palette', expanded: true }), [['palette'], [[['palette']], [['palette']]]]);
    for (const bad of [{ panel: 'x', expanded: false }, { panel: 'palette', expanded: 'yes' }]) {
      assert.deepStrictEqual(await after({ type: 'setPanel', ...bad } as unknown as ViewMessage), [['palette'], [[], []]]);
    }
    assert.deepStrictEqual(await after({ type: 'setPanel', panel: 'palette', expanded: false }), [[], [[[]], [[]]]]);
  });
  // The panel expanded last is the one whose body shows where the pane has no room for both (m5 image Call 6).
  it('keeps the panels in the order in which they were expanded', async () => {
    const { deps, settings } = harness.world();
    const [view] = await viewsOfA(deps, 1);
    await deps.sheetPanels.set(cart, ['palette', 'image']);
    await flush();
    // What is stored under the key of the cart's panels after the message, and the panels of the show that it brings.
    const after = async (message: ViewMessage) => {
      view.posted.length = 0;
      view.receive.fire(message);
      await flush();
      return [settings.get('pico-8-toolbox.sheetPanels:' + harness.A.toString()), view.posted.flatMap(m => (m.type === 'show' ? [m.data.expanded] : []))];
    };
    assert.deepStrictEqual(await after({ type: 'setPanel', panel: 'palette', expanded: true }), [['image', 'palette'], [['image', 'palette']]]);
    assert.deepStrictEqual(await after({ type: 'setPanel', panel: 'image', expanded: false }), [['palette'], [['palette']]]);
    assert.deepStrictEqual(await after({ type: 'setPanel', panel: 'image', expanded: true }), [['palette', 'image'], [['palette', 'image']]]);
  });
  it('opens the code where the palette is set', async () => {
    setting(GARDEN);
    const { deps } = harness.world();
    const [view] = await viewsOfA(deps, 1);
    const rangeOf = ({ start, end }: LsRange) => new Range(start.line, start.character, end.line, end.character);
    // The documents that the message showed, each with its selection.
    const opened = async (target: harness.View, message: ViewMessage) => {
      host.shownDocuments = [];
      target.receive.fire(message);
      await flush();
      return host.shownDocuments.map(({ target: document, options }) => [document, (options as vscode.TextDocumentShowOptions).selection]);
    };
    // A reading that PICO-8-LS gives now for the cart, and for another.
    const read = async (uri: StubUri = harness.A) => {
      await deps.codePalettes.read(uri as unknown as vscode.Uri);
      await flush();
    };
    const call = tableCall(GARDEN);
    assert.deepStrictEqual(await opened(view, { type: 'showPaletteCode' }), [[view.document, rangeOf(call.range)]]);
    assert.deepStrictEqual(await opened(view, { type: 'showPaletteCode', colour: 11 }), [[view.document, rangeOf(call.args[0].table![11].range)]]);

    // A .p8.png opens nothing, even with a reading of its uri, which nothing makes.
    const image = stubUri('/carts/a.p8.png');
    const imageView = harness.open(deps, image, text, { format: 'p8png' });
    await read(image);
    assert.deepStrictEqual(await opened(imageView, { type: 'showPaletteCode' }), []);

    // A call in a file that the cart includes opens that file, while its text has the call's first line.
    const lib = textDocument(harness.LIB, '-- lib.lua\n\n\npal(t,1)\n');
    host.documents.push(lib);
    const inLib = inFile(harness.LIB.toString(), call);
    answering([harness.A, harness.LIB], [inLib]);
    await read();
    assert.deepStrictEqual(await opened(view, { type: 'showPaletteCode' }), [[lib, rangeOf(inLib.range)]]);
    lib.setText('-- lib.lua\n');
    assert.deepStrictEqual(await opened(view, { type: 'showPaletteCode' }), []);
    // A file that can no longer be opened is a failure that nothing expects, which goes to the log.
    answering([harness.A], [inFile('file:///carts/gone.lua', call)]);
    await read();
    assert.deepStrictEqual(await opened(view, { type: 'showPaletteCode' }), []);
    assert.deepStrictEqual(harness.logged.splice(0).map(args => args.map(String).join(' ')), ['An operation failed: Error: no document file:///carts/gone.lua']);

    // A colour that no call sets, a colour of 16 and a reading that is not set open nothing.
    answering([harness.A], [pal(3, lit(1), lit(129), lit(1))]);
    await read();
    const unset = [await opened(view, { type: 'showPaletteCode', colour: 2 }), await opened(view, { type: 'showPaletteCode', colour: 16 })];
    answering([harness.A], []);
    await read();
    assert.deepStrictEqual([...unset, await opened(view, { type: 'showPaletteCode' })], [[], [], []]);
  });
});

describe('the transparent colours of a cart view', () => {
  harness.hostHooks();
  const cart = harness.A as unknown as vscode.Uri;
  const text = cartText([['__lua__', ['pal(1,129,1)', 'palt(14,true)', 'palt(0,false)']]]);
  const shows = (posted: HostMessage[]) => posted.filter(m => m.type === 'show').length;
  // Sixteen colours, these transparent and the others opaque.
  const clear = (...colours: number[]) => Array.from({ length: 16 }, (_, colour) => colours.includes(colour));
  // PICO-8-LS of the version given, 3 unless named, whose answer for A holds these calls.
  const answering = (calls: Call[], apiVersion = 3) => installLs(lsApi({ apiVersion, cartCode: async () => harness.answer([harness.A], calls) }));
  // palt(14,true) on line 3 of A, which makes colours 0 and 14 transparent with the default.
  const fourteen = palt(3, 14, true);
  async function viewsOfA(deps: CartViewDeps, count: number) {
    const views = Array.from({ length: count }, () => harness.open(deps, harness.A, text));
    await harness.waitFor(() => views.every(view => shows(view.posted) === 1) || undefined);
    views.forEach(view => { view.posted.length = 0; });
    return views;
  }
  const read = async (deps: CartViewDeps) => {
    await deps.codePalettes.read(cart);
    await flush();
  };

  // m6 Call 4.
  it('tries a colour transparent or opaque for the cart, in every view of it, and keeps no try that leads back to what shows without it', async () => {
    answering([fourteen]);
    const { deps } = harness.world();
    const views = await viewsOfA(deps, 2);
    // What the store holds after the message that the second view posts, and what each view shows then.
    const after = async (message: ViewMessage) => {
      views.forEach(view => { view.posted.length = 0; });
      views[1].receive.fire(message);
      await flush();
      return [deps.transparency.get(cart), views.map(view => harness.palettes(view.posted).map(palette => [palette.transparent, palette.transparencyTried]))];
    };
    assert.deepStrictEqual(await after({ type: 'tryTransparent', entry: 0, transparent: false }), [clear(14), [[[clear(14), true]], [[clear(14), true]]]]);
    assert.deepStrictEqual(await after({ type: 'tryTransparent', entry: 0, transparent: false }), [clear(14), [[], []]]);
    assert.deepStrictEqual(await after({ type: 'tryTransparent', entry: 3, transparent: true }), [clear(3, 14), [[[clear(3, 14), true]], [[clear(3, 14), true]]]]);
    await after({ type: 'tryTransparent', entry: 3, transparent: false });
    assert.deepStrictEqual(await after({ type: 'tryTransparent', entry: 0, transparent: true }), [undefined, [[[clear(0, 14), false]], [[clear(0, 14), false]]]]);
    // The palette is tried apart from the transparent colours.
    assert.deepStrictEqual([deps.palette.get(cart), harness.palettes(views[0].posted).at(-1)?.tried], [undefined, false]);
    for (const bad of [{ entry: 16, transparent: true }, { entry: 0.5, transparent: true }, { entry: 1, transparent: 'yes' }, { entry: 1 }]) {
      assert.deepStrictEqual(await after({ type: 'tryTransparent', ...bad } as unknown as ViewMessage), [undefined, [[], []]], JSON.stringify(bad));
    }
  });

  it('drops a tried transparency once the code sets the same, and each tried store on its own', async () => {
    answering([fourteen]);
    const { deps } = harness.world();
    const [view] = await viewsOfA(deps, 1);
    const tried = GARDEN.map((value, colour) => (colour === 11 ? 138 : value));
    await deps.palette.set(cart, tried);
    await deps.transparency.set(cart, clear(0, 3, 14));
    await flush();
    answering([fourteen, palt(4, 3, true)]);
    view.posted.length = 0;
    await read(deps);
    const dropped = [deps.palette.get(cart), deps.transparency.get(cart), harness.palettes(view.posted).at(-1)?.transparencyTried];
    // The standard palette tried and the default transparency tried, under a code that sets the transparency only.
    await deps.palette.set(cart, [...STANDARD_PALETTE]);
    await deps.transparency.set(cart, clear(0));
    await flush();
    answering([palt(4, 3, true)]);
    await read(deps);
    assert.deepStrictEqual([dropped, [deps.palette.get(cart), deps.transparency.get(cart)]], [[tried, undefined, false], [undefined, clear(0)]]);
  });

  it('sends the stored transparent colours again when the store fails', async () => {
    answering([fourteen]);
    const { deps } = harness.world();
    const tried = clear(3);
    const transparency = new TransparencyStore(memento({ ['pico-8-toolbox.transparency:' + harness.A.toString()]: tried }, { failUpdate: true }).state);
    const [view] = await viewsOfA({ ...deps, transparency }, 1);
    view.receive.fire({ type: 'tryTransparent', entry: 5, transparent: true });
    await flush();
    assert.deepStrictEqual(harness.palettes(view.posted).map(shown => [shown.transparent, shown.transparencyTried]), [[tried, true]]);
  });

  // Show Transparency holds for every cart: off until a view presses it, kept in the global state, and every view of every
  // cart shows again once it is stored; a store that fails sends the kept state again (m6 Call 9).
  it('keeps Show Transparency that a view sets, and shows every view of every cart again', async () => {
    const { deps, stored } = harness.world();
    const views = [...await viewsOfA(deps, 2), harness.open(deps, harness.B, text)];
    await harness.waitFor(() => shows(views[2].posted) === 1 || undefined);
    views[2].posted.length = 0;
    const shown = () => views.map(view => view.posted.flatMap(m => (m.type === 'show' ? [m.data.showTransparency] : [])));
    for (const on of ['true', 1, undefined]) views[0].receive.fire({ type: 'setShowTransparency', on } as unknown as ViewMessage);
    await flush();
    const ignored = [[...stored.keys()], shown()];
    views[2].receive.fire({ type: 'setShowTransparency', on: true });
    await harness.waitFor(() => shown().every(states => states.length > 0) || undefined);
    const pressed = [stored.get('pico-8-toolbox.showTransparency'), shown()];
    const failing = harness.world({ failGlobal: true }).deps;
    const [view] = await viewsOfA(failing, 1);
    view.receive.fire({ type: 'setShowTransparency', on: true });
    await harness.waitFor(() => shows(view.posted) === 1 || undefined);
    assert.deepStrictEqual([ignored, pressed, view.posted.flatMap(m => (m.type === 'show' ? [m.data.showTransparency] : []))],
      [[[], [[], [], []]], [true, [[true], [true], [true]]], [false]]);
  });

  it('reverts both the palette and the transparent colours', async () => {
    const { deps } = harness.world();
    const [view] = await viewsOfA(deps, 1);
    view.receive.fire({ type: 'tryColour', entry: 11, colour: 139 });
    view.receive.fire({ type: 'tryTransparent', entry: 14, transparent: true });
    await flush();
    const both = [deps.palette.get(cart) !== undefined, deps.transparency.get(cart)];
    view.posted.length = 0;
    view.receive.fire({ type: 'revertPalette' });
    await flush();
    const shown = harness.palettes(view.posted).at(-1);
    assert.deepStrictEqual([both, deps.palette.get(cart), deps.transparency.get(cart), shown && [shown.current, shown.tried, shown.transparent, shown.transparencyTried]],
      [[true, clear(0, 14)], undefined, undefined, [[...STANDARD_PALETTE], false, clear(0), false]]);
  });

  // m6 Calls 2 and 5: what the last line of the Palette panel says comes from the two readings that one answer gives.
  it('sends what the code says of the transparent colours, from version 3 of the interface', async () => {
    answering([]);
    const { deps } = harness.world();
    const [view] = await viewsOfA(deps, 1);
    // The kinds of the palette's code and of the transparency's in the latest show, after a reading of these calls.
    const kinds = async (calls: Call[], apiVersion?: number) => {
      answering(calls, apiVersion);
      view.posted.length = 0;
      await read(deps);
      const palette = harness.palettes(view.posted).at(-1)!;
      return [palette.code.kind, palette.codeTransparency];
    };
    const entry = pal(2, lit(1), lit(129), lit(1));
    const readings = [
      await kinds([entry, fourteen], 2), await kinds([entry, fourteen]), await kinds([entry, unsure(fourteen)]), await kinds([palt(3, -1), palt(4, 2, false)]), await kinds([entry]),
    ];
    assert.deepStrictEqual(readings, [
      ['needsLs', { kind: 'needsLs' }],
      ['set', { kind: 'set', places: clear(14).map(on => (on ? { file: 'a.p8', line: 4, transparent: true } : null)) }],
      ['set', { kind: 'unreadable' }],
      ['none', { kind: 'unreadable' }],
      ['set', { kind: 'none' }],
    ]);
    // A .p8.png has no reading of its code.
    const image = harness.open(deps, stubUri('/carts/a.p8.png'), text, { format: 'p8png' });
    await harness.waitFor(() => harness.palettes(image.posted).length > 0 || undefined);
    assert.deepStrictEqual(harness.palettes(image.posted)[0].codeTransparency, { kind: 'notRead' });
  });

  it('opens the code where a colour is made transparent or opaque, and the first call that sets the palette or a transparent colour', async () => {
    const entry = pal(2, lit(1), lit(129), lit(1)), opaque = palt(4, 0, false);
    answering([fourteen, entry, opaque]);
    const { deps } = harness.world();
    const [view] = await viewsOfA(deps, 1);
    const rangeOf = ({ start, end }: LsRange) => new Range(start.line, start.character, end.line, end.character);
    const opened = async (message: ViewMessage) => {
      host.shownDocuments = [];
      view.receive.fire(message);
      await flush();
      return host.shownDocuments.map(({ options }) => (options as vscode.TextDocumentShowOptions).selection);
    };
    assert.deepStrictEqual([
      await opened({ type: 'showPaletteCode', colour: 14, palt: true }), await opened({ type: 'showPaletteCode', colour: 0, palt: true }),
      await opened({ type: 'showPaletteCode', colour: 1, palt: true }), await opened({ type: 'showPaletteCode', colour: 1 }),
      await opened({ type: 'showPaletteCode' }), await opened({ type: 'showPaletteCode', colour: 14, palt: 1 } as unknown as ViewMessage),
    ], [[rangeOf(fourteen.range)], [rangeOf(opaque.range)], [], [rangeOf(entry.args[1].range)], [rangeOf(fourteen.range)], []]);
    // The first call of the answer that sets either: here the pal call.
    answering([entry, fourteen]);
    await read(deps);
    assert.deepStrictEqual(await opened({ type: 'showPaletteCode' }), [rangeOf(entry.range)]);
  });

  // m6 Call 6.
  it('copies the palt calls of the colours whose transparency differs from the default', async () => {
    answering([fourteen]);
    const { deps } = harness.world();
    const [view] = await viewsOfA(deps, 1);
    await view.act({ type: 'copyPaltCall' });
    const given = harness.lastResult(view.posted)!;
    view.receive.fire({ type: 'tryTransparent', entry: 0, transparent: false });
    await flush();
    await view.act({ type: 'copyPaltCall' });
    const tried = harness.lastResult(view.posted)!;
    // A .p8.png, whose code is not read, copies the default unless a try changes it.
    const image = harness.open(deps, stubUri('/carts/a.p8.png'), text, { format: 'p8png' });
    await harness.waitFor(() => harness.palettes(image.posted).length > 0 || undefined);
    await image.act({ type: 'copyPaltCall' });
    assert.deepStrictEqual([given, tried].map(result => [harness.lines(result), result.tab, result.outcome, result.undo]), [
      [['Copied the call', 'palt(14,true)', ''], 'sprites', 'done', false],
      [['Copied the call', 'palt(0,false) palt(14,true)', ''], 'sprites', 'done', false],
    ]);
    assert.deepStrictEqual(host.clipboard, ['palt(14,true)', 'palt(0,false) palt(14,true)', 'palt()']);
  });
});

// The entries that a user sets by hand for colours of 24 bits, kept for each cart, and the method of the others, kept
// for every cart (m6 brief 9).
describe('the colour mapping of a cart view', () => {
  harness.hostHooks();
  const cart = harness.A as unknown as vscode.Uri;
  const key = 'pico-8-toolbox.picks:' + harness.A.toString();
  const shows = (posted: HostMessage[]) => posted.filter(m => m.type === 'show').length;
  // What the shows posted say of the method and of the entries set by hand.
  const shown = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'show' ? [[m.data.matching, m.data.picks]] : []));
  async function viewOfA(deps: CartViewDeps) {
    const view = harness.open(deps, harness.A, cartText([]));
    await harness.waitFor(() => shows(view.posted) === 1 || undefined);
    view.posted.length = 0;
    return view;
  }

  // A pick is stored for the cart, in place of the one that its colour had, and null takes it away; with the last of
  // them gone nothing is stored. The method is stored alone, for every cart, and stores no entry (m6 brief 9).
  it('stores the entry set by hand for a colour, takes it away, and stores no other with the method', async () => {
    const { deps, settings, stored } = harness.world();
    const view = await viewOfA(deps);
    const seen: unknown[] = [];
    const after = async (message: ViewMessage) => {
      view.posted.length = 0;
      view.receive.fire(message);
      await harness.waitFor(() => shows(view.posted) === 1 || undefined);
      seen.push([settings.get(key), stored.get('pico-8-toolbox.colourMapping'), shown(view.posted)[0]]);
    };
    await after({ type: 'setMapping', rgb: 0xff004d, entry: 9 });
    await after({ type: 'setMapping', rgb: 0x00e436, entry: 0 });
    await after({ type: 'setMatching', matching: 'pico8' });
    await after({ type: 'setMapping', rgb: 0xff004d, entry: 2 });
    await after({ type: 'setMapping', rgb: 0xff004d, entry: null });
    await after({ type: 'setMapping', rgb: 0x00e436, entry: null });
    const one = [[0xff004d, 9]], two = [[0xff004d, 9], [0x00e436, 0]], changed = [[0xff004d, 2], [0x00e436, 0]], left = [[0x00e436, 0]];
    assert.deepStrictEqual(seen, [
      [one, undefined, ['ciede2000', one]],
      [two, undefined, ['ciede2000', two]],
      [two, 'pico8', ['pico8', two]],
      [changed, 'pico8', ['pico8', changed]],
      [left, 'pico8', ['pico8', left]],
      [undefined, 'pico8', ['pico8', []]],
    ]);
  });

  // The host stores only what the store reads back: a colour of 24 bits and an entry 0–15, or null for a colour that
  // has one. The entry that a colour has already, and null for a colour that has none, store nothing.
  it('ignores an entry set by hand that is none, and stores nothing where nothing changes', async () => {
    const { deps, settings, stored } = harness.world();
    const kept: [number, number][] = [[0xff004d, 9], [0x00e436, 11]];
    await deps.picks.set(cart, kept);
    const view = await viewOfA(deps);
    const entries: unknown[][] = [[0x1000000, 1], [-1, 1], [1.5, 1], ['0', 1], [undefined, null], [0x1000000, null], [0, 16], [0, -1], [0, 1.5], [0, '1'],
      [0xff004d, undefined], [0x00e436, 11], [0x123456, null]];
    for (const [rgb, entry] of entries) view.receive.fire({ type: 'setMapping', rgb, entry } as unknown as ViewMessage);
    for (const matching of ['custom', 'PICO-8', undefined, 0]) view.receive.fire({ type: 'setMatching', matching } as unknown as ViewMessage);
    await flush();
    assert.deepStrictEqual([settings.get(key), stored.has('pico-8-toolbox.colourMapping'), shows(view.posted)], [kept, false, 0]);
  });

  // What an earlier build stored, a method that may be Custom and the entries that it recorded for every colour shown,
  // is left unread (m6 brief 9).
  it('reads nothing of the keys of earlier builds', async () => {
    const { deps, settings, stored } = harness.world();
    stored.set('pico-8-toolbox.matching', 'pico8');
    settings.set('pico-8-toolbox.mapping:' + harness.A.toString(), [[0xff004d, 9]]);
    const view = harness.open(deps, harness.A, cartText([]));
    await harness.waitFor(() => shows(view.posted) === 1 || undefined);
    assert.deepStrictEqual(shown(view.posted), [['ciede2000', []]]);
  });

  // A cart whose stored entries are no list of such pairs has none.
  it('reads stored entries that are none as no entry', async () => {
    const { deps } = harness.world();
    const answers = [];
    for (const kept of [7, [[0x1000000, 1]], [[0, 16]], [[0, 1, 2]], [[0, 1], 'x']]) {
      await deps.picks.set(cart, kept as unknown as [number, number][]);
      answers.push(deps.picks.get(cart));
    }
    assert.deepStrictEqual(answers, [undefined, undefined, undefined, undefined, undefined]);
  });
});

describe('the buttons of the notices and the empty label', () => {
  afterEach(harness.disposeReaders);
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
  afterEach(harness.disposeReaders);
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
