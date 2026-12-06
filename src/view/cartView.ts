import * as path from 'path';
import * as vscode from 'vscode';
import { Cart, CodeRegion, firstUnreadable, isSharedRegion, SOUND_SECTIONS } from '../cart/cart';
import { includedFile, pathKey } from '../code/includes';
import { CartCode, lsCartCode } from '../code/ls';
import { decideShared } from '../code/sharedFromCode';
import type { Pico8Actions } from '../pico8/actions';
import { Audition } from './audition';
import type { AuditionPlayer } from './audition';
import type { CartClipboard } from './cartClipboard';
import { CartTools } from './cartTools';
import { cartViewHtml } from './html';
import type { MapFollowsStore } from './mapFollows';
import { CartPanels } from './panels';
import { HostMessage, ViewMessage, WebviewStrings } from './protocol';
import { RecentCarts } from './recent';
import type { ReloadNotice } from './reloadNotice';
import { SharedRegionStore } from './sharedRegion';
import { readErrorMessage, unreadableNotice, webviewStrings } from './strings';
import { buildViewData } from './viewData';

export type LoadedCart =
  | { kind: 'cart'; cart: Cart; png?: Uint8Array }
  | { kind: 'notCart'; message: string }
  | { kind: 'readError'; message: string };

// The webview copies only the call shown in its info bar, which is far shorter.
const MAX_COPY = 200;

// The first view after ready waits this long for the shared memory from the code, so that it does not draw the cart one
// way and then the other in the usual case, while the first scan of PICO-8-LS, which the answer waits for, does not hold
// the view.
const DECISION_WAIT = 300;

