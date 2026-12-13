// The stub goes first, so that the glue below finds it in place of the vscode module.
import { EventEmitter, host, memento, resetHost, StubUri, stubUri, textDocument } from './vscodeStub';
import * as assert from 'assert';
import type * as vscode from 'vscode';
import type { SectionName } from '../src/cart/cart';
import { readP8 } from '../src/cart/p8';
import type { Arg, Call, CallName, CartCode, CartString, CartStrings, Incomplete } from '../src/code/ls';
import { bytesOf, textOf as p8Text } from '../src/text/p8scii';
import { CartClipboard } from '../src/view/cartClipboard';
import { CartFiles } from '../src/view/cartFiles';
import { CartSource, CartViewDeps, refreshOnSettings, showCartView } from '../src/view/cartView';
import { CodePalettes } from '../src/view/codePalettes';
import { partText } from '../src/view/describe';
import { FontFiles } from '../src/view/fontFiles';
import { ImageFolderStore } from '../src/view/imageFolder';
import { MapFollowsStore } from '../src/view/mapFollows';
import { MatchingStore } from '../src/view/matching';
import { PaletteStore } from '../src/view/paletteStore';
import { CartPanels } from '../src/view/panels';
import { PartUsesStore } from '../src/view/partUses';
import { PicksStore } from '../src/view/picksStore';
import { PresetStore } from '../src/view/presets';
import type { HostMessage, OperationResult, ViewMessage } from '../src/view/protocol';
import { loadP8 } from '../src/view/providers';
import { RecentCarts } from '../src/view/recent';
import { ReloadNotice } from '../src/view/reloadNotice';
import { SheetPanelsStore } from '../src/view/sheetPanels';
import { ShowTransparencyStore } from '../src/view/showTransparency';
import { TransparencyStore } from '../src/view/transparencyStore';
import { resultStrings } from '../src/view/strings';
import { TextService } from '../src/view/textService';
import { FontFolderStore, TextSettingStore } from '../src/view/textSettings';
import { delay, FakePlayer } from './helpers';

export const A = stubUri('/carts/a.p8'), B = stubUri('/carts/b.p8'), C = stubUri('/carts/c.p8'), D = stubUri('/carts/d.p8');
export const LIB = stubUri('/carts/lib.lua'), MAIN = stubUri('/carts/main.lua');
export const flush = () => new Promise(resolve => setImmediate(resolve));
const en = resultStrings();

// Where a text holds a literal: the line and character of the offset, as LSP counts them.
export function positionIn(text: string, offset: number): { line: number; character: number } {
  const before = text.slice(0, offset).split(/\r\n|\r|\n/);
  return { line: before.length - 1, character: before[before.length - 1].length };
}

// The calls of these names in the text of file, as PICO-8-LS gives them: each argument with its range, and with its value
// where it is a whole number written in digits.
export function callsIn(file: StubUri, text: string, names: readonly CallName[]): Call[] {
  return [...text.matchAll(new RegExp(`\\b(${names.join('|')})\\(([^()]*)\\)`, 'g'))].map(m => {
    const at = m.index!, name = m[1] as CallName;
    let from = at + name.length + 1;
    const args = m[2].split(',').map(written => {
      const start = from + written.length - written.trimStart().length, end = from + written.trimEnd().length;
      from += written.length + 1;
      const range = { start: positionIn(text, start), end: positionIn(text, end) };
      return /^\d+$/.test(written.trim()) ? { range, value: Number(written) } : { range };
    });
    return { name, file: file.toString(), range: { start: positionIn(text, at), end: positionIn(text, at + m[0].length) }, certain: true, args };
  });
}

