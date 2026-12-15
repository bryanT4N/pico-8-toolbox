import * as vscode from 'vscode';
import { layoutOf, sectionRows } from '../cart/p8';
import { applyReplaces } from '../cart/write';
import type { TextReplace } from '../cart/write';
import type { IncludeChange } from '../cart/writeCheck';
import { includedFile, includeEdit, includeRemoval } from '../code/includes';
import { digestOf } from './cartDisk';
import type { FileState } from './cartDisk';
import type { CartDocuments, CartEdit } from './cartDocuments';
import { isCart, keyOf } from './cartFiles';
import { Shelf } from './shelf';

// Of as many carts the last change of the line is remembered.
const KEPT = 256;

// The last change that the tool made of the line of a cart that includes its generated file. cart: the cart's path key;
// name: the file as the line names it; on: the line was put in, else taken out; was: the name of the lines that the line was
// put in in the place of, as the tool renames the line of a copy whose fonts change, or that are taken out with it (m7 review
// F2); strings: those of the cart's code as it stood then, of which the file of that name keeps the characters while the mark
// holds (Ruling 14). id: that of the cart's file, once the change is on the disk. left: the digest of the cart as the tool or
// VS Code wrote it last, so that another window, which sees only that the cart was written, does not take that for a save by
// PICO-8.
interface Mark { cart: string; name: string; on: boolean; was?: string; strings?: readonly string[]; id?: string; left?: string }

// A cart as it was read. saved: PICO-8 can have written its code; byEditor: VS Code has just written it.
export interface Look extends FileState { saved: boolean; byEditor: boolean }

// The file that the cart's line named before the tool renamed it, by its path key, and the strings of the cart's code as it
// stood then.
export interface Renamed { file: string; strings: readonly string[] }

// undefined for a file that is not whole, as one that another window is writing.
function markOf(bytes: Uint8Array): Mark | undefined {
  try {
    const { cart, name, on, was, strings, id, left } = JSON.parse(new TextDecoder().decode(bytes));
    const isWhole = typeof cart === 'string' && typeof name === 'string' && typeof on === 'boolean'
      && [was, id, left].every(value => value === undefined || typeof value === 'string')
      && (strings === undefined || (Array.isArray(strings) && strings.every(text => typeof text === 'string')));
    return isWhole ? { cart, name, on, was, strings, id, left } : undefined;
  } catch {
    return undefined;
  }
}

// Whether a line of the cart's text includes the file of the mark, however it writes its name. A line counts by its own text,
// also where a comment or a string stands around it, as while `--[[` is typed above it.
function isLineOf(cart: vscode.Uri, line: string, { name }: Mark): boolean {
  const file = includedFile(cart.fsPath, name, process.platform), written = /^[ \t]*#include (.*)$/.exec(line)?.[1];
  const its = written === undefined ? undefined : includedFile(cart.fsPath, written, process.platform);
  return file !== undefined && its !== undefined && keyOf(its) === keyOf(file);
}

// The lines of the cart's text that include the file of the mark, by their indexes.
function linesOf(cart: vscode.Uri, text: string, mark: Mark): number[] {
  const layout = layoutOf(text);
  if (layout === undefined) return [];
  return sectionRows(layout, 'lua').filter(row => isLineOf(cart, text.slice(layout.lines[row].start, layout.lines[row].end), mark));
}

// The lines that the line of a mark took the place of, as those of a mark of their name.
const wasOf = (mark: Mark): Mark | undefined => (mark.was === undefined ? undefined : { ...mark, name: mark.was });

// The lines of the cart's text that the mark puts in or takes out, by their indexes: those of its name, and where it takes the
// line out, also those of the name that the line had before the tool renamed it.
function heldLines(cart: vscode.Uri, text: string, mark: Mark): number[] {
  const was = mark.on ? undefined : wasOf(mark);
  return [...linesOf(cart, text, mark), ...(was === undefined ? [] : linesOf(cart, text, was))];
}

// What the cart's line named before the tool renamed it, where the mark puts the renamed line in.
function renamedOf(mark: Mark | undefined): Renamed | undefined {
  const file = mark?.on === true && mark.was !== undefined ? includedFile(mark.cart, mark.was, process.platform) : undefined;
  return file === undefined || mark?.strings === undefined ? undefined : { file: keyOf(file), strings: mark.strings };
}

// The line of the mark put back into the cart's text: in the place of each line that it took the place of, where the text has
// one, else where the first font puts it.
function putIn(cart: vscode.Uri, text: string, mark: Mark): TextReplace[] {
  const was = wasOf(mark), lines = was === undefined ? [] : linesOf(cart, text, was);
  return lines.length > 0 ? lines.map(line => includeEdit(text, mark.name, line)) : [includeEdit(text, mark.name)];
}

