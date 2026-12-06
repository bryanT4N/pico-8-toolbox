// The stub goes first, so that the glue below finds it in place of the vscode module.
import { disk, EventEmitter, host, installLs, memento, Range, resetHost, StubUri, stubUri, textDocument } from './vscodeStub';
import * as assert from 'assert';
import * as vscode from 'vscode';
import { readP8 } from '../src/cart/p8';
import type { Call, CartCode, Incomplete } from '../src/code/ls';
import { CartSource, CartViewDeps, showCartView } from '../src/view/cartView';
import { partText } from '../src/view/describe';
import { CartPanels } from '../src/view/panels';
import type { HostMessage, OperationResult, SoundTarget, ViewMessage } from '../src/view/protocol';
import { makeClip } from '../src/sound/paste';
import { loadP8 } from '../src/view/providers';
import { RecentCarts } from '../src/view/recent';
import { ReloadNotice } from '../src/view/reloadNotice';
import { SharedRegionStore } from '../src/view/sharedRegion';
import { SoundClipboard } from '../src/view/soundClipboard';
import { resultStrings } from '../src/view/strings';
import { cartText, delay, FakePlayer, lsApi, musicRows, sfxLine, sfxRows } from './helpers';

const A = stubUri('/carts/a.p8'), B = stubUri('/carts/b.p8'), C = stubUri('/carts/c.p8'), D = stubUri('/carts/d.p8');
const LIB = stubUri('/carts/lib.lua'), MAIN = stubUri('/carts/main.lua');
const flush = () => new Promise(resolve => setImmediate(resolve));
const en = resultStrings();

const span = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, i) => first + i);
const rowsOf = (slots: readonly number[], line: string): Record<number, string> => Object.fromEntries(slots.map(s => [s, line]));
const note = (pitch: string) => sfxLine('00100000', [pitch + '050']);
const EMPTY = '00100000' + '0'.repeat(160);

// An instrument, and an sfx whose notes no sfx of the source has.
const INSTRUMENT = sfxLine('00020000', ['18470', '18460', '18450', '18440']);
const OTHER = sfxLine('00070000', ['30050']);

// The cart of design 2.3–2.5, the source of Task 6. Its song at 0–3 plays sfx 8–11 and loops back to pattern 0, and sfx
// 9 plays sfx 6 as an instrument (digit e); the song at 8–9 plays sfx 13 and 14 and stops.
const SOURCE = cartText([
  ['__lua__', ['-- the design source']],
  ['__sfx__', sfxRows({
    6: INSTRUMENT,
    8: sfxLine('00100000', ['18050']),
    9: sfxLine('00100000', ['24e50', '27e50']),
    10: sfxLine('00100000', ['1c150']),
    11: sfxLine('00100000', ['1f250']),
    12: sfxLine('00140000', ['20350']),
    13: sfxLine('00140000', ['26050']),
    14: sfxLine('00140000', ['29050']),
  })],
  ['__music__', musicRows({ 0: '00 08090a4b', 1: '00 08090a4b', 2: '00 08090a0b', 3: '02 08090a0b', 8: '00 0d0e4344', 9: '04 0d0e4344' })],
]);

// A target in CRLF with every row of both sections, so that each edit of its sound replaces a whole row line, and with
// the code given; version gives an old cart.
function target(sfx: Record<number, string>, music: Record<number, string>, lua: string[] = [], version = 42): string {
  return cartText([['__lua__', lua], ['__sfx__', sfxRows({ 63: EMPTY, ...sfx })], ['__music__', musicRows({ 63: '00 41424344', ...music })]])
    .replace('version 42', `version ${version}`).replace(/\n/g, '\r\n');
}

// A target with a song at pattern 50 that plays sfx 60 and stops, which a paste must leave as it was.
const GUARDED = target({ 60: OTHER }, { 50: '04 3c424344' });

// The song at 0–3 plays sfx 9, and sfx 4 holds notes that nothing plays.
const SWAP_SOUND: [Record<number, string>, Record<number, string>] = [
  { 4: note('20'), 9: note('18') }, { 0: '01 09424344', 1: '00 09424344', 2: '00 09424344', 3: '02 09424344' }];

const SONG_0: SoundTarget = { tab: 'music', selection: { kind: 'song', song: 0 } };

// Where a text holds a literal: the line and character of the offset, as LSP counts them.
function positionIn(text: string, offset: number): { line: number; character: number } {
  const before = text.slice(0, offset).split(/\r\n|\r|\n/);
  return { line: before.length - 1, character: before[before.length - 1].length };
}

// The sfx and music calls of the text of file with a number as argument 0, as PICO-8-LS gives them.
function literalCalls(file: StubUri, text: string): Call[] {
  return [...text.matchAll(/\b(sfx|music)\((\d+)\)/g)].map(m => {
    const at = m.index!, name = m[1] as 'sfx' | 'music';
    const arg = { start: positionIn(text, at + name.length + 1), end: positionIn(text, at + m[0].length - 1) };
    return { name, file: file.toString(), range: { start: positionIn(text, at), end: positionIn(text, at + m[0].length) }, certain: true, args: [{ range: arg, value: Number(m[2]) }] };
  });
}

// The text of an open document, which PICO-8-LS reads.
const textOf = (file: StubUri) => (host.documents.find(d => d.uri.toString() === file.toString()) ?? assert.fail('not open: ' + file.path)).getText();

// The version of an open document, as PICO-8-LS gives it, or null for a file read from the disk.
const versionOf = (uri: string) => (host.documents.find(d => d.uri.toString() === uri)?.version ?? null);

// An answer of PICO-8-LS for the cart, the first file, with the versions of the open documents; carts gives the carts
// that include a file, the cart alone by default.
function answer(files: StubUri[], calls: Call[], options: { incomplete?: Incomplete[]; carts?: Record<string, StubUri[]> } = {}): CartCode {
  const incomplete = options.incomplete ?? [];
  return {
    complete: incomplete.length === 0,
    incomplete,
    files: files.map(file => ({ uri: file.toString(), version: versionOf(file.toString()), carts: (options.carts?.[file.path] ?? [files[0]]).map(String) })),
    calls,
  };
}

const results = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'result' ? [m.result] : []));
const lastResult = (posted: HostMessage[]) => results(posted).at(-1);
const undoables = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'undoable' ? [m.id] : []));
const clipboards = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'clipboard' ? [m.holds] : []));

// The three lines of a result in English.
const lines = (r: OperationResult) => [
  r.summary + (r.call ? ' ' + r.call : ''),
  r.changed.map(part => partText(part, en)).join(' · '),
  r.notes.map(part => partText(part, en)).join(' · '),
];

async function waitFor<T>(find: () => T | undefined, ms = 3000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const found = find();
    if (found !== undefined) return found;
    if (Date.now() > until) assert.fail('waited in vain');
    await delay(5);
  }
}

// What the views wrote to the log channel as errors, each with its arguments.
let logged: unknown[][] = [];

// The views of one window, which share the panels, the clipboard and the reload notice.
function world() {
  const { stored, state } = memento();
  const deps: CartViewDeps = {
    extensionUri: stubUri('/extension') as unknown as vscode.Uri,
    panels: new CartPanels(),
    shared: new SharedRegionStore(memento().state),
    recent: new RecentCarts(),
    actions: { run: async () => undefined, locate: async () => undefined },
    clipboard: new SoundClipboard(),
    notice: new ReloadNotice(state),
    player: new FakePlayer(),
    log: { error: (...args: unknown[]) => { logged.push(args); } },
  };
  return { deps, stored, state };
}

type View = ReturnType<typeof open>;

const WRITING: ReadonlySet<string> = new Set(['paste', 'moveSfx', 'moveSong', 'swapSong', 'clearSfx', 'deleteSong', 'fix']);

// A message as a test sends it: one that writes may leave out its version, and then has that of the document, as from a
// view that has shown the latest text.
type Sent = ViewMessage extends infer M ? M extends { version: number } ? Omit<M, 'version'> & { version?: number } : M : never;

