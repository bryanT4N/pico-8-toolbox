import Module = require('module');
import * as path from 'path';
import type { Memento } from 'vscode';
import type { CartDisk, Tracked } from '../src/view/cartDisk';
import { ownFiles } from '../src/view/ownFiles';

export class Disposable {
  constructor(private readonly callOnDispose: () => void) {}
  dispose(): void { this.callOnDispose(); }
}

export class EventEmitter<T> {
  private readonly listeners = new Set<(value: T) => void>();
  readonly event = (listener: (value: T) => void) => {
    this.listeners.add(listener);
    return new Disposable(() => this.listeners.delete(listener));
  };
  fire(value: T): void { [...this.listeners].forEach(listener => listener(value)); }
  dispose(): void { this.listeners.clear(); }
}

export interface StubUri { scheme: string; path: string; fsPath: string; query?: string; toString(): string }

export function stubUri(path: string, fsPath = path): StubUri {
  return { scheme: 'file', path, fsPath, toString: () => 'file://' + path };
}

export class Position {
  constructor(readonly line: number, readonly character: number) {}
}

// As in VS Code, a range is made of four numbers or of two positions. Its start and end are getters, so that a test
// compares it with the four numbers alone.
export class Range {
  readonly startLine: number;
  readonly startCharacter: number;
  readonly endLine: number;
  readonly endCharacter: number;
  constructor(...args: [number, number, number, number] | [Position, Position]) {
    const [startLine, startCharacter, endLine, endCharacter] = args.length === 4
      ? args : [args[0].line, args[0].character, args[1].line, args[1].character];
    this.startLine = startLine;
    this.startCharacter = startCharacter;
    this.endLine = endLine;
    this.endCharacter = endCharacter;
  }
  get start(): Position { return new Position(this.startLine, this.startCharacter); }
  get end(): Position { return new Position(this.endLine, this.endCharacter); }
}

// The replacements of an edit, by document in the order the edit first names each.
export class WorkspaceEdit {
  private readonly byUri = new Map<string, [StubUri, { range: Range; newText: string }[]]>();
  replace(uri: StubUri, range: Range, newText: string): void {
    const key = uri.toString();
    const entry = this.byUri.get(key) ?? [uri, []];
    entry[1].push({ range, newText });
    this.byUri.set(key, entry);
  }
  entries(): [StubUri, { range: Range; newText: string }[]][] {
    return [...this.byUri.values()];
  }
}

export class MarkdownString {
  isTrusted?: boolean | { readonly enabledCommands: readonly string[] };
  constructor(readonly value = '') {}
}

export class Hover {
  constructor(readonly contents: MarkdownString, readonly range?: Range) {}
}

export const TextEditorRevealType = { Default: 0, InCenter: 1, InCenterIfOutsideViewport: 2, AtTop: 3 };

export const ProgressLocation = { SourceControl: 1, Window: 10, Notification: 15 };

// As in VS Code, an item of kind Separator titles the items after it in a quick pick.
export const QuickPickItemKind = { Separator: -1, Default: 0 };

// A glob pattern as VS Code reads one, as a regular expression of a path with slashes: * and ? within one segment, **
// for any number of segments, {a,b} for either, [...] and [!...] for a character of a set or not.
export function globRegExp(glob: string): RegExp {
  let source = '', braces = 0;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      i++;
      if (glob[i + 1] === '/') {
        i++;
        source += '(?:[^/]*/)*';
      } else source += '.*';
    } else if (c === '*') source += '[^/]*';
    else if (c === '?') source += '[^/]';
    else if (c === '{') { braces++; source += '(?:'; }
    else if (c === '}' && braces > 0) { braces--; source += ')'; }
    else if (c === ',' && braces > 0) source += '|';
    else if (c === '[') {
      // A ] right after [ or [! is one of the set, and a [ that no ] closes is itself.
      const negated = glob[i + 1] === '!', first = i + (negated ? 2 : 1), end = glob.indexOf(']', first + 1);
      if (end < 0) {
        source += '\\[';
        continue;
      }
      source += `[${negated ? '^' : ''}${glob.slice(first, end).replace(/[\\\]^]/g, '\\$&')}]`;
      i = end;
    } else source += c.replace(/[.+^$()|\]{}\\/]/g, '\\$&');
  }
  return new RegExp(`^${source}$`);
}

// A workspace folder as VS Code gives one, of the path given.
export function workspaceFolder(folder: string, index: number) {
  return { uri: stubUri(folder), name: folder.slice(folder.lastIndexOf('/') + 1), index };
}

export class RelativePattern {
  readonly baseUri: StubUri;
  readonly base: string;
  constructor(base: StubUri | { uri: StubUri } | string, readonly pattern: string) {
    this.baseUri = typeof base === 'string' ? stubUri(base.replace(/\\/g, '/'), base) : 'uri' in base ? base.uri : base;
    this.base = this.baseUri.fsPath;
  }
}

// Whether a watcher or a search of the pattern takes the file, as VS Code's do: a string pattern matches the path of the
// file in a workspace folder, and nothing outside them; a relative pattern the path of the file under its base.
function matches(pattern: string | RelativePattern, file: StubUri): boolean {
  const glob = globRegExp(typeof pattern === 'string' ? pattern : pattern.pattern);
  const bases = typeof pattern === 'string' ? host.workspaceFolders : [pattern.baseUri.path];
  return bases.some(base => file.path.startsWith(base + '/') && glob.test(file.path.slice(base.length + 1)));
}