// The pal calls of a text as PICO-8-LS gives them, for the three forms written plainly: pal({…},p), whose table holds
// numbers, positional or [k]=, on one line or on several, with comments among them; pal(split"…",p); and pal(c0,c1,p).
// callsIn reads neither a table nor a string. An argument's range is its text without the blanks around it, and that of
// a split runs from split to the closing quote; a table item's range is that of its value alone, and a split item's its
// text inside the string. A number written plainly has its value.
export function palCallsIn(file: StubUri, source: string): Call[] {
  // The text with each comment blanked, which leaves every offset where it was.
  const text = source.replace(/--[^\r\n]*/g, comment => ' '.repeat(comment.length));
  const span = (start: number, end: number) => ({ start: positionIn(text, start), end: positionIn(text, end) });
  const valued = <T extends object>(item: T, written: string): T & { value?: number } =>
    (/^-?\d+(\.\d+)?$/.test(written) ? { ...item, value: Number(written) } : item);
  // The pieces of the text from start to end between the commas outside braces and quotes, each without the blanks
  // around it, and none that is blank.
  const pieces = (start: number, end: number) => {
    const found: { start: number; end: number }[] = [];
    let depth = 0, quoted = false, from = start;
    for (let i = start; i <= end; i++) {
      if (i === end || (text[i] === ',' && depth === 0 && !quoted)) {
        const piece = text.slice(from, i), kept = piece.trim();
        if (kept !== '') found.push({ start: from + piece.indexOf(kept), end: from + piece.indexOf(kept) + kept.length });
        from = i + 1;
      } else if (text[i] === '"') quoted = !quoted;
      else if (!quoted && text[i] === '{') depth++;
      else if (!quoted && text[i] === '}') depth--;
    }
    return found;
  };
  return [...text.matchAll(/\bpal\(([^()]*)\)/g)].map(m => {
    const open = m.index! + 'pal('.length;
    const args = pieces(open, open + m[1].length).map(({ start, end }): Arg => {
      const written = text.slice(start, end), range = span(start, end);
      if (written.startsWith('{')) {
        let positional = 0;
        const table = pieces(start + 1, end - 1).map(item => {
          const keyed = /^\[\s*(\d+)\s*\]\s*=\s*/.exec(text.slice(item.start, item.end));
          const from = item.start + (keyed?.[0].length ?? 0);
          const key = keyed ? { positional: false, key: Number(keyed[1]) } : { positional: true, key: ++positional };
          return valued({ ...key, range: span(from, item.end) }, text.slice(from, item.end));
        });
        return { range, table };
      }
      const string = /^split\s*"([^"]*)"$/.exec(written);
      if (string) {
        let from = end - 1 - string[1].length;
        const items = string[1].split(',').map(item => {
          const at = from;
          from += item.length + 1;
          return valued({ range: span(at, at + item.length) }, item);
        });
        return { range, split: { separator: ',', items } };
      }
      return valued({ range }, written);
    });
    return { name: 'pal', file: file.toString(), range: span(m.index!, m.index! + m[0].length), certain: true, args };
  });
}

// The row lines of the sections of a text that names gives.
export function rowLines(text: string, names: readonly SectionName[]): Set<number> {
  const read = readP8(text);
  if (read.kind !== 'cart') assert.fail('not a cart');
  return new Set(read.cart.layout!.sections.filter(s => names.includes(s.name)).flatMap(s => s.rows));
}

// The text of an open document, which PICO-8-LS reads.
export const textOf = (file: StubUri) => (host.documents.find(d => d.uri.toString() === file.toString()) ?? assert.fail('not open: ' + file.path)).getText();

// The version of an open document, as PICO-8-LS gives it, or null for a file read from the disk.
const versionOf = (uri: string) => (host.documents.find(d => d.uri.toString() === uri)?.version ?? null);

// An answer of PICO-8-LS for the cart, the first file, with the versions of the open documents; carts gives the carts
// that include a file, the cart alone by default.
export function answer(files: StubUri[], calls: Call[], options: { incomplete?: Incomplete[]; carts?: Record<string, StubUri[]> } = {}): CartCode {
  const incomplete = options.incomplete ?? [];
  return {
    complete: incomplete.length === 0,
    incomplete,
    files: files.map(file => ({ uri: file.toString(), version: versionOf(file.toString()), carts: (options.carts?.[file.path] ?? [files[0]]).map(String) })),
    calls,
  };
}

