// The stub goes first, so that the glue below finds it in place of the vscode module.
import {
  disk, EventEmitter, host, installLs, memento, Range, resetHost, StubDocument, stubUri, TabInputCustom, TabInputText, tabGroup, TextEditorRevealType,
  textDocument,
} from './vscodeStub';
import * as assert from 'assert';
import * as fs from 'fs';
import type * as vscode from 'vscode';
import { Cart, SharedRegion } from '../src/cart/cart';
import type { Call, CallName, CartCode, Incomplete } from '../src/code/ls';
import { exportCommand, showCodeCommand } from '../src/commands/cartCommands';
import type { ExportFormat } from '../src/pico8/export';
import { CartClipboard } from '../src/view/cartClipboard';
import { CartSource, CartViewDeps, LoadedCart, refreshOnSettings, showCartView } from '../src/view/cartView';
import { MapFollowsStore } from '../src/view/mapFollows';
import { CartPanels } from '../src/view/panels';
import { HostMessage, RevealTarget, ViewMessage } from '../src/view/protocol';
import { loadCart, loadP8 } from '../src/view/providers';
import { RecentCarts } from '../src/view/recent';
import { ReloadNotice } from '../src/view/reloadNotice';
import { SharedRegionStore } from '../src/view/sharedRegion';
import { basicCart, cartText, codeOf, delay, FakePlayer, fixture, lsApi } from './helpers';

const uri = stubUri('/carts/basic.p8') as unknown as vscode.Uri;
const imageUri = stubUri('/carts/basic.p8.png') as unknown as vscode.Uri;
const KEY = 'pico-8-toolbox.sharedRegion:' + uri.toString();
const FOLLOWS_KEY = 'pico-8-toolbox.mapFollows:' + uri.toString();
const flush = () => new Promise(resolve => setImmediate(resolve));
const cartLoad = async () => ({ kind: 'cart' as const, cart: basicCart() });
const noActions: CartViewDeps['actions'] = { run: async () => undefined, locate: async () => undefined };
// No view of these tests is expected to log an error.
const noLog: CartViewDeps['log'] = { error: (...args: unknown[]) => assert.fail(`logged: ${args.map(String).join(' ')}`) };

// Opens a cart view on a panel that records what the host posts and how often it is revealed, and sends ready from the
// webview unless told not to. The view is of basic.p8, or of basic.p8.png when the format says so. Its settings are kept
// by new stores on state, or by the stores given, which views share as the views of one window do.
interface OpenOptions {
  panels?: CartPanels; shared?: SharedRegionStore; mapFollows?: MapFollowsStore; visible?: boolean; ready?: boolean; actions?: CartViewDeps['actions'];
  format?: CartSource['format'];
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
    shared: options.shared ?? new SharedRegionStore(state),
    mapFollows: options.mapFollows ?? new MapFollowsStore(state),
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
  it('ignores a setShared message with a value other than sprites, map and undecided', async () => {
    const { stored, state } = memento();
    const { receive } = open(cartLoad, state);
    receive.fire({ type: 'setShared', shared: 'bogus' as SharedRegion });
    await flush();
    assert.equal(stored.has(KEY), false);
    receive.fire({ type: 'setShared', shared: 'map' });
    await flush();
    assert.equal(stored.get(KEY), 'map');
  });
  it('reads a stored shared region other than sprites, map and undecided as undecided', () => {
    const read = (value: unknown) => new SharedRegionStore(memento({ [KEY]: value }).state).get(uri);
    assert.deepEqual(['bogus', 64, undefined, 'map', 'sprites'].map(read), ['undecided', 'undecided', 'undecided', 'map', 'sprites']);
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
  it('sends the stored shared region again when storing a new one fails', async () => {
    const { posted, receive } = open(cartLoad, memento({}, { failUpdate: true }).state);
    await flush();
    receive.fire({ type: 'setShared', shared: 'map' });
    await flush();
    assert.deepEqual(views(posted).map(m => m.type === 'show' ? m.data.shared : m.type), ['undecided', 'undecided']);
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
    const settings = { panels: new CartPanels(), shared: new SharedRegionStore(state), mapFollows: new MapFollowsStore(state) };
    refreshOnSettings(settings);
    const both = [open(cartLoad, state, settings), open(cartLoad, state, settings)];
    await flush();
    const shows = () => both.map(({ posted }) => views(posted).map(m => (m.type === 'show' ? [m.data.mapFollows, m.data.shared] : [m.type])));
    both.forEach(({ posted }) => { posted.length = 0; });
    both[0].receive.fire({ type: 'setMapFollows', on: false });
    await flush();
    assert.deepEqual(shows(), [[[false, 'undecided']], [[false, 'undecided']]]);
    both.forEach(({ posted }) => { posted.length = 0; });
    both[1].receive.fire({ type: 'setShared', shared: 'map' });
    await flush();
    assert.deepEqual(shows(), [[[false, 'map']], [[false, 'map']]]);
  });
});

describe('the shared memory from the code', () => {
  afterEach(resetHost);
  const RANGE = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
  const certain = (name: CallName, values: number[]): Call =>
    ({ name, file: uri.toString(), range: RANGE, certain: true, args: values.map(value => ({ range: RANGE, value })) });
  const mapCall = certain('map', [0, 40]);
  const sprCall = certain('spr', [200]);
  const sharedOf = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'show' ? [[m.data.shared, m.data.sharedSetting, m.data.sharedFromCode]] : []));

