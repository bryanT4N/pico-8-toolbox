// The stub goes first, so that the glue below finds it in place of the vscode module.
import { EventEmitter, host, memento, resetHost, stubUri, textDocument } from './vscodeStub';
import * as assert from 'assert';
import * as path from 'path';
import type * as vscode from 'vscode';
import { sfxBase } from '../src/cart/memory';
import { readP8 } from '../src/cart/p8';
import { Pico8Actions } from '../src/pico8/actions';
import type { PlayerFailure } from '../src/pico8/player';
import { CartClipboard } from '../src/view/cartClipboard';
import { CartSource, CartViewDeps, LoadedCart, showCartView } from '../src/view/cartView';
import { ImageFolderStore } from '../src/view/imageFolder';
import { MapFollowsStore } from '../src/view/mapFollows';
import { MatchingStore } from '../src/view/matching';
import { PaletteStore } from '../src/view/paletteStore';
import { CartPanels } from '../src/view/panels';
import { PartUsesStore } from '../src/view/partUses';
import { PicksStore } from '../src/view/picksStore';
import { PresetStore } from '../src/view/presets';
import type { HostMessage, Playback, SoundTarget, ViewMessage } from '../src/view/protocol';
import { loadP8 } from '../src/view/providers';
import { RecentCarts } from '../src/view/recent';
import { ReloadNotice } from '../src/view/reloadNotice';
import { SheetPanelsStore } from '../src/view/sheetPanels';
import { ShowTransparencyStore } from '../src/view/showTransparency';
import { FontFolderStore } from '../src/view/textSettings';
import { TransparencyStore } from '../src/view/transparencyStore';
import { cartText, FakePlayer, hex, musicRows, sfxLine, sfxRows, until } from './helpers';
import { disposeReaders, reader, texts } from './hostHarness';

const SETTING = 'pico-8-toolbox.pico8Path';
// The PICO-8 of the setting, the only file that isFile accepts, and the one that the person selects where none is found.
const PICO8 = path.resolve('/pico-8/pico8.exe');
const SELECTED = path.resolve('/selected/pico8.exe');
// A setting that names no file.
const GONE = path.resolve('/gone/pico8.exe');
const NOT_FOUND = 'PICO-8 was not found in its usual locations. Select the PICO-8 executable.';
const SELECT = 'Select PICO-8…';

const flush = () => new Promise(resolve => setImmediate(resolve));
const fileUri = (file: string) => stubUri(file.replace(/\\/g, '/'), file);

const HEADER = 'pico-8 cartridge // http://www.pico-8.com\n';
const SFX_9 = sfxLine('00100000', ['24050', '27050']);
const PATTERN_0 = '00 090a4344';
// Pattern 0 plays sfx 9 and 10, the four channels of pattern 1 are off, and sfx 3 is empty.
const TEXT = cartText([
  ['__lua__', ['sfx(9)']],
  ['__sfx__', sfxRows({ 9: SFX_9, 10: sfxLine('00100000', ['1c050']) })],
  ['__music__', musicRows({ 0: PATTERN_0, 1: '00 41424344' })],
]);
const SFX_9_TARGET: SoundTarget = { tab: 'sfx', sfx: [9] };
const SFX_9_ITEMS = [{ kind: 'sfx', sfx: 9 }];
const SFX_10_TARGET: SoundTarget = { tab: 'sfx', sfx: [10] };

const play = (target: SoundTarget, version: number): ViewMessage => ({ type: 'play', target, version });
const playbacks = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'playback' ? [m.playback] : []));
const plays = (player: FakePlayer) => player.calls.flatMap(c => (c.call === 'play' ? [c] : []));
const said = () => host.notifications.map(n => [n.kind, n.message, ...n.items]);
const sfx9 = (memory: Uint8Array) => hex(memory.subarray(sfxBase(9), sfxBase(10)));
const shows = (posted: HostMessage[]) => posted.filter(m => m.type === 'show').length;

function cartOf(text: string): LoadedCart {
  const read = readP8(text);
  if (read.kind !== 'cart') assert.fail('not a cart');
  return { kind: 'cart', cart: read.cart };
}

const cartMemory = (text: string) => (cartOf(text) as { cart: { memory: Uint8Array } }).cart.memory;

