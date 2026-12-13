import { createHash } from 'crypto';
import * as vscode from 'vscode';
import type { P8Layout } from '../cart/cart';
import { layoutOf, luaCode, sectionRows } from '../cart/p8';
import { bytesOf, read, sameBytes } from '../text/p8scii';
import { merge } from '../text/restore';
import type { CartFiles } from './cartFiles';
import { keyOf } from './codeReads';

// How long the changes on disk of a cart stand still before it is read (m7 Call 14).
const WAIT_MS = 300;
// The remembered texts kept at activation, those changed last (m7 Call 14).
const KEPT = 512;
// No cart file is larger; a larger file is not read (m7 Call 14).
const MAX_BYTES = 1_048_576;

// A cart as the service reads it: its bytes, their text, BOM included, its layout, and its code, the lines of __lua__
// joined by a line feed, as the keeping in step gives it to settled.
interface CartRead { bytes: Uint8Array; text: string; layout: P8Layout; code: string }

// The bytes of a cart file, or undefined where it cannot be read or is larger than any cart. A symbolic link to a file is
// a file.
async function cartBytes(cart: vscode.Uri): Promise<Uint8Array | undefined> {
  try {
    const stat = await vscode.workspace.fs.stat(cart);
    return (stat.type & vscode.FileType.File) !== 0 && stat.size <= MAX_BYTES ? await vscode.workspace.fs.readFile(cart) : undefined;
  } catch {
    return undefined;
  }
}

// Whether the layout is a cart's with __lua__.
const hasLua = (layout: P8Layout | undefined): layout is P8Layout => layout !== undefined && layout.sections.some(section => section.name === 'lua');

// Whether no byte is 0x80 or more.
function plain(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) if (bytes[i] >= 0x80) return false;
  return true;
}

// The cart of the bytes where they are exact UTF-8, which decoding and encoding again gives back, and its text has
// __lua__ (m7 Call 14). The BOM is kept in the text, so that a write gives it back.
function cartOf(bytes: Uint8Array): CartRead | undefined {
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  if (!sameBytes(new TextEncoder().encode(text), bytes)) return undefined;
  const layout = layoutOf(text);
  return hasLua(layout) ? { bytes, text, layout, code: luaCode(text, layout) } : undefined;
}

// The text of the cart with each line of __lua__ replaced by the line of the code at its place; every other character,
// every line break and a BOM stay.
function withCode({ text, layout }: CartRead, code: string): string {
  const lines = code.split('\n');
  let out = '', at = 0;
  sectionRows(layout, 'lua').forEach((row, k) => {
    out += text.slice(at, layout.lines[row].start) + lines[k];
    at = layout.lines[row].end;
  });
  return out + text.slice(at);
}

// A character outside PICO-8's set is held as several bytes.
const holdsOutside = (code: string) => read(code).some(item => item.bytes.length > 1);

// Whether a document of the file has unsaved changes.
const unsaved = (key: string) =>
  vscode.workspace.textDocuments.some(document => document.isDirty && document.uri.scheme === 'file' && keyOf(document.uri.fsPath) === key);

// The text of carts after a save by PICO-8 (m7 Call 14). PICO-8 writes a character outside its set, as Chinese, as two
// to four of its own when it saves a cart. The service remembers the code of each cart that CartFiles knows and writes
// the characters that PICO-8 rewrote back into the file by itself, once for every cart when CartFiles finds it and
// WAIT_MS after the last change on disk of a cart that it knows. Its steps run one after the other. The code is
// remembered in the storage of the extension, the same in every window, and read there when it is needed.
export class TextRestore implements vscode.Disposable {
  private readonly folder: vscode.Uri;
  private steps: Promise<void>;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  // The carts left for the unsaved changes of a document, by path key.
  private readonly left = new Map<string, vscode.Uri>();
  private readonly subscriptions: vscode.Disposable[];
  private disposed = false;

