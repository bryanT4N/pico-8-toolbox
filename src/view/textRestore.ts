import * as vscode from 'vscode';
import { cartFormat } from '../cart/cart';
import type { P8Layout, SectionName } from '../cart/cart';
import { layoutOf, luaCode, sectionRows } from '../cart/p8';
import { fileInFolderOf, includeNames } from '../code/includes';
import { CartCodes, isSavedCode } from './cartCodes';
import { digestOf } from './cartDisk';
import type { CartDisk } from './cartDisk';
import { CartDocuments } from './cartDocuments';
import { isTextFile } from './cartFiles';
import type { CartFiles } from './cartFiles';
import { keyOf } from './codeReads';
import { IncludeMarks } from './includeMarks';

// How long the changes of a cart that VS Code reports stand still before it is read (m7 Call 14), how far apart two equal
// readings of a cart are that may just be written, and how long one is given that looks cut short (m7 flow Call 8).
const WAIT_MS = 300, STILL_MS = 8, CUT_MS = 100;
// What a look finds within so long after VS Code said that it saves the cart, or has saved it, VS Code has written.
const SAVE_MS = 1000;
// So many of the carts found when a window opens are read at the same time.
const AT_ONCE = 8;

// What the services that follow the text of the carts take of them.
export interface CartTexts {
  // A cart at hand as it stands on the disk once its text is restored: found, changed, or gone (bytes undefined).
  readonly onDidRead: vscode.Event<{ cart: vscode.Uri; bytes: Uint8Array | undefined }>;
  // The tool has put the line that includes the file into the cart (on), or has taken it out (m7 flow Call 9).
  included(cart: vscode.Uri, name: string, on: boolean): Promise<void>;
}

// A reading of a cart, with the digest of its bytes.
interface Reading { bytes: Uint8Array; id: string; digest: string }

// What the next look at a cart is to do. answers: a program may be writing the cart. anew: what is known of it has changed,
// so that it is worked also where it is as the last look left it.
interface Due { answers: boolean; anew: boolean }

interface Cart {
  readonly uri: vscode.Uri;
  readonly key: string;
  // Its looks, one after the other, and what the next one is to do, while that has not begun.
  looks: Promise<void>;
  due?: Due;
  // The wait after a change that VS Code reported.
  timer?: ReturnType<typeof setTimeout>;
  isFound?: boolean;
  // As the last look left it: the digest of its bytes, undefined where it could not be written; the id of its file; its
  // sections; the generated files that its #include lines name; and, where there are some, the keys of the carts that it
  // includes.
  done?: string;
  id?: string;
  sections: readonly SectionName[];
  files: readonly string[];
  shares: ReadonlySet<string>;
  // The digest of the bytes that onDidRead told last.
  told?: string;
}

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// The text of exact UTF-8, with its BOM, so that a write gives every byte back; undefined for other bytes.
function textOf(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}
// Each byte as a character, which costs a tenth of the above and tells the parts of a cart as well.
const latin1 = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).toString('latin1');
const sectionsOf = (layout: P8Layout | undefined) => layout?.sections.map(section => section.name) ?? [];

// The text of a cart with each line of __lua__ replaced by the line of the code at its place; every other character, every
// line break and a BOM stay.
function withCode(text: string, layout: P8Layout, code: string): string {
  const lines = code.split('\n');
  let out = '', at = 0;
  sectionRows(layout, 'lua').forEach((row, k) => {
    out += text.slice(at, layout.lines[row].start) + lines[k];
    at = layout.lines[row].end;
  });
  return out + text.slice(at);
}

