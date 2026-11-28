// The stub goes first, so that the glue below finds it in place of the vscode module.
import { disk, EventEmitter, stubUri } from './vscodeStub';
import * as assert from 'assert';
import * as fs from 'fs';
import type * as vscode from 'vscode';
import { Cart, SharedRegion } from '../src/cart/cart';
import { CartSource, CartViewDeps, showCartView } from '../src/view/cartView';
import { CartPanels } from '../src/view/panels';
import { HostMessage, ViewMessage } from '../src/view/protocol';
import { loadP8 } from '../src/view/providers';
import { RecentCarts } from '../src/view/recent';
import { SharedRegionStore } from '../src/view/sharedRegion';
import { basicCart, fixture } from './helpers';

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

// Opens a cart view on a panel that records what the host posts, and sends ready from the webview.
function open(load: CartSource['load'], state: vscode.Memento) {
  const receive = new EventEmitter<ViewMessage>();
  const posted: HostMessage[] = [];
  const panel = {
    active: true,
    webview: {
      options: {},
      html: '',
      cspSource: 'csp',
      asWebviewUri: (resource: unknown) => resource,
      postMessage: async (message: HostMessage) => { posted.push(message); return true; },
      onDidReceiveMessage: receive.event,
    },
    onDidDispose: new EventEmitter<void>().event,
    onDidChangeViewState: new EventEmitter<void>().event,
  };
  const deps: CartViewDeps = {
    extensionUri: stubUri('/extension') as unknown as vscode.Uri,
    panels: new CartPanels(),
    shared: new SharedRegionStore(state),
    recent: new RecentCarts(),
  };
  const source: CartSource = { uri, format: 'p8', document: undefined, load, onDidChange: new EventEmitter<void>().event };
  showCartView(panel as unknown as vscode.WebviewPanel, source, deps);
  receive.fire({ type: 'ready' });
  return { posted, receive };
}

describe('cart view host', () => {
  afterEach(() => disk.clear());

  it('reads a .p8 from the document text, so the offsets of the layout are the offsets of the document', async () => {
    const text = fs.readFileSync(fixture('basic.p8'), 'latin1').replace(/\n/g, '\r\n');
    // The file on disk starts with a BOM, which VS Code leaves out of the document text.
    disk.set(uri.toString(), Buffer.from('﻿' + text, 'utf8'));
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
  it('sends the stored shared region again when storing a new one fails', async () => {
    const { posted, receive } = open(cartLoad, memento({}, { failUpdate: true }).state);
    await flush();
    receive.fire({ type: 'setShared', shared: 'map' });
    await flush();
    assert.deepEqual(posted.map(m => m.type === 'show' ? m.data.shared : m.type), ['undecided', 'undecided']);
  });
});