// The #include line held against a PICO-8 that had the cart open before the tool changed the line (m7 flow Call 9). PICO-8
// keeps the cart that it loaded, and its next save writes that whole: the line of a first font would be gone, that of a last
// one back, and the line of a copy whose fonts changed would name the file of the other cart again (m7 review F2). So the
// last change is remembered for each cart, in the storage of the extension, until PICO-8 has written the cart with the line
// as the tool left it. What tells its older cart from a change that the developer wants:
// - PICO-8 writes a cart in place, as VS Code does, where git puts another file there, with another id (findings 49).
// - PICO-8 leaves no character outside its set in a code, so a code with one was written by an editor.
// - What the developer takes out or puts in themselves in VS Code is seen as an edit of the document. Another window learns
//   of it from the storage, which a save in VS Code waits for, so that the file is never written before (m7 flow Task 10).
export class IncludeMarks implements vscode.Disposable {
  private readonly shelf: Shelf;
  private readonly marks = new Map<string, Mark>();
  // The marks of the storage, read as the window begins; a save meanwhile waits for them.
  private readonly loaded: Promise<void>;
  private isLoaded = false;
  // What is asked of the storage, one after the other, so that a mark that ends never takes the next one with it; and the last
  // change of each cart's mark that is asked and not yet done.
  private steps: Promise<void> = Promise.resolve();
  private readonly asked = new Map<string, Promise<void>>();
  private readonly subscriptions: vscode.Disposable[];
  private readonly renames = new vscode.EventEmitter<string>();
  // The path key of a file that renamedFrom gives for a cart no longer, or now.
  readonly onDidChangeRenamed = this.renames.event;

  constructor(documents: CartDocuments, storage: vscode.Uri, log: Pick<vscode.LogOutputChannel, 'error'>) {
    this.shelf = new Shelf(storage, 'includes', KEPT, log);
    this.loaded = this.shelf.all().then(all => {
      for (const mark of all.map(markOf)) if (mark !== undefined && !this.marks.has(mark.cart)) this.keep(mark.cart, mark);
      this.isLoaded = true;
    });
    this.subscriptions = [
      documents.onDidEdit(edit => void this.loaded.then(() => this.edited(edit))),
      vscode.workspace.onWillSaveTextDocument(event => {
        const { uri } = event.document, key = keyOf(uri.fsPath);
        if (isCart(uri) && (!this.isLoaded || this.marks.has(key) || this.asked.has(key))) event.waitUntil(this.saves(uri, event.document.getText()));
      }),
    ];
  }

  dispose(): void {
    this.subscriptions.forEach(subscription => subscription.dispose());
    this.renames.dispose();
  }

  // The tool has changed the line in a document of the cart. The change counts once it is on the disk. It is remembered before
  // that, so that another window that looks at the saved cart knows it already (m7 flow Ruling 45). A PICO-8 that had the cart
  // before the tool renamed its line still has the line of the name before, and the code of then, which a later change of the
  // line keeps: it renames that line or takes it out as well.
  set(cart: vscode.Uri, name: string, on: boolean, was?: string, strings?: readonly string[]): Promise<void> {
    const key = keyOf(cart.fsPath), last = was === undefined ? this.marks.get(key) : undefined;
    return this.put({ cart: key, name, on, was: was ?? last?.was, strings: was === undefined ? last?.strings : strings });
  }

  // What the cart's line named before the tool renamed it, while the mark holds that change: PICO-8 may still run the cart with
  // that line and the code of then, so that the file keeps the characters of those strings until then (m7 review F2, Rulings 12
  // and 14).
  renamedFrom(cart: vscode.Uri): Renamed | undefined {
    return renamedOf(this.marks.get(keyOf(cart.fsPath)));
  }

  // Whether the cart has a mark. asks: also one that another window may have set since this one began.
  async knows(cart: vscode.Uri, asks: boolean): Promise<boolean> {
    await this.loaded;
    const key = keyOf(cart.fsPath);
    if (asks && !this.marks.has(key)) {
      const bytes = await this.stored(key), mark = bytes === undefined ? undefined : markOf(bytes);
      if (mark !== undefined && !this.marks.has(key)) this.keep(key, mark);
    }
    return this.marks.has(key);
  }

  // A document of the cart is about to be saved. What this window has to tell the storage of the line is there before VS Code
  // writes the file, so that another window that looks at the file then knows it, however soon (m7 flow Task 10): the end of the
  // mark where a person has taken the line out of the document or put it back, else the digest of what VS Code writes. Only an
  // edit ends the mark, as the text of a document can be PICO-8's older cart that VS Code has read, which the mark still holds.
  private async saves(cart: vscode.Uri, text: string): Promise<void> {
    await this.loaded;
    const key = keyOf(cart.fsPath);
    if (this.marks.has(key)) await this.writes(cart, digestOf(new TextEncoder().encode(text)));
    await this.asked.get(key);
  }

