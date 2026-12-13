import * as vscode from 'vscode';
import { includedFile, pathKey } from '../code/includes';
import type { CodeFile, Incomplete } from '../code/ls';

// How long the text of a cart's code stands still before the cart is read again, and the longest that soon waits for an
// answer (m5 palette Call 6, m7 Call 9).
const WAIT_MS = 300;

export const keyOf = (file: string) => pathKey(file, process.platform);

// What a service that reads the code of carts keeps of a cart: key, the path key of the cart; reading, the latest, R;
// files, the path keys of the files of its code after the cart; request, the number of its latest read, whose promise
// latest is; watches, how many watches it has, and timer its one wait.
export interface CartReads<R> {
  uri: vscode.Uri;
  key: string;
  reading?: R;
  files: Set<string>;
  request: number;
  latest?: Promise<R>;
  watches: number;
  timer?: ReturnType<typeof setTimeout>;
}

// The entry of a cart: what every service keeps, and what is the service's own, X, each field of which a new entry lacks.
export type CartEntry<R, X> = CartReads<R> & Partial<X>;

// The files whose text the reading of the cart depends on, after the cart: those of the answer, and for each missing
// include the file that its name gives, so that a change of its text made in VS Code starts the wait, as a change of
// any file of the code does. For the palette a closed file changed on disk, as by a checkout, is read when a view opens
// or a write ends (m5 palette Call 6, Ruling 17); the text service also starts the wait after a change on disk that
// CartFiles reports (m7 Call 11).
export function filesOf(cart: vscode.Uri, answer: { files: CodeFile[]; incomplete: Incomplete[] }): Set<string> {
  const files = answer.files.slice(1).map(file => vscode.Uri.parse(file.uri).fsPath);
  for (const part of answer.incomplete) {
    const file = part.kind === 'missing-include' ? includedFile(cart.fsPath, part.name, process.platform) : undefined;
    if (file !== undefined) files.push(file);
  }
  return new Set(files.map(keyOf));
}

// The latest reading of each cart that a service reads from PICO-8-LS, R, and its waits (m5 palette Call 6, m7 Call 9):
// a cart is read when a view asks for it soon, when the extensions change while it is watched, and once the text of its
// code has stood still for WAIT_MS. A service has its own read, which keeps each reading in the entry of its cart and
// fires changed where it is another than before, and may keep more of a cart, X.
export abstract class CodeReads<R, X extends object = object> implements vscode.Disposable {
  protected readonly changed = new vscode.EventEmitter<vscode.Uri>();
  // A reading of a cart is another than before.
  readonly onDidChange: vscode.Event<vscode.Uri> = this.changed.event;
  private readonly carts = new Map<string, CartEntry<R, X>>();
  protected readonly subscriptions: vscode.Disposable[];

  constructor() {
    this.subscriptions = [
      vscode.workspace.onDidChangeTextDocument(({ document }) => this.textChanged(document.uri)),
      // PICO-8-LS may have come, gone or changed its version.
      vscode.extensions.onDidChange(() => {
        for (const entry of this.carts.values()) if (entry.watches > 0) void this.read(entry.uri);
      }),
    ];
  }

  // Asks PICO-8-LS now and gives the latest reading of the cart.
  abstract read(cart: vscode.Uri): Promise<R>;

  // undefined before the first reading of the cart.
  last(cart: vscode.Uri): R | undefined {
    return this.find(cart)?.reading;
  }

  // The reading of the cart once PICO-8-LS answers, or after WAIT_MS the latest reading as it is then, for which a show
  // and a hover wait no longer (m5 palette Call 6).
  soon(cart: vscode.Uri): Promise<R | undefined> {
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(this.last(cart)), WAIT_MS);
      void this.read(cart).then(reading => {
        clearTimeout(timer);
        resolve(reading);
      });
    });
  }

  // While a cart is watched, a change of the text of its code is followed by one read, once that text has stood still
  // for WAIT_MS. The last disposal of the cart's watches ends a wait that runs, unless the cart waits for the service's
  // own sake (m5 palette Call 6).
  watch(cart: vscode.Uri): vscode.Disposable {
    const entry = this.entryOf(cart);
    entry.watches++;
    let watching = true;
    return new vscode.Disposable(() => {
      if (!watching) return;
      watching = false;
      if (--entry.watches === 0 && !this.waits(entry)) clearTimeout(entry.timer);
    });
  }

  dispose(): void {
    for (const entry of this.carts.values()) clearTimeout(entry.timer);
    this.subscriptions.forEach(subscription => subscription.dispose());
    this.changed.dispose();
  }

  protected find(cart: vscode.Uri): CartEntry<R, X> | undefined {
    return this.carts.get(cart.toString());
  }

  protected entryOf(cart: vscode.Uri): CartEntry<R, X> {
    const found = this.carts.get(cart.toString());
    if (found !== undefined) return found;
    const own: Partial<X> = {};
    const entry = { ...own, uri: cart, key: keyOf(cart.fsPath), files: new Set<string>(), request: 0, watches: 0 };
    this.carts.set(cart.toString(), entry);
    return entry;
  }

  // The entries of the carts whose code holds the file of the path key: the cart itself, or a file of its latest answer.
  protected cartsOfFile(key: string): CartEntry<R, X>[] {
    return [...this.carts.values()].filter(entry => entry.key === key || entry.files.has(key));
  }

  // Whether a change of the text of the cart's code starts its wait: while it is watched.
  protected waits(entry: CartEntry<R, X>): boolean {
    return entry.watches > 0;
  }

  // Starts the cart's one wait anew (m5 palette Call 6).
  protected wait(entry: CartEntry<R, X>): void {
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => this.waited(entry), WAIT_MS);
  }

  // The end of a cart's wait: a read.
  protected waited(entry: CartEntry<R, X>): void {
    void this.read(entry.uri);
  }

  // Each change of the text of a cart's code starts its wait anew where the cart waits for one. Only a document of a file
  // is that text: another scheme at the same path, as the other side of a diff, is not.
  private textChanged(document: vscode.Uri): void {
    if (document.scheme !== 'file') return;
    for (const entry of this.cartsOfFile(keyOf(document.fsPath))) if (this.waits(entry)) this.wait(entry);
  }
}