// The views of one window, which share the player, and what they wrote to the log channel as errors.
function world() {
  const player = new FakePlayer();
  const logged: unknown[][] = [];
  const codePalettes = reader();
  const deps: CartViewDeps = {
    extensionUri: stubUri('/extension') as unknown as vscode.Uri,
    panels: new CartPanels(),
    shared: new PartUsesStore(memento().state),
    mapFollows: new MapFollowsStore(memento().state),
    palette: new PaletteStore(memento().state),
    transparency: new TransparencyStore(memento().state),
    codePalettes,
    sheetPanels: new SheetPanelsStore(memento().state),
    matching: new MatchingStore(memento().state),
    picks: new PicksStore(memento().state),
    showTransparency: new ShowTransparencyStore(memento().state),
    presets: new PresetStore(memento().state),
    imageFolder: new ImageFolderStore(memento().state),
    text: texts(),
    fontFolder: new FontFolderStore(memento().state),
    recent: new RecentCarts(),
    actions: new Pico8Actions({ isFile: file => file === PICO8 }),
    clipboard: new CartClipboard(),
    notice: new ReloadNotice(memento().state),
    player,
    log: { error: (...args: unknown[]) => { logged.push(args); } },
  };
  return { deps, player, logged };
}

type World = ReturnType<typeof world>;
type View = ReturnType<typeof open>;

// Opens a cart view of the text on a fake panel that records what the host posts, as soundTools.test.ts does, and sends
// ready from the webview. A .p8.png has no document, and loads the cart of the text. load replaces the loading of the
// cart. view is what the cart view named at the player when it opened there.
interface ViewOptions { text?: string; format?: CartSource['format']; name?: string; load?: CartSource['load'] }
function open({ deps, player }: World, options: ViewOptions = {}) {
  const format = options.format ?? 'p8';
  const uri = stubUri(`/carts/${options.name ?? 'a'}.${format === 'p8' ? 'p8' : 'p8.png'}`);
  const document = textDocument(uri, options.text ?? TEXT);
  if (format === 'p8') host.documents.push(document);
  const receive = new EventEmitter<ViewMessage>();
  const disposed = new EventEmitter<void>();
  const changed = new EventEmitter<void>();
  host.changed.event(e => { if (e.document === document) changed.fire(); });
  const posted: HostMessage[] = [];
  const panel = {
    active: true,
    visible: true,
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
    onDidChangeViewState: new EventEmitter<void>().event,
  };
  const load = options.load ?? (async () => loadP8(document));
  const source: CartSource = format === 'p8'
    ? { uri: uri as unknown as vscode.Uri, format, document: document as unknown as vscode.TextDocument, load, onDidChange: changed.event }
    : { uri: uri as unknown as vscode.Uri, format, load, onDidChange: changed.event };
  const before = player.calls.length;
  showCartView(panel as unknown as vscode.WebviewPanel, source, deps);
  const view = player.calls[before]?.view ?? assert.fail('the view did not open at the player');
  receive.fire({ type: 'ready' });
  return {
    document,
    posted,
    view,
    listener: () => player.listeners.get(view) ?? assert.fail('the view is not open at the player'),
    send: (message: ViewMessage) => receive.fire(message),
    // An edit that is not saved, as typing gives it.
    edit: (from: string, to: string) => {
      const text = document.getText();
      if (!text.includes(from)) assert.fail(`the text has no ${from}`);
      document.setText(text.replace(from, to));
      host.changed.fire({ document, contentChanges: [] });
    },
    // A change of the cart that its source tells, as a .p8.png tells a change of its file.
    change: () => changed.fire(),
    // The show of the text at the version, once the host has loaded it.
    shown: (version: number) => until(`the show of version ${version}`, () => posted.find(m => m.type === 'show' && m.version === version)),
    close: () => disposed.fire(),
  };
}

// The calls that the views made at the player, each with the name of its view.
function callsOf(player: FakePlayer, views: Record<string, View>): string[][] {
  const named = (view: object) => Object.keys(views).find(name => views[name].view === view) ?? 'another view';
  return player.calls.map(c => [c.call, named(c.view)]);
}

