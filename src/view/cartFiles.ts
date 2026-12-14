import * as vscode from 'vscode';
import { cartFormat } from '../cart/cart';
import { includeNames, pathKey } from '../code/includes';
import type { CartDisk } from './cartDisk';

export const isCart = (file: vscode.Uri) => file.scheme === 'file' && cartFormat(file.path) === 'p8';
// The key of a path in the letters of this computer's file system, by which the services that write by themselves tell
// one file from another.
export const keyOf = (file: string) => pathKey(file, process.platform);
const inWorkspace = (file: vscode.Uri) => vscode.workspace.getWorkspaceFolder(file) !== undefined;
const folderOf = (file: vscode.Uri) => vscode.Uri.joinPath(file, '..');

// The workspace folder that holds the file, the outer one where one lies in another, as VS Code watches that one alone.
function workspaceFolderOf(file: vscode.Uri): vscode.Uri | undefined {
  const folder = vscode.workspace.getWorkspaceFolder(file)?.uri;
  if (folder === undefined) return undefined;
  const above = folderOf(folder);
  return (above.path === folder.path ? undefined : workspaceFolderOf(above)) ?? folder;
}

// Whether the tool may have generated the file of the name or path, as an #include line names it, in any case.
export const isTextFile = (file: string): boolean => /\.text\.lua$/i.test(file);

interface OutsideFolder { uri: vscode.Uri; watcher: vscode.Disposable; atHand: boolean }

// The carts whose files the services that write by themselves act on, and the changes on disk of those files: every .p8 of
// the workspace folders; where a cart outside them is open, every .p8 of its folder, since PICO-8 saves a cart under another
// name there; and those of PICO-8's own folder once a cart with a generated file was written into it (m7 flow Call 8).
// VS Code's watcher of a string pattern reports the workspace folders alone, so each other folder has a watcher of its own.
// A window opened on a single cart has no workspace folder, and there the cart is typed into and saved by PICO-8 all the
// same.
export class CartFiles implements vscode.Disposable {
  private readonly found = new vscode.EventEmitter<vscode.Uri>();
  private readonly changedFile = new vscode.EventEmitter<vscode.Uri>();
  private readonly written = new vscode.EventEmitter<vscode.Uri>();
  // A cart found: each .p8 of the workspace folders once, after start or when its folder is added, and each .p8 of another
  // folder when that comes to hand. A cart that is made later comes by onDidChangeFile alone.
  readonly onDidFind: vscode.Event<vscode.Uri> = this.found.event;
  // A .p8 or .lua that a watcher of VS Code reports as changed, created or deleted, at once.
  readonly onDidChangeFile: vscode.Event<vscode.Uri> = this.changedFile.event;
  // A change of an open cart that an own watch saw, long before VS Code reports it.
  readonly onDidWrite: vscode.Event<vscode.Uri> = this.written.event;

  // The open documents of carts by the path key of the cart: its uri and the uris of its documents.
  private readonly open = new Map<string, { uri: vscode.Uri; documents: Set<string> }>();
  // The folders outside the workspace folders that a watcher of VS Code reports, by path key. atHand: its carts are known;
  // PICO-8's folder is watched before they are.
  private readonly folders = new Map<string, OutsideFolder>();
  // The own watches that tell of the open carts, by the key of watchOf.
  private readonly watches = new Map<string, vscode.Disposable>();
  // PICO-8's own folder, once it is looked for, and whether a cart with a generated file was written into it.
  private pico8?: { uri?: vscode.Uri; atHand: boolean };
  private readonly subscriptions: vscode.Disposable[] = [];
  private disposed = false;

  // pico8Folder gives the folder in which PICO-8 keeps its carts.
  constructor(private readonly disk: CartDisk, private readonly pico8Folder?: () => Promise<string>,
    private readonly platform: NodeJS.Platform = process.platform) {}

