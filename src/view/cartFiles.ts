import * as vscode from 'vscode';
import { cartFormat } from '../cart/cart';
import { keyOf } from './codeReads';

const isCart = (file: vscode.Uri) => file.scheme === 'file' && cartFormat(file.path) === 'p8';
const inWorkspace = (file: vscode.Uri) => vscode.workspace.getWorkspaceFolder(file) !== undefined;

// The carts whose files the services that write by themselves act on, and the changes on disk of those files (m7
// Call 11): every .p8 of the workspace folders, and every .p8 outside them while it is open as a document of a file.
// VS Code's watcher of a string pattern reports the workspace folders alone, so each folder outside them that holds an
// open cart gets a watcher of its own, which reports every cart of that folder; a listener asks knows before it acts on
// a cart. A window opened on a single cart has no workspace folder, and there the cart is typed into and saved by
// PICO-8 all the same.
export class CartFiles implements vscode.Disposable {
  private readonly found = new vscode.EventEmitter<vscode.Uri>();
  private readonly changedFile = new vscode.EventEmitter<vscode.Uri>();
  // A cart found: each .p8 of the workspace folders once, after start or when its folder is added, and a .p8 outside
  // them when its document opens or, at start, is open already.
  readonly onDidFind: vscode.Event<vscode.Uri> = this.found.event;
  // A .p8 or .lua that a watcher reports as changed, created or deleted, at once.
  readonly onDidChangeFile: vscode.Event<vscode.Uri> = this.changedFile.event;
  // The open documents of carts by the path key of the cart: its uri and the uris of its documents.
  private readonly open = new Map<string, { uri: vscode.Uri; documents: Set<string> }>();
  // The watcher of each folder outside the workspace folders that holds an open cart, by the folder's path key.
  private readonly folders = new Map<string, vscode.Disposable>();
  private readonly subscriptions: vscode.Disposable[] = [];
  private disposed = false;

  start(): void {
    this.subscriptions.push(
      this.watcher('**/*.{p8,lua}'),
      vscode.workspace.onDidOpenTextDocument(document => this.opened(document.uri)),
      vscode.workspace.onDidCloseTextDocument(document => this.closed(document.uri)),
      vscode.workspace.onDidChangeWorkspaceFolders(({ added }) => {
        this.watchFolders();
        for (const folder of added) this.find(new vscode.RelativePattern(folder, '**/*.p8'));
      }),
    );
    for (const document of vscode.workspace.textDocuments) this.opened(document.uri);
    this.find('**/*.p8');
  }

  knows(file: vscode.Uri): boolean {
    return isCart(file) && (inWorkspace(file) || this.open.has(keyOf(file.fsPath)));
  }

  dispose(): void {
    this.disposed = true;
    this.subscriptions.forEach(subscription => subscription.dispose());
    this.folders.forEach(watcher => watcher.dispose());
    this.folders.clear();
    this.found.dispose();
    this.changedFile.dispose();
  }

  // The carts of the workspace folders that the pattern takes. A search that fails finds nothing.
  private find(pattern: vscode.GlobPattern): void {
    void vscode.workspace.findFiles(pattern).then(files => {
      for (const file of files) if (!this.disposed && isCart(file) && inWorkspace(file)) this.found.fire(file);
    }, () => undefined);
  }

  private watcher(pattern: vscode.GlobPattern): vscode.Disposable {
    const watcher = vscode.workspace.createFileSystemWatcher(pattern);
    const report = (file: vscode.Uri) => this.changedFile.fire(file);
    const reports = [watcher.onDidChange(report), watcher.onDidCreate(report), watcher.onDidDelete(report)];
    return new vscode.Disposable(() => [...reports, watcher].forEach(disposable => disposable.dispose()));
  }

  private opened(document: vscode.Uri): void {
    if (!isCart(document)) return;
    const key = keyOf(document.fsPath), open = this.open.get(key);
    if (open !== undefined) {
      open.documents.add(document.toString());
      return;
    }
    this.open.set(key, { uri: document, documents: new Set([document.toString()]) });
    this.watchFolders();
    if (!inWorkspace(document)) this.found.fire(document);
  }

  private closed(document: vscode.Uri): void {
    const key = keyOf(document.fsPath), open = this.open.get(key);
    if (open === undefined || !open.documents.delete(document.toString()) || open.documents.size > 0) return;
    this.open.delete(key);
    this.watchFolders();
  }

  // Each folder outside the workspace folders that holds an open cart has one watcher of its .p8 and .lua files, which
  // goes with the last such cart; a change of the workspace folders works the watchers out again.
  private watchFolders(): void {
    const outside = new Map<string, vscode.Uri>();
    for (const { uri } of this.open.values()) {
      const folder = vscode.Uri.joinPath(uri, '..');
      if (!inWorkspace(uri)) outside.set(keyOf(folder.fsPath), folder);
    }
    for (const [key, watcher] of this.folders) {
      if (outside.has(key)) continue;
      watcher.dispose();
      this.folders.delete(key);
    }
    for (const [key, folder] of outside) {
      if (!this.folders.has(key)) this.folders.set(key, this.watcher(new vscode.RelativePattern(folder, '*.{p8,lua}')));
    }
  }
}