// Whether a search of a string pattern takes the file: the glob matches its path in the workspace folder that holds it,
// or else its whole path without the leading /, so that a test need set no folder for a search of '**/*.p8'.
function searched(pattern: string, file: StubUri): boolean {
  const folder = host.workspaceFolders.find(base => file.path.startsWith(base + '/'));
  return globRegExp(pattern).test(folder === undefined ? file.path.replace(/^\//, '') : file.path.slice(folder.length + 1));
}

type FileEvent = 'create' | 'change' | 'delete';

// A file system watcher that workspace.createFileSystemWatcher made, with the pattern it was made of; report gives it an
// event of the disk, which it reports where the event is one it does not ignore and its pattern takes the file.
export interface StubWatcher { pattern: string | RelativePattern; disposed: boolean; report(event: FileEvent, file: StubUri): void }

function createFileSystemWatcher(pattern: string | RelativePattern, ignoreCreate = false, ignoreChange = false, ignoreDelete = false) {
  const emitters = { create: new EventEmitter<StubUri>(), change: new EventEmitter<StubUri>(), delete: new EventEmitter<StubUri>() };
  const ignored = { create: ignoreCreate, change: ignoreChange, delete: ignoreDelete };
  const made: StubWatcher = {
    pattern,
    disposed: false,
    report: (event, file) => { if (!made.disposed && !ignored[event] && matches(pattern, file)) emitters[event].fire(file); },
  };
  host.watchers.push(made);
  return {
    onDidCreate: emitters.create.event,
    onDidChange: emitters.change.event,
    onDidDelete: emitters.delete.event,
    dispose: () => { made.disposed = true; },
  };
}

// Every watcher that the file concerns reports the event, at once.
function report(event: FileEvent, file: StubUri): void {
  [...host.watchers].forEach(watcher => watcher.report(event, file));
}

// A file changed, created or deleted on the disk by another program, as by PICO-8 or a checkout: the disk holds the
// bytes, or a text as UTF-8, or no file where contents is undefined, and every watcher that the file concerns reports
// it. A write or a delete of workspace.fs is reported as well.
export function changeOnDisk(file: StubUri, contents: Uint8Array | string | undefined): void {
  const key = file.toString(), had = disk.has(key);
  if (contents === undefined) {
    if (!disk.delete(key)) return;
    renew(key);
    report('delete', file);
    return;
  }
  disk.set(key, typeof contents === 'string' ? new TextEncoder().encode(contents) : contents);
  report(had ? 'change' : 'create', file);
}

// A file that another program puts in the place of the one that is there, as git does: a file with another id.
export function replaceOnDisk(file: StubUri, contents: Uint8Array | string): void {
  renew(file.toString());
  changeOnDisk(file, contents);
}
const renew = (key: string) => host.ids.set(key, (host.ids.get(key) ?? 1) + 1);

// How long after a change VS Code's watchers report it, in milliseconds (findings 41).
export const REPORT_MS = 75;

// A program, as PICO-8, writes the file in place, which keeps its id: the watches of cartDisk that hold it tell it at once,
// and VS Code's watchers report it REPORT_MS later.
export function writeInPlace(file: StubUri, contents: Uint8Array | string): void {
  const key = file.toString(), had = disk.has(key);
  disk.set(key, typeof contents === 'string' ? new TextEncoder().encode(contents) : contents);
  tell(file);
  setTimeout(() => report(had ? 'change' : 'create', file), REPORT_MS);
}

// A watch that cartDisk.watch began, with what it calls; ended by the disk or disposed by its user, it tells nothing more.
export interface OwnWatch { folder: string; recursive: boolean; over: boolean; changed(file: string | undefined): void; ended(): void }
// Those that run, each as its folder, with /** where it holds all that lies below.
export const ownWatches = () => host.ownWatches.filter(watch => !watch.over).map(watch => watch.folder + (watch.recursive ? '/**' : ''));

// Every own watch that holds the file tells it, by its whole path.
export function tell(file: StubUri): void {
  for (const watch of [...host.ownWatches]) {
    const rest = file.path.startsWith(watch.folder + '/') ? file.path.slice(watch.folder.length + 1) : undefined;
    if (!watch.over && rest !== undefined && (watch.recursive || !rest.includes('/'))) watch.changed(file.fsPath);
  }
}

// The disk of carts on the same files as workspace.fs: the stand-in for Node's fs. Its paths may have backslashes, as those
// that a service makes on Windows. Each call but a read is recorded in host.diskCalls, by its name and the path.
const uriOfPath = (file: string) => stubUri(file.replace(/\\/g, '/'));
const isSameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);
const called = (name: string, uri: StubUri) => host.diskCalls.push(`${name} ${uri.path}`);
const missing = (uri: StubUri) => Object.assign(new Error(`ENOENT: no such file, ${uri.path}`), { code: 'ENOENT' });
// The rename of the tool's own files, Node's in the product: a write of the file in its place, with another id, as
// host.writing and host.fileWrites see it.
ownFiles.rename = async (from, to) => {
  const source = uriOfPath(from), target = uriOfPath(to);
  await host.writing(target);
  const bytes = disk.get(source.toString());
  if (!bytes) throw missing(source);
  host.fileWrites.push({ uri: target.toString(), bytes });
  changeOnDisk(source, undefined);
  replaceOnDisk(target, bytes);
};
export const cartDisk: CartDisk = {
  // As on Windows where a test sets host.locks.
  get locks() { return host.locks; },
  read: async file => {
    const uri = uriOfPath(file), key = uri.toString();
    host.cartReads.push(uri.path);
    await host.cartReading(uri);
    const bytes = disk.get(key);
    return bytes === undefined || (host.sizes.get(key) ?? bytes.length) > 1_048_576 ? undefined : { bytes, id: String(host.ids.get(key) ?? 1) };
  },
  // host.cartWriting runs before the file is read, as another program can write it before the write takes the lock; where it
  // gives 'busy', another program holds the file.
  write: async (file, was, bytes) => {
    const uri = uriOfPath(file);
    called('write', uri);
    if (await host.cartWriting(uri) === 'busy') return 'busy';
    const current = disk.get(uri.toString());
    if (current === undefined || !isSameBytes(current, was)) return 'changed';
    host.cartWrites.push({ path: uri.path, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes) });
    writeInPlace(uri, bytes);
    return 'written';
  },
  flush: async file => { called('flush', uriOfPath(file)); },
  // The time of a file of the tool's own is that of the clock of the computer, as no test's clock stands in for Date.
  // host.saving runs before the disk changes, for a new file as for a saved one.
  create: async (file, bytes, meanwhile) => {
    const uri = uriOfPath(file);
    called('create', uri);
    if (disk.has(uri.toString())) throw Object.assign(new Error(`EEXIST: file already exists, ${uri.path}`), { code: 'EEXIST' });
    await host.saving(uri);
    disk.set(uri.toString(), bytes);
    host.mtimes.set(uri.toString(), Date.now());
    meanwhile?.();
  },
  save: async (file, bytes) => {
    const uri = uriOfPath(file);
    called('save', uri);
    await host.saving(uri);
    disk.set(uri.toString(), bytes);
    host.mtimes.set(uri.toString(), Date.now());
  },
  list: async (folder, accepts = () => true) => {
    const prefix = `${uriOfPath(folder).toString()}/`;
    return [...disk.keys()].filter(key => key.startsWith(prefix) && !key.slice(prefix.length).includes('/') && accepts(key.slice(prefix.length)))
      .map(key => ({ name: key.slice(prefix.length), size: host.sizes.get(key) ?? disk.get(key)!.length, time: host.mtimes.get(key) ?? 0 }));
  },
  // A folder is there where a file lies in it, or where host.directories has it.
  isThere: async file => {
    const key = uriOfPath(file).toString();
    return disk.has(key) || host.directories.has(key) || [...disk.keys()].some(other => other.startsWith(`${key}/`));
  },
  rename: async (from, to) => {
    const source = uriOfPath(from), target = uriOfPath(to), bytes = disk.get(source.toString());
    called('rename', target);
    if (!bytes) throw missing(source);
    disk.delete(source.toString());
    disk.set(target.toString(), bytes);
    host.mtimes.set(target.toString(), host.mtimes.get(source.toString()) ?? 0);
  },
  touch: async file => {
    const uri = uriOfPath(file);
    called('touch', uri);
    if (!disk.has(uri.toString())) return false;
    host.mtimes.set(uri.toString(), Date.now());
    return true;
  },
  remove: async file => {
    const uri = uriOfPath(file);
    called('remove', uri);
    return disk.delete(uri.toString());
  },
  tracks: async file => {
    const { path } = uriOfPath(file);
    host.gitAsks.push(path);
    return host.isTracked(path);
  },
  watch: (folder, recursive, changed, ended) => {
    const ends = () => {
      if (!watch.over) ended();
      watch.over = true;
    };
    const watch: OwnWatch = { folder: uriOfPath(folder).path, recursive, over: false, changed, ended: ends };
    host.ownWatches.push(watch);
    if (host.watchFails(watch.folder)) setImmediate(ends);
    return new Disposable(() => { watch.over = true; });
  },
};