  start(): void {
    this.subscriptions.push(
      this.watcher('**/*.{p8,lua}'),
      vscode.workspace.onDidOpenTextDocument(document => this.opened(document.uri)),
      vscode.workspace.onDidCloseTextDocument(document => this.closed(document.uri)),
      vscode.workspace.onDidChangeWorkspaceFolders(({ added }) => {
        this.update();
        for (const folder of added) this.find(new vscode.RelativePattern(folder, '**/*.p8'));
      }),
    );
    for (const document of vscode.workspace.textDocuments) this.opened(document.uri);
    this.find('**/*.p8');
  }

  knows(file: vscode.Uri): boolean {
    return isCart(file) && (inWorkspace(file) || this.folders.get(this.key(folderOf(file)))?.atHand === true);
  }

  // Whether a document holds the cart.
  isOpen(cart: vscode.Uri): boolean {
    return this.open.has(this.key(cart));
  }

  // A cart at hand includes a generated file, so that PICO-8 can put another such cart into its own folder (findings 58).
  // Before that the folder is let alone, as a watch on Windows keeps the folders above it from being renamed (findings 51).
  watchPico8Folder(): void {
    if (this.pico8 !== undefined || this.pico8Folder === undefined) return;
    const pico8: NonNullable<CartFiles['pico8']> = this.pico8 = { atHand: false };
    void this.pico8Folder().then(folder => {
      pico8.uri = vscode.Uri.file(folder);
      this.update();
    }, () => undefined);
  }

  dispose(): void {
    this.disposed = true;
    this.subscriptions.forEach(subscription => subscription.dispose());
    this.folders.forEach(({ watcher }) => watcher.dispose());
    this.folders.clear();
    this.watches.forEach(watch => watch.dispose());
    this.watches.clear();
    this.found.dispose();
    this.changedFile.dispose();
    this.written.dispose();
  }

  private key(file: vscode.Uri | string): string {
    return pathKey(typeof file === 'string' ? file : file.fsPath, this.platform);
  }

  // The carts of the workspace folders that the pattern takes. A search that fails finds nothing.
  private find(pattern: vscode.GlobPattern): void {
    void vscode.workspace.findFiles(pattern).then(files => {
      for (const file of files) if (!this.disposed && isCart(file) && inWorkspace(file)) this.found.fire(file);
    }, () => undefined);
  }

  private watcher(pattern: vscode.GlobPattern): vscode.Disposable {
    const watcher = vscode.workspace.createFileSystemWatcher(pattern);
    const report = (file: vscode.Uri) => this.reported(file);
    const reports = [watcher.onDidChange(report), watcher.onDidCreate(report), watcher.onDidDelete(report)];
    return new vscode.Disposable(() => [...reports, watcher].forEach(disposable => disposable.dispose()));
  }

  // An own watch that ended, as with its folder, begins anew where VS Code reports an open cart below it. In PICO-8's folder
  // a cart is read and forgotten, until one includes a generated file.
  private reported(file: vscode.Uri): void {
    if (this.open.has(this.key(file))) this.watchOpen();
    if (!inWorkspace(file) && this.folders.get(this.key(folderOf(file)))?.atHand === false) {
      if (isCart(file)) void this.look(file);
    } else this.changedFile.fire(file);
  }

  private async look(file: vscode.Uri): Promise<void> {
    const read = await this.disk.read(file.fsPath).catch(() => undefined);
    if (read === undefined || this.disposed || !includeNames(new TextDecoder().decode(read.bytes)).some(isTextFile)) return;
    this.pico8!.atHand = true;
    this.update(file);
    if (this.knows(file)) this.changedFile.fire(file);
  }

  private opened(document: vscode.Uri): void {
    if (!isCart(document)) return;
    const key = this.key(document), open = this.open.get(key);
    if (open !== undefined) {
      open.documents.add(document.toString());
      return;
    }
    this.open.set(key, { uri: document, documents: new Set([document.toString()]) });
    this.update(document);
  }

  private closed(document: vscode.Uri): void {
    const key = this.key(document), open = this.open.get(key);
    if (open === undefined || !open.documents.delete(document.toString()) || open.documents.size > 0) return;
    this.open.delete(key);
    this.update();
  }

