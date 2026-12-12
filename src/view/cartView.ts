import * as path from 'path';
import * as vscode from 'vscode';
import { isMatching } from '../art/fit';
import { STRIP_COLOURS } from '../art/strip';
import { Cart, firstUnreadable, SOUND_SECTIONS } from '../cart/cart';
import { HIDDEN_COLOURS, isPaletteValue, samePalette, STANDARD_PALETTE } from '../cart/palette';
import { isPartUse, withUse } from '../cart/parts';
import { currentPalette, givenPalette } from '../code/palette';
import type { PalettePlace } from '../code/palette';
import { currentTransparency, firstSettingCall, givenTransparency, sameTransparency } from '../code/transparency';
import type { Pico8Actions } from '../pico8/actions';
import { Audition } from './audition';
import type { AuditionPlayer } from './audition';
import type { CartClipboard } from './cartClipboard';
import { CartTools } from './cartTools';
import type { CodePalettes } from './codePalettes';
import { cartViewHtml } from './html';
import type { ImageFolderStore } from './imageFolder';
import type { MapFollowsStore } from './mapFollows';
import { isMappingPair } from './mappingStore';
import type { MappingStore } from './mappingStore';
import type { MatchingStore } from './matching';
import { paletteReading, transparencyReading, writable } from './operations';
import type { PaletteStore } from './paletteStore';
import { CartPanels } from './panels';
import type { PartUsesStore } from './partUses';
import { PRESET_SLOTS } from './presets';
import type { PresetStore } from './presets';
import { HostMessage, isIndex, partList, sheetPanelList, ViewMessage, WebviewStrings } from './protocol';
import { RecentCarts } from './recent';
import type { ReloadNotice } from './reloadNotice';
import type { SheetPanelsStore } from './sheetPanels';
import type { ShowTransparencyStore } from './showTransparency';
import { readErrorMessage, unreadableNotice, webviewStrings } from './strings';
import type { TransparencyStore } from './transparencyStore';
import { buildViewData, paletteData } from './viewData';

export type LoadedCart =
  | { kind: 'cart'; cart: Cart; png?: Uint8Array }
  | { kind: 'notCart'; message: string }
  | { kind: 'readError'; message: string };

// The webview copies only the call shown in its info bar, which is far shorter.
const MAX_COPY = 200;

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
  shared: PartUsesStore;
  mapFollows: MapFollowsStore;
  // The palette and the transparent colours tried on each cart, and the latest readings of those that its code sets (m5
  // palette Call 1, m6 Call 4).
  palette: PaletteStore;
  transparency: TransparencyStore;
  codePalettes: CodePalettes;
  // The panels under the sheet that each cart has expanded (m5 palette Call 10).
  sheetPanels: SheetPanelsStore;
  // How the colours of an image are mapped, and the folder of the image chosen last, for every cart (import fixes brief
  // 1), whether the transparent colours show as a chequered ground (m6 Call 9) and the palette presets (m6 Call 15); and
  // the entries that each cart records for colours (m6 Call 13).
  matching: MatchingStore;
  mapping: MappingStore;
  showTransparency: ShowTransparencyStore;
  presets: PresetStore;
  imageFolder: ImageFolderStore;
  recent: RecentCarts;
  actions: Pick<Pico8Actions, 'run' | 'locate'>;
  clipboard: CartClipboard;
  notice: ReloadNotice;
  player: AuditionPlayer;
  // The PICO-8 Toolbox channel of the Output panel, where a failure that no operation expects is written.
  log: Pick<vscode.LogOutputChannel, 'error'>;
}