// The one reader of the carts at hand (m7 flow Call 8). PICO-8 writes each character outside its set, as Chinese, as two to
// four of its own when it saves a cart, and it writes the cart that it loaded, without an #include line that came since.
// This service reads each cart that CartFiles knows when it is found and after each change on the disk, puts the text and
// the line back, and tells the cart as it then stands. An open cart is answered at once, within the time that VS Code takes
// to look at a changed file, so that its editor never shows what PICO-8 wrote. The looks at one cart run one after the
// other, and no cart waits for another but those found when the window opens, which can be thousands.
export class TextRestore implements CartTexts, vscode.Disposable {
  private readonly documents = new CartDocuments();
  private readonly codes: CartCodes;
  private readonly marks: IncludeMarks;
  private readonly carts = new Map<string, Cart>();
  // The carts with a generated file that include the cart of the key: it uses that file too.
  private readonly sharers = new Map<string, Set<Cart>>();
  // The carts found whose turn has not come, and how many are worked.
  private readonly found: Cart[] = [];
  private working = 0;
  // The carts that VS Code saves or has just saved.
  private readonly saves = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly subscriptions: vscode.Disposable[];
  private disposed = false;
  private readonly read = new vscode.EventEmitter<{ cart: vscode.Uri; bytes: Uint8Array | undefined }>();
  readonly onDidRead = this.read.event;
  // The service that keeps the generated files in step asks this of a code that it reads itself, until it goes by onDidRead
  // (m7 flow Call 6), which tells a code only once its text is back.
  readonly settled = async (_cart: vscode.Uri, _code: string): Promise<boolean> => true;

  constructor(private readonly cartFiles: CartFiles, private readonly disk: CartDisk, storage: vscode.Uri,
    private readonly log: Pick<vscode.LogOutputChannel, 'error'>) {
    this.codes = new CartCodes(disk, storage, log);
    this.marks = new IncludeMarks(this.documents, storage, log);
    const answer = (file: vscode.Uri) => {
      if (cartFiles.knows(file)) void this.look(this.cartOf(file), { answers: true });
    };
    // The search of the workspace, which may take seconds, has not come to the cart yet, or leaves it out.
    const opens = ({ uri }: vscode.TextDocument) => {
      if (cartFiles.knows(uri)) void this.look(this.cartOf(uri));
    };
    this.subscriptions = [
      this.marks,
      this.documents,
      this.read,
      cartFiles.onDidFind(file => this.finds(file)),
      cartFiles.onDidWrite(answer),
      cartFiles.onDidChangeFile(file => this.changes(file)),
      vscode.workspace.onDidOpenTextDocument(opens),
      // VS Code has read the file again, as after a change that no watch told, or has saved it.
      vscode.workspace.onDidChangeTextDocument(({ document }) => {
        if (!document.isDirty) answer(document.uri);
      }),
      vscode.workspace.onWillSaveTextDocument(({ document }) => this.noteSave(document.uri)),
      vscode.workspace.onDidSaveTextDocument(document => this.noteSave(document.uri)),
    ];
    vscode.workspace.textDocuments.forEach(opens);
  }

  dispose(): void {
    this.disposed = true;
    this.found.length = 0;
    this.carts.forEach(({ timer }) => clearTimeout(timer));
    this.saves.forEach(timer => clearTimeout(timer));
    this.subscriptions.forEach(subscription => subscription.dispose());
  }

  // Settles once the change is remembered, without waiting for the look at the cart, which tells it.
  async included(cart: vscode.Uri, name: string, on: boolean): Promise<void> {
    await this.marks.set(cart, name, on);
    if (this.cartFiles.knows(cart)) void this.look(this.cartOf(cart), { anew: true });
  }

  private cartOf(uri: vscode.Uri): Cart {
    const key = keyOf(uri.fsPath), cart = this.carts.get(key) ?? { uri, key, looks: Promise.resolve(), sections: [], files: [], shares: new Set<string>() };
    this.carts.set(key, cart);
    return cart;
  }

  // A cart that comes to hand again is told again. One that was told before the search of the workspace came to it is not.
  private finds(file: vscode.Uri): void {
    const cart = this.cartOf(file);
    if (cart.isFound) cart.told = undefined;
    cart.isFound = true;
    if (this.cartFiles.isOpen(file)) {
      void this.look(cart);
      return;
    }
    this.asks(cart);
    this.found.push(cart);
    if (this.working < AT_ONCE) this.codes.keepDuring(this.work());
  }

  private async work(): Promise<void> {
    this.working++;
    for (let cart = this.found.shift(); cart !== undefined; cart = this.found.shift()) await this.next(cart);
    this.working--;
  }

