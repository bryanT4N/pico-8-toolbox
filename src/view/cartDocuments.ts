import * as vscode from 'vscode';
import { isCart } from './cartFiles';
import { keyOf } from './codeReads';

// The lines of a text that can hold what PICO-8 rewrites, or what has the bytes of it.
const highLines = (text: string) => text.split(/\r\n|\r|\n/).filter(line => /[^\0-\x7f]/.test(line));

// An edit that a person or a tool made in a document of a cart, with the whole text before and after.
export interface CartEdit { cart: vscode.Uri; before: string; after: string }

// An open document of a cart. key: the cart's path key; text: as the last event left it; opened: the lines that VS Code last
// read from the disk, none where it opened the document with unsaved changes. reading: VS Code seems to have read the text
// from the disk, in the place of the text before, if it had the document open.
interface Open { key: string; text: string; opened: ReadonlySet<string>; reading?: { before?: string } }

// What is done in the documents of the carts: each edit, and the lines typed there. A line that a document holds, and did not
// hold when VS Code opened it or last read it again from the disk, was typed in VS Code. It is the developer's whatever its
// bytes and whoever has written the file since, so it is never judged by those (m7 flow Call 8). That is known in this window
// until VS Code reads the cart again, also once the document is closed.
//
// No event tells an edit from a reading. The first edit after a save comes while the document still counts as saved, as a
// reading does, and a document that VS Code restores with unsaved changes can be opened without them. In both cases a second
// event says right after the first, without a change of the text, that there are unsaved changes. Where that has not come by
// the time that the service has read the file in its turn, which takes longer, VS Code has read the text.
export class CartDocuments implements vscode.Disposable {
  private readonly documents = new Map<string, Open>();
  // By the path key of the cart.
  private readonly typed = new Map<string, Set<string>>();
  private readonly edits = new vscode.EventEmitter<CartEdit>();
  readonly onDidEdit = this.edits.event;
  private readonly subscriptions: vscode.Disposable[];

  constructor() {
    this.subscriptions = [
      this.edits,
      vscode.workspace.onDidOpenTextDocument(document => this.opens(document)),
      vscode.workspace.onDidCloseTextDocument(({ uri }) => this.documents.delete(uri.toString())),
      vscode.workspace.onDidChangeTextDocument(change => this.changes(change)),
      // What is saved can be gone from the document before the service has read the file.
      vscode.workspace.onWillSaveTextDocument(({ document }) => this.notes(this.documents.get(document.uri.toString()))),
    ];
    vscode.workspace.textDocuments.forEach(document => this.opens(document));
  }

  dispose(): void {
    this.subscriptions.forEach(subscription => subscription.dispose());
  }

  // Asked as the service begins to read the cart; what it gives is called once the service has read it.
  reads(cart: vscode.Uri): () => void {
    const seen = this.of(keyOf(cart.fsPath)).map(open => ({ open, reading: open.reading }));
    return () => seen.forEach(({ open, reading }) => {
      if (open.reading === reading) this.wasRead(open);
    });
  }

  typedIn(cart: vscode.Uri): ReadonlySet<string> {
    const key = keyOf(cart.fsPath);
    this.of(key).forEach(open => this.notes(open));
    return new Set(this.typed.get(key));
  }

  private of(key: string): Open[] {
    return [...this.documents.values()].filter(open => open.key === key);
  }

  private opens(document: vscode.TextDocument): void {
    if (!isCart(document.uri)) return;
    this.documents.set(document.uri.toString(), {
      key: keyOf(document.uri.fsPath), text: document.getText(), opened: new Set(), reading: document.isDirty ? undefined : {},
    });
  }

  private changes({ document, contentChanges, reason }: vscode.TextDocumentChangeEvent): void {
    const open = this.documents.get(document.uri.toString());
    if (open === undefined) return;
    if (contentChanges.length > 0) {
      // No second event came after the text before.
      this.wasRead(open);
      const before = open.text, after = document.getText();
      open.text = after;
      // An undo, which has a reason, can lead back to what was saved.
      if (document.isDirty || reason !== undefined) this.edits.fire({ cart: document.uri, before, after });
      else open.reading = { before };
    } else if (document.isDirty && open.reading !== undefined) {
      const { before } = open.reading;
      open.reading = undefined;
      if (before !== undefined) this.edits.fire({ cart: document.uri, before, after: open.text });
    }
  }

  private wasRead(open: Open): void {
    if (open.reading === undefined) return;
    open.reading = undefined;
    open.opened = new Set(highLines(open.text));
    this.typed.delete(open.key);
  }

  private notes(open: Open | undefined): void {
    if (open === undefined || open.reading !== undefined) return;
    const typed = highLines(open.text).filter(line => !open.opened.has(line));
    if (typed.length > 0) this.typed.set(open.key, new Set([...(this.typed.get(open.key) ?? []), ...typed]));
  }
}
