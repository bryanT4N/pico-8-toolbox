import * as path from 'path';
import * as vscode from 'vscode';
import { Cart, isSharedRegion } from '../cart/cart';
import type { Pico8Actions } from '../pico8/actions';
import { cartViewHtml } from './html';
import { CartPanels } from './panels';
import { HostMessage, ViewMessage, WebviewStrings } from './protocol';
import { RecentCarts } from './recent';
import { SharedRegionStore } from './sharedRegion';
import { readErrorMessage, unreadableNotice, webviewStrings } from './strings';
import { buildViewData } from './viewData';

export type LoadedCart =
  | { kind: 'cart'; cart: Cart; png?: Uint8Array }
  | { kind: 'notCart'; message: string }
  | { kind: 'readError'; message: string };

// The webview copies only the call shown in its info line, which is far shorter.
const MAX_COPY = 200;

export interface CartSource {
  uri: vscode.Uri;
  format: 'p8' | 'p8png';
  load(): Promise<LoadedCart>;
  readonly onDidChange: vscode.Event<void>;
}

export interface CartViewDeps {
  extensionUri: vscode.Uri;
  panels: CartPanels;
  shared: SharedRegionStore;
  recent: RecentCarts;
  actions: Pick<Pico8Actions, 'run'>;
}

// Shows the text of a .p8 in the group that has it open, else beside, with the selection in the middle of the view. A
// tab finds the group, since a text that is open but not shown has no editor.
export async function showCode(document: vscode.TextDocument, selection?: vscode.Range): Promise<void> {
  const key = document.uri.toString();
  const group = vscode.window.tabGroups.all.find(g => g.tabs.some(tab => tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === key));
  const viewColumn = group ? group.viewColumn : vscode.ViewColumn.Beside;
  const editor = await vscode.window.showTextDocument(document, selection ? { viewColumn, selection } : { viewColumn });
  // VS Code reveals the selection as it sees fit; Go to Line puts the line in the middle, and so does this.
  if (selection) editor.revealRange(selection, vscode.TextEditorRevealType.InCenter);
}

// A line that the text no longer has, after an edit, is ignored.
async function goToLine(uri: vscode.Uri, line: number): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri);
  if (line >= 1 && line <= document.lineCount) await showCode(document, document.lineAt(line - 1).range);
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
    if (loaded.kind === 'notCart') return { type: 'notCart', message: loaded.message, format: source.format, strings };
    if (loaded.kind === 'readError') return { type: 'readError', message: loaded.message, strings };
    const data = buildViewData({
      fileName: path.posix.basename(source.uri.path),
      cart: loaded.cart,
      shared: deps.shared.get(source.uri),
      png: loaded.png,
      notice: unreadableNotice,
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
      reply = { type: 'readError', message: readErrorMessage(error), strings };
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
          // The status item already shows the new value, so a failed store sends the stored value back to it.
          void deps.shared.set(source.uri, message.shared).then(undefined, () => send());
          break;
        case 'copy':
          if (typeof message.text === 'string' && message.text.length <= MAX_COPY) void vscode.env.clipboard.writeText(message.text);
          break;
        // The same run as the Run of the title bar.
        case 'run':
          void deps.actions.run(source);
          break;
        // A .p8.png has no text to go to or to open.
        case 'goToLine':
          if (source.format === 'p8' && Number.isInteger(message.line)) void goToLine(source.uri, message.line);
          break;
        case 'openAsText':
          if (source.format === 'p8') void vscode.commands.executeCommand('vscode.openWith', source.uri, 'default');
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
