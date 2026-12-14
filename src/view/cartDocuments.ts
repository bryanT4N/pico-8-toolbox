import * as vscode from 'vscode';
import { isCart } from './cartFiles';
import { keyOf } from './codeReads';

// An edit that a person or a tool made in a document of a cart, with the whole text before and after.
export interface CartEdit { cart: vscode.Uri; before: string; after: string }

// An open document of a cart. key: the cart's path key; text: as the last event left it; before: the text that this took the
// place of, as long as it is open whether VS Code has read the new one from the disk.
interface Open { key: string; text: string; before?: string }

// The edits of the documents of the carts, told from what VS Code reads from the disk, where another program has changed a cart.
//
// No event tells the two apart. The first edit after a save comes while the document still counts as saved, as a reading does,
// and a second event says right after it, without a change of the text, that there are unsaved changes. Where that has not come
// by the time that the service has read the file in its turn, which takes longer, VS Code has read the text.
export class CartDocuments implements vscode.Disposable {
  private readonly documents = new Map<string, Open>();
  private readonly edits = new vscode.EventEmitter<CartEdit>();
  readonly onDidEdit = this.edits.event;
  private readonly subscriptions: vscode.Disposable[];

  constructor() {
    this.subscriptions = [
      this.edits,
      vscode.workspace.onDidOpenTextDocument(document => this.opens(document)),
      vscode.workspace.onDidCloseTextDocument(({ uri }) => this.documents.delete(uri.toString())),
      vscode.workspace.onDidChangeTextDocument(change => this.changes(change)),
    ];
    vscode.workspace.textDocuments.forEach(document => this.opens(document));
  }

  dispose(): void {
    this.subscriptions.forEach(subscription => subscription.dispose());
  }

  // Asked as the service begins to read the cart; what it gives is called once the service has read it.
  reads(cart: vscode.Uri): () => void {
    const key = keyOf(cart.fsPath), seen = [...this.documents.values()].filter(open => open.key === key).map(open => ({ open, before: open.before }));
    return () => seen.forEach(({ open, before }) => {
      if (open.before === before) open.before = undefined;
    });
  }

  private opens(document: vscode.TextDocument): void {
    if (isCart(document.uri)) this.documents.set(document.uri.toString(), { key: keyOf(document.uri.fsPath), text: document.getText() });
  }

  private changes({ document, contentChanges }: vscode.TextDocumentChangeEvent): void {
    const open = this.documents.get(document.uri.toString());
    if (open === undefined) return;
    if (contentChanges.length > 0) {
      open.before = open.text;
      open.text = document.getText();
    }
    if (!document.isDirty || open.before === undefined) return;
    const { before, text: after } = open;
    open.before = undefined;
    this.edits.fire({ cart: document.uri, before, after });
  }
}