  // A cart that is new is answered as soon as an open one, since a developer who saves under another name runs that next.
  private changes(file: vscode.Uri): void {
    if (!this.cartFiles.knows(file)) return;
    const cart = this.cartOf(file), look = () => void this.look(cart, { answers: true });
    clearTimeout(cart.timer);
    if (cart.told === undefined) look();
    else cart.timer = setTimeout(look, WAIT_MS);
  }

  private noteSave(file: vscode.Uri): void {
    if (!this.cartFiles.knows(file)) return;
    const key = keyOf(file.fsPath);
    clearTimeout(this.saves.get(key));
    this.saves.set(key, setTimeout(() => this.saves.delete(key), SAVE_MS));
  }

  private look(cart: Cart, due: Partial<Due> = {}): Promise<void> {
    this.asks(cart, due);
    return this.next(cart);
  }

  // One look does what was asked since the last one began.
  private asks(cart: Cart, { answers = false, anew = false }: Partial<Due> = {}): void {
    cart.due = { answers: answers || cart.due?.answers === true, anew: anew || cart.due?.anew === true };
  }

  private next(cart: Cart): Promise<void> {
    return cart.looks = cart.looks.then(async () => {
      const due = cart.due;
      cart.due = undefined;
      if (due === undefined || this.disposed || !this.cartFiles.knows(cart.uri)) return;
      try {
        await this.step(cart, due);
      } catch (error) {
        this.log.error(`${cart.uri.fsPath} could not be read:`, error);
      }
    });
  }

  // One look. A cart that was written while it was worked, as by a second save, is worked again from the start, so that no
  // text is written over one that it was not made of. A write that fails is logged, and the next change tries again.
  private async step(cart: Cart, { answers, anew }: Due): Promise<void> {
    const wasRead = this.documents.reads(cart.uri);
    let reading = answers ? await this.still(cart) : await this.readingOf(cart);
    wasRead();
    for (;;) {
      if (this.disposed) return;
      if (reading === undefined) return this.goes(cart);
      if (reading.digest === cart.done && !anew) return this.tell(cart, reading.bytes, reading.digest);
      const { bytes, remember } = await this.restored(cart, reading), digest = bytes === reading.bytes ? reading.digest : digestOf(bytes);
      let isWritten = true;
      if (bytes !== reading.bytes) {
        await this.marks.writes(cart.uri, digest);
        const again: Reading | undefined = answers ? await this.readingOf(cart) : await this.still(cart, reading);
        if (this.disposed) return;
        if (again?.digest !== reading.digest) {
          reading = await this.still(cart, again);
          answers = true;
          continue;
        }
        isWritten = await this.disk.write(cart.uri.fsPath, bytes).then(() => true, error => {
          this.log.error(`The text of ${cart.uri.fsPath} could not be written back after a save by PICO-8:`, error);
          return false;
        });
      }
      if (this.disposed) return;
      cart.done = isWritten ? digest : undefined;
      cart.id = reading.id;
      this.tell(cart, bytes, digest);
      await remember?.();
      return;
    }
  }

  private async readingOf(cart: Cart): Promise<Reading | undefined> {
    const read = await this.disk.read(cart.uri.fsPath);
    return read === undefined ? undefined : { ...read, digest: digestOf(read.bytes) };
  }

  // The cart once two readings in a row are equal. One that looks cut short is given more time, and is then taken as it is.
  // first: a reading made just now.
  private async still(cart: Cart, first?: Reading): Promise<Reading | undefined> {
    let reading = first ?? await this.readingOf(cart), wait = STILL_MS, isGiven = false;
    for (;;) {
      await delay(wait);
      if (this.disposed) return undefined;
      const again = await this.readingOf(cart);
      if (again?.digest !== reading?.digest) wait = STILL_MS;
      else if (isGiven || !this.looksCut(cart, again)) return again;
      else {
        isGiven = true;
        wait = CUT_MS;
      }
      reading = again;
    }
  }

