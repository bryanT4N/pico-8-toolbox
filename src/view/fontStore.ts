import { createHash } from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import * as zlib from 'zlib';
import { readFont } from '../text/font';
import type { FontRefusal, PixelFont, Unpack } from '../text/font';
import type { RecordFont } from '../text/generated';
import { keyOf } from './cartFiles';
import { Shelf } from './shelf';

// A font file of more bytes is refused unread (m7 Call 8), and what is packed in one unpacks to no more, so that a small
// file cannot take the memory of the extension host.
const MAX_FONT_BYTES = 64 * 1024 * 1024;
// As many paths are kept, those used last, and for each as many of the ids that its file had before (m7 flow Call 4).
const KEPT_PATHS = 64;
const KEPT_IDS = 1000;
// How long the store waits between two looks at the files.
const LOOK_MS = 2000;

// Node's zlib for the reading of one font, which gives so many bytes in all. A limit for each call would not do: a WOFF
// inflates its tables one by one, and any number of them can stand for the same few bytes of the file.
function unpackWithin(bytes: number): Unpack {
  let left = bytes;
  const limited = (unpack: (data: Uint8Array, options: { maxOutputLength: number }) => Uint8Array) => (data: Uint8Array) => {
    const unpacked = unpack(data, { maxOutputLength: left });
    left -= unpacked.length;
    return unpacked;
  };
  return { inflate: limited(zlib.inflateSync), brotli: limited(zlib.brotliDecompressSync), gunzip: limited(zlib.gunzipSync) };
}

// A font and the id of its file.
export interface FoundFont { id: string; font: PixelFont }
type FontRead = FoundFont | { refusal: FontRefusal | 'tooLarge' | 'notFound' };
// A path where a font was found, the id of that font, and those of the fonts that lay there before, the last one first.
interface KeptPath { path: string; id: string; before: readonly string[] }
// The searches for fonts of one name in one workspace folder: by id, each under way or one that found nothing, and the watcher
// that ends them once a file of the name there changes.
interface Searches { readonly ids: Map<string, Promise<FoundFont | undefined>>; readonly watcher: vscode.Disposable }

const isBdf = (bytes: Uint8Array) => Buffer.from(bytes.subarray(0, 9)).toString('latin1') === 'STARTFONT';

// The first eight hexadecimal digits of the SHA-1 of a font's file, that of a BDF without its carriage returns, since git
// gives one text file different line breaks on two computers (m7 flow Call 3).
function idOf(bytes: Uint8Array): string {
  let told = bytes;
  if (isBdf(bytes) && bytes.includes(13)) {
    told = new Uint8Array(bytes.length);
    let length = 0;
    for (let i = 0; i < bytes.length; i++) if (bytes[i] !== 13) told[length++] = bytes[i];
    told = told.subarray(0, length);
  }
  return createHash('sha1').update(told).digest('hex').slice(0, 8);
}

// The paths that hold the font of an id, then those that held it before, each with the one used last first.
const known = (paths: readonly KeptPath[], id: string | undefined) =>
  (id === undefined ? [] : [...paths.filter(kept => kept.id === id), ...paths.filter(kept => kept.before.includes(id))]);

const statOf = (file: vscode.Uri) => vscode.workspace.fs.stat(file).then(stat => stat, () => undefined);
// A pattern of the files of the name anywhere in a folder. A character that a pattern reads otherwise stands for any one, and
// the files found are of the name exactly.
const anywhere = (name: string) => `**/${name.replace(/[[\]{}*?,!]/g, '?')}`;
const isNamed = (file: vscode.Uri, name: string) => keyOf(path.basename(file.fsPath)) === keyOf(name);
// What is another once a file was written, made or deleted.
const stampOf = (stat: vscode.FileStat | undefined) => (stat === undefined ? '' : `${stat.size} ${stat.mtime}`);