describe('audition from the cart view', () => {
  beforeEach(() => { host.settings.set(SETTING, PICO8); });
  afterEach(disposeReaders);
  afterEach(resetHost);

  it('plays the selection with the sound of the document as it is now, unsaved changes included', async () => {
    const w = world();
    const a = open(w);
    await a.shown(1);
    const edited = sfxLine('00100000', ['30050']);
    a.edit(SFX_9, edited);
    await a.shown(2);
    a.send(play(SFX_9_TARGET, 2));
    await until('a play', () => plays(w.player).at(0));
    await flush();
    const now = cartMemory(a.document.getText());
    assert.notEqual(sfx9(now), sfx9(cartMemory(TEXT)));
    const [played] = plays(w.player);
    assert.deepEqual([plays(w.player).length, played.view === a.view, played.pico8, sfx9(played.memory), played.items],
      [1, true, PICO8, sfx9(now), SFX_9_ITEMS]);
    assert.ok(Buffer.from(played.memory).equals(Buffer.from(now)), 'the memory of the play is that of the text as it is now');
  });
  it('ignores a play that names another version than the document has', async () => {
    // Without a PICO-8, a play that asked for one would show a message.
    host.settings.clear();
    const w = world();
    const a = open(w);
    a.edit(SFX_9, sfxLine('00100000', ['30050']));
    await a.shown(2);
    a.send(play(SFX_9_TARGET, 1));
    await flush();
    assert.deepEqual([callsOf(w.player, { a }), playbacks(a.posted), said()], [[['open', 'a']], [], []]);
  });
  it('sends nothing for a pattern whose channels are off, for empty sfx or for a target that is none', async () => {
    host.settings.clear();
    const w = world();
    const a = open(w);
    await a.shown(1);
    const targets: SoundTarget[] = [
      { tab: 'music', selection: { kind: 'pattern', pattern: 1 } },
      { tab: 'sfx', sfx: [3, 4] },
      { tab: 'music', selection: { kind: 'song', song: 5 } },
    ];
    const outcomes: unknown[] = [];
    for (const target of targets) {
      a.send(play(target, 1));
      await flush();
      outcomes.push([callsOf(w.player, { a }), playbacks(a.posted), said()]);
    }
    assert.deepEqual(outcomes, targets.map(() => [[['open', 'a']], [], []]));
  });
  it('plays from a .p8.png, whose version is 0', async () => {
    const w = world();
    const a = open(w, { format: 'p8png' });
    await a.shown(0);
    a.send(play(SFX_9_TARGET, 0));
    await until('a play', () => plays(w.player).at(0));
    assert.deepEqual(plays(w.player).map(p => [p.view === a.view, p.pico8, p.items]), [[true, PICO8, SFX_9_ITEMS]]);
  });
  it('offers Select PICO-8… where PICO-8 is not found, and plays once a file is selected', async () => {
    host.settings.clear();
    host.answer = (message, items) => items[0];
    host.openDialog = () => [fileUri(SELECTED)];
    const w = world();
    const a = open(w);
    await a.shown(1);
    a.send(play(SFX_9_TARGET, 1));
    await until('a play', () => plays(w.player).at(0));
    assert.deepEqual(said(), [['error', NOT_FOUND, SELECT]]);
    assert.deepEqual(plays(w.player).map(p => [p.pico8, p.items]), [[SELECTED, SFX_9_ITEMS]]);

    // A message that is dismissed plays nothing.
    host.settings.clear();
    host.notifications = [];
    host.answer = () => undefined;
    a.send(play(SFX_9_TARGET, 1));
    await until('the message', () => host.notifications.at(0));
    await flush();
    assert.deepEqual([said(), plays(w.player).length], [[['error', NOT_FOUND, SELECT]], 1]);
  });
  it('posts starting, then playing with each frame, then stopped, each with the target', async () => {
    const w = world();
    const a = open(w);
    await a.shown(1);
    const pattern: SoundTarget = { tab: 'music', selection: { kind: 'pattern', pattern: 0 } };
    a.send(play(pattern, 1));
    await until('a play', () => plays(w.player).at(0));
    assert.deepEqual(plays(w.player).map(p => p.items), [[{ kind: 'music', pattern: 0 }]]);
    const listener = a.listener();
    listener.state({ state: 'starting' });
    listener.state({ state: 'playing', channels: [], pattern: null });
    listener.state({ state: 'playing', channels: [{ sfx: 9, note: 4 }], pattern: 0 });
    listener.state({ state: 'stopped' });
    assert.deepEqual(playbacks(a.posted), [
      { state: 'starting', target: pattern },
      { state: 'playing', target: pattern, channels: [], pattern: null },
      { state: 'playing', target: pattern, channels: [{ sfx: 9, note: 4 }], pattern: 0 },
      { state: 'stopped' }]);
  });
  it('stops what the view plays on a stop message, and closes the view at the player when its panel closes', async () => {
    const w = world();
    const a = open(w);
    await a.shown(1);
    a.send(play(SFX_9_TARGET, 1));
    await until('a play', () => plays(w.player).at(0));
    a.send({ type: 'stop' });
    await flush();
    assert.deepEqual(callsOf(w.player, { a }), [['open', 'a'], ['play', 'a'], ['stop', 'a']]);
    a.close();
    assert.deepEqual(callsOf(w.player, { a }), [['open', 'a'], ['play', 'a'], ['stop', 'a'], ['close', 'a']]);
  });
  it('stops when the sound of the cart changes, and plays on through a change of its code', async () => {
    const w = world();
    const a = open(w);
    await a.shown(1);
    a.send(play(SFX_9_TARGET, 1));
    await until('a play', () => plays(w.player).at(0));
    a.edit('sfx(9)', 'sfx(10)');
    await a.shown(2);
    assert.deepEqual(callsOf(w.player, { a }), [['open', 'a'], ['play', 'a']]);
    // A row of a pattern changes, which the sfx that plays does not use.
    a.edit(PATTERN_0, '00 0a094344');
    await a.shown(3);
    assert.deepEqual(callsOf(w.player, { a }), [['open', 'a'], ['play', 'a'], ['stop', 'a']]);
    // A sound that has ended is forgotten, so a later change has nothing to stop.
    a.send(play(SFX_9_TARGET, 3));
    await until('the second play', () => plays(w.player).at(1));
    a.listener().state({ state: 'stopped' });
    a.edit('00 0a094344', '01 0a094344');
    await a.shown(4);
    assert.deepEqual(callsOf(w.player, { a }), [['open', 'a'], ['play', 'a'], ['stop', 'a'], ['play', 'a']]);
  });
  it('stops when the cart can no longer be read', async () => {
    const w = world();
    const a = open(w);
    await a.shown(1);
    a.send(play(SFX_9_TARGET, 1));
    await until('a play', () => plays(w.player).at(0));
    a.edit(HEADER, '');
    await until('the view to say that the file is not a cart', () => a.posted.find(m => m.type === 'notCart'));
    assert.deepEqual(callsOf(w.player, { a }), [['open', 'a'], ['play', 'a'], ['stop', 'a']]);
  });
  it('tells a view that is built again what it plays', async () => {
    const w = world();
    const a = open(w);
    await a.shown(1);
    // Nothing plays yet, so the first ready posts no playback.
    assert.deepEqual(playbacks(a.posted), []);
    a.send(play(SFX_9_TARGET, 1));
    await until('a play', () => plays(w.player).at(0));
    a.listener().state({ state: 'playing', channels: [{ sfx: 9, note: 4 }], pattern: null });
    const last: Playback = { state: 'playing', target: SFX_9_TARGET, channels: [{ sfx: 9, note: 4 }], pattern: null };
    const from = a.posted.length;
    a.send({ type: 'ready' });
    await until('the show after the second ready', () => a.posted.slice(from).find(m => m.type === 'show'));
    await flush();
    const after = a.posted.slice(from).filter(m => m.type === 'show' || m.type === 'playback');
    assert.deepEqual(after.map(m => (m.type === 'playback' ? m : m.type)), ['show', { type: 'playback', playback: last }]);
  });
  it('shows why a play failed', async () => {
    const w = world();
    const a = open(w);
    await a.shown(1);
    const failures: [PlayerFailure, string][] = [
      [{ kind: 'notStarted', error: 'boom' }, 'PICO-8 could not be started: boom'],
      [{ kind: 'startTimedOut' }, 'PICO-8 did not start within 30 seconds.'],
      [{ kind: 'exitedEarly' }, 'PICO-8 closed before it could play.'],
      [{ kind: 'notSent', error: 'locked' }, 'PICO-8 Toolbox could not write the sound for PICO-8 to play: locked'],
      [{ kind: 'tempPath', path: 'C:\\tmp\\试听' },
        'PICO-8 cannot play from the cart view: the path of the temporary folder C:\\tmp\\试听 has characters outside ASCII, which PICO-8 cannot read. '
        + 'Set the environment variables TEMP and TMP to a folder whose path has only ASCII characters, then restart VS Code.'],
      [{ kind: 'notAnswering' }, 'PICO-8 did not answer within 5 seconds.'],
      [{ kind: 'windowShown' }, 'PICO-8 was closed because its window opened on the desktop instead of out of sight.'],
    ];
    const told: unknown[] = [];
    for (const [i, [failure]] of failures.entries()) {
      a.send(play(SFX_9_TARGET, 1));
      await until(`play ${i + 1}`, () => plays(w.player).at(i));
      host.notifications = [];
      const from = a.posted.length;
      // As the player tells a play that fails.
      a.listener().state({ state: 'starting' });
      a.listener().failed(failure);
      a.listener().state({ state: 'stopped' });
      told.push([said(), playbacks(a.posted.slice(from))]);
    }
    assert.deepEqual(told, failures.map(([, message]) => [[['error', message]], [{ state: 'starting', target: SFX_9_TARGET }, { state: 'stopped' }]]));
  });
  it('writes a play that fails where no play expects it to the log channel, and leaves no rejection unhandled', async () => {
    const w = world();
    w.deps.actions = { run: async () => undefined, locate: () => Promise.reject(new Error('no dialog')) };
    const unhandled: unknown[] = [];
    const keep = (reason: unknown) => { unhandled.push(reason); };
    process.on('unhandledRejection', keep);
    try {
      const a = open(w);
      await a.shown(1);
      a.send(play(SFX_9_TARGET, 1));
      await until('the failure in the log', () => w.logged.length > 0 || unhandled.length > 0 || undefined);
      await flush();
      assert.deepEqual({ logged: w.logged.map(([text, error]) => [text, String(error)]), unhandled: unhandled.map(String) },
        { logged: [['A sound operation failed:', 'Error: no dialog']], unhandled: [] });
      assert.deepEqual(plays(w.player), []);
    } finally {
      process.off('unhandledRejection', keep);
    }
  });
  it('opens each view at the player once', async () => {
    const w = world();
    const a = open(w, { name: 'a' });
    const b = open(w, { name: 'b' });
    await a.shown(1);
    await b.shown(1);
    // A webview that is built again sends ready again.
    const from = a.posted.length;
    a.send({ type: 'ready' });
    await until('the show after the second ready', () => a.posted.slice(from).find(m => m.type === 'show'));
    a.close();
    b.close();
    assert.notEqual(a.view, b.view);
    assert.deepEqual(callsOf(w.player, { a, b }), [['open', 'a'], ['open', 'b'], ['close', 'a'], ['close', 'b']]);
  });
  it('tells the view the target of each play, one that takes over while PICO-8 starts included', async () => {
    const w = world();
    const a = open(w);
    await a.shown(1);
    a.send(play(SFX_9_TARGET, 1));
    await until('the play of sfx 9', () => plays(w.player).at(0));
    a.listener().state({ state: 'starting' });
    a.send(play(SFX_10_TARGET, 1));
    await until('the play of sfx 10', () => plays(w.player).at(1));
    // As the player answers a play that the same view makes again while PICO-8 starts, and then says ready.
    a.listener().state({ state: 'starting' });
    a.listener().state({ state: 'playing', channels: [], pattern: null });
    assert.deepEqual(plays(w.player).map(p => p.items), [SFX_9_ITEMS, [{ kind: 'sfx', sfx: 10 }]]);
    assert.deepEqual(playbacks(a.posted), [
      { state: 'starting', target: SFX_9_TARGET },
      { state: 'starting', target: SFX_10_TARGET },
      { state: 'playing', target: SFX_10_TARGET, channels: [], pattern: null }]);
  });
  it('leaves what plays under its own target while another play waits for PICO-8, and playing where no PICO-8 is selected', async () => {
    const answers: ((answer: string | undefined) => void)[] = [];
    host.answer = () => new Promise(resolve => answers.push(resolve));
    const w = world();
    const a = open(w);
    await a.shown(1);
    a.send(play(SFX_9_TARGET, 1));
    await until('the play of sfx 9', () => plays(w.player).at(0));
    a.listener().state({ state: 'playing', channels: [], pattern: null });
    host.settings.set(SETTING, GONE);
    a.send(play(SFX_10_TARGET, 1));
    const answer = await until('the message about the setting', () => answers.at(0));
    a.listener().state({ state: 'playing', channels: [{ sfx: 9, note: 2 }], pattern: null });
    const frame: Playback = { state: 'playing', target: SFX_9_TARGET, channels: [{ sfx: 9, note: 2 }], pattern: null };
    assert.deepEqual(playbacks(a.posted).at(-1), frame);
    answer(undefined);
    await flush();
    assert.deepEqual([said(), callsOf(w.player, { a }), playbacks(a.posted).at(-1)],
      [[['error', `The setting pico-8-toolbox.pico8Path does not name a file: ${GONE}`, SELECT]], [['open', 'a'], ['play', 'a']], frame]);
    // A webview built again is told the same.
    const from = a.posted.length;
    a.send({ type: 'ready' });
    await until('the show after the second ready', () => a.posted.slice(from).find(m => m.type === 'show'));
    await flush();
    assert.deepEqual(playbacks(a.posted.slice(from)), [frame]);
  });
  it('counts only a load whose reply the view is sent', async () => {
    // Each load waits until the test gives it the cart that it read.
    const loads: ((cart: LoadedCart) => void)[] = [];
    const load = () => new Promise<LoadedCart>(resolve => loads.push(resolve));
    const newer = TEXT.replace(SFX_9, sfxLine('00100000', ['30050']));
    const w = world();
    const a = open(w, { format: 'p8png', load });
    (await until('the load of the ready', () => loads.at(0)))(cartOf(TEXT));
    await until('the first show', () => shows(a.posted) === 1 || undefined);
    // Two changes of the file: the first load reads the older sound and the second the newer, which finishes first.
    a.change();
    a.change();
    assert.equal(loads.length, 3);
    loads[2](cartOf(newer));
    await until('the show of the newer sound', () => shows(a.posted) === 2 || undefined);
    a.send(play(SFX_9_TARGET, 0));
    await until('the play', () => plays(w.player).at(0));
    loads[1](cartOf(TEXT));
    await flush();
    a.send(play(SFX_9_TARGET, 0));
    await until('the second play', () => plays(w.player).at(1));
    assert.deepEqual([callsOf(w.player, { a }), plays(w.player).map(p => sfx9(p.memory)), shows(a.posted), loads.length],
      [[['open', 'a'], ['play', 'a'], ['play', 'a']], Array(2).fill(sfx9(cartMemory(newer))), 2, 3]);
    assert.notEqual(sfx9(cartMemory(newer)), sfx9(cartMemory(TEXT)));
  });
  it('drops a play that waited for PICO-8 when the cart\'s sound changed, the view asked again or stopped, or its panel closed meanwhile', async () => {
    // Each message stays open until the test answers it.
    const answers: ((answer: string | undefined) => void)[] = [];
    host.answer = () => new Promise(resolve => answers.push(resolve));
    host.openDialog = () => [fileUri(SELECTED)];
    const meanwhile: [string, (view: View) => Promise<void>][] = [
      ['an edit of a music row', async view => {
        view.edit(PATTERN_0, '00 0a094344');
        await view.shown(2);
      }],
      ['a second play, whose own message is dismissed', async view => {
        view.send(play(SFX_9_TARGET, 1));
        const own = await until('the message of the second play', () => answers.at(1));
        own(undefined);
        await flush();
      }],
      ['a second play, which has nothing to play', async view => view.send(play({ tab: 'sfx', sfx: [3] }, 1))],
      ['a stop', async view => view.send({ type: 'stop' })],
      ['the close of the panel', async view => view.close()],
      ['an edit of a __lua__ line alone', async view => {
        view.edit('sfx(9)', 'sfx(10)');
        await view.shown(2);
      }],
    ];
    const outcomes: unknown[] = [];
    for (const [what, act] of meanwhile) {
      host.settings.clear();
      host.settingWrites = [];
      host.notifications = [];
      answers.length = 0;
      const w = world();
      const a = open(w);
      await a.shown(1);
      a.send(play(SFX_9_TARGET, 1));
      const answer = await until(`the message before ${what}`, () => answers.at(0));
      await act(a);
      answer(SELECT);
      // The file selected is written to the setting before the play goes on or is dropped.
      await until(`the setting written after ${what}`, () => host.settingWrites.at(0));
      await flush();
      outcomes.push([what, said().map(([, message]) => message), plays(w.player).map(p => p.pico8)]);
    }
    const asked = (count: number) => Array(count).fill(NOT_FOUND);
    assert.deepEqual(outcomes, [
      ['an edit of a music row', asked(1), []],
      ['a second play, whose own message is dismissed', asked(2), []],
      ['a second play, which has nothing to play', asked(1), []],
      ['a stop', asked(1), []],
      ['the close of the panel', asked(1), []],
      ['an edit of a __lua__ line alone', asked(1), [SELECTED]]]);
  });
});