// Settles when the promise does, or after ms.
function within(promise: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>(resolve => { timer = setTimeout(resolve, ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// A reply to the view, and the memory of the cart it shows where the cart's sound can be read.
interface Reply { message: HostMessage; memory?: Uint8Array }

export interface CartSource {
  uri: vscode.Uri;
  format: 'p8' | 'p8png';
  document?: vscode.TextDocument;
  load(): Promise<LoadedCart>;
  readonly onDidChange: vscode.Event<void>;
}

export interface CartViewDeps {
  extensionUri: vscode.Uri;
  panels: CartPanels;
  shared: SharedRegionStore;
  mapFollows: MapFollowsStore;
  recent: RecentCarts;
  actions: Pick<Pico8Actions, 'run' | 'locate'>;
  clipboard: CartClipboard;
  notice: ReloadNotice;
  player: AuditionPlayer;
  // The PICO-8 Toolbox channel of the Output panel, where a failure that no operation expects is written.
  log: Pick<vscode.LogOutputChannel, 'error'>;
}

// Every view of a cart shows a change of one of the cart's settings, whichever view or button made it (m4 move Call
// 17).
export function refreshOnSettings({ panels, shared, mapFollows }: Pick<CartViewDeps, 'panels' | 'shared' | 'mapFollows'>): vscode.Disposable {
  const refresh = (uri: vscode.Uri) => panels.refresh(uri.toString());
  const subscriptions = [shared.onDidChange(refresh), mapFollows.onDidChange(refresh)];
  return new vscode.Disposable(() => subscriptions.forEach(s => s.dispose()));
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
  // The shared memory from the code, the files whose save starts a new decision, by pathKey, and the pending decision,
  // which settles once its answer is in.
  let fromCode: CodeRegion | undefined;
  let codeFiles = new Set<string>();
  let asked = 0;
  let decision: Promise<void> = Promise.resolve();
  const post = (message: HostMessage) => void webview.postMessage(message);
  // The tools and the audition post after waits and questions, by when the view may have closed.
  const postWhileOpen = (message: HostMessage) => { if (!disposed) post(message); };
  const tools = new CartTools(source, deps, postWhileOpen, () => fromCode);
  const audition = new Audition(source, deps, postWhileOpen);
  // What a paste would place, as the system clipboard holds it now (Call 23).
  const postClipboard = () => {
    if (ready) void deps.clipboard.summary().then(holds => { if (!disposed) post({ type: 'clipboard', holds }); });
  };

  // The load of a .p8 reads the document's text when it is called, so the version read just before it is that of the
  // text the data comes from. memory is that of the cart the reply shows, where its sound can be read.
  const hostMessage = async (strings: WebviewStrings): Promise<Reply> => {
    const version = source.document?.version ?? 0;
    const loaded = await source.load();
    if (loaded.kind === 'notCart') return { message: { type: 'notCart', message: loaded.message, format: source.format, strings } };
    if (loaded.kind === 'readError') return { message: { type: 'readError', message: loaded.message, strings } };
    const data = buildViewData({
      fileName: path.posix.basename(source.uri.path),
      cart: loaded.cart,
      shared: deps.shared.get(source.uri),
      fromCode,
      mapFollows: deps.mapFollows.get(source.uri),
      png: loaded.png,
      notice: unreadableNotice,
    });
    const memory = firstUnreadable(loaded.cart, SOUND_SECTIONS) === undefined ? loaded.cart.memory : undefined;
    return { message: { type: 'show', data, strings, version }, memory };
  };

  // A load that finishes after a later one has started would show older text, so only the latest posts.
  const send = async (waitForDecision = false) => {
    if (!ready) return;
    const request = ++latest;
    const strings = webviewStrings();
    // A decision that changes sends again, and that send takes the place of this one.
    if (waitForDecision) await within(decision, DECISION_WAIT);
    let answer: Reply;
    try {
      answer = await hostMessage(strings);
    } catch (error) {
      answer = { message: { type: 'readError', message: readErrorMessage(error), strings } };
    }
    if (disposed || request !== latest) return;
    const reply = answer.message;
    // A play plays the cart as the view shows it, and a load whose reply is not posted counts for nothing (Call 14).
    audition.cartChanged(answer.memory);
    post(reply);
    // A change of the cart can leave Undo nothing to undo (Call 21).
    if (reply.type === 'show') post({ type: 'undoable', id: tools.undoable() });
    // The first reply posted after a ready answers it, even when it comes from a later load.
    if (!answeringReady) return;
    answeringReady = false;
    const target = deps.panels.takePendingReveal(key);
    const clip = deps.panels.takePendingPaste(key);
    if (reply.type !== 'show') return;
    if (target) post({ type: 'reveal', target });
    // A webview built again starts stopped, and a view that is hidden plays on (Call 15).
    const playback = audition.playback();
    if (playback.state !== 'stopped') post({ type: 'playback', playback });
    postClipboard();
    // The paste of Copy to Another Cart, whose result this view shows (design 2.8).
    if (clip) void tools.pasteClip(clip);
  };

  // The files of the code after the cart, which the view follows as they are saved, and the file of each #include that
  // PICO-8-LS did not paste in, which can be created later, unless PICO-8 opens no file for its name.
  const filesOf = (answer: CartCode) => new Set([
    ...answer.files.slice(1).map(file => vscode.Uri.parse(file.uri).fsPath),
    ...answer.incomplete.flatMap(entry => {
      const file = entry.kind === 'missing-include' ? includedFile(source.uri.fsPath, entry.name, process.platform) : undefined;
      return file === undefined ? [] : [file];
    }),
  ].map(file => pathKey(file, process.platform)));

  // PICO-8-LS does not read the code of a .p8.png. Only the latest answer applies.
  const decide = () => {
    if (source.format !== 'p8') return;
    const request = ++asked;
    decision = lsCartCode(source.uri).then(answer => {
      if (disposed || request !== asked) return;
      // A request that fails keeps the files, so that the next save of one of them asks again.
      if (answer !== undefined) codeFiles = filesOf(answer);
      const last = fromCode;
      fromCode = decideShared(answer, fromCode);
      if (fromCode !== last) void send();
    });
  };

  const subscriptions = [
    deps.panels.register(key, panel),
    deps.panels.registerTools(key, tools),
    tools,
    audition,
    deps.clipboard.onDidChange(postClipboard),
    deps.panels.onDidRefresh(refreshed => { if (refreshed === key) void send(); }),
    source.onDidChange(() => {
      void send();
      decide();
    }),
    // The cart view follows the text of the cart itself, and the other files of its code as they are saved.
    vscode.workspace.onDidSaveTextDocument(document => {
      if (codeFiles.has(pathKey(document.uri.fsPath, process.platform))) decide();
    }),
    webview.onDidReceiveMessage((message: ViewMessage) => {
      switch (message.type) {
        case 'ready':
          ready = true;
          answeringReady = true;
          decide();
          void send(true);
          break;
        case 'setShared':
          if (!isSharedRegion(message.shared)) break;
          // The options of the shared memory already show the new value, so a failed store sends back the stored one.
          void deps.shared.set(source.uri, message.shared).then(undefined, () => send());
          break;
        case 'setMapFollows':
          if (typeof message.on !== 'boolean') break;
          // After a store that fails, the value that the store gives is sent again, so that the view shows it whatever
          // it drew at the click (m4 move Call 6).
          void deps.mapFollows.set(source.uri, message.on).then(undefined, () => send());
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
        // A play that fails where no play expects it, as where the message that offers Select PICO-8… or its dialog
        // cannot be shown, is written to the log as the operations of the tools write theirs.
        default:
          void audition.handle(message).then(
            handled => { if (!handled) void tools.handle(message); },
            error => { deps.log.error('A sound operation failed:', error); });
      }
    }),
    // Another program can have changed the system clipboard while the view was in the background.
    panel.onDidChangeViewState(() => {
      if (!panel.active) return;
      deps.recent.touch(source.uri.fsPath);
      postClipboard();
    }),
  ];
  panel.onDidDispose(() => {
    disposed = true;
    subscriptions.forEach(s => s.dispose());
  });
  deps.recent.touch(source.uri.fsPath);
}