// The fonts of the records of every project (m7 flow Call 4). A copy of each font file that was added or used lies
// deflated in the global storage of the extension under fonts/<id>, and for each path where one was found its id and those
// that its file had before under fontPaths, so that a font whose file is moved or deleted does no harm. The file at the path
// goes before the copy, so that a font that its author goes on drawing is taken up as it is saved. The store looks at the
// files itself: on Windows a watch of a folder keeps the folders above it from being renamed (findings 51), and nothing
// would tell a developer why after a font was added from there. A font that neither its path nor the store gives is looked
// for by its name and its id in the workspace folder, where it may lie on another computer (m7 flow Ruling 63).
export class FontStore implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  // A font file that was looked up, or one of the name of a font that was looked for, is another, or is there where it was
  // not. What is added is told by no event: whoever adds it knows.
  readonly onDidChange: vscode.Event<void> = this.changed.event;
  private readonly copies: vscode.Uri;
  private readonly shelf: Shelf;
  // The fonts read, by their ids, and what the file of each path gave with the stamp that it had.
  private readonly fonts = new Map<string, FoundFont>();
  private readonly reads = new Map<string, { stamp: string; read: FontRead }>();
  // The paths kept, the one used last first, as they were when they were last read; another window may have added to them.
  private paths: KeptPath[] | undefined;
  // The id that this window has kept for each path, and the last of its writes, which run one after the other.
  private readonly kept = new Map<string, string>();
  private writes: Promise<void> = Promise.resolve();
  // The files looked at, with their stamps; none for a file that could not be read.
  private readonly looked = new Map<string, { uri: vscode.Uri; stamp: string | undefined }>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  // The searches by name, by the path key of their workspace folder and the key of the name.
  private readonly searches = new Map<string, Searches>();
  private disposed = false;

  constructor(storage: vscode.Uri, private readonly log: Pick<vscode.LogOutputChannel, 'error'>) {
    this.copies = vscode.Uri.joinPath(storage, 'fonts');
    this.shelf = new Shelf(storage, 'fontPaths', KEPT_PATHS, log);
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    [...this.searches.keys()].forEach(key => this.endSearches(key));
    this.changed.dispose();
  }

  // The font of a file that a person chose, which is kept from now on, or why it is none.
  async add(file: vscode.Uri): Promise<FoundFont | { refusal: FontRefusal | 'tooLarge' }> {
    const read = await this.at(file.fsPath);
    return 'refusal' in read ? { refusal: read.refusal === 'notFound' ? 'unreadable' : read.refusal } : read;
  }

  // The font of an entry of the record of a generated file in the folder: that of the file at the entry's path where it is
  // the entry's font or that font redrawn, else of a path that the store knows for the entry's id, else whatever lies at the
  // entry's path, else the file of the entry's base name in the workspace folder whose id is the entry's. Never another font of
  // the same name: two windows, or two computers, that know different versions of a font would draw the generated file in
  // turn. waits: the search by name is waited for; else what it finds is told by onDidChange, so that it holds up no step of
  // another file.
  async find({ file, id }: RecordFont, folder: string, waits = false): Promise<FoundFont | undefined> {
    const named = path.join(folder, file);
    let own: FoundFont | undefined;
    // The paths in memory first; another window may have added to those of the storage.
    for (const isAgain of [false, true]) {
      if (isAgain || this.paths === undefined) this.paths = await this.keptPaths();
      // Asked before the look at the file, which renews the entry of its path, and after it, when it holds what other windows saw.
      const before = known(this.paths, id), read = await this.at(named), paths = [...before, ...known(this.paths, id)];
      own = 'refusal' in read ? undefined : read;
      if (own !== undefined && (own.id === id || paths.some(kept => keyOf(kept.path) === keyOf(named)))) return own;
      for (const kept of paths) {
        const found = await this.from(kept);
        if (found !== undefined) return found;
      }
    }
    if (own !== undefined || id === undefined) return own;
    const root = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(folder)), found = root && this.search(root, path.basename(file), id);
    return waits ? found : undefined;
  }

  // The file of the name in the workspace folder whose font has the id, looked for once until a file of the name there changes
  // (m7 flow Ruling 63). The font that it finds is kept, as every font that is found, and told.
  private search(root: vscode.WorkspaceFolder, name: string, id: string): Promise<FoundFont | undefined> {
    const key = `${keyOf(root.uri.fsPath)}\n${keyOf(name)}`, searches = this.searches.get(key) ?? this.searchesOf(key, root, name);
    const known = searches.ids.get(id);
    if (known !== undefined) return known;
    const found = this.lookFor(root, name, id).then(font => {
      if (font === undefined || this.disposed) return font;
      if (this.searches.get(key) === searches && searches.ids.delete(id) && searches.ids.size === 0) this.endSearches(key);
      this.changed.fire();
      return font;
    });
    searches.ids.set(id, found);
    return found;
  }

  private searchesOf(key: string, root: vscode.WorkspaceFolder, name: string): Searches {
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(root, anywhere(name)));
    const changes = (file: vscode.Uri) => {
      if (!isNamed(file, name) || this.searches.get(key) !== searches) return;
      this.endSearches(key);
      this.changed.fire();
    };
    const events = [watcher.onDidCreate(changes), watcher.onDidChange(changes), watcher.onDidDelete(changes)];
    const searches: Searches = { ids: new Map(), watcher: new vscode.Disposable(() => [...events, watcher].forEach(one => one.dispose())) };
    this.searches.set(key, searches);
    return searches;
  }

  private endSearches(key: string): void {
    this.searches.get(key)?.watcher.dispose();
    this.searches.delete(key);
  }

  // A search that fails finds nothing.
  private async lookFor(root: vscode.WorkspaceFolder, name: string, id: string): Promise<FoundFont | undefined> {
    const files = await Promise.resolve(vscode.workspace.findFiles(new vscode.RelativePattern(root, anywhere(name)))).catch(() => []);
    for (const file of files) {
      const font = this.disposed || !isNamed(file, name) ? undefined : await this.ofId(file.fsPath, id);
      if (font !== undefined) return font;
    }
    return undefined;
  }

  // The font of a file that a search found, where it is the font of the id; another one is neither kept nor looked at.
  private async ofId(file: string, id: string): Promise<FoundFont | undefined> {
    const uri = vscode.Uri.file(file), stat = await statOf(uri);
    if (stat === undefined || stat.size > MAX_FONT_BYTES) return undefined;
    const bytes = await Promise.resolve(vscode.workspace.fs.readFile(uri)).catch(() => undefined);
    if (bytes === undefined || idOf(bytes) !== id) return undefined;
    const read = await this.at(file);
    return 'refusal' in read || read.id !== id ? undefined : read;
  }

  // The font that lies at a path now, whichever it is, else the copy of the one that lay there, which counts as used too.
  private async from(kept: KeptPath): Promise<FoundFont | undefined> {
    const read = await this.at(kept.path);
    if (!('refusal' in read)) return read;
    const copy = await this.copy(kept.id);
    if (copy !== undefined) await this.keep(kept.path, kept.id);
    return copy;
  }

  // The font of the file at a path, which is looked at from now on and read again once it is another.
  private async at(file: string): Promise<FontRead> {
    const key = keyOf(file), uri = vscode.Uri.file(file), stat = await statOf(uri), stamp = stampOf(stat);
    if (!this.looked.has(key)) this.looked.set(key, { uri, stamp });
    if (this.timer === undefined && !this.disposed) this.wait();
    if (stat === undefined) return { refusal: 'notFound' };
    const before = this.reads.get(key);
    if (before?.stamp === stamp && ('refusal' in before.read || this.kept.get(key) === before.read.id)) return before.read;
    if (stat.size > MAX_FONT_BYTES) return { refusal: 'tooLarge' };
    let bytes: Uint8Array;
    try {
      bytes = await vscode.workspace.fs.readFile(uri);
    } catch (error) {
      // Once for each time that another program holds it.
      if (this.looked.get(key)?.stamp !== undefined) this.log.error(`${file} could not be read:`, error);
      this.looked.set(key, { uri, stamp: undefined });
      return { refusal: 'unreadable' };
    }
    const read = this.fontOf(bytes);
    this.reads.set(key, { stamp, read });
    if (!('refusal' in read)) await this.keep(file, read.id, bytes);
    return read;
  }

  // The font of the bytes of a file. The file can have grown since its size was asked for.
  private fontOf(bytes: Uint8Array): FoundFont | { refusal: FontRefusal | 'tooLarge' } {
    if (bytes.length > MAX_FONT_BYTES) return { refusal: 'tooLarge' };
    const id = idOf(bytes), known = this.fonts.get(id);
    if (known !== undefined) return known;
    const font = readFont(bytes, unpackWithin(MAX_FONT_BYTES));
    if ('refusal' in font) return font;
    const found = { id, font };
    this.fonts.set(id, found);
    return found;
  }

  private copyOf(id: string): vscode.Uri {
    return vscode.Uri.joinPath(this.copies, id);
  }

  // The font of a copy; one that is damaged counts as not there.
  private async copy(id: string): Promise<FoundFont | undefined> {
    const known = this.fonts.get(id);
    if (known !== undefined) return known;
    try {
      const deflated = await vscode.workspace.fs.readFile(this.copyOf(id));
      const read = this.fontOf(zlib.inflateSync(deflated, { maxOutputLength: MAX_FONT_BYTES }));
      return 'refusal' in read || read.id !== id ? undefined : read;
    } catch {
      return undefined;
    }
  }

  // The paths of the storage. What is no path of a font, as a file that another window is writing, is passed over.
  private async keptPaths(): Promise<KeptPath[]> {
    return (await this.shelf.all()).flatMap(bytes => {
      try {
        const { path: file, id, before } = JSON.parse(new TextDecoder().decode(bytes));
        return typeof file === 'string' && typeof id === 'string' ? [{ path: file, id, before: Array.isArray(before) ? before : [] }] : [];
      } catch {
        return [];
      }
    });
  }

  // Keeps the font of the id that lies at the path, once in a window, which makes it the one used last; without bytes only its
  // copy is left, which goes on unless another window saw another font there. The path is written before the copy, so that a
  // window that looks for copies without a path finds that of every copy.
  private keep(file: string, id: string, bytes?: Uint8Array): Promise<void> {
    const key = keyOf(file);
    if (this.kept.get(key) === id) return this.writes;
    this.kept.set(key, id);
    return this.writes = this.writes.then(async () => {
      const kept = await this.keptPaths(), lay = kept.find(old => keyOf(old.path) === key);
      if (bytes === undefined && lay?.id !== id) return void this.kept.delete(key);
      const before = lay === undefined ? [] : [lay.id, ...lay.before].filter(old => old !== id).slice(0, KEPT_IDS);
      const entry = { path: file, id, before }, paths = [entry, ...kept.filter(old => old !== lay)], dropped = paths.splice(KEPT_PATHS);
      await this.shelf.write(key, new TextEncoder().encode(JSON.stringify(entry)));
      for (const old of dropped) await this.shelf.forget(keyOf(old.path));
      this.paths = paths;
      const copy = this.copyOf(id);
      if (bytes !== undefined && await statOf(copy) === undefined) {
        try {
          // The fastest level: the others take longer than the reading of the font, for a fifth of the size at most.
          await vscode.workspace.fs.writeFile(copy, zlib.deflateSync(bytes, { level: 1 }));
        } catch (error) {
          this.log.error(`${copy.fsPath} could not be written:`, error);
          this.kept.delete(key);
        }
      }
      if (dropped.length > 0 || (lay !== undefined && lay.id !== id)) await this.dropCopies();
    });
  }

  // Deletes the copies of the fonts that no path names any more.
  private async dropCopies(): Promise<void> {
    const copies = await vscode.workspace.fs.readDirectory(this.copies).then(entries => entries.map(([name]) => name), () => []);
    const named = new Set((await this.keptPaths()).map(({ id }) => id));
    for (const id of copies) if (!named.has(id)) await vscode.workspace.fs.delete(this.copyOf(id)).then(undefined, () => undefined);
    for (const id of [...this.fonts.keys()]) if (!named.has(id)) this.fonts.delete(id);
  }

  private wait(): void {
    this.timer = setTimeout(() => void this.look(), LOOK_MS);
  }

  // Looks at the files one after the other, tells once where one or more are others, and waits for the next look. A file
  // that could not be read is another once it can be.
  private async look(): Promise<void> {
    let changed = false;
    for (const looked of this.looked.values()) {
      if (this.disposed) return;
      const stat = await statOf(looked.uri), stamp = stampOf(stat);
      if (stamp === looked.stamp) continue;
      if (looked.stamp === undefined && stat !== undefined && !await this.isReadable(looked.uri)) continue;
      looked.stamp = stamp;
      changed = true;
    }
    if (this.disposed) return;
    if (changed) this.changed.fire();
    this.wait();
  }

  private isReadable(file: vscode.Uri): PromiseLike<boolean> {
    return vscode.workspace.fs.readFile(file).then(() => true, () => false);
  }
}
