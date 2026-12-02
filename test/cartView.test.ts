// The stub goes first, so that the glue below finds it in place of the vscode module.
import { disk, EventEmitter, host, resetHost, StubDocument, stubUri, TabInputCustom, TabInputText, tabGroup } from './vscodeStub';
import * as assert from 'assert';
import * as fs from 'fs';
import type * as vscode from 'vscode';
import { Cart, SharedRegion } from '../src/cart/cart';
import { exportCommand, showCodeCommand } from '../src/commands/cartCommands';
import type { ExportFormat } from '../src/pico8/export';
import { CartSource, CartViewDeps, LoadedCart, showCartView } from '../src/view/cartView';
import { CartPanels } from '../src/view/panels';
import { HostMessage, RevealTarget, ViewMessage } from '../src/view/protocol';
import { loadP8 } from '../src/view/providers';
import { RecentCarts } from '../src/view/recent';
import { SharedRegionStore } from '../src/view/sharedRegion';
import { basicCart, cartText, fixture } from './helpers';

const uri = stubUri('/carts/basic.p8') as unknown as vscode.Uri;
const KEY = 'pico-8-toolbox.sharedRegion:' + uri.toString();
const flush = () => new Promise(resolve => setImmediate(resolve));
const cartLoad = async () => ({ kind: 'cart' as const, cart: basicCart() });

function memento(values: Record<string, unknown> = {}, options: { failUpdate?: boolean } = {}) {
  const stored = new Map(Object.entries(values));
  const state = {
    get: (key: string) => stored.get(key),
    update: async (key: string, value: unknown) => {
      if (options.failUpdate) throw new Error('storage full');
      stored.set(key, value);
    },
  };
  return { stored, state: state as unknown as vscode.Memento };
}

// Opens a cart view on a panel that records what the host posts and how often it is revealed, and sends ready from the
// webview unless told not to.
function open(load: CartSource['load'], state: vscode.Memento, options: { panels?: CartPanels; visible?: boolean; ready?: boolean } = {}) {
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
    shared: new SharedRegionStore(state),
    recent: new RecentCarts(),
  };
  const source: CartSource = { uri, format: 'p8', load, onDidChange: changed.event };
  showCartView(panel as unknown as vscode.WebviewPanel, source, deps);
  if (options.ready ?? true) receive.fire({ type: 'ready' });
  const activate = () => { panel.active = true; viewState.fire(); };
  return { posted, receive, panel, activate, change: () => changed.fire(), close: () => disposed.fire() };
}

const shown = (posted: HostMessage[]) => posted.map(m => (m.type === 'reveal' ? ['reveal', m.target] : [m.type]));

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
  it('shows a load that fails as a message in the view', async () => {
    const { posted } = open(async () => { throw new Error('disk gone'); }, memento().state);
    await flush();
    assert.deepEqual(posted.map(m => [m.type, m.type === 'notCart' ? m.message : '']), [['notCart', 'The file cannot be read: disk gone']]);
  });
  it('ignores every message other than ready, setShared and copy', async () => {
    const { stored, state } = memento();
    const { posted, receive } = open(cartLoad, state);
    await flush();
    posted.length = 0;
    for (const type of ['showCode', 'run', 'export', 'convert', 'bogus']) receive.fire({ type, format: 'html', text: 'spr(1, x, y)' } as unknown as ViewMessage);
    await flush();
    assert.deepEqual([posted, [...stored.keys()], host.clipboard], [[], [], []]);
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
    assert.deepEqual(posted.map(m => m.type === 'show' ? m.data.shared : m.type), ['undecided', 'undecided']);
  });
});

describe('reveal in the cart view', () => {
  const key = uri.toString();
  const sfx8: RevealTarget = { tab: 'sfx', sfx: 8 };
  const pattern4: RevealTarget = { tab: 'music', pattern: 4 };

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
    const bad = [{ tab: 'sfx', sfx: 64 }, { tab: 'music', pattern: -1 }, { tab: 'sprites', sprite: 1.5 }, { tab: 'map', sprite: 1 }] as unknown as RevealTarget[];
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
  it('forgets the pending target when the answer to ready says the file is not a cart', async () => {
    const panels = new CartPanels();
    panels.revealWhenReady(key, sfx8);
    const view = open(async () => ({ kind: 'notCart' as const, message: 'not a cart' }), memento().state, { panels });
    await flush();
    assert.deepEqual(shown(view.posted), [['notCart']]);
    assert.equal(panels.takePendingReveal(key), undefined);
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
  it('loads a .p8 or a .p8.png that cannot be read as a message that says why', async () => {
    const loads: LoadedCart[] = [];
    const actions = { export: async (cart: Pick<CartSource, 'load'>) => { loads.push(await cart.load()); } };
    for (const file of ['/carts/gone.p8', '/carts/gone.p8.png']) await exportCommand(actions, stubUri(file) as unknown as vscode.Uri, 'html');
    assert.deepEqual(loads, [
      { kind: 'notCart', message: 'The file cannot be read: no file file:///carts/gone.p8' },
      { kind: 'notCart', message: 'The file cannot be read: no file file:///carts/gone.p8.png' }]);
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