// A document that the editor opens, which workspace.onDidOpenTextDocument reports.
export function openDocument(uri: StubUri, text: string) {
  const document = textDocument(uri, text);
  host.documents.push(document);
  host.opened.fire(document);
  return document;
}

// A document that the editor closes, which workspace.onDidCloseTextDocument reports.
export function closeDocument(document: StubDocument): void {
  host.documents = host.documents.filter(open => open !== document);
  host.closed.fire(document);
}

// VS Code saves the document, in the order of its events: the save that begins, the file written in place, then the
// document without unsaved changes, and the save that is done. written runs once the file is written and before the
// document is told of it, which takes a while in VS Code. As in VS Code, the file is written once what the listeners of the
// save that begins gave waitUntil is done.
export async function saveDocument(document: ReturnType<typeof textDocument>, written: () => unknown = () => undefined): Promise<void> {
  const { willSave, changed, saved } = host, waits: PromiseLike<unknown>[] = [];
  willSave.fire({ document, reason: 1, waitUntil: thenable => { waits.push(thenable); } });
  if (waits.length > 0) await Promise.all(waits);
  writeInPlace(document.uri, document.getText());
  await written();
  document.isDirty = false;
  changed.fire({ document, contentChanges: [] });
  saved.fire(document);
}

// A person or a tool changes the text of a document, as VS Code 1.150 tells it: of a document without unsaved changes it first
// tells the text, while the document still counts as saved, and then, without a change of the text, that it has some. A
// document that was open before the extension host began tells the two the other way round, which early gives.
export function editDocument(document: ReturnType<typeof textDocument>, text: string, early = false): void {
  const wasSaved = !document.isDirty, unsaved = () => {
    document.isDirty = true;
    host.changed.fire({ document, contentChanges: [] });
  };
  if (wasSaved && early) unsaved();
  document.setText(text);
  document.isDirty = !wasSaved || early;
  host.changed.fire({ document, contentChanges: [{}] });
  if (wasSaved && !early) unsaved();
}

// VS Code reads a document without unsaved changes again from the disk, where another program has changed the file.
export function readAgain(document: ReturnType<typeof textDocument>): void {
  document.setText(new TextDecoder().decode(disk.get(document.uri.toString())));
  document.isDirty = false;
  host.changed.fire({ document, contentChanges: [{}] });
}

