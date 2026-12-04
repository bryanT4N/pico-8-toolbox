import * as path from 'path';
import * as vscode from 'vscode';
import { cartFormat } from '../cart/cart';
import { readP8 } from '../cart/p8';
import { readP8Png } from '../cart/p8png';
import { CartViewDeps, LoadedCart, showCartView } from './cartView';
import { notCartMessage, readErrorMessage } from './strings';

export const CART_VIEW = 'pico-8-toolbox.cart';
export const CART_IMAGE_VIEW = 'pico-8-toolbox.cartImage';

const REFRESH_DELAY = 200;

// getText() leaves out a BOM, so the layout indexes the document's text. VS Code keeps a file's BOM when it saves
// the document, so the view need not know about it.
export function loadP8(document: Pick<vscode.TextDocument, 'getText'>): LoadedCart {
  const read = readP8(document.getText());
  return read.kind === 'cart' ? { kind: 'cart', cart: read.cart } : { kind: 'notCart', message: notCartMessage(read) };
}

async function loadP8Png(uri: vscode.Uri): Promise<LoadedCart> {
  let bytes: Uint8Array;
  try {
    bytes = await vscode.workspace.fs.readFile(uri);
  } catch (error) {
    return { kind: 'readError', message: readErrorMessage(error) };
  }
  const read = readP8Png(bytes);
  return read.kind === 'cart' ? { kind: 'cart', cart: read.cart, png: bytes } : { kind: 'notCart', message: notCartMessage(read) };
}

// An open document gives its text with unsaved changes. TextDecoder leaves out a BOM, as the document text does.
export async function textOf(uri: vscode.Uri): Promise<string> {
  const key = uri.toString();
  const open = vscode.workspace.textDocuments.find(document => document.uri.toString() === key);
  return open ? open.getText() : new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
}

export async function loadCart(uri: vscode.Uri): Promise<LoadedCart> {
  if (cartFormat(uri.path) === 'p8png') return loadP8Png(uri);
  let text: string;
  try {
    text = await textOf(uri);
  } catch (error) {
    return { kind: 'readError', message: readErrorMessage(error) };
  }
  return loadP8({ getText: () => text });
}

export class CartTextEditorProvider implements vscode.CustomTextEditorProvider {
  constructor(private readonly deps: CartViewDeps) {}

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const changed = new vscode.EventEmitter<void>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const subscription = vscode.workspace.onDidChangeTextDocument(e => {
      if (e.document.uri.toString() !== document.uri.toString()) return;
      clearTimeout(timer);
      timer = setTimeout(() => changed.fire(), REFRESH_DELAY);
    });
    panel.onDidDispose(() => {
      clearTimeout(timer);
      subscription.dispose();
      changed.dispose();
    });
    showCartView(panel, { uri: document.uri, format: 'p8', document, load: async () => loadP8(document), onDidChange: changed.event }, this.deps);
  }
}

// The watcher matches the file name as a glob pattern, so each glob character goes in brackets to match itself.
const globLiteral = (name: string) => name.replace(/[[\]{}*?]/g, c => `[${c}]`);

export class CartImageEditorProvider implements vscode.CustomReadonlyEditorProvider {
  constructor(private readonly deps: CartViewDeps) {}

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose: () => undefined };
  }

  resolveCustomEditor(document: vscode.CustomDocument, panel: vscode.WebviewPanel): void {
    const uri = document.uri;
    const changed = new vscode.EventEmitter<void>();
    const folder = uri.with({ path: path.posix.dirname(uri.path) });
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, globLiteral(path.posix.basename(uri.path))));
    const subscriptions = [watcher, watcher.onDidChange(() => changed.fire()), watcher.onDidCreate(() => changed.fire()), changed];
    panel.onDidDispose(() => subscriptions.forEach(s => s.dispose()));
    showCartView(panel, { uri, format: 'p8png', load: () => loadP8Png(uri), onDidChange: changed.event }, this.deps);
  }
}