// Opens a cart view of the text on a fake panel that records what the host posts, with the text as an open document for
// a .p8, and sends ready from the webview. A .p8.png has no document, and loads the cart of the text. visible: false
// gives a panel in the background; load replaces the loading of the cart.
interface ViewOptions { format?: CartSource['format']; visible?: boolean; load?: CartSource['load'] }
function open(deps: CartViewDeps, uri: StubUri, text: string, options: ViewOptions = {}) {
  const format = options.format ?? 'p8';
  const document = textDocument(uri, text);
  if (format === 'p8') host.documents.push(document);
  const receive = new EventEmitter<ViewMessage>();
  const viewState = new EventEmitter<void>();
  const disposed = new EventEmitter<void>();
  const changed = new EventEmitter<void>();
  host.changed.event(e => { if (e.document === document) changed.fire(); });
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
  const load = options.load ?? (async () => loadP8(document));
  const source: CartSource = format === 'p8'
    ? { uri: uri as unknown as vscode.Uri, format, document: document as unknown as vscode.TextDocument, load, onDidChange: changed.event }
    : { uri: uri as unknown as vscode.Uri, format, load, onDidChange: changed.event };
  showCartView(panel as unknown as vscode.WebviewPanel, source, deps);
  receive.fire({ type: 'ready' });
  const tools = () => deps.panels.tools(uri.toString()) ?? assert.fail('no tools for ' + uri.path);
  // Runs one message of the sound tools to its end.
  const act = (message: Sent) => tools().handle(('version' in message || !WRITING.has(message.type) ? message : { ...message, version: document.version }) as ViewMessage);
  const activate = () => { panel.active = true; viewState.fire(); };
  return { uri, document, posted, receive, panel, tools, act, activate, close: () => disposed.fire() };
}

// Copies the song at pattern 0 of the source in a view of its own.
async function copySong(deps: CartViewDeps): Promise<View> {
  const a = open(deps, A, SOURCE);
  await flush();
  await a.act({ type: 'copySound', target: SONG_0 });
  return a;
}

// The row lines of the __sfx__ and __music__ sections of a text.
function soundRowLines(text: string): Set<number> {
  const read = readP8(text);
  if (read.kind !== 'cart') assert.fail('not a cart');
  return new Set(read.cart.layout!.sections.filter(s => s.name === 'sfx' || s.name === 'music').flatMap(s => s.rows));
}

