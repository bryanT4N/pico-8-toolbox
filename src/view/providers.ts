import * as path from 'path';
import * as vscode from 'vscode';
import { readP8 } from '../cart/p8';
import { readP8Png } from '../cart/p8png';
import { CartViewDeps, LoadedCart, showCartView } from './cartView';
import { notCartMessage, readErrorMessage } from './strings';

export const CART_VIEW = 'pico-8-toolbox.cart';
export const CART_IMAGE_VIEW = 'pico-8-toolbox.cartImage';

const REFRESH_DELAY = 200;

async function fileStartsWithBom(uri: vscode.Uri): Promise<boolean> {
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  } catch {
    return false;
  }
}

// TextDocument.getText() leaves out a leading BOM, so the reader gets it back from the file on disk. The offsets of
// the layout then count the BOM as one character before the document's text.
async function loadP8(document: vscode.TextDocument): Promise<LoadedCart> {
  const bom = await fileStartsWithBom(document.uri);
  const read = readP8((bom ? '﻿' : '') + document.getText());
  return read.kind === 'cart' ? { kind: 'cart', cart: read.cart } : { kind: 'notCart', message: notCartMessage(read) };
}

async function loadP8Png(uri: vscode.Uri): Promise<LoadedCart> {
  let bytes: Uint8Array;
  try {
    bytes = await vscode.workspace.fs.readFile(uri);
  } catch (error) {
    return { kind: 'notCart', message: readErrorMessage(error) };
  }
  const read = readP8Png(bytes);
  return read.kind === 'cart' ? { kind: 'cart', cart: read.cart, png: bytes } : { kind: 'notCart', message: notCartMessage(read) };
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
    showCartView(panel, { uri: document.uri, format: 'p8', document, load: () => loadP8(document), onDidChange: changed.event }, this.deps);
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
    showCartView(panel, { uri, format: 'p8png', document: undefined, load: () => loadP8Png(uri), onDidChange: changed.event }, this.deps);
  }
}