  constructor(private readonly cartFiles: CartFiles, storage: vscode.Uri, private readonly log: Pick<vscode.LogOutputChannel, 'error'>) {
    this.folder = vscode.Uri.joinPath(storage, 'text');
    this.steps = this.prune().then(undefined, error => this.log.error(`The remembered texts in ${this.folder.fsPath} could not be pruned:`, error));
    this.subscriptions = [
      cartFiles.onDidFind(cart => this.queue(cart)),
      cartFiles.onDidChangeFile(file => {
        if (cartFiles.knows(file)) this.wait(file);
      }),
      // A revert of the document to the file leaves it without unsaved changes, and a document that closes holds none; a
      // save comes as a change on disk.
      vscode.workspace.onDidChangeTextDocument(({ document }) => {
        if (!document.isDirty) this.retry(document.uri);
      }),
      vscode.workspace.onDidCloseTextDocument(document => this.retry(document.uri)),
    ];
  }

  // Whether the restoration would leave the code of the cart as it is, for the keeping in step of its generated file
  // (m7 Calls 11 and 14): true where nothing is remembered. code: the cart's __lua__ lines joined by a line feed. It is
  // asked as a step, so that in this window it never reads the storage while a step writes it.
  readonly settled = (cart: vscode.Uri, code: string): Promise<boolean> => {
    const answer = this.steps.then(() => this.remembered(cart)).then(remembered => remembered === undefined || merge(remembered, code) === code);
    this.steps = answer.then(() => undefined, () => undefined);
    return answer;
  };

  dispose(): void {
    this.disposed = true;
    this.timers.forEach(timer => clearTimeout(timer));
    this.timers.clear();
    this.subscriptions.forEach(subscription => subscription.dispose());
  }

  // A cart left for the unsaved changes of a document of the file waits anew (m7 Call 14).
  private retry(document: vscode.Uri): void {
    const cart = document.scheme === 'file' ? this.left.get(keyOf(document.fsPath)) : undefined;
    if (cart !== undefined) this.wait(cart);
  }

  // The cart's one wait starts anew.
  private wait(cart: vscode.Uri): void {
    const key = keyOf(cart.fsPath);
    clearTimeout(this.timers.get(key));
    this.timers.set(key, setTimeout(() => {
      this.timers.delete(key);
      this.queue(cart);
    }, WAIT_MS));
  }

  // A step that fails, as a write of the cart, is logged, and the next change tries again.
  private queue(cart: vscode.Uri): void {
    this.steps = this.steps.then(() => this.step(cart)).then(undefined, error => {
      this.log.error(`The text of ${cart.fsPath} could not be restored after a save by PICO-8:`, error);
    });
  }

  // One step (m7 Call 14): the cart's code is merged with the code remembered. Where that changes it, the file is written
  // with the merged lines of __lua__; the step stops instead where a document of the file has unsaved changes, which
  // leaves the cart until that document has none, where the merge would change the bytes that PICO-8 holds, and where
  // the file is no longer what was read. The unsaved changes are asked about again after the second read, from where
  // nothing awaits before the write. Unless it stopped, it then remembers the merged code. Its own write comes back as a
  // change on disk, whose step finds nothing to change.
  // Bytes without one of 0x80 or more hold no character outside PICO-8's set and none that PICO-8 rewrote, so a cart of
  // them with __lua__ is forgotten at once, without a read of its code or of the storage, as a workspace may hold
  // thousands of carts, most of them plain ASCII. This changes no result: its merged code would be its code, which holds
  // no such character. Only the lines and sections of such a file are read, to leave a file without __lua__ as before.
  private async step(cart: vscode.Uri): Promise<void> {
    if (this.disposed || !this.cartFiles.knows(cart)) return;
    const key = keyOf(cart.fsPath);
    this.left.delete(key);
    const bytes = await cartBytes(cart);
    if (bytes === undefined) return;
    if (plain(bytes)) {
      if (hasLua(layoutOf(new TextDecoder().decode(bytes)))) await this.forget(cart);
      return;
    }
    const now = cartOf(bytes);
    if (now === undefined) return;
    const remembered = await this.remembered(cart);
    const merged = remembered === undefined ? now.code : merge(remembered, now.code);
    if (merged !== now.code) {
      if (this.leaves(key, cart) || !sameBytes(bytesOf(merged), bytesOf(now.code))) return;
      const again = await cartBytes(cart);
      if (again === undefined || !sameBytes(again, now.bytes) || this.disposed || this.leaves(key, cart)) return;
      await vscode.workspace.fs.writeFile(cart, new TextEncoder().encode(withCode(now, merged)));
    }
    await this.remember(cart, remembered, merged);
  }