// The string literals of a text that are written in double quotes on one line, as PICO-8-LS gives them: raw the literal,
// and value the text of the bytes that PICO-8 holds, where \^ is the one escape that a test writes.
export function stringsIn(file: StubUri, text: string): CartString[] {
  return [...text.matchAll(/"[^"\r\n]*"/g)].map(m => ({
    file: file.toString(),
    range: { start: positionIn(text, m.index!), end: positionIn(text, m.index! + m[0].length) },
    raw: m[0],
    value: p8Text(bytesOf(m[0].slice(1, -1).replace(/\\\^/g, '⁶'))),
  }));
}

// An answer of PICO-8-LS with version 4 of the interface for the strings of the cart, the first file, as answer gives
// one for its calls.
export function stringsAnswer(files: StubUri[], strings: CartString[], options: { incomplete?: Incomplete[] } = {}): CartStrings {
  const { complete, incomplete, files: read } = answer(files, [], options);
  return { complete, incomplete, files: read, strings };
}

// The notice after the first write of a window.
export const NOTICE = 'If this cart is open in PICO-8, load it there again. Saving it from PICO-8 would overwrite this change.';

export const results = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'result' ? [m.result] : []));
export const lastResult = (posted: HostMessage[]) => results(posted).at(-1);
export const undoables = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'undoable' ? [m.id] : []));
export const clipboards = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'clipboard' ? [m.holds] : []));
// The palette of each show.
export const palettes = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'show' ? [m.data.palette] : []));

// The three lines of a result in English.
export const lines = (r: OperationResult) => [
  r.summary + (r.call ? ' ' + r.call : ''),
  r.changed.map(part => partText(part, en)).join(' · '),
  r.notes.map(part => partText(part, en)).join(' · '),
];

export async function waitFor<T>(find: () => T | undefined, ms = 3000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const found = find();
    if (found !== undefined) return found;
    if (Date.now() > until) assert.fail('waited in vain');
    await delay(5);
  }
}

// What the views and the text service wrote to the log channel as errors and warnings since the test began, each with its
// arguments.
export const logged: unknown[][] = [];
const log = { error: (...args: unknown[]) => { logged.push(args); }, warn: (...args: unknown[]) => { logged.push(args); } };

// A service that reads the code of carts, which disposeReaders disposes with every other that a test made. A suite whose
// tests make them has disposeReaders as a hook after each test, so that a wait that one test starts asks nothing of the
// PICO-8-LS of the next.
const readers: vscode.Disposable[] = [];
export function reader(): CodePalettes {
  const made = new CodePalettes();
  readers.push(made);
  return made;
}
// The service of the text of carts, whose fonts are kept by the store on state, the workspace state of a window, and
// which disposeReaders disposes as it disposes the readers of the palette. It keeps in step the generated files of the
// carts that cartFiles knows; the one made by default is never started, so it finds no cart and knows only those of the
// workspace folders, which the tests of the views do not set. It writes to the log of the views unless it has its own,
// as a service of a second window does.
export function texts(state: vscode.Memento = memento().state, cartFiles = new CartFiles(), ownLog: typeof log = log): TextService {
  const made = new TextService(new TextSettingStore(state), new FontFiles(), cartFiles, ownLog);
  readers.push(made, cartFiles);
  return made;
}
export const disposeReaders = () => { readers.splice(0).forEach(made => made.dispose()); };

// The hooks of a describe of host tests. Each test ends with the readings of the code disposed and the stub reset. An
// operation that fails unexpectedly is logged and changes nothing, so every test that sees nothing happen must also see
// nothing logged; each test that makes an operation fail empties the log itself.
export function hostHooks(): void {
  afterEach(disposeReaders);
  afterEach(resetHost);
  beforeEach(() => { logged.length = 0; });
  afterEach(() => { assert.deepStrictEqual(logged.map(args => args.map(String).join(' ')), []); });
}