  // The tool, or VS Code, is about to write the cart with bytes of this digest.
  async writes(cart: vscode.Uri, digest: string): Promise<void> {
    const mark = this.marks.get(keyOf(cart.fsPath));
    if (mark !== undefined && mark.left !== digest) await this.put({ ...mark, left: digest });
  }

  // The change of the line that held made of the cart's text, as the check of the write knows it (m7 flow Task 10).
  change(cart: vscode.Uri): IncludeChange | undefined {
    const mark = this.marks.get(keyOf(cart.fsPath)), was = mark && wasOf(mark);
    if (mark === undefined) return undefined;
    const isLine = (line: string) => isLineOf(cart, line, mark) || (!mark.on && was !== undefined && isLineOf(cart, line, was));
    return { on: mark.on, isLine, ...(mark.on && was && { was: (line: string) => isLineOf(cart, line, was) }) };
  }

  // The text of the cart as it is to stand on the disk: with the change where PICO-8 has written its older cart over it, else
  // as given.
  async held(cart: vscode.Uri, text: string, look: Look): Promise<string> {
    const key = keyOf(cart.fsPath);
    for (;;) {
      const mark = this.marks.get(key);
      if (mark === undefined) return text;
      const lines = heldLines(cart, text, mark), isThere = (lines.length > 0) === mark.on, isSameFile = mark.id === look.id;
      if (isThere && (mark.id === undefined || (isSameFile && look.byEditor && mark.left !== look.digest))) {
        await this.put({ ...mark, id: look.id, left: look.digest });
        return text;
      }
      const byPico8 = look.saved && !look.byEditor && mark.left !== look.digest;
      if (mark.id === undefined || (isThere && isSameFile && !byPico8)) return text;
      // Another window can have made a later change, or know who wrote the cart, so the storage has the last word: two windows
      // that held opposite changes would write in turn for ever.
      const bytes = await this.stored(key), last = bytes === undefined ? undefined : markOf(bytes) ?? mark;
      if (last === undefined) {
        this.keep(key, undefined);
        return text;
      }
      if (JSON.stringify(last) !== JSON.stringify(mark)) {
        this.keep(key, last);
        continue;
      }
      if (!isThere && isSameFile && (look.saved || look.byEditor)) {
        return applyReplaces(text, mark.on ? putIn(cart, text, mark) : includeRemoval(text, lines));
      }
      await this.end(key);
      return text;
    }
  }

  // An edit that takes the line out again, or puts it in again, ends the mark at once, saved or not. Any other one says
  // nothing of the line, as in a document that VS Code has read while PICO-8's older cart was on the disk.
  private edited({ cart, before, after }: CartEdit): void {
    const mark = this.marks.get(keyOf(cart.fsPath));
    if (mark === undefined) return;
    const isThere = (text: string) => (heldLines(cart, text, mark).length > 0) === mark.on;
    if (!isThere(after) && isThere(before)) void this.end(mark.cart);
  }

  private stored(key: string): Promise<Uint8Array | undefined> {
    return this.steps.then(() => this.shelf.read(key));
  }

  private put({ cart, name, on, was, strings, id, left }: Mark): Promise<void> {
    const mark: Mark = { cart, name, on, was, strings, id, left };
    this.keep(cart, mark);
    return this.ask(cart, () => this.shelf.write(cart, new TextEncoder().encode(JSON.stringify(mark))));
  }

  private end(key: string): Promise<void> {
    this.keep(key, undefined);
    return this.ask(key, () => this.shelf.forget(key));
  }

  // Keeps the mark of the cart, or none, and tells of each file that renamedFrom gives for the cart no longer, or now, or with
  // other strings.
  private keep(key: string, mark: Mark | undefined): void {
    const was = renamedOf(this.marks.get(key)), now = renamedOf(mark);
    if (mark === undefined) this.marks.delete(key);
    else this.marks.set(key, mark);
    if (was?.file === now?.file && was?.strings === now?.strings) return;
    for (const file of new Set([was?.file, now?.file])) if (file !== undefined) this.renames.fire(file);
  }

  // The shelf never rejects.
  private ask(key: string, change: () => Promise<void>): Promise<void> {
    const step = this.steps = this.steps.then(change);
    this.asked.set(key, step);
    void step.then(() => { if (this.asked.get(key) === step) this.asked.delete(key); });
    return step;
  }
}
