import * as path from 'path';
import * as vscode from 'vscode';
import { Cart, DataSection, firstUnreadable, GRAPHICS_SECTIONS, isSharedRegion, SOUND_SECTIONS } from '../cart/cart';
import type { Pico8Actions } from '../pico8/actions';
import { cartViewHtml } from './html';
import { CartPanels } from './panels';
import { HostMessage, isViewExportFormat, ViewData, ViewMessage, WebviewStrings } from './protocol';
import { RecentCarts } from './recent';
import { SharedRegionStore } from './sharedRegion';
import { readErrorMessage, unreadableNotice, webviewStrings } from './strings';
import { buildViewData } from './viewData';

export type LoadedCart = { kind: 'cart'; cart: Cart; png?: Uint8Array } | { kind: 'notCart'; message: string };

export interface CartSource {
  uri: vscode.Uri;
  format: 'p8' | 'p8png';
  document: vscode.TextDocument | undefined;
  load(): Promise<LoadedCart>;
  readonly onDidChange: vscode.Event<void>;
}

export interface CartViewDeps {
  extensionUri: vscode.Uri;
  panels: CartPanels;
  shared: SharedRegionStore;
  recent: RecentCarts;
  actions: Pick<Pico8Actions, 'run' | 'export' | 'convert'>;
}

function noticesOf(cart: Cart): ViewData['notices'] {
  const notices: ViewData['notices'] = {};
  const groups: [keyof ViewData['notices'], readonly DataSection[]][] = [
    ['graphics', GRAPHICS_SECTIONS], ['sound', SOUND_SECTIONS], ['label', ['label']],
  ];
  for (const [group, sections] of groups) {
    const unreadable = firstUnreadable(cart, sections);
    if (unreadable) notices[group] = unreadableNotice(unreadable);
  }
  return notices;
}

async function showCode(document: vscode.TextDocument): Promise<void> {
  const key = document.uri.toString();
  for (const group of vscode.window.tabGroups.all) {
    const tab = group.tabs.find(t => t.input instanceof vscode.TabInputText && t.input.uri.toString() === key);
    if (tab) {
      await vscode.window.showTextDocument(document, { viewColumn: group.viewColumn });
      return;
    }
  }
  await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside });
}

export function showCartView(panel: vscode.WebviewPanel, source: CartSource, deps: CartViewDeps): void {
  const webview = panel.webview;
  const key = source.uri.toString();
  webview.options = {
    enableScripts: true,
    localResourceRoots: [vscode.Uri.joinPath(deps.extensionUri, 'dist'), vscode.Uri.joinPath(deps.extensionUri, 'media')],
  };
  webview.html = cartViewHtml(webview, deps.extensionUri);

  let ready = false;
  let answeringReady = false;
  let disposed = false;
  let latest = 0;
  const post = (message: HostMessage) => void webview.postMessage(message);

  const hostMessage = async (strings: WebviewStrings): Promise<HostMessage> => {
    const loaded = await source.load();
    if (loaded.kind === 'notCart') return { type: 'notCart', message: loaded.message, strings };
    const data = buildViewData({
      fileName: path.posix.basename(source.uri.path),
      cart: loaded.cart,
      shared: deps.shared.get(source.uri),
      png: loaded.png,
      notices: noticesOf(loaded.cart),
    });
    return { type: 'show', data, strings };
  };

  // A load that finishes after a later one has started would show older text, so only the latest posts.
  const send = async () => {
    if (!ready) return;
    const request = ++latest;
    const strings = webviewStrings();
    let reply: HostMessage;
    try {
      reply = await hostMessage(strings);
    } catch (error) {
      reply = { type: 'notCart', message: readErrorMessage(error), strings };
    }
    if (disposed || request !== latest) return;
    post(reply);
    // The first reply posted after a ready answers it, even when it comes from a later load.
    if (!answeringReady) return;
    answeringReady = false;
    const target = deps.panels.takePendingReveal(key);
    if (target && reply.type === 'show') post({ type: 'reveal', target });
  };

  const subscriptions = [
    deps.panels.register(key, panel),
    deps.panels.onDidRefresh(refreshed => { if (refreshed === key) void send(); }),
    source.onDidChange(() => void send()),
    webview.onDidReceiveMessage((message: ViewMessage) => {
      switch (message.type) {
        case 'ready':
          ready = true;
          answeringReady = true;
          void send();
          break;
        case 'setShared':
          if (!isSharedRegion(message.shared)) break;
          // The select already shows the new value, so a failed store sends the stored value back to it.
          void deps.shared.set(source.uri, message.shared).then(undefined, () => send());
          break;
        case 'showCode':
          if (source.document) void showCode(source.document);
          break;
        case 'run':
          void deps.actions.run(source);
          break;
        case 'export':
          if (isViewExportFormat(message.format)) void deps.actions.export(source, message.format);
          break;
        case 'convert':
          if (source.format === 'p8png') void deps.actions.convert(source);
          break;
      }
    }),
    panel.onDidChangeViewState(() => { if (panel.active) deps.recent.touch(source.uri.fsPath); }),
  ];
  panel.onDidDispose(() => {
    disposed = true;
    subscriptions.forEach(s => s.dispose());
  });
  deps.recent.touch(source.uri.fsPath);
}