// The views of one window, which share the panels, the clipboard, the reload notice, the settings of the carts, among
// them the palette tried, the panels expanded and the fonts, and the readings of their code. As in the extension, a
// change of a cart's setting, of the reading of its code or of the state of its text shows every view of the cart again,
// and a change of the mode of Colour Mapping, of Show Transparency and of the presets every view. stored is what the
// global state holds, where the notice keeps its answer and the stores of the whole extension their values, and settings
// what the workspace state holds, where the stores keep the settings of the carts under their keys. failGlobal makes
// every store in the global state fail, and so does failing.failUpdate from when a test sets it.
export function world(options: { failGlobal?: boolean } = {}) {
  const failing = { failUpdate: options.failGlobal };
  const { stored, state } = memento({}, failing);
  const workspace = memento();
  const codePalettes = reader();
  const deps: CartViewDeps = {
    extensionUri: stubUri('/extension') as unknown as vscode.Uri,
    panels: new CartPanels(),
    shared: new PartUsesStore(workspace.state),
    mapFollows: new MapFollowsStore(workspace.state),
    palette: new PaletteStore(workspace.state),
    transparency: new TransparencyStore(workspace.state),
    codePalettes,
    sheetPanels: new SheetPanelsStore(workspace.state),
    matching: new MatchingStore(state),
    picks: new PicksStore(workspace.state),
    showTransparency: new ShowTransparencyStore(state),
    presets: new PresetStore(state),
    imageFolder: new ImageFolderStore(state),
    text: texts(workspace.state),
    fontFolder: new FontFolderStore(state),
    recent: new RecentCarts(),
    actions: { run: async () => undefined, locate: async () => undefined },
    clipboard: new CartClipboard(),
    notice: new ReloadNotice(state),
    player: new FakePlayer(),
    log,
  };
  refreshOnSettings(deps);
  return { deps, stored, state, settings: workspace.stored, failing };
}

export type View = ReturnType<typeof open>;

// The messages that write, which name the version of the show they were sent from.
const WRITING: ReadonlySet<ViewMessage['type']> = new Set<ViewMessage['type']>([
  'paste', 'clearArt', 'moveSprites', 'moveSfx', 'moveSong', 'swapSong', 'clearSfx', 'deleteSong', 'fix', 'writePalette', 'pasteImage', 'generateText',
  'restoreText',
]);

// A message as a test sends it: one that writes may leave out its version, and then has that of the document, as from a
// view that has shown the latest text.
type Sent = ViewMessage extends infer M ? M extends { version: number } ? Omit<M, 'version'> & { version?: number } : M : never;

// The source of a cart view of the text: a .p8 is the text as an open document, and a .p8.png has no document and loads
// the cart of the text. load replaces the loading of the cart.
export interface SourceOptions { format?: CartSource['format']; load?: CartSource['load'] }
export function cartSource(uri: StubUri, text: string, options: SourceOptions = {}) {
  const format = options.format ?? 'p8';
  const document = textDocument(uri, text);
  if (format === 'p8') host.documents.push(document);
  const changed = new EventEmitter<void>();
  host.changed.event(e => { if (e.document === document) changed.fire(); });
  const load = options.load ?? (async () => loadP8(document));
  const source: CartSource = format === 'p8'
    ? { uri: uri as unknown as vscode.Uri, format, document: document as unknown as vscode.TextDocument, load, onDidChange: changed.event }
    : { uri: uri as unknown as vscode.Uri, format, load, onDidChange: changed.event };
  return { source, document };
}

// Opens a cart view of the source of the text on a fake panel that records what the host posts, and sends ready from the
// webview. visible: false gives a panel in the background.
export interface ViewOptions extends SourceOptions { visible?: boolean }
export function open(deps: CartViewDeps, uri: StubUri, text: string, options: ViewOptions = {}) {
  const { source, document } = cartSource(uri, text, options);
  const receive = new EventEmitter<ViewMessage>();
  const viewState = new EventEmitter<void>();
  const disposed = new EventEmitter<void>();
  const posted: HostMessage[] = [];
  const panel = {
    active: true,
    visible: options.visible ?? true,
    reveal: () => undefined,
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
  showCartView(panel as unknown as vscode.WebviewPanel, source, deps);
  receive.fire({ type: 'ready' });
  const tools = () => deps.panels.tools(uri.toString()) ?? assert.fail('no tools for ' + uri.path);
  // Runs one message of the cart's tools to its end.
  const act = (message: Sent) => tools().handle(('version' in message || !WRITING.has(message.type) ? message : { ...message, version: document.version }) as ViewMessage);
  const activate = () => { panel.active = true; viewState.fire(); };
  return { uri, document, posted, receive, panel, tools, act, activate, close: () => disposed.fire() };
}