// Every view of a cart shows a change of one of the cart's settings, whichever view or button made it (m4 move Call
// 17), and a change of the reading of its code. A tried palette, and tried transparent colours, that a new reading makes
// equal to what shows without them are dropped, each on its own, under every kind of reading, and the cart shows again
// once each store has dropped its try or has failed to (m5 palette Call 7, m6 Call 4). A change of how the colours of an
// image are mapped, of Show Transparency or of the palette presets shows every view again, of every cart (import fixes
// brief 1, m6 Calls 9 and 15).
export function refreshOnSettings(
  { panels, shared, mapFollows, palette, transparency, codePalettes, sheetPanels, matching, mapping, showTransparency, presets }: Pick<CartViewDeps,
    'panels' | 'shared' | 'mapFollows' | 'palette' | 'transparency' | 'codePalettes' | 'sheetPanels' | 'matching' | 'mapping' | 'showTransparency'
    | 'presets'>,
): vscode.Disposable {
  const refresh = (uri: vscode.Uri) => panels.refresh(uri.toString());
  const readingChanged = (uri: vscode.Uri) => {
    const tried = palette.get(uri), triedTransparency = transparency.get(uri);
    const drops = [
      ...(tried !== undefined && samePalette(tried, givenPalette(codePalettes.last(uri))) ? [palette.set(uri, undefined)] : []),
      ...(triedTransparency !== undefined && sameTransparency(triedTransparency, givenTransparency(codePalettes.lastTransparency(uri)))
        ? [transparency.set(uri, undefined)] : []),
    ];
    if (drops.length === 0) refresh(uri);
    else drops.forEach(drop => void drop.then(undefined, () => refresh(uri)));
  };
  const subscriptions = [
    shared.onDidChange(refresh), mapFollows.onDidChange(refresh), palette.onDidChange(refresh), transparency.onDidChange(refresh),
    codePalettes.onDidChange(readingChanged), sheetPanels.onDidChange(refresh), matching.onDidChange(() => panels.refreshAll()),
    mapping.onDidChange(refresh), showTransparency.onDidChange(() => panels.refreshAll()), presets.onDidChange(() => panels.refreshAll()),
  ];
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

// A place where the code sets the palette or a transparent colour, selected in its file. A place whose first line the
// text no longer has, after an edit, is ignored, as a line of goToLine is.
async function showPalettePlace(place: PalettePlace): Promise<void> {
  const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(place.file));
  const { start, end } = place.range;
  if (start.line < document.lineCount) await showCode(document, new vscode.Range(start.line, start.character, end.line, end.character));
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
  // A ready sets it, and the first show posted after it clears it and brings the image kept for the view (m5 image
  // Call 3).
  let imageDue = false;
  let disposed = false;
  let latest = 0;
  // The code of a cart is read where the cart can be written, a .p8 open as a document. A .p8.png has no reading, and
  // its palette is the one tried or the standard one (m5 palette Call 9).
  const readsCode = writable(source);
  const reading = () => paletteReading(source, deps.codePalettes);
  const transparencyRead = () => transparencyReading(source, deps.codePalettes);
  const post = (message: HostMessage) => void webview.postMessage(message);
  // The tools and the audition post after waits and questions, by when the view may have closed.
  const postWhileOpen = (message: HostMessage) => { if (!disposed) post(message); };
  const tools = new CartTools(source, deps, postWhileOpen);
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
      uses: deps.shared.get(source.uri),
      mapFollows: deps.mapFollows.get(source.uri),
      png: loaded.png,
      notice: unreadableNotice,
      palette: paletteData(deps.palette.get(source.uri), reading(), writable(source), deps.transparency.get(source.uri), transparencyRead()),
      expanded: deps.sheetPanels.get(source.uri),
      matching: deps.matching.get(),
      mapping: deps.mapping.get(source.uri) ?? [],
      showTransparency: deps.showTransparency.get(),
      presets: deps.presets.get(),
    });
    const memory = firstUnreadable(loaded.cart, SOUND_SECTIONS) === undefined ? loaded.cart.memory : undefined;
    return { message: { type: 'show', data, strings, version }, memory };
  };

  // A load that finishes after a later one has started would show older text, so only the latest posts.
  const send = async () => {
    if (!ready) return;
    const request = ++latest;
    const strings = webviewStrings();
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
    // A webview built again has lost the image chosen in the view, which the host keeps. It comes after the first show
    // that follows the ready: the answer to it, or, where that is the notice of a file that is not a cart or cannot be
    // read, the show that a later change brings (m5 image Call 3).
    if (reply.type === 'show' && imageDue) {
      imageDue = false;
      tools.imageAgain();
    }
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

  // The first show of a view waits for the reading of the cart's code, 300 ms at most, and a reading that comes later
  // shows the cart again (m5 palette Call 6). A change or a setting meanwhile shows nothing before it.
  const firstShow = async () => {
    ready = false;
    if (readsCode) await deps.codePalettes.soon(source.uri);
    ready = true;
    await send();
  };

  // The palette tried, or none, is stored for the cart, and every view of it shows the cart again (refreshOnSettings);
  // a store that fails sends the stored palette again (m5 palette Call 8). So are the transparent colours tried (m6 Call
  // 4).
  const storePalette = (tried: number[] | undefined) => void deps.palette.set(source.uri, tried).then(undefined, () => send());
  const storeTransparency = (tried: boolean[] | undefined) => void deps.transparency.set(source.uri, tried).then(undefined, () => send());
  // A try is applied to the palette tried, else to what shows without a try, and a palette that comes to equal what shows
  // without a try is not kept (m5 palette Calls 7 and 8). A try that changes nothing stores nothing.
  const tryPalette = (change: (palette: readonly number[]) => number[]) => {
    const code = reading(), current = currentPalette(deps.palette.get(source.uri), code);
    const next = change(current);
    if (!samePalette(next, current)) storePalette(samePalette(next, givenPalette(code)) ? undefined : next);
  };
  // A colour made transparent or opaque is tried as a colour of the palette is: on the transparent colours tried, else
  // on what shows without a try, and colours that come to equal what shows without a try are not kept (m6 Call 4).
  const tryTransparent = (entry: number, transparent: boolean) => {
    const code = transparencyRead(), current = currentTransparency(deps.transparency.get(source.uri), code);
    if (current[entry] === transparent) return;
    const next = current.map((on, at) => (at === entry ? transparent : on));
    storeTransparency(sameTransparency(next, givenTransparency(code)) ? undefined : next);
  };
  // The entries that the view showed for the colours of its image before a switch to Custom are recorded for those colours
  // that the cart has no entry for, the first of a colour that comes twice, and none is overwritten, so that a switch to
  // another mode and back loses no entry set (m6 design 3.4, m6 Call 13). A recording that adds nothing stores nothing.
  const recordStart = async (start: readonly [number, number][]) => {
    const recorded = deps.mapping.get(source.uri) ?? [], known = new Set(recorded.map(([rgb]) => rgb)), added: [number, number][] = [];
    for (const [rgb, entry] of start) {
      if (known.has(rgb)) continue;
      known.add(rgb);
      added.push([rgb, entry]);
    }
    if (added.length > 0) await deps.mapping.set(source.uri, [...recorded, ...added]);
  };
  // One colour's entry, recorded in place of the one it had (m6 Call 13). An entry that the colour has already stores
  // nothing.
  const recordEntry = (rgb: number, entry: number) => {
    const recorded = deps.mapping.get(source.uri) ?? [];
    if (recorded.some(pair => pair[0] === rgb && pair[1] === entry)) return;
    const next = recorded.some(([colour]) => colour === rgb)
      ? recorded.map((pair): [number, number] => (pair[0] === rgb ? [rgb, entry] : pair)) : [...recorded, [rgb, entry] as [number, number]];
    void deps.mapping.set(source.uri, next).then(undefined, () => send());
  };
  // Where the code sets the colour, with palt where it makes the colour transparent or opaque, or without a colour the
  // first call that sets the palette or a transparent colour; nothing where the code read sets none of these (m5 palette
  // Calls 13 and 14, m6 Calls 5 and 7).
  const showPaletteCode = async (colour: number | undefined, palt: boolean) => {
    const code = reading(), transparency = transparencyRead();
    const place = colour === undefined ? firstSettingCall(code, transparency)
      : palt ? (transparency?.kind === 'set' ? transparency.places[colour] ?? undefined : undefined)
      : code?.kind === 'set' ? code.places[colour] : undefined;
    if (place !== undefined) await showPalettePlace(place);
  };

  const subscriptions = [
    deps.panels.register(key, panel),
    deps.panels.registerTools(key, tools),
    tools,
    audition,
    deps.clipboard.onDidChange(postClipboard),
    deps.panels.onDidRefresh(refreshed => { if (refreshed === key) void send(); }),
    // A change of the text shows the cart at once, with the reading that the host has then; the reading of the code
    // follows the change after its wait, while the view lives (m5 palette Call 6).
    source.onDidChange(() => void send()),
    ...(readsCode ? [deps.codePalettes.watch(source.uri)] : []),
    webview.onDidReceiveMessage((message: ViewMessage) => {
      switch (message.type) {
        case 'ready':
          answeringReady = true;
          imageDue = true;
          void firstShow();
          break;
        // The store keeps the uses it has with the parts named changed, and every view of the cart shows them
        // (refreshOnSettings). The options of the shared memory already show the pick, so a failed store sends the
        // stored uses again (m5 Call 10).
        case 'setParts': {
          const parts = partList(message.parts);
          if (parts === undefined || !isPartUse(message.use)) break;
          void deps.shared.set(source.uri, withUse(deps.shared.get(source.uri), parts, message.use)).then(undefined, () => send());
          break;
        }
        case 'setMapFollows':
          if (typeof message.on !== 'boolean') break;
          // After a store that fails, the value that the store gives is sent again, so that the view shows it whatever
          // it drew at the click (m4 move Call 6).
          void deps.mapFollows.set(source.uri, message.on).then(undefined, () => send());
          break;
        // The panel expands or collapses for the cart, and every view of it when the show comes (m5 palette Call 10). The
        // panels are stored in the order in which they were expanded, so that one expanded is put last, also where it
        // was in the list: its body is the one that shows where the pane has no room for both (m5 image Call 6).
        case 'setPanel': {
          const [panel] = sheetPanelList([message.panel]);
          if (panel === undefined || typeof message.expanded !== 'boolean') break;
          const others = deps.sheetPanels.get(source.uri).filter(other => other !== panel);
          void deps.sheetPanels.set(source.uri, sheetPanelList(message.expanded ? [...others, panel] : others)).then(undefined, () => send());
          break;
        }
        // The mode and Show Transparency hold for every cart, and every view shows again once one is stored
        // (refreshOnSettings); a store that fails sends the stored setting again, as for a panel (import fixes brief 1, m6
        // Call 9). Custom comes with the entries shown before it, of the 32 colours of a strip at most, which are recorded
        // first, so that the show of Custom has them (m6 Call 13); another mode ignores them.
        case 'setMatching': {
          const { matching, start } = message;
          if (!isMatching(matching) || !(start === undefined || Array.isArray(start) && start.length <= STRIP_COLOURS && start.every(isMappingPair))) break;
          const recorded = matching === 'custom' && start !== undefined ? recordStart(start) : Promise.resolve();
          void recorded.then(() => deps.matching.set(matching)).then(undefined, () => send());
          break;
        }
        case 'setMapping':
          if (isMappingPair([message.rgb, message.entry])) recordEntry(message.rgb, message.entry);
          break;
        case 'setShowTransparency':
          if (typeof message.on === 'boolean') void deps.showTransparency.set(message.on).then(undefined, () => send());
          break;
        case 'tryColour':
          if (isIndex(message.entry, 16) && isPaletteValue(message.colour)) {
            const { entry, colour } = message;
            tryPalette(palette => palette.map((value, at) => (at === entry ? colour : value)));
          }
          break;
        case 'tryAll':
          if (typeof message.hidden === 'boolean') tryPalette(() => [...(message.hidden ? HIDDEN_COLOURS : STANDARD_PALETTE)]);
          break;
        // A saved preset is tried as a group is, and an empty slot tries nothing (m6 Call 15).
        case 'tryPreset': {
          const colours = isIndex(message.slot, PRESET_SLOTS) ? deps.presets.get()[message.slot] : null;
          if (colours) tryPalette(() => [...colours]);
          break;
        }
        case 'tryTransparent':
          if (isIndex(message.entry, 16) && typeof message.transparent === 'boolean') tryTransparent(message.entry, message.transparent);
          break;
        case 'revertPalette':
          storePalette(undefined);
          storeTransparency(undefined);
          break;
        case 'showPaletteCode':
          if ((message.colour === undefined || isIndex(message.colour, 16)) && (message.palt === undefined || message.palt === true)) {
            void showPaletteCode(message.colour, message.palt === true).then(undefined, error => { deps.log.error('An operation failed:', error); });
          }
          break;
        // The call of the info bar is no copy of the window: the clipboard forgets the window's last copy, and every view
        // is told that it holds nothing to paste (m5 palette Call 19).
        case 'copy':
          if (typeof message.text === 'string' && message.text.length <= MAX_COPY) void deps.clipboard.writeText(message.text);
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