  // Works out anew which folders outside the workspace folders are watched and at hand, and the own watches. first: the cart
  // for which its folder may come to hand, which is found at once, before the others of the folder.
  private update(first?: vscode.Uri): void {
    if (this.disposed) return;
    const wanted = new Map<string, { uri: vscode.Uri; atHand: boolean }>();
    const pico8 = this.pico8;
    if (pico8?.uri !== undefined && !inWorkspace(pico8.uri)) wanted.set(this.key(pico8.uri), { uri: pico8.uri, atHand: pico8.atHand });
    for (const { uri } of this.open.values()) {
      const folder = folderOf(uri);
      if (!inWorkspace(uri)) wanted.set(this.key(folder), { uri: folder, atHand: true });
    }
    for (const [key, { watcher }] of this.folders) {
      if (wanted.has(key)) continue;
      watcher.dispose();
      this.folders.delete(key);
    }
    for (const [key, { uri, atHand }] of wanted) {
      const folder = this.folders.get(key) ?? { uri, watcher: this.watcher(new vscode.RelativePattern(uri, '*.{p8,lua}')), atHand: false };
      const comes = atHand && !folder.atHand;
      folder.atHand = atHand;
      this.folders.set(key, folder);
      if (comes) void this.list(key, folder, first !== undefined && this.key(folderOf(first)) === key ? first : undefined);
    }
    this.watchOpen();
  }

  // Every cart of a folder that comes to hand is found once. A folder that cannot be listed has none but the first.
  private async list(key: string, folder: OutsideFolder, first: vscode.Uri | undefined): Promise<void> {
    if (first !== undefined) this.found.fire(first);
    const entries = await Promise.resolve(vscode.workspace.fs.readDirectory(folder.uri)).catch(() => []);
    // It may have gone meanwhile, and come again, which lists it anew.
    if (this.folders.get(key) !== folder) return;
    for (const [name, type] of entries) {
      const file = vscode.Uri.joinPath(folder.uri, name), isFirst = first !== undefined && this.key(file) === this.key(first);
      if ((type & vscode.FileType.File) !== 0 && this.knows(file) && !isFirst) this.found.fire(file);
    }
  }

  // The own watch that tells of an open cart: that of its folder, and on Windows, where a watch keeps the folders above it
  // from being renamed, that of the whole workspace folder around it, which VS Code holds in the same way (m7 flow Call 8).
  // As in VS Code there is none where macOS mounts the drives of the network.
  private watchOf(cart: vscode.Uri): { key: string; folder: vscode.Uri; recursive: boolean } | undefined {
    const root = this.platform === 'win32' ? workspaceFolderOf(cart) : undefined, folder = root ?? folderOf(cart);
    if (this.platform === 'darwin' && folder.path.toLowerCase().startsWith('/volumes/')) return undefined;
    // The folder of a cart can become a workspace folder, whose watch is another.
    return { key: this.key(folder) + (root === undefined ? '' : '**'), folder, recursive: root !== undefined };
  }

  // Ends the own watches that tell of no open cart any more and begins those that are missing, one that ended among them.
  private watchOpen(): void {
    const wanted = new Map([...this.open.values()].flatMap(({ uri }) => this.watchOf(uri) ?? []).map(watch => [watch.key, watch]));
    for (const [key, watch] of this.watches) {
      if (wanted.has(key)) continue;
      watch.dispose();
      this.watches.delete(key);
    }
    for (const [key, { folder, recursive }] of wanted) {
      if (this.watches.has(key)) continue;
      this.watches.set(key, this.disk.watch(folder.fsPath, recursive, file => this.wrote(key, file), () => this.watches.delete(key)));
    }
  }

  // A change that the own watch of the key told. Where the system lost the name, as Windows does while thousands of files
  // are written, any open cart below the watch may have changed (findings 51).
  private wrote(watch: string, file: string | undefined): void {
    const told = file === undefined ? [...this.open.values()].filter(({ uri }) => this.watchOf(uri)?.key === watch) : [this.open.get(this.key(file))];
    for (const cart of told) if (cart !== undefined) this.written.fire(cart.uri);
  }
}