// Another window on the same disk, with documents of its own, of which the first window hears nothing, nor it of those of the
// first. What the function is given runs as in that window: services that are made there listen to it, and a document that is
// opened, edited, read again, saved or closed there tells it.
export function otherWindow(): <T>(use: () => T) => T {
  const own = windowState();
  return use => {
    const { documents, changed, willSave, saved, opened, closed } = host;
    Object.assign(host, own);
    try {
      return use();
    } finally {
      own.documents = host.documents;
      Object.assign(host, { documents, changed, willSave, saved, opened, closed });
    }
  };
}

// The workspace folders become those of the paths, and workspace.onDidChangeWorkspaceFolders reports the folders added
// and removed.
export function changeWorkspaceFolders(folders: string[]): void {
  const before = host.workspaceFolders;
  host.workspaceFolders = folders;
  host.foldersChanged.fire({
    added: folders.flatMap((folder, index) => (before.includes(folder) ? [] : [workspaceFolder(folder, index)])),
    removed: before.flatMap((folder, index) => (folders.includes(folder) ? [] : [workspaceFolder(folder, index)])),
  });
}

export class TabInputText {
  constructor(readonly uri: StubUri) {}
}

export class TabInputCustom {
  constructor(readonly uri: StubUri, readonly viewType: string) {}
}

export class TabInputTextDiff {
  constructor(readonly original: StubUri, readonly modified: StubUri) {}
}

// setText is how workspace.applyEdit changes a document that textDocument made.
export interface StubDocument {
  uri: StubUri; getText(): string; isDirty?: boolean; save?(): Promise<boolean>; version?: number; setText?(text: string): void;
}

// A document of the text, with its lines as VS Code counts them: a text that ends in a line break has an empty last line.
// Its version starts at 1, and each change of its text adds 1 and leaves it with unsaved changes.
export function textDocument(uri: StubUri, initial: string) {
  let text = initial;
  // The offset where each line starts and where its text ends.
  const lines = () => {
    const found: { start: number; end: number }[] = [];
    const breaks = /\r\n|\r|\n/g;
    let start = 0;
    for (let m = breaks.exec(text); m !== null; m = breaks.exec(text)) {
      found.push({ start, end: m.index });
      start = m.index + m[0].length;
    }
    found.push({ start, end: text.length });
    return found;
  };
  const document = {
    uri,
    version: 1,
    isDirty: false,
    getText: () => text,
    get lineCount() { return lines().length; },
    lineAt: (line: number) => {
      const { start, end } = lines()[line];
      return { text: text.slice(start, end), range: new Range(line, 0, line, end - start) };
    },
    positionAt: (offset: number) => {
      const at = Math.max(0, Math.min(offset, text.length));
      const all = lines();
      const line = all.findIndex((l, i) => i === all.length - 1 || at < all[i + 1].start);
      return new Position(line, Math.min(at, all[line].end) - all[line].start);
    },
    offsetAt: (position: Position) => {
      const all = lines();
      const line = all[Math.max(0, Math.min(position.line, all.length - 1))];
      return Math.min(line.start + position.character, line.end);
    },
    setText: (next: string) => {
      text = next;
      document.version++;
      document.isDirty = true;
    },
    save: async () => {
      await saveDocument(document);
      return true;
    },
  };
  return document;
}

// A Memento that keeps its values in stored, and whose update can fail. As in VS Code, a value can be read as soon as
// update was called with it, before its promise settles, and undefined takes the key away.
export function memento(values: Record<string, unknown> = {}, options: { failUpdate?: boolean } = {}) {
  const stored = new Map(Object.entries(values));
  const state = {
    keys: () => [...stored.keys()],
    get: (key: string) => stored.get(key),
    update: async (key: string, value: unknown) => {
      if (options.failUpdate) throw new Error('storage full');
      if (value === undefined) stored.delete(key);
      else stored.set(key, value);
    },
  };
  return { stored, state: state as unknown as Memento };
}

// detail, the second text of a modal, is there only when the message has one.
export interface Notification { kind: 'information' | 'warning' | 'error'; message: string; modal: boolean; items: string[]; detail?: string }

export interface StubTabGroup { viewColumn: number; tabs: { input: unknown; group: StubTabGroup }[] }

export function tabGroup(viewColumn: number, inputs: unknown[]): StubTabGroup {
  const group: StubTabGroup = { viewColumn, tabs: [] };
  group.tabs = inputs.map(input => ({ input, group }));
  return group;
}

// The file bytes that workspace.fs.readFile gives, by uri. A folder lists the files under it.
export const disk = new Map<string, Uint8Array>();

interface StubExtension { isActive: boolean; exports: unknown; activate(): Promise<unknown> }

// PICO-8-LS as extensions.getExtension gives it once a test installs it.
let pico8Ls: StubExtension | undefined;

// An extension whose activation fails is not active unless the test says so.
export function installLs(exports: unknown, options: { active?: boolean; failActivate?: boolean } = {}): { activations: number } {
  const installed = { activations: 0 };
  const isActive = options.active ?? !options.failActivate;
  const extension: StubExtension = {
    isActive,
    exports: isActive ? exports : undefined,
    activate: async () => {
      installed.activations++;
      if (options.failActivate) throw new Error('PICO-8-LS failed to activate');
      extension.isActive = true;
      extension.exports = exports;
      return exports;
    },
  };
  pico8Ls = extension;
  return installed;
}

// PICO-8-LS uninstalled or disabled, which extensions.getExtension no longer gives.
export function uninstallLs(): void {
  pico8Ls = undefined;
}