  // Whether more may come: no line break at the end, or a section missing that the cart had before. A cart that is gone can
  // be back at once, as git takes a file away before it puts another there.
  private looksCut(cart: Cart, reading: Reading | undefined): boolean {
    if (reading === undefined) return cart.told !== undefined;
    if (reading.bytes.at(-1) !== 0x0a) return true;
    if (cart.sections.length === 0) return false;
    const now = sectionsOf(layoutOf(latin1(reading.bytes)));
    return cart.sections.some(section => !now.includes(section));
  }

  private goes(cart: Cart): void {
    cart.done = cart.id = undefined;
    cart.sections = [];
    this.uses(cart, [], []);
    this.tell(cart, undefined, undefined);
  }

  private tell(cart: Cart, bytes: Uint8Array | undefined, digest: string | undefined): void {
    if (digest === cart.told) return;
    cart.told = digest;
    this.read.fire({ cart: cart.uri, bytes });
  }

  // The bytes that the cart is to have, with its #include line and its text back, and what is then to be remembered of it. A
  // cart of plain ASCII that names no generated file and has no mark, as most of a workspace are, costs only a look at its
  // bytes; one that is not exact UTF-8, or no cart, is left as it is.
  private async restored(cart: Cart, { bytes, id, digest }: Reading): Promise<{ bytes: Uint8Array; remember?: () => Promise<void> }> {
    // Another window can have put the line in since the cart was found here.
    const asks = this.cartFiles.isOpen(cart.uri) || (cart.done !== undefined && digest !== cart.done), hasMark = await this.marks.knows(cart.uri, asks);
    const text = hasMark || /[\x80-\xff]|\.text\.lua/i.test(latin1(bytes)) ? textOf(bytes) : undefined;
    const layout = text === undefined ? undefined : layoutOf(text);
    cart.sections = sectionsOf(layout);
    if (text === undefined || layout === undefined) {
      this.uses(cart, [], []);
      return { bytes };
    }
    const held = !hasMark ? text : await this.marks.held(cart.uri, text, {
      // VS Code writes the file that is there.
      id, digest, saved: isSavedCode(luaCode(text, layout).split('\n')), byEditor: this.saves.has(cart.key) && cart.id === id,
    });
    const names = /\.text\.lua/i.test(held) ? includeNames(held) : [];
    const pathsOf = (is: (name: string) => boolean) => names.filter(is).map(name => fileInFolderOf(cart.uri.fsPath, name, process.platform));
    this.uses(cart, pathsOf(isTextFile), pathsOf(name => cartFormat(name) === 'p8'));
    const files = this.filesOf(cart), heldLayout = held === text ? layout : layoutOf(held)!, code = luaCode(held, heldLayout);
    const { code: back, remember } = await this.codes.restored(cart.uri, code, files, this.documents.typedIn(cart.uri));
    const out = back === code ? held : withCode(held, heldLayout, back);
    return { bytes: out === text ? bytes : new TextEncoder().encode(out), remember };
  }

  // The generated files that count for the cart: those that it names, then those of the carts that include it.
  private filesOf(cart: Cart): string[] {
    const sharers = [...(this.sharers.get(cart.key) ?? [])].filter(({ uri }) => this.cartFiles.knows(uri));
    return [...new Set([cart, ...sharers].flatMap(({ files }) => files))];
  }

  // The cart names these generated files and includes these carts, which use those files too. A cart that comes to use a file
  // in this way is looked at anew, since its text can be judged from then on.
  private uses(cart: Cart, files: readonly string[], carts: readonly string[]): void {
    const shares = new Set(files.length === 0 ? [] : carts.map(keyOf));
    for (const key of cart.shares) if (!shares.has(key)) this.sharers.get(key)?.delete(cart);
    for (const key of shares) {
      const shared = this.carts.get(key), known = shared === undefined ? files : this.filesOf(shared);
      if (shared !== undefined && files.some(file => !known.includes(file))) void this.look(shared, { anew: true });
      this.sharers.set(key, (this.sharers.get(key) ?? new Set()).add(cart));
    }
    cart.files = files;
    cart.shares = shares;
    if (files.length > 0) this.cartFiles.watchPico8Folder();
  }
}