  it('shows the region from the code while the setting is Not set, and the setting once one is stored', async () => {
    installLs(lsApi({ cartCode: async () => codeOf([uri.toString()], [mapCall]) }));
    const notSet = open(cartLoad, memento().state);
    await flush();
    const set = open(cartLoad, memento({ [KEY]: 'sprites' }).state);
    await flush();
    assert.deepEqual([sharedOf(notSet.posted), sharedOf(set.posted)], [[['map', 'undecided', 'map']], [['sprites', 'sprites', 'map']]]);
  });
  it('posts the first view after 300 ms without the decision, and again once a late answer changes it', async () => {
    let answer: (code: CartCode) => void = () => undefined;
    installLs(lsApi({ cartCode: () => new Promise<CartCode>(resolve => { answer = resolve; }) }));
    const view = open(cartLoad, memento().state);
    await delay(350);
    assert.deepEqual(sharedOf(view.posted), [['undecided', 'undecided', undefined]]);
    answer(codeOf([uri.toString()], [sprCall]));
    await flush();
    assert.deepEqual(sharedOf(view.posted), [['undecided', 'undecided', undefined], ['sprites', 'undecided', 'sprites']]);
  });
  it('decides again when the cart changes and when a file of its code is saved, and not for another file', async () => {
    let calls = [mapCall];
    let asked = 0;
    installLs(lsApi({ cartCode: async () => { asked++; return codeOf(['file:///carts/basic.p8', 'file:///carts/lib.lua'], calls); } }));
    const view = open(cartLoad, memento().state);
    await flush();
    const last = () => sharedOf(view.posted).at(-1)?.[0];
    calls = [sprCall];
    view.change();
    await flush();
    assert.deepEqual([last(), asked], ['sprites', 2]);
    host.saved.fire(textDocument(stubUri('/carts/other.lua'), ''));
    await flush();
    assert.equal(asked, 2);
    calls = [mapCall];
    host.saved.fire(textDocument(stubUri('/carts/lib.lua'), ''));
    await flush();
    assert.deepEqual([last(), asked], ['map', 3]);
  });
  it('asks PICO-8-LS nothing for a .p8.png, and decides nothing without PICO-8-LS; a cart without a document shows version 0', async () => {
    const without = open(cartLoad, memento().state);
    await flush();
    let asked = 0;
    installLs(lsApi({ cartCode: async () => { asked++; return codeOf([imageUri.toString()], [mapCall]); } }));
    const image = open(cartLoad, memento().state, { format: 'p8png' });
    await flush();
    assert.deepEqual([sharedOf(without.posted), asked], [[['undecided', 'undecided', undefined]], 0]);
    const versions = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'show' ? [m.version] : []));
    assert.deepEqual([versions(without.posted), versions(image.posted)], [[0], [0]]);
  });
  it('waits for an answer that comes within 300 ms, and posts the first view once', async () => {
    installLs(lsApi({ cartCode: () => delay(100).then(() => codeOf([uri.toString()], [mapCall])) }));
    const view = open(cartLoad, memento().state);
    await delay(150);
    assert.deepEqual(sharedOf(view.posted), [['map', 'undecided', 'map']]);
  });
  it('takes only the latest answer when an earlier one comes after it', async () => {
    const answers: ((code: CartCode) => void)[] = [];
    installLs(lsApi({ cartCode: () => new Promise<CartCode>(resolve => { answers.push(resolve); }) }));
    const view = open(cartLoad, memento().state);
    view.change();
    await flush();
    answers[1](codeOf([uri.toString()], [sprCall]));
    await flush();
    answers[0](codeOf([uri.toString()], [mapCall]));
    await flush();
    assert.deepEqual([answers.length, sharedOf(view.posted).at(-1)], [2, ['sprites', 'undecided', 'sprites']]);
  });
  it('decides again when the file of an #include that PICO-8-LS did not paste in is saved', async () => {
    let asked = 0;
    const missing: Incomplete = { kind: 'missing-include', file: uri.toString(), range: RANGE, name: 'enemies.lua' };
    installLs(lsApi({
      cartCode: async () => (++asked === 1 ? codeOf([uri.toString()], [], [missing]) : codeOf([uri.toString(), 'file:///carts/enemies.lua'], [mapCall])),
    }));
    const view = open(cartLoad, memento().state);
    await flush();
    host.saved.fire(textDocument(stubUri('/carts/enemies.lua'), ''));
    await flush();
    assert.deepEqual([asked, sharedOf(view.posted)], [2, [['undecided', 'undecided', undefined], ['map', 'undecided', 'map']]]);
  });
  it('takes an answer with a file that VS Code cannot parse as no answer, and posts the first view', async () => {
    installLs(lsApi({ cartCode: async () => codeOf([uri.toString(), 'a b:x'], [mapCall]) }));
    let view: ReturnType<typeof open> | undefined;
    const rejected = await unhandledDuring(() => { view = open(cartLoad, memento().state); });
    assert.deepEqual([rejected, sharedOf(view!.posted)], [[], [['undecided', 'undecided', undefined]]]);
  });
});

describe('the buttons of the notices and the empty label', () => {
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