// What each window has of its own: its documents, and the events of workspace that tell of them.
function windowState() {
  return {
    documents: [] as StubDocument[],
    // onDidChangeTextDocument, which workspace.applyEdit fires; reason: 1 for an undo, as in VS Code.
    changed: new EventEmitter<{ document: StubDocument; contentChanges: unknown[]; reason?: number }>(),
    // onWillSaveTextDocument and onDidSaveTextDocument, which saveDocument fires.
    willSave: new EventEmitter<{ document: StubDocument; reason: number; waitUntil(thenable: PromiseLike<unknown>): void }>(),
    saved: new EventEmitter<StubDocument>(),
    // onDidOpenTextDocument and onDidCloseTextDocument, which openDocument and closeDocument fire, and the first also a
    // document that workspace.openTextDocument or applyEdit opens from the disk.
    opened: new EventEmitter<StubDocument>(),
    closed: new EventEmitter<StubDocument>(),
  };
}

// What the editor holds and answers, which a test sets, and what the glue asked of it, which a test reads.
// messages holds the text of the information messages, and notifications every message with its buttons.
export const host = {
  ...windowState(),
  // The paths of the workspace folders, in order.
  workspaceFolders: [] as string[],
  tabGroups: [] as StubTabGroup[],
  activeTab: undefined as unknown,
  // The answer of a quick pick: an item, or the items picked of one with canPickMany.
  pick: (items: readonly unknown[], options?: unknown): unknown => undefined,
  // An answer can wait, as a message that the person leaves open does.
  answer: (message: string, items: readonly string[]): string | undefined | Promise<string | undefined> => undefined,
  openDialog: (options: unknown): unknown => undefined,
  saveDialog: (options: unknown): unknown => undefined,
  settings: new Map<string, unknown>(),
  settingError: undefined as Error | undefined,
  openError: undefined as Error | undefined,
  commandError: undefined as Error | undefined,
  executed: [] as unknown[][],
  // What a command does besides being recorded, as vscode.openWith opens a view.
  execute: (...args: unknown[]): void => undefined,
  // What happens while workspace.openTextDocument reads a file, before it gives the document.
  opening: (uri: StubUri): void => undefined,
  messages: [] as string[],
  notifications: [] as Notification[],
  dialogs: [] as { kind: 'open' | 'save'; options: any }[],
  settingWrites: [] as unknown[][],
  // Each progress shown, with closed set once its task ends.
  progress: [] as { title: string; location: unknown; closed: boolean }[],
  shownDocuments: [] as { target: unknown; options: unknown }[],
  revealed: [] as { range: unknown; type: unknown }[],
  quickPicks: [] as { items: readonly unknown[]; options: unknown }[],
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  hoverProviders: [] as { selector: unknown; provider: unknown }[],
  customEditors: [] as string[],
  customEditorProviders: [] as unknown[],
  // Each output channel made, with what was written to it, as [level, ...arguments], and whether it was disposed.
  outputChannels: [] as StubOutputChannel[],
  // The texts written to the system clipboard, and the text it holds, which a test can set as another program would.
  clipboard: [] as string[],
  clipboardText: '',
  // The language of VS Code, and the addresses that were opened outside it.
  language: 'en',
  external: [] as string[],
  // The files of which workspace.findFiles gives those that its pattern takes, and what it waits for before it gives them.
  files: [] as StubUri[],
  searching: (): unknown => undefined,
  // Every file system watcher made, disposed or not.
  watchers: [] as StubWatcher[],
  // The uris that workspace.fs.readFile was asked for, and what happens while it reads one, before it gives the bytes.
  fileReads: [] as StubUri[],
  reading: (uri: StubUri): void => undefined,
  // The files that workspace.fs.writeFile wrote and workspace.fs.delete deleted, in order, and what happens while it
  // writes or deletes one, before the disk changes.
  fileWrites: [] as { uri: string; bytes: Uint8Array }[],
  fileDeletes: [] as string[],
  writing: (uri: StubUri): void => undefined,
  deleting: (uri: StubUri): void => undefined,
  // The folders that workspace.fs.createDirectory made, by uri, which stat gives as folders while they hold no file.
  directories: new Set<string>(),
  // The files of the disk that are symbolic links to a file, by uri, whose type is File | SymbolicLink, as VS Code gives
  // it.
  links: new Set<string>(),
  // The size and the modification time that workspace.fs.stat gives for a file by its uri, where a test sets them:
  // else the length of its bytes, and 0.
  sizes: new Map<string, number>(),
  mtimes: new Map<string, number>(),
  // The ids that cartDisk gives for files, by uri: 1, until another file takes the place of one.
  ids: new Map<string, number>(),
  // The paths that cartDisk.read was asked for, and what happens while it reads one, before it gives the bytes.
  cartReads: [] as string[],
  cartReading: (uri: StubUri): unknown => undefined,
  // What cartDisk.write wrote, in order, and what happens while it writes, before the disk changes.
  cartWrites: [] as { path: string; text: string }[],
  cartWriting: (uri: StubUri): unknown => undefined,
  // Every call of cartDisk but a read, in order, and what happens while it saves a file, before the disk changes. locks: its
  // writes hold the cart under a lock, as on Windows.
  diskCalls: [] as string[],
  saving: (uri: StubUri): unknown => undefined,
  locks: false,
  // Every watch that cartDisk.watch began, and whether one of the folder cannot begin.
  ownWatches: [] as OwnWatch[],
  watchFails: (folder: string): boolean => false,
  // Whether git tracks the file of a path, which cartDisk.tracks answers, and the paths that it was asked of, in order.
  isTracked: (path: string): Tracked => false,
  gitAsks: [] as string[],
  // What workspace.applyEdit answers, and every edit it was given.
  applyResult: true,
  workspaceEdits: [] as WorkspaceEdit[],
  // workspace.onDidChangeWorkspaceFolders, which changeWorkspaceFolders fires.
  foldersChanged: new EventEmitter<{ added: ReturnType<typeof workspaceFolder>[]; removed: ReturnType<typeof workspaceFolder>[] }>(),
  // extensions.onDidChange, which a test fires where VS Code's set of extensions would change.
  extensionsChanged: new EventEmitter<void>(),
  // window.onDidChangeWindowState, which a test fires where the window would get or lose the focus.
  windowStateChanged: new EventEmitter<{ focused: boolean }>(),
  // window.tabGroups.onDidChangeTabs and onDidChangeTabGroups, which a test fires where the tabs would change.
  tabsChanged: new EventEmitter<void>(),
  // The providers of documents that workspace.registerTextDocumentContentProvider registered, by their schemes.
  contentProviders: new Map<string, unknown>(),
};