  // Whether a document of the cart has unsaved changes, which leaves the cart until that document has none.
  private leaves(key: string, cart: vscode.Uri): boolean {
    if (!unsaved(key)) return false;
    this.left.set(key, cart);
    return true;
  }

  // The file in the storage of the cart's remembered code, named by the SHA-1 of its path key.
  private fileOf(cart: vscode.Uri): vscode.Uri {
    return vscode.Uri.joinPath(this.folder, `${createHash('sha1').update(keyOf(cart.fsPath)).digest('hex')}.lua`);
  }

  private async remembered(cart: vscode.Uri): Promise<string | undefined> {
    try {
      return new TextDecoder().decode(await vscode.workspace.fs.readFile(this.fileOf(cart)));
    } catch {
      return undefined;
    }
  }

  // The code is remembered where it holds a character outside PICO-8's set, else the cart is forgotten. The storage is
  // written only where its text changes, so that the time of change of its file is the time the cart's text last
  // changed, by which the texts kept are chosen. The storage never holds a text without such a character, so a read
  // that gave one caught a write of another window midway, and the file is left to it. A failure of the storage is
  // logged in its own words.
  private async remember(cart: vscode.Uri, remembered: string | undefined, code: string): Promise<void> {
    if (this.disposed) return;
    try {
      if (holdsOutside(code)) {
        if (code !== remembered) await vscode.workspace.fs.writeFile(this.fileOf(cart), new TextEncoder().encode(code));
      } else if (remembered !== undefined && holdsOutside(remembered)) await vscode.workspace.fs.delete(this.fileOf(cart));
    } catch (error) {
      this.log.error(`The text of ${cart.fsPath} could not be remembered:`, error);
    }
  }

  // The cart's remembered code is deleted, without a read of the storage. Whether the file is there is asked first, so
  // that a cart that has none, as most carts of a workspace, costs that one question and no delete. A delete that fails
  // is logged only where the file is still there afterwards, whatever the error, as which error a missing file gives is
  // VS Code's to choose, and another window may delete the file between the question and the delete.
  private async forget(cart: vscode.Uri): Promise<void> {
    if (this.disposed) return;
    const file = this.fileOf(cart), there = () => vscode.workspace.fs.stat(file).then(() => true, () => false);
    if (!await there()) return;
    try {
      await vscode.workspace.fs.delete(file);
    } catch (error) {
      if (await there()) this.log.error(`The text of ${cart.fsPath} could not be remembered:`, error);
    }
  }

  // At activation the folder is made where it does not exist yet, and the texts beyond the KEPT changed last are
  // deleted. A file that another window deletes meanwhile is passed over.
  private async prune(): Promise<void> {
    const fs = vscode.workspace.fs;
    await fs.createDirectory(this.folder);
    const files = (await fs.readDirectory(this.folder)).filter(([, type]) => (type & vscode.FileType.File) !== 0).map(([name]) => vscode.Uri.joinPath(this.folder, name));
    if (files.length <= KEPT) return;
    const changed = await Promise.all(files.map(file => fs.stat(file).then(stat => ({ file, time: stat.mtime }), () => undefined)));
    const latest = changed.filter(entry => entry !== undefined).sort((a, b) => b.time - a.time);
    for (const { file } of latest.slice(KEPT)) await fs.delete(file).then(undefined, () => undefined);
  }
}