describe('the sound tools in the host', () => {
  afterEach(resetHost);
  // An operation that fails unexpectedly is logged and changes nothing, so every test that sees nothing happen must also
  // see nothing logged; each test that makes an operation fail empties the log itself.
  beforeEach(() => { logged = []; });
  afterEach(() => { assert.deepStrictEqual(logged.map(args => args.map(String).join(' ')), []); });

  it('copies a song in one view and pastes it in another, as one edit of the target\'s rows that Undo reverses', async () => {
    const { deps } = world();
    const a = open(deps, A, SOURCE);
    const b = open(deps, B, GUARDED);
    await flush();
    a.receive.fire({ type: 'copySound', target: SONG_0 });
    const copied = await waitFor(() => lastResult(a.posted));
    await flush();
    assert.deepStrictEqual(lines(copied), ['Copied the song at pattern 0', '4 patterns and 4 SFX, with instrument SFX 6', '']);
    assert.equal(host.clipboardText, 'PICO-8 Toolbox: song at pattern 0 from a.p8');
    const holds = { id: copied.id, kind: 'songs', songs: [0], file: 'a.p8' };
    assert.deepStrictEqual([clipboards(a.posted).at(-1), clipboards(b.posted).at(-1)], [holds, holds]);

    await b.act({ type: 'paste', tab: 'sfx', replace: false });
    assert.equal(host.workspaceEdits.length, 1);
    const rows = soundRowLines(GUARDED);
    const entries = host.workspaceEdits[0].entries();
    assert.deepStrictEqual(entries.map(([uri]) => uri.toString()), [B.toString()]);
    for (const { range, newText } of entries[0][1]) {
      assert.ok(range.start.line === range.end.line && range.start.character === 0 && rows.has(range.start.line), `${JSON.stringify(range)} is no row`);
      assert.equal(range.end.character, GUARDED.split('\r\n')[range.start.line].length);
      assert.match(newText, /^([0-9a-f]{168}|[0-9a-f]{2} [0-9a-f]{8})$/);
    }
    const pasted = lastResult(b.posted)!;
    assert.deepStrictEqual(lines(pasted), ['Pasted the song music(0)', 'added patterns 0–3, SFX 6, 8–11',
      'same numbers as in the source cart · numbers in code not checked · Install PICO-8-LS']);
    assert.deepStrictEqual([pasted.tab, pasted.undo, pasted.select], ['music', true, SONG_0]);
    assert.equal(undoables(b.posted).at(-1), pasted.id);

    await b.act({ type: 'undo', id: pasted.id });
    assert.equal(b.document.getText(), GUARDED);
    const [undone, after] = b.posted.slice(-2);
    assert.deepStrictEqual(undone.type === 'result' && [lines(undone.result), undone.result.tab, undone.result.undo, 'select' in undone.result],
      [['Undid the change', '', ''], 'music', false, false]);
    assert.deepStrictEqual(after, { type: 'undoable', id: null });
  });

  it('says when VS Code does not apply an edit, and leaves Undo as it was', async () => {
    const { deps } = world();
    await copySong(deps);
    const b = open(deps, B, GUARDED);
    await flush();
    const undoablesBefore = undoables(b.posted).length;
    host.applyResult = false;
    await b.act({ type: 'paste', tab: 'music', replace: false });
    const refused = lastResult(b.posted)!;
    assert.deepStrictEqual([lines(refused), refused.outcome, refused.tab], [['Can\'t change the cart: VS Code did not apply the edit', '', ''], 'refused', 'music']);
    assert.deepStrictEqual([undoables(b.posted).length, host.notifications, b.document.getText()], [undoablesBefore, [], GUARDED]);

    // An Undo that VS Code does not apply says so too, and can be asked for again.
    host.applyResult = true;
    await b.act({ type: 'paste', tab: 'music', replace: false });
    const pasted = lastResult(b.posted)!;
    const text = b.document.getText();
    host.applyResult = false;
    await b.act({ type: 'undo', id: pasted.id });
    assert.equal(lines(lastResult(b.posted)!)[0], 'Can\'t change the cart: VS Code did not apply the edit');
    assert.deepStrictEqual([b.document.getText(), deps.panels.tools(B.toString())!.undoable()], [text, pasted.id]);
    host.applyResult = true;
    await b.act({ type: 'undo', id: pasted.id });
    assert.deepStrictEqual([lines(lastResult(b.posted)!)[0], b.document.getText(), undoables(b.posted).at(-1)], ['Undid the change', GUARDED, null]);
  });

  it('pastes nothing once the system clipboard holds other text', async () => {
    const { deps } = world();
    const a = await copySong(deps);
    const b = open(deps, B, GUARDED);
    await flush();
    assert.equal(clipboards(b.posted).at(-1)?.kind, 'songs');
    host.clipboardText = 'x';
    await b.act({ type: 'paste', tab: 'music', replace: false });
    assert.deepStrictEqual([host.workspaceEdits.length, results(b.posted), b.document.getText()], [0, [], GUARDED]);
    assert.equal(clipboards(b.posted).at(-1), null);
    // A view that becomes active reads the system clipboard again.
    assert.equal(clipboards(a.posted).at(-1)?.kind, 'songs');
    a.activate();
    await flush();
    assert.equal(clipboards(a.posted).at(-1), null);
  });

  it('moves sfx and rewrites the literals in the cart and in an included file', async () => {
    const lua = ['#include lib.lua', 'function _init()', ' sfx(9)', 'end'];
    const text = target(...SWAP_SOUND, lua);
    const lib = 'function boom()\n sfx(4)\nend\n';
    disk.set(LIB.toString(), Buffer.from(lib));
    installLs(lsApi({ cartCode: async () => answer([B, LIB], [...literalCalls(B, textOf(B)), ...literalCalls(LIB, lib)]) }));
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    await b.act({ type: 'moveSfx', sfx: [9], to: 4 });
    assert.equal(host.workspaceEdits.length, 1);
    const libDocument = host.documents.find(d => d.uri.toString() === LIB.toString())!;
    assert.equal(libDocument.getText(), 'function boom()\n sfx(9)\nend\n');
    assert.ok(b.document.getText().includes('\r\n sfx(4)\r\n'));
    const moved = lastResult(b.posted)!;
    assert.deepStrictEqual(lines(moved), ['Swapped SFX 9 and 4', 'patterns 0–3 · 2 places in code', '']);
    assert.deepStrictEqual(moved.changed[1], { kind: 'code', text: '2 places in code', id: moved.id });

    host.pick = items => items[1];
    await b.act({ type: 'showPlaces', id: moved.id });
    const [{ items, options }] = host.quickPicks;
    assert.deepStrictEqual([(items as { label: string }[]).map(item => item.label), options], [['b.p8, line 6', 'lib.lua, line 2'], { title: 'Places in code that changed' }]);
    assert.deepStrictEqual(host.shownDocuments.map(({ target, options }) => [target, options]),
      [[libDocument, { viewColumn: -2, selection: new Range(1, 5, 1, 6) }]]);

    await b.act({ type: 'undo', id: moved.id });
    assert.deepStrictEqual([b.document.getText(), libDocument.getText()], [text, lib]);
  });

  it('asks before changing a file that another cart includes, and changes nothing when the user cancels', async () => {
    const text = target(...SWAP_SOUND, ['#include lib.lua']);
    const lib = 'sfx(9)\n';
    disk.set(LIB.toString(), Buffer.from(lib));
    const other = stubUri('/carts/other.p8');
    installLs(lsApi({ cartCode: async () => answer([B, LIB], literalCalls(LIB, lib), { carts: { [LIB.path]: [B, other] } }) }));
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    await b.act({ type: 'moveSfx', sfx: [9], to: 4 });
    assert.deepStrictEqual(host.notifications, [{
      kind: 'warning', message: 'These files are also included by other carts: lib.lua. Change their calls too?', modal: true, items: ['Change'],
    }]);
    assert.deepStrictEqual([host.workspaceEdits.length, results(b.posted), b.document.getText()], [0, [], text]);
  });

  it('asks before changing code that PICO-8-LS read in part, and goes on when the user continues', async () => {
    const lua = ['function _init()', ' sfx(9)', 'end', 'x = = 1'];
    const text = target(...SWAP_SOUND, lua);
    const error: Incomplete = { kind: 'syntax-error', file: B.toString(), range: { start: { line: 6, character: 4 }, end: { line: 6, character: 5 } }, message: 'unexpected symbol' };
    installLs(lsApi({ cartCode: async () => answer([B], literalCalls(B, textOf(B)), { incomplete: [error] }) }));
    host.answer = (message, items) => items[0];
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    await b.act({ type: 'moveSfx', sfx: [9], to: 4 });
    assert.deepStrictEqual(host.notifications.filter(n => n.modal), [{
      kind: 'warning', message: 'PICO-8-LS could not read all of the code (b.p8, line 7). Calls it could not read will not change. Continue?', modal: true,
      items: ['Continue'],
    }]);
    assert.ok(b.document.getText().includes('\r\n sfx(4)\r\n'));
    assert.deepStrictEqual(lines(lastResult(b.posted)!), ['Swapped SFX 9 and 4', 'patterns 0–3 · 1 place in code', 'Not checked: code that PICO-8-LS could not read']);
  });

  it('notes the numbers in code as not checked, with the install link, when PICO-8-LS is absent', async () => {
    const text = target(...SWAP_SOUND, ['sfx(9)']);
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    await b.act({ type: 'moveSfx', sfx: [9], to: 4 });
    assert.equal(host.workspaceEdits.length, 1);
    assert.ok(b.document.getText().includes('__lua__\r\nsfx(9)\r\n'));
    const moved = lastResult(b.posted)!;
    assert.deepStrictEqual(lines(moved), ['Swapped SFX 9 and 4', 'patterns 0–3', 'numbers in code not checked · Install PICO-8-LS']);
    assert.deepStrictEqual(moved.notes[1], { kind: 'install', text: 'Install PICO-8-LS' });
    await b.act({ type: 'installLs' });
    assert.deepStrictEqual(host.executed, [['extension.open', 'bryanT4N.pico-8-ls']]);
  });

  it('waits for PICO-8-LS to read the latest text, then refuses', async function () {
    this.timeout(6000);
    const text = target(...SWAP_SOUND, ['sfx(9)']);
    // The answer gives the version before the document's, behind times, and then the document's.
    let behind = Infinity;
    installLs(lsApi({
      cartCode: async () => {
        const code = answer([B], literalCalls(B, textOf(B)));
        return behind-- > 0 ? { ...code, files: code.files.map(file => ({ ...file, version: file.version! - 1 })) } : code;
      },
    }));
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    let started = Date.now();
    await b.act({ type: 'moveSfx', sfx: [9], to: 4 });
    const waited = Date.now() - started;
    assert.ok(waited >= 1000 && waited < 1600, `refused after ${waited} ms`);
    const refused = lastResult(b.posted)!;
    assert.deepStrictEqual(lines(refused), ['Can\'t move: PICO-8-LS has not read the latest text of b.p8', '', '']);
    assert.deepStrictEqual([refused.outcome, refused.tab, host.workspaceEdits.length], ['refused', 'sfx', 0]);

    behind = 2;
    started = Date.now();
    await b.act({ type: 'moveSfx', sfx: [9], to: 4 });
    const caughtUp = Date.now() - started;
    assert.ok(caughtUp >= 200 && caughtUp < 600, `applied after ${caughtUp} ms`);
    assert.deepStrictEqual(lines(lastResult(b.posted)!), ['Swapped SFX 9 and 4', 'patterns 0–3 · 1 place in code', '']);
    assert.ok(b.document.getText().includes('__lua__\r\nsfx(4)\r\n'));
  });

  it('greys Undo once a document of the edit has changed', async () => {
    const { deps } = world();
    await copySong(deps);
    const b = open(deps, B, GUARDED);
    await flush();
    await b.act({ type: 'paste', tab: 'music', replace: false });
    const pasted = lastResult(b.posted)!;
    assert.equal(undoables(b.posted).at(-1), pasted.id);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(B as unknown as vscode.Uri, new vscode.Range(2, 7, 2, 7), '\r\n-- more');
    await vscode.workspace.applyEdit(edit);
    await waitFor(() => (undoables(b.posted).at(-1) === null ? true : undefined));
    const edited = b.document.getText();
    await b.act({ type: 'undo', id: pasted.id });
    assert.deepStrictEqual([b.document.getText(), host.workspaceEdits.length], [edited, 2]);

    // A move that rewrote a literal in lib.lua greys Undo when lib.lua alone changes, which the view does not show.
    const text = target(...SWAP_SOUND, ['#include lib.lua']);
    disk.set(LIB.toString(), Buffer.from('sfx(9)\n'));
    installLs(lsApi({ cartCode: async () => answer([D, LIB], literalCalls(LIB, 'sfx(9)\n')) }));
    const d = open(deps, D, text);
    await flush();
    await d.act({ type: 'moveSfx', sfx: [9], to: 4 });
    const moved = lastResult(d.posted)!;
    assert.equal(undoables(d.posted).at(-1), moved.id);
    const shows = d.posted.filter(m => m.type === 'show').length;
    const lib = new vscode.WorkspaceEdit();
    lib.replace(LIB as unknown as vscode.Uri, new vscode.Range(1, 0, 1, 0), '-- more\n');
    await vscode.workspace.applyEdit(lib);
    await flush();
    assert.deepStrictEqual([d.posted.at(-1), d.posted.filter(m => m.type === 'show').length], [{ type: 'undoable', id: null }, shows]);
    await d.act({ type: 'undo', id: moved.id });
    assert.equal(textOf(LIB), 'sfx(4)\n-- more\n');
  });

  const NOTICE = 'If this cart is open in PICO-8, load it there again. Saving it from PICO-8 would overwrite this change.';

  it('shows the reload notice once per window, after its first write', async () => {
    const { deps, stored } = world();
    const a = await copySong(deps);
    const b = open(deps, B, GUARDED);
    await flush();
    await b.act({ type: 'paste', tab: 'music', replace: false });
    await flush();
    assert.deepStrictEqual(host.notifications, [{ kind: 'information', message: NOTICE, modal: false, items: ['Don\'t Show Again'] }]);
    // Dismissed without Don't Show Again, it shows for no later write of the window, in this view or another.
    await a.act({ type: 'paste', tab: 'music', replace: false });
    await b.act({ type: 'undo', id: lastResult(b.posted)!.id });
    await flush();
    assert.deepStrictEqual([lastResult(a.posted)!.summary, lastResult(b.posted)!.summary], ['Pasted the song', 'Undid the change']);
    assert.deepStrictEqual([host.notifications.length, stored.has('pico-8-toolbox.hideReloadNotice')], [1, false]);
  });

  it('keeps Don\'t Show Again of the reload notice for every later window', async () => {
    host.answer = message => (message === NOTICE ? 'Don\'t Show Again' : undefined);
    const { stored, state } = memento();
    new ReloadNotice(state).afterWrite();
    await flush();
    assert.deepStrictEqual([host.notifications.length, stored.get('pico-8-toolbox.hideReloadNotice')], [1, true]);
    new ReloadNotice(state).afterWrite();
    await flush();
    assert.equal(host.notifications.length, 1);
  });

  it('asks before clearing sfx that are used, and lists their uses', async () => {
    const text = target({ 4: note('20'), 9: note('18') }, { 0: '04 09424344' }, ['sfx(9)']);
    installLs(lsApi({ cartCode: async () => answer([B], literalCalls(B, textOf(B))) }));
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    const modals = () => host.notifications.filter(n => n.modal);
    const asked = {
      kind: 'warning', message: 'SFX 9 is still in use. Clear it?', modal: true, items: ['Clear'], detail: 'pattern 0 · 1 place in code',
    };
    await b.act({ type: 'clearSfx', sfx: [9] });
    assert.deepStrictEqual([modals(), host.workspaceEdits.length, results(b.posted)], [[asked], 0, []]);
    host.answer = (message, items) => items[0];
    await b.act({ type: 'clearSfx', sfx: [9] });
    const cleared = lastResult(b.posted)!;
    assert.deepStrictEqual(lines(cleared), ['Cleared SFX 9', '', '']);
    assert.deepStrictEqual([modals(), cleared.select], [[asked, asked], { tab: 'sfx', sfx: [9] }]);
    // The rows of __sfx__ start at line index 5, after the header, the version, __lua__, its line and __sfx__.
    assert.equal(b.document.getText().split('\r\n')[5 + 9], EMPTY);
    await b.act({ type: 'clearSfx', sfx: [20] });
    assert.deepStrictEqual([modals().length, host.workspaceEdits.length, results(b.posted).length], [2, 1, 1]);
  });

  it('starts an operation again on the new text when the text changes while its question waits', async () => {
    // Without PICO-8-LS, whose answer would also be older than the text, only the document's version shows the change.
    const text = target({ 9: note('18') }, { 0: '04 09424344' }, ['sfx(9)']);
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    // While the first question is open, a line of code goes in before the rows, so that each row moves down by one.
    host.answer = (message, items) => {
      if (host.notifications.filter(n => n.modal).length === 1) {
        const edit = new vscode.WorkspaceEdit();
        edit.replace(B as unknown as vscode.Uri, new vscode.Range(3, 0, 3, 0), '-- typed\r\n');
        void vscode.workspace.applyEdit(edit);
      }
      return items[0];
    };
    await b.act({ type: 'clearSfx', sfx: [9] });
    assert.equal(host.notifications.filter(n => n.modal).length, 2);
    const after = b.document.getText().split('\r\n');
    assert.deepStrictEqual([after[3], after[4], after[6 + 9]], ['-- typed', 'sfx(9)', EMPTY]);
    assert.deepStrictEqual(b.document.getText(), text.replace('__lua__\r\n', '__lua__\r\n-- typed\r\n').replace(note('18'), EMPTY));
    assert.equal(lines(lastResult(b.posted)!)[0], 'Cleared SFX 9');
  });

  it('deletes a song and clears the sfx picked in the list', async () => {
    // The song at 0 plays sfx 20, and the song at 8–9 plays sfx 9 and 14, which nothing else plays; main.lua calls music(8).
    const text = target({ 9: note('18'), 14: note('24'), 20: OTHER }, { 0: '04 14424344', 8: '00 090e4344', 9: '04 090e4344' }, ['#include main.lua']);
    const main = 'x = 0\n'.repeat(39) + 'music(8)\n';
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    const offered = () => host.quickPicks.map(({ items, options }) => [(items as vscode.QuickPickItem[]).map(item => [item.label, item.picked]), options]);
    await b.act({ type: 'deleteSong', song: 1 });
    assert.deepStrictEqual(offered(), [[[['SFX 9', false], ['SFX 14', false]], { canPickMany: true, placeHolder: 'Select the SFX to clear with the song' }]]);
    assert.deepStrictEqual([host.workspaceEdits.length, results(b.posted)], [0, []]);

    installLs(lsApi({ cartCode: async () => answer([B, MAIN], literalCalls(MAIN, main)) }));
    host.quickPicks = [];
    host.pick = items => (items as vscode.QuickPickItem[]).filter(item => item.picked);
    await b.act({ type: 'deleteSong', song: 1 });
    assert.deepStrictEqual(offered(), [[[['SFX 9', true], ['SFX 14', true]], { canPickMany: true, placeHolder: 'Select the SFX to clear with the song' }]]);
    const deleted = lastResult(b.posted)!;
    assert.deepStrictEqual(lines(deleted), ['Deleted the song at pattern 8', 'cleared SFX 9, 14, no longer used',
      'music(8) in main.lua, line 40, no longer plays anything']);
    assert.deepStrictEqual([deleted.tab, deleted.select], ['music', null]);
  });

  it('copies to another cart through a quick pick of the workspace\'s carts, recent first', async () => {
    const { deps } = world();
    const b = open(deps, B, GUARDED);
    const a = open(deps, A, SOURCE);
    await flush();
    deps.recent.touch(B.fsPath);
    host.files = [C, B, A];
    host.pick = items => (items as vscode.QuickPickItem[]).find(item => item.label === 'c.p8');
    // VS Code opens the view while it runs vscode.openWith, and the view then sends ready.
    let c: View | undefined;
    host.execute = command => { if (command === 'vscode.openWith') c = open(deps, C, GUARDED); };
    await a.act({ type: 'copyToCart', target: SONG_0 });
    const [{ items, options }] = host.quickPicks;
    assert.deepStrictEqual([(items as vscode.QuickPickItem[]).map(item => item.label), options], [['b.p8', 'c.p8', 'Browse…'], { placeHolder: 'Select the cart to copy to' }]);
    assert.deepStrictEqual(host.executed, [['vscode.openWith', C, 'pico-8-toolbox.cart', -2]]);
    const pasted = await waitFor(() => (c === undefined ? undefined : lastResult(c.posted)));
    assert.deepStrictEqual(lines(pasted).slice(0, 2), ['Pasted the song music(0)', 'added patterns 0–3, SFX 6, 8–11']);
    assert.notEqual(c!.document.getText(), GUARDED);
    assert.deepStrictEqual([host.clipboard, host.clipboardText, results(a.posted)], [[], '', []]);

    // A view on screen sends no ready when it is shown again, so it takes the paste at once.
    host.pick = items => (items as vscode.QuickPickItem[]).find(item => item.label === 'b.p8');
    await a.act({ type: 'copyToCart', target: SONG_0 });
    assert.deepStrictEqual([host.executed.length, lines(lastResult(b.posted)!)[0]], [1, 'Pasted the song music(0)']);

    // Browse… can pick the source itself, which takes the paste as a paste in the same cart.
    host.pick = items => (items as vscode.QuickPickItem[]).at(-1);
    host.openDialog = () => [A];
    await a.act({ type: 'copyToCart', target: SONG_0 });
    assert.deepStrictEqual(host.dialogs.map(({ kind, options }) => [kind, options.openLabel, options.canSelectMany]), [['open', 'Copy to This Cart', false]]);
    const own = lastResult(a.posted)!;
    assert.deepStrictEqual(lines(own).slice(0, 2), ['Pasted the song music(4)', 'added patterns 4–7, SFX 15–18 · reused instrument: SFX 6']);
    // The source has no rows past SFX 14, so the paste inserted rows 15–18, which Undo takes out.
    await a.act({ type: 'undo', id: own.id });
    assert.equal(a.document.getText(), SOURCE);
  });

  it('drops a paste that waits for a view of a cart that does not open, or whose view closes first', async () => {
    const { deps } = world();
    const a = open(deps, A, SOURCE);
    await flush();
    host.files = [C];
    host.pick = items => (items as vscode.QuickPickItem[])[0];
    await a.act({ type: 'copyToCart', target: SONG_0 });
    assert.deepStrictEqual([host.executed.length, deps.panels.takePendingPaste(C.toString())], [1, undefined]);
    // A view of the cart opened later by hand gets no paste.
    const c = open(deps, C, GUARDED);
    await delay(50);
    assert.deepStrictEqual([results(c.posted), c.document.getText()], [[], GUARDED]);

    const read = readP8(SOURCE);
    const clip = read.kind === 'cart' ? makeClip(A.toString(), 'a.p8', read.cart.memory, SONG_0) : undefined;
    deps.panels.pasteWhenReady(C.toString(), clip!);
    c.close();
    assert.equal(deps.panels.takePendingPaste(C.toString()), undefined);

    // A view of the cart in the background stays when VS Code fails to show it, and gets no paste later.
    const hidden = open(deps, C, GUARDED, { visible: false });
    await flush();
    host.commandError = new Error('no editor');
    await a.act({ type: 'copyToCart', target: SONG_0 });
    assert.deepStrictEqual([deps.panels.takePendingPaste(C.toString()), logged.map(args => String(args[1]))], [undefined, ['Error: no editor']]);
    logged = [];
    hidden.receive.fire({ type: 'ready' });
    await delay(50);
    assert.deepStrictEqual(results(hidden.posted), []);
  });

  it('starts again when the cart changes while a code file of the edit opens', async () => {
    const text = target(...SWAP_SOUND, ['#include lib.lua', 'sfx(9)']);
    disk.set(LIB.toString(), Buffer.from('sfx(4)\n'));
    installLs(lsApi({ cartCode: async () => answer([B, LIB], [...literalCalls(B, textOf(B)), ...literalCalls(LIB, 'sfx(4)\n')]) }));
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    // Reading lib.lua takes a while, during which a line goes in before the code and the rows of the cart.
    let opened = 0;
    host.opening = () => {
      opened++;
      const edit = new vscode.WorkspaceEdit();
      edit.replace(B as unknown as vscode.Uri, new vscode.Range(3, 0, 3, 0), '-- typed\r\n');
      void vscode.workspace.applyEdit(edit);
    };
    await b.act({ type: 'moveSfx', sfx: [9], to: 4 });
    // The swap leaves 4 with the notes of 9 and 9 with those of 4, and the song plays 4 where it played 9, all on the
    // lines of the text with the typed line.
    const swapped = target({ 4: note('18'), 9: note('20') }, { 0: '01 04424344', 1: '00 04424344', 2: '00 04424344', 3: '02 04424344' },
      ['-- typed', '#include lib.lua', 'sfx(4)']);
    assert.deepStrictEqual([opened, b.document.getText(), textOf(LIB)], [1, swapped, 'sfx(9)\n']);
    assert.deepStrictEqual(lines(lastResult(b.posted)!), ['Swapped SFX 9 and 4', 'patterns 0–3 · 2 places in code', '']);
    assert.equal(results(b.posted).length, 1);
  });

  it('rewrites a literal in an included file with mixed line breaks, and Undo puts it back as it was', async () => {
    // VS Code opens the file with one kind of line break, the one most of them are, here LF.
    const lib = 'function boom()\r\n sfx(4)\nend\n';
    disk.set(LIB.toString(), Buffer.from(lib));
    const text = target(...SWAP_SOUND, ['#include lib.lua']);
    installLs(lsApi({ cartCode: async () => answer([B, LIB], literalCalls(LIB, lib)) }));
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    await b.act({ type: 'moveSfx', sfx: [9], to: 4 });
    assert.equal(textOf(LIB), 'function boom()\n sfx(9)\nend\n');
    const moved = lastResult(b.posted)!;
    host.pick = items => items[0];
    await b.act({ type: 'showPlaces', id: moved.id });
    assert.deepStrictEqual(host.shownDocuments.map(({ options }) => options), [{ viewColumn: -2, selection: new Range(1, 5, 1, 6) }]);
    await b.act({ type: 'undo', id: moved.id });
    assert.deepStrictEqual([textOf(LIB), b.document.getText()], ['function boom()\n sfx(4)\nend\n', text]);
  });

  it('keeps the places in code of the last result of each tab, and forgets those of an undone operation', async () => {
    // The song at 0 plays sfx 9 and stops; the song at 8–9 plays sfx 9 and 14 and stops.
    const text = target({ 4: note('20'), 9: note('18'), 14: note('24') }, { 0: '04 09424344', 8: '00 090e4344', 9: '04 090e4344' }, ['sfx(9)', 'music(8)']);
    installLs(lsApi({ cartCode: async () => answer([B], literalCalls(B, textOf(B))) }));
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    const offered = () => host.quickPicks.map(({ items, options }) => [(items as { label: string }[]).map(item => item.label), options]);
    await b.act({ type: 'moveSfx', sfx: [9], to: 4 });
    const sfxResult = lastResult(b.posted)!;
    await b.act({ type: 'moveSong', song: 1, to: 20 });
    const musicResult = lastResult(b.posted)!;
    assert.deepStrictEqual([sfxResult.tab, musicResult.tab], ['sfx', 'music']);
    await b.act({ type: 'showPlaces', id: sfxResult.id });
    await b.act({ type: 'showPlaces', id: musicResult.id });
    assert.deepStrictEqual(offered(), [[['b.p8, line 4'], { title: 'Places in code that changed' }], [['b.p8, line 5'], { title: 'Places in code that changed' }]]);
    await b.act({ type: 'undo', id: musicResult.id });
    await b.act({ type: 'showPlaces', id: musicResult.id });
    await b.act({ type: 'showPlaces', id: sfxResult.id });
    assert.equal(host.quickPicks.length, 3);
    // A later result of the SFX tab takes the place of the first.
    await b.act({ type: 'moveSfx', sfx: [4], to: 9 });
    await b.act({ type: 'showPlaces', id: sfxResult.id });
    assert.equal(host.quickPicks.length, 3);
  });

  it('ignores a message that writes for a version of the cart that an edit since has replaced, so that a second move sent before the first one shows cannot move back', async () => {
    const { deps } = world();
    const b = open(deps, B, target(...SWAP_SOUND));
    await flush();
    const shows = () => b.posted.flatMap(m => (m.type === 'show' ? [m.version] : []));
    const sfxRow = (n: number) => { const lines = b.document.getText().split('\r\n'); return lines[lines.indexOf('__sfx__') + 1 + n]; };
    assert.deepStrictEqual(shows(), [b.document.version]);

    // Alt+→ twice on SFX 9 before the view shows the first move: both name SFX 9 at the version the view showed.
    const version = b.document.version;
    await Promise.all([b.act({ type: 'moveSfx', sfx: [9], to: 10, version }), b.act({ type: 'moveSfx', sfx: [9], to: 10, version })]);
    assert.deepStrictEqual([host.workspaceEdits.length, results(b.posted).map(lines)], [1, [['Moved SFX 9 to 10 sfx(10)', 'patterns 0–3', 'numbers in code not checked · Install PICO-8-LS']]]);
    assert.deepStrictEqual([sfxRow(9), sfxRow(10)], [EMPTY, note('18')]);
    const moved = await waitFor(() => (shows().length > 1 ? shows().at(-1) : undefined));
    assert.deepStrictEqual([moved, moved === version], [b.document.version, false]);

    // An operation that ends without an edit leaves the version, and the next message of that version acts: here a clear
    // that the person cancels in its question.
    await b.act({ type: 'clearSfx', sfx: [10], version: moved });
    assert.deepStrictEqual([host.workspaceEdits.length, b.document.version], [1, moved]);
    await b.act({ type: 'moveSfx', sfx: [10], to: 11, version: moved });
    assert.deepStrictEqual([host.workspaceEdits.length, sfxRow(11)], [2, note('18')]);

    // A message without a version, or with one that is no whole number, does nothing.
    for (const bad of [undefined, '3', 1.5, -1, null]) {
      await b.tools().handle({ type: 'moveSfx', sfx: [11], to: 12, version: bad } as unknown as ViewMessage);
    }
    assert.deepStrictEqual([host.workspaceEdits.length, results(b.posted).length], [2, 2]);
  });

  it('posts a paste that writes nothing, as of an sfx that the cart already holds, with nothing to undo and its selection', async () => {
    const { deps } = world();
    const a = open(deps, A, SOURCE);
    await flush();
    await a.act({ type: 'copySound', target: { tab: 'sfx', sfx: [12] } });
    // SFX 30 of the target holds the sound of the source's SFX 12, which the paste shares.
    const text = target({ 30: sfxLine('00140000', ['20350']) }, {});
    const b = open(deps, B, text);
    await flush();
    const undoablesBefore = undoables(b.posted);
    await b.act({ type: 'paste', tab: 'sfx', replace: false });
    const pasted = lastResult(b.posted)!;
    assert.deepStrictEqual([host.workspaceEdits.length, b.document.getText()], [0, text]);
    assert.deepStrictEqual([lines(pasted), pasted.outcome, pasted.undo, pasted.select],
      [['Pasted the SFX sfx(30)', 'reused SFX 30', 'renumbered: SFX 12 → 30 · numbers in code not checked · Install PICO-8-LS'], 'done', false, { tab: 'sfx', sfx: [30] }]);
    assert.deepStrictEqual(undoables(b.posted).slice(undoablesBefore.length), [null]);
  });

  it('undoes a paste with an Undo sent right after it, before the view shows the edit, as Undo names no version and checks its own edit', async () => {
    const { deps } = world();
    await copySong(deps);
    const b = open(deps, B, GUARDED);
    await flush();
    const shown = b.document.version;
    await b.act({ type: 'paste', tab: 'music', replace: false, version: shown });
    const pasted = lastResult(b.posted)!;
    assert.deepStrictEqual([host.workspaceEdits.length, b.document.version === shown], [1, false]);
    // The view still shows the version before the paste, and its Undo carries none.
    await b.tools().handle({ type: 'undo', id: pasted.id });
    assert.deepStrictEqual([b.document.getText(), lines(lastResult(b.posted)!)], [GUARDED, ['Undid the change', '', '']]);
  });

  it('keeps one Undo for the operations of a view', async () => {
    const { deps } = world();
    const a = open(deps, A, SOURCE);
    await flush();
    await a.act({ type: 'copySound', target: { tab: 'sfx', sfx: [8] } });
    // SFX 9 of the target is in no pattern and in no code, so that the clear asks nothing.
    const b = open(deps, B, target({ 9: OTHER }, {}));
    await flush();
    await b.act({ type: 'paste', tab: 'sfx', replace: false });
    const pasted = lastResult(b.posted)!;
    await b.act({ type: 'clearSfx', sfx: [9] });
    const cleared = lastResult(b.posted)!;
    assert.deepStrictEqual([pasted.undo, cleared.undo, host.workspaceEdits.length], [true, true, 2]);
    // The view has one Undo, the clear's: the paste's id changes nothing, and the view is told which Undo is left.
    const text = b.document.getText();
    const resultsBefore = results(b.posted).length;
    await b.act({ type: 'undo', id: pasted.id });
    assert.deepStrictEqual([b.document.getText(), host.workspaceEdits.length, results(b.posted).length, b.posted.at(-1)],
      [text, 2, resultsBefore, { type: 'undoable', id: cleared.id }]);
  });

  it('stops an operation that waits when its view closes, before it asks or writes', async () => {
    const lua = ['function _init()', ' sfx(9)', 'end', 'x = = 1'];
    const text = target(...SWAP_SOUND, lua);
    const error: Incomplete = { kind: 'syntax-error', file: B.toString(), range: { start: { line: 6, character: 4 }, end: { line: 6, character: 5 } }, message: 'unexpected symbol' };
    let release: () => void = () => undefined;
    const answered = new Promise<void>(resolve => { release = resolve; });
    installLs(lsApi({ cartCode: async () => { await answered; return answer([B], literalCalls(B, textOf(B)), { incomplete: [error] }); } }));
    host.answer = (message, items) => items[0];
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    const moving = b.act({ type: 'moveSfx', sfx: [9], to: 4 });
    b.close();
    release();
    await moving;
    assert.deepStrictEqual([host.notifications, host.workspaceEdits.length, b.document.getText()], [[], 0, text]);
  });

  it('says that a copy failed unexpectedly and logs it, without a rejection that nothing handles, and leaves the cart as it was', async () => {
    // The cart cannot be read when the copy asks for it.
    const { deps } = world();
    const b = open(deps, B, GUARDED, { load: async () => { throw new Error('disk gone'); } });
    await flush();
    const rejected: unknown[] = [];
    const reject = (reason: unknown) => { rejected.push(reason); };
    process.on('unhandledRejection', reject);
    try {
      b.receive.fire({ type: 'copySound', target: SONG_0 });
      await waitFor(() => (logged.length > 0 ? true : undefined));
      await flush();
    } finally {
      process.off('unhandledRejection', reject);
    }
    assert.deepStrictEqual([logged.length, String(logged[0][1]), rejected], [1, 'Error: disk gone', []]);
    const refused = lastResult(b.posted)!;
    assert.deepStrictEqual([lines(refused), refused.outcome, refused.tab], [['Can\'t copy: an unexpected error occurred', '', ''], 'refused', 'music']);
    assert.deepStrictEqual([host.workspaceEdits.length, results(b.posted).length, host.clipboard, b.document.getText()], [0, 1, [], GUARDED]);
    logged = [];
  });

  it('refuses an edit whose code file cannot be opened', async () => {
    // PICO-8-LS names lib.lua, which the disk no longer has.
    const text = target(...SWAP_SOUND, ['#include lib.lua']);
    installLs(lsApi({ cartCode: async () => answer([B, LIB], literalCalls(LIB, 'sfx(9)\n')) }));
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    await b.act({ type: 'moveSfx', sfx: [9], to: 4 });
    const refused = lastResult(b.posted)!;
    assert.deepStrictEqual([lines(refused), refused.outcome, refused.tab], [['Can\'t change the cart: lib.lua could not be opened', '', ''], 'refused', 'sfx']);
    assert.deepStrictEqual([host.workspaceEdits.length, b.document.getText()], [0, text]);
  });

  it('refuses an operation whose text keeps changing while it waits, after three restarts', async () => {
    const text = target({ 9: note('18') }, { 0: '04 09424344' }, ['sfx(9)']);
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    // Each time the question is open, a line of code goes in before the rows.
    let asked = 0;
    host.answer = (message, items) => {
      if (message === 'SFX 9 is still in use. Clear it?') {
        asked++;
        const edit = new vscode.WorkspaceEdit();
        edit.replace(B as unknown as vscode.Uri, new vscode.Range(3, 0, 3, 0), '-- typed\r\n');
        void vscode.workspace.applyEdit(edit);
      }
      return items[0];
    };
    await b.act({ type: 'clearSfx', sfx: [9] });
    assert.equal(asked, 4);
    assert.deepStrictEqual(lines(lastResult(b.posted)!), ['Can\'t change the cart: b.p8 changed while the edit was being prepared', '', '']);
    assert.deepStrictEqual([host.workspaceEdits.length, b.document.getText()], [4, text.replace('__lua__\r\n', '__lua__\r\n' + '-- typed\r\n'.repeat(4))]);
  });

  it('leaves nothing to undo when another change comes before the edit is done', async () => {
    const { deps } = world();
    await copySong(deps);
    const b = open(deps, B, GUARDED);
    await flush();
    // Another extension changes the cart as soon as the paste's edit lands, before VS Code answers.
    let once = true;
    host.changed.event(event => {
      if (!once || event.document !== b.document) return;
      once = false;
      const edit = new vscode.WorkspaceEdit();
      edit.replace(B as unknown as vscode.Uri, new vscode.Range(2, 7, 2, 7), '\r\n-- more');
      void vscode.workspace.applyEdit(edit);
    });
    await b.act({ type: 'paste', tab: 'music', replace: false });
    const pasted = lastResult(b.posted)!;
    assert.deepStrictEqual([pasted.summary, pasted.undo, undoables(b.posted).at(-1)], ['Pasted the song', true, null]);
    const text = b.document.getText();
    assert.ok(text.includes('__lua__\r\n-- more\r\n') && text !== GUARDED);
    await b.act({ type: 'undo', id: pasted.id });
    assert.deepStrictEqual([b.document.getText(), host.workspaceEdits.length, undoables(b.posted).at(-1)], [text, 2, null]);
  });

  it('asks first about code read in part and then about files that other carts include', async () => {
    const text = target(...SWAP_SOUND, ['#include lib.lua', 'x = = 1']);
    disk.set(LIB.toString(), Buffer.from('sfx(9)\n'));
    const error: Incomplete = { kind: 'syntax-error', file: B.toString(), range: { start: { line: 4, character: 4 }, end: { line: 4, character: 5 } }, message: 'unexpected symbol' };
    const other = stubUri('/carts/other.p8');
    installLs(lsApi({ cartCode: async () => answer([B, LIB], literalCalls(LIB, 'sfx(9)\n'), { incomplete: [error], carts: { [LIB.path]: [B, other] } }) }));
    host.answer = (message, items) => items[0];
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    await b.act({ type: 'moveSfx', sfx: [9], to: 4 });
    assert.deepStrictEqual(host.notifications.filter(n => n.modal).map(n => n.items), [['Continue'], ['Change']]);
    assert.deepStrictEqual([textOf(LIB), lines(lastResult(b.posted)!)[2]], ['sfx(4)\n', 'Not checked: code that PICO-8-LS could not read']);
  });

  it('replaces sfx and names the songs and the places in code that now play them', async () => {
    // The song at 0 plays sfx 20 and stops, and code calls sfx(20) twice.
    const text = target({ 20: OTHER }, { 0: '04 14424344' }, ['sfx(20)', 'sfx(20)']);
    installLs(lsApi({ cartCode: async () => answer([B], literalCalls(B, textOf(B))) }));
    const { deps } = world();
    const a = open(deps, A, SOURCE);
    const b = open(deps, B, text);
    await flush();
    await a.act({ type: 'copySound', target: { tab: 'sfx', sfx: [8] } });
    await b.act({ type: 'paste', tab: 'sfx', at: { tab: 'sfx', sfx: [20] }, replace: true });
    const replaced = lastResult(b.posted)!;
    assert.deepStrictEqual(lines(replaced), ['Replaced SFX 20 sfx(20)', 'affected: the song at pattern 0 · 2 places in code', '']);
    assert.deepStrictEqual(replaced.select, { tab: 'sfx', sfx: [20] });
    // The rows of __sfx__ start at line index 6 in b.p8, after its two lines of code, and at 5 in a.p8.
    assert.equal(b.document.getText().split('\r\n')[6 + 20], SOURCE.split('\n')[5 + 8]);
    await b.act({ type: 'showPlaces', id: replaced.id });
    const [{ items, options }] = host.quickPicks;
    assert.deepStrictEqual([(items as { label: string }[]).map(item => item.label), options],
      [['b.p8, line 4', 'b.p8, line 5'], { title: 'Places in code that use these SFX' }]);
  });

  it('names among what a replace of sfx affects the sfx that play an overwritten one as an instrument, and the calls to them', async () => {
    // Sfx 5, 20 and 21 play sfx 3 as an instrument (digit b), and sfx 25 plays sfx 5 (digit d). The song at 8 plays sfx 21,
    // the song at 0 sfx 30, and code calls sfx(20) and sfx(3).
    const text = target({ 3: INSTRUMENT, 5: sfxLine('00100000', ['18b50']), 20: sfxLine('00100000', ['18b50']), 21: sfxLine('00100000', ['18b50']),
      25: sfxLine('00100000', ['18d50']), 30: note('18') }, { 0: '04 1e424344', 8: '04 15424344' }, ['sfx(20)', 'sfx(3)']);
    installLs(lsApi({ cartCode: async () => answer([B], literalCalls(B, textOf(B))) }));
    const { deps } = world();
    const a = open(deps, A, SOURCE);
    const b = open(deps, B, text);
    await flush();
    await a.act({ type: 'copySound', target: { tab: 'sfx', sfx: [8] } });
    await b.act({ type: 'paste', tab: 'sfx', at: { tab: 'sfx', sfx: [3] }, replace: true });
    assert.deepStrictEqual(lines(lastResult(b.posted)!), ['Replaced SFX 3 sfx(3)', 'affected: the song at pattern 8, SFX 5, 20–21, 25 · 2 places in code', '']);
    await b.act({ type: 'showPlaces', id: lastResult(b.posted)!.id });
    assert.deepStrictEqual(host.quickPicks.map(({ items }) => (items as { label: string }[]).map(item => item.label)), [['b.p8, line 4', 'b.p8, line 5']]);
  });

  it('selects after Clear every sfx it was asked to clear, the empty ones included', async () => {
    const text = target({ 4: note('20'), 5: note('21'), 7: note('22'), 8: note('23') }, {});
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    await b.act({ type: 'clearSfx', sfx: [4, 5, 6, 7, 8] });
    const cleared = lastResult(b.posted)!;
    assert.deepStrictEqual([lines(cleared)[0], cleared.select], ['Cleared 4 SFX', { tab: 'sfx', sfx: [4, 5, 6, 7, 8] }]);
  });

  it('names in the result of an edit the version of the cart that shows it, which an edit of an included file alone leaves', async () => {
    const { deps } = world();
    await copySong(deps);
    const b = open(deps, B, GUARDED);
    await flush();
    const shown = b.document.version;
    await b.act({ type: 'paste', tab: 'music', replace: false });
    const pasted = lastResult(b.posted)!;
    assert.deepStrictEqual([pasted.version, b.document.version > shown], [b.document.version, true]);

    // SFX 20 and 30 are empty, and only lib.lua plays SFX 20: the move rewrites the literal and no row of the cart.
    const lib = 'sfx(20)\n';
    disk.set(LIB.toString(), Buffer.from(lib));
    installLs(lsApi({ cartCode: async () => answer([D, LIB], literalCalls(LIB, lib)) }));
    const d = open(deps, D, target({}, {}, ['#include lib.lua']));
    await flush();
    const before = d.document.version;
    await d.act({ type: 'moveSfx', sfx: [20], to: 30 });
    const moved = lastResult(d.posted)!;
    assert.deepStrictEqual([textOf(LIB), d.document.version, moved.version, moved.select], ['sfx(30)\n', before, before, { tab: 'sfx', sfx: [30] }]);
  });

  it('says that an operation failed unexpectedly, on its tab, and logs the error', async () => {
    // The question before clearing an sfx in use fails.
    const text = target({ 9: note('18') }, { 0: '04 09424344' });
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    host.answer = () => { throw new Error('no dialog'); };
    await b.act({ type: 'clearSfx', sfx: [9] });
    const refused = lastResult(b.posted)!;
    assert.deepStrictEqual([lines(refused), refused.outcome, refused.tab], [['Can\'t change the cart: an unexpected error occurred', '', ''], 'refused', 'sfx']);
    assert.deepStrictEqual([logged.map(args => args.map(String)), host.workspaceEdits.length, b.document.getText()],
      [[['A sound operation failed:', 'Error: no dialog']], 0, text]);
    logged = [];
  });

  it('says that an Undo failed unexpectedly, on the tab of its edit', async () => {
    const { deps } = world();
    await copySong(deps);
    const b = open(deps, B, GUARDED);
    await flush();
    await b.act({ type: 'paste', tab: 'music', replace: false });
    const pasted = lastResult(b.posted)!;
    assert.deepStrictEqual([pasted.summary, pasted.tab, pasted.undo], ['Pasted the song', 'music', true]);
    // The edit of the Undo fails, once the Undo has its turn.
    const text = b.document.getText();
    const workspace = vscode.workspace as { applyEdit: typeof vscode.workspace.applyEdit };
    const applyEdit = workspace.applyEdit;
    workspace.applyEdit = async () => { throw new Error('edit failed'); };
    try {
      await b.act({ type: 'undo', id: pasted.id });
    } finally {
      workspace.applyEdit = applyEdit;
    }
    const refused = lastResult(b.posted)!;
    assert.deepStrictEqual([lines(refused), refused.outcome, refused.tab], [['Can\'t change the cart: an unexpected error occurred', '', ''], 'refused', 'music']);
    assert.deepStrictEqual([logged.map(args => args.map(String)), host.workspaceEdits.length, b.document.getText()],
      [[['A sound operation failed:', 'Error: edit failed']], 1, text]);
    logged = [];
  });

  it('names after deleting a song only the music calls that played something before and nothing now', async () => {
    // The song at 8 loops back over the default row at 9 to its loop start at 8, so its range takes in 9, which plays
    // nothing.
    const text = target({ 9: note('18') }, { 8: '01 09424344', 10: '02 09424344' }, ['#include main.lua']);
    const main = 'music(8)\nmusic(9)\nmusic(10)\n';
    installLs(lsApi({ cartCode: async () => answer([B, MAIN], literalCalls(MAIN, main)) }));
    host.pick = () => [];
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    await b.act({ type: 'deleteSong', song: 0 });
    assert.deepStrictEqual(lines(lastResult(b.posted)!), ['Deleted the song at pattern 8', '',
      'music(8) in main.lua, line 1, no longer plays anything · music(10) in main.lua, line 3, no longer plays anything']);
  });

  it('moves a song and swaps songs named by their index, with the music literals, and ignores messages out of range', async () => {
    // The song at 0 plays sfx 9 and stops; the song at 8–9 plays sfx 9 and 14 and stops, and code calls music(8).
    const text = target({ 9: note('18'), 14: note('24') }, { 0: '04 09424344', 8: '00 090e4344', 9: '04 090e4344' }, ['music(8)']);
    installLs(lsApi({ cartCode: async () => answer([B], literalCalls(B, textOf(B))) }));
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    await b.act({ type: 'moveSong', song: 1, to: 20 });
    const moved = lastResult(b.posted)!;
    assert.deepStrictEqual(lines(moved), ['Moved the song to pattern 20 music(20)', '1 place in code', '']);
    assert.deepStrictEqual(moved.select, { tab: 'music', selection: { kind: 'song', song: 1 } });
    assert.ok(b.document.getText().includes('__lua__\r\nmusic(20)\r\n'));
    // The song at 20–21 goes first, the empty patterns between keep their order, and the song at 0 goes last, at 21.
    await b.act({ type: 'swapSong', song: 1, with: 'earlier' });
    const swapped = lastResult(b.posted)!;
    assert.deepStrictEqual(lines(swapped), ['Swapped the songs at patterns 0 and 20', '1 place in code', '']);
    assert.deepStrictEqual(swapped.select, { tab: 'music', selection: { kind: 'song', song: 0 } });
    assert.ok(b.document.getText().includes('__lua__\r\nmusic(0)\r\n'));

    const before = [b.document.getText(), host.workspaceEdits.length, results(b.posted).length];
    for (const message of [
      { type: 'moveSong', song: 2, to: 30 }, { type: 'swapSong', song: 0, with: 'earlier' }, { type: 'swapSong', song: 1, with: 'later' },
      { type: 'moveSong', song: 0, to: 64 }, { type: 'moveSfx', sfx: [64], to: 3 }, { type: 'moveSfx', sfx: [], to: 3 }, { type: 'deleteSong', song: 1.5 },
      { type: 'clearSfx', sfx: 'all' }, { type: 'paste', tab: 'label', replace: false }, { type: 'undo', id: 'last' },
    ] as unknown as ViewMessage[]) {
      assert.equal(await b.act(message), true, JSON.stringify(message));
    }
    assert.deepStrictEqual([b.document.getText(), host.workspaceEdits.length, results(b.posted).length], before);
  });

  it('refuses to write a cart whose sound cannot be read', async () => {
    // Row 9 of __sfx__ is one digit short.
    const text = target({ 9: note('18').slice(1) }, {});
    const { deps } = world();
    await copySong(deps);
    const b = open(deps, B, text);
    await flush();
    await b.act({ type: 'paste', tab: 'music', replace: false });
    await b.act({ type: 'moveSfx', sfx: [4], to: 9 });
    await b.act({ type: 'deleteSong', song: 0 });
    assert.deepStrictEqual(results(b.posted).map(r => [r.tab, r.outcome, lines(r)[0]]), [
      ['music', 'refused', 'Can\'t paste: the sound data of this cart cannot be read'],
      ['sfx', 'refused', 'Can\'t move: the sound data of this cart cannot be read'],
      ['music', 'refused', 'Can\'t change the cart: the sound data of this cart cannot be read']]);
    assert.equal(host.workspaceEdits.length, 0);
  });

  it('refuses a write that the reader cannot read back, and changes nothing', async () => {
    // A note of volume 0 with a slide, which an old cart without instrument notes loses when PICO-8 loads it (M1 fact 15).
    const slide = cartText([['__sfx__', sfxRows({ 8: sfxLine('00100000', ['18001']) })]]);
    const old = target({ 9: note('18') }, {}, [], 10);
    const { deps } = world();
    const a = open(deps, A, slide);
    const b = open(deps, B, old);
    await flush();
    await a.act({ type: 'copySound', target: { tab: 'sfx', sfx: [8] } });
    await b.act({ type: 'paste', tab: 'sfx', replace: false });
    const refused = lastResult(b.posted)!;
    assert.deepStrictEqual(lines(refused), ['Can\'t change the cart: PICO-8 would then take the slides off the silent notes of this old cart', '', '']);
    assert.deepStrictEqual([refused.outcome, refused.tab, host.workspaceEdits.length, b.document.getText()], ['refused', 'sfx', 0, old]);
  });

  it('runs the fix of a refused paste as one edit', async () => {
    // Sfx 20 plays sfx 0, 1, 2, 4, 6 and 7 as instruments; no note plays 3 or 5, the song at 50 plays sfx 3, and code calls
    // sfx(3). Sfx 8–39 are taken and 40–63 free.
    const low = sfxLine('00030000', ['0c050']);
    const user = sfxLine('00100000', ['18850', '18950', '18a50', '18c50', '18e50', '18f50']);
    const text = target({ ...rowsOf(span(0, 7), low), ...rowsOf(span(8, 39), OTHER), 20: user }, { 50: '04 03424344' }, ['sfx(3)']);
    installLs(lsApi({ cartCode: async () => answer([B], literalCalls(B, textOf(B))) }));
    const { deps } = world();
    await copySong(deps);
    const b = open(deps, B, text);
    await flush();
    await b.act({ type: 'paste', tab: 'music', replace: false });
    const refused = lastResult(b.posted)!;
    assert.deepStrictEqual(lines(refused), ['No room for an instrument: 0–7 are all taken', 'SFX 6 must go in 0–7 · SFX 3, 5 in 0–7 are not instruments',
      'Move SFX 3 to 40, then paste']);
    assert.equal(host.workspaceEdits.length, 0);
    await b.act({ type: 'fix', id: refused.id });
    assert.equal(host.workspaceEdits.length, 1);
    const after = b.document.getText().split('\r\n');
    const before = text.split('\r\n');
    assert.deepStrictEqual([after[3], after[5 + 40]], ['sfx(40)', before[5 + 3]]);
    const fixed = lastResult(b.posted)!;
    assert.ok(lines(fixed)[1].startsWith('moved SFX 3 to 40 first · 1 place in code'), lines(fixed)[1]);
    assert.equal(fixed.summary, 'Pasted the song');
    // The literal grew by a digit before the rows, which Undo finds where the edit moved them.
    await b.act({ type: 'undo', id: fixed.id });
    assert.equal(b.document.getText(), text);
  });

  it('copies from a .p8.png and refuses nothing else there', async () => {
    const image = stubUri('/carts/a.p8.png');
    const { deps } = world();
    const a = open(deps, image, SOURCE, { format: 'p8png' });
    await flush();
    await a.act({ type: 'copySound', target: SONG_0 });
    assert.deepStrictEqual(lines(lastResult(a.posted)!)[0], 'Copied the song at pattern 0');
    assert.equal(host.clipboardText, 'PICO-8 Toolbox: song at pattern 0 from a.p8.png');
    for (const message of [{ type: 'paste', tab: 'music', replace: false }, { type: 'moveSfx', sfx: [9], to: 4 }, { type: 'clearSfx', sfx: [9] }] as ViewMessage[]) {
      assert.equal(await a.act(message), true);
    }
    assert.deepStrictEqual([results(a.posted).length, host.workspaceEdits.length], [1, 0]);
  });
});