export function resetHost(): void {
  disk.clear();
  pico8Ls = undefined;
  host.documents = [];
  host.workspaceFolders = [];
  host.tabGroups = [];
  host.activeTab = undefined;
  host.pick = () => undefined;
  host.answer = () => undefined;
  host.openDialog = () => undefined;
  host.saveDialog = () => undefined;
  host.settings.clear();
  host.settingError = undefined;
  host.openError = undefined;
  host.commandError = undefined;
  host.executed = [];
  host.execute = () => undefined;
  host.opening = () => undefined;
  host.messages = [];
  host.notifications = [];
  host.dialogs = [];
  host.settingWrites = [];
  host.progress = [];
  host.shownDocuments = [];
  host.revealed = [];
  host.quickPicks = [];
  host.commands.clear();
  host.hoverProviders = [];
  host.customEditors = [];
  host.customEditorProviders = [];
  host.outputChannels = [];
  host.clipboard = [];
  host.clipboardText = '';
  host.language = 'en';
  host.external = [];
  host.files = [];
  host.searching = () => undefined;
  host.watchers = [];
  host.fileReads = [];
  host.reading = () => undefined;
  host.fileWrites = [];
  host.fileDeletes = [];
  host.writing = () => undefined;
  host.deleting = () => undefined;
  host.directories.clear();
  host.links.clear();
  host.sizes.clear();
  host.mtimes.clear();
  host.ids.clear();
  host.cartReads = [];
  host.cartReading = () => undefined;
  host.cartWrites = [];
  host.cartWriting = () => undefined;
  host.diskCalls = [];
  host.saving = () => undefined;
  host.locks = false;
  host.ownWatches = [];
  host.watchFails = () => false;
  host.isTracked = () => false;
  host.gitAsks = [];
  host.applyResult = true;
  host.workspaceEdits = [];
  host.changed.dispose();
  host.willSave.dispose();
  host.saved.dispose();
  host.opened.dispose();
  host.closed.dispose();
  host.foldersChanged.dispose();
  host.extensionsChanged.dispose();
  host.windowStateChanged.dispose();
  host.tabsChanged.dispose();
  host.contentProviders.clear();
}

// The bundle that vscode.l10n.t looks its messages up in while translated runs, as VS Code does in another language.
let bundle: Record<string, string> | undefined;

// What make gives in the language of a bundle. VS Code looks a message up by its text, and a message with a comment as
// message/comment; a message the bundle lacks is an error here.
export function translated<T>(language: Record<string, string>, make: () => T): T {
  bundle = language;
  try {
    return make();
  } finally {
    bundle = undefined;
  }
}

function lookUp(message: string | { message: string; comment: string }): string {
  if (bundle === undefined) return typeof message === 'string' ? message : message.message;
  const key = typeof message === 'string' ? message : `${message.message}/${message.comment}`;
  const text = bundle[key];
  if (text === undefined) throw new Error(`no translation for ${key}`);
  return text;
}

export interface StubOutputChannel { name: string; options: unknown; lines: unknown[][]; disposed: boolean }

// A log output channel, which writes each call of its levels to its lines.
function createOutputChannel(name: string, options?: unknown) {
  const made: StubOutputChannel = { name, options, lines: [], disposed: false };
  host.outputChannels.push(made);
  const level = (kind: string) => (...args: unknown[]) => { made.lines.push([kind, ...args]); };
  return {
    name,
    trace: level('trace'), debug: level('debug'), info: level('info'), warn: level('warn'), error: level('error'),
    appendLine: level('appendLine'),
    dispose: () => { made.disposed = true; },
  };
}

// A message can take an options object, such as { modal: true }, before its buttons.
function notify(kind: Notification['kind']) {
  return async (message: string, ...rest: unknown[]) => {
    const options = typeof rest[0] === 'object' && rest[0] !== null ? rest.shift() as { modal?: boolean; detail?: string } : {};
    const items = rest as string[];
    host.notifications.push({ kind, message, modal: options.modal === true, items, ...(options.detail === undefined ? {} : { detail: options.detail }) });
    if (kind === 'information') host.messages.push(message);
    return host.answer(message, items);
  };
}

// The open document of the uri, else one opened from the disk. VS Code gives a file with mixed line breaks one kind, the
// one that most of them are, as CRLF only when more than half hold a CR.
function documentOf(uri: StubUri): StubDocument {
  const open = host.documents.find(document => document.uri.toString() === uri.toString());
  if (open) return open;
  const bytes = disk.get(uri.toString());
  if (!bytes) throw new Error('no document ' + uri.toString());
  const text = new TextDecoder().decode(bytes);
  const breaks = text.match(/\r\n|\r|\n/g) ?? [];
  const eol = breaks.filter(b => b.includes('\r')).length > breaks.length / 2 ? '\r\n' : '\n';
  const document = textDocument(uri, text.replace(/\r\n|\r|\n/g, eol));
  host.documents.push(document);
  host.opened.fire(document);
  return document;
}

// Applies the replacements of each document from its end, so that the offsets of the others hold, and opens a document
// that is not open, as VS Code does.
async function applyEdit(edit: WorkspaceEdit): Promise<boolean> {
  host.workspaceEdits.push(edit);
  if (!host.applyResult) return false;
  for (const [uri, replacements] of edit.entries()) {
    const open = documentOf(uri) as ReturnType<typeof textDocument>;
    const spans = replacements.map(({ range, newText }) => ({ start: open.offsetAt(range.start), end: open.offsetAt(range.end), newText }))
      .sort((a, b) => b.start - a.start || b.end - a.end);
    let text = open.getText();
    for (const { start, end, newText } of spans) text = text.slice(0, start) + newText + text.slice(end);
    open.setText(text);
    host.changed.fire({ document: open, contentChanges: spans });
  }
  return true;
}

const FILE = 1, DIRECTORY = 2, SYMBOLIC_LINK = 64;
// The type of a file of the disk: a file, and a symbolic link where it is one.
const typeOf = (key: string) => (host.links.has(key) ? FILE | SYMBOLIC_LINK : FILE);

// As in VS Code, an error of workspace.fs carries the name of its kind as its code.
class FileSystemError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }

  static FileNotFound(uri: StubUri): FileSystemError {
    return new FileSystemError('no file ' + uri.toString(), 'FileNotFound');
  }
}
const registration = () => new Disposable(() => undefined);

const vscode = {
  Disposable,
  EventEmitter,
  Hover,
  MarkdownString,
  Position,
  Range,
  RelativePattern,
  WorkspaceEdit,
  TabInputCustom,
  TabInputText,
  TabInputTextDiff,
  ViewColumn: { Beside: -2 },
  TextEditorRevealType,
  ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
  ProgressLocation,
  QuickPickItemKind,
  FileType: { File: FILE, Directory: DIRECTORY, SymbolicLink: SYMBOLIC_LINK },
  FileSystemError,
  Uri: {
    // As in VS Code, the path is normalized, so that '..' takes a folder off.
    joinPath: (base: StubUri, ...parts: string[]) => stubUri(path.posix.join(base.path, ...parts)),
    // As on Windows, a path with backslashes becomes a uri path with slashes.
    file: (fsPath: string) => stubUri(fsPath.replace(/\\/g, '/'), fsPath),
    // The scheme comes before the first colon, and the path after it and any //. As in VS Code, a scheme with a character
    // that a scheme cannot have is an error.
    parse: (value: string): StubUri => {
      const [, scheme, path] = /^([^:]*):(?:\/\/)?(.*)$/.exec(value)!;
      if (!/^\w[\w\d+.-]*$/.test(scheme)) throw new Error('[UriError]: Scheme contains illegal characters.');
      return { scheme, path, fsPath: path, toString: () => value };
    },
    from: ({ scheme, path, query = '' }: { scheme: string; path: string; query?: string }): StubUri =>
      ({ scheme, path, query, fsPath: path, toString: () => `${scheme}:${path}${query === '' ? '' : `?${query}`}` }),
  },
  // A message with a comment comes as an object.
  l10n: {
    t: (message: string | { message: string; comment: string }, ...values: unknown[]) =>
      lookUp(message).replace(/\{(\d+)\}/g, (match, i: string) => String(values[Number(i)] ?? match)),
  },
  env: {
    clipboard: {
      writeText: async (text: string) => {
        host.clipboard.push(text);
        host.clipboardText = text;
      },
      readText: async () => host.clipboardText,
    },
    get language() { return host.language; },
    openExternal: async (uri: StubUri) => host.external.push(String(uri)) > 0,
  },
  extensions: {
    // VS Code matches an extension id in any case.
    getExtension: (id: string) => (id.toLowerCase() === 'bryant4n.pico-8-ls' ? pico8Ls : undefined),
    onDidChange: host.extensionsChanged.event,
  },
  workspace: {
    get textDocuments() { return host.documents; },
    get onDidChangeTextDocument() { return host.changed.event; },
    get onWillSaveTextDocument() { return host.willSave.event; },
    get onDidSaveTextDocument() { return host.saved.event; },
    get onDidOpenTextDocument() { return host.opened.event; },
    get onDidCloseTextDocument() { return host.closed.event; },
    onDidChangeWorkspaceFolders: host.foldersChanged.event,
    applyEdit,
    findFiles: async (include: string | RelativePattern) => {
      await host.searching();
      return host.files.filter(file => (typeof include === 'string' ? searched(include, file) : matches(include, file)));
    },
    createFileSystemWatcher,
    getWorkspaceFolder: (uri: StubUri) => {
      const index = host.workspaceFolders.findIndex(folder => uri.path === folder || uri.path.startsWith(folder + '/'));
      return index < 0 ? undefined : workspaceFolder(host.workspaceFolders[index], index);
    },
    // As VS Code gives it for a single folder: the path in the workspace folder that holds it, with forward slashes,
    // or else the path as it is, which it also gives for a workspace folder itself.
    asRelativePath: (pathOrUri: string | StubUri) => {
      const fsPath = typeof pathOrUri === 'string' ? pathOrUri : pathOrUri.fsPath;
      const slashed = fsPath.replace(/\\/g, '/');
      const folder = host.workspaceFolders.find(root => slashed.startsWith(root + '/'));
      return folder === undefined ? fsPath : slashed.slice(folder.length + 1);
    },
    // An open document, or one opened from its file on the disk once host.opening has run, as VS Code reads the file.
    openTextDocument: async (uri: StubUri) => {
      if (!host.documents.some(open => open.uri.toString() === uri.toString())) await host.opening(uri);
      return documentOf(uri);
    },
    getConfiguration: (section: string) => ({
      get: (key: string) => host.settings.get(`${section}.${key}`),
      update: async (key: string, value: unknown, target: unknown) => {
        if (host.settingError) throw host.settingError;
        host.settingWrites.push([`${section}.${key}`, value, target]);
        host.settings.set(`${section}.${key}`, value);
      },
    }),
    fs: {
      readFile: async (uri: StubUri) => {
        host.fileReads.push(uri);
        await host.reading(uri);
        const bytes = disk.get(uri.toString());
        if (!bytes) throw new Error('no file ' + uri.toString());
        return bytes;
      },
      readDirectory: async (uri: StubUri) => {
        const prefix = uri.toString() + '/';
        return [...disk.keys()]
          .filter(key => key.startsWith(prefix) && !key.slice(prefix.length).includes('/'))
          .map(key => [key.slice(prefix.length), typeOf(key)]);
      },
      // The size of the bytes that the disk holds for the uri; a uri it holds none for is a folder where the disk holds
      // files under it, and else cannot be read, as by readFile.
      stat: async (uri: StubUri) => {
        const key = uri.toString(), bytes = disk.get(key);
        if (bytes) return { type: typeOf(key), ctime: 0, mtime: host.mtimes.get(key) ?? 0, size: host.sizes.get(key) ?? bytes.length };
        if (host.directories.has(key) || [...disk.keys()].some(file => file.startsWith(key + '/'))) return { type: DIRECTORY, ctime: 0, mtime: 0, size: 0 };
        throw new Error('no file ' + key);
      },
      // As in VS Code, the folders that are missing are made, and a folder that is there already is no error.
      createDirectory: async (uri: StubUri) => {
        host.directories.add(uri.toString());
      },
      // As in VS Code, the watchers report a write and a delete as they report any change on the disk. Here they report it
      // before the promise of the write settles, where VS Code reports it later, so no test rests on that order.
      writeFile: async (uri: StubUri, bytes: Uint8Array) => {
        await host.writing(uri);
        host.fileWrites.push({ uri: uri.toString(), bytes });
        changeOnDisk(uri, bytes);
      },
      // As in VS Code, a file that is not there cannot be deleted, an error of the kind FileNotFound.
      delete: async (uri: StubUri) => {
        await host.deleting(uri);
        const key = uri.toString();
        if (!disk.has(key)) throw FileSystemError.FileNotFound(uri);
        host.fileDeletes.push(key);
        changeOnDisk(uri, undefined);
      },
      // A file moved in the place of another, where overwrite is given, which counts as a write of that one, as host.writing
      // and host.fileWrites see it, and leaves it with another id.
      rename: async (source: StubUri, target: StubUri, options?: { overwrite?: boolean }) => {
        await host.writing(target);
        const bytes = disk.get(source.toString());
        if (!bytes) throw FileSystemError.FileNotFound(source);
        if (disk.has(target.toString()) && options?.overwrite !== true) throw new FileSystemError('file exists ' + target.toString(), 'FileExists');
        host.fileWrites.push({ uri: target.toString(), bytes });
        changeOnDisk(source, undefined);
        replaceOnDisk(target, bytes);
      },
    },
    registerTextDocumentContentProvider: (scheme: string, provider: unknown) => {
      host.contentProviders.set(scheme, provider);
      return registration();
    },
  },
  window: {
    tabGroups: {
      get all() { return host.tabGroups; },
      get activeTabGroup() { return { activeTab: host.activeTab === undefined ? undefined : { input: host.activeTab } }; },
      get onDidChangeTabs() { return host.tabsChanged.event; },
      get onDidChangeTabGroups() { return host.tabsChanged.event; },
    },
    onDidChangeWindowState: host.windowStateChanged.event,
    showInformationMessage: notify('information'),
    showWarningMessage: notify('warning'),
    showErrorMessage: notify('error'),
    showOpenDialog: async (options: unknown) => { host.dialogs.push({ kind: 'open', options }); return host.openDialog(options); },
    showSaveDialog: async (options: unknown) => { host.dialogs.push({ kind: 'save', options }); return host.saveDialog(options); },
    showTextDocument: async (target: unknown, options?: unknown) => {
      if (host.openError) throw host.openError;
      host.shownDocuments.push({ target, options });
      return { document: target, revealRange: (range: unknown, type: unknown) => { host.revealed.push({ range, type }); } };
    },
    withProgress: async (options: { title: string; location: unknown }, task: (progress: { report(value: unknown): void }) => Promise<unknown>) => {
      const shown = { title: options.title, location: options.location, closed: false };
      host.progress.push(shown);
      try {
        return await task({ report: () => undefined });
      } finally {
        shown.closed = true;
      }
    },
    showQuickPick: async (items: readonly unknown[], options: unknown) => {
      host.quickPicks.push({ items, options });
      return host.pick(items, options);
    },
    registerCustomEditorProvider: (viewType: string, provider: unknown) => {
      host.customEditors.push(viewType);
      host.customEditorProviders.push(provider);
      return registration();
    },
    createOutputChannel,
  },
  commands: {
    executeCommand: async (...args: unknown[]) => {
      host.executed.push(args);
      if (host.commandError) throw host.commandError;
      host.execute(...args);
    },
    registerCommand: (id: string, run: (...args: unknown[]) => unknown) => { host.commands.set(id, run); return registration(); },
  },
  languages: {
    registerHoverProvider: (selector: unknown, provider: unknown) => { host.hoverProviders.push({ selector, provider }); return registration(); },
  },
};

// The glue imports vscode, which only the extension host provides; a test imports this module before the glue.
const loader = Module as unknown as { _load(request: string, ...rest: unknown[]): unknown };
const load = loader._load;
loader._load = function (this: unknown, request: string, ...rest: unknown[]) {
  return request === 'vscode' ? vscode : load.call(this, request, ...rest);
};
