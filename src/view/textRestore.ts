import * as vscode from 'vscode';
import { cartFormat } from '../cart/cart';
import type { P8Layout, SectionName } from '../cart/cart';
import { layoutOf, luaCode, sectionRows } from '../cart/p8';
import { savedSections } from '../cart/write';
import { allowsWrite } from '../cart/writeCheck';
import type { IncludeChange } from '../cart/writeCheck';
import { fileInFolderOf, includeNames } from '../code/includes';
import { CartCodes, isSavedCode } from './cartCodes';
import type { Restored } from './cartCodes';
import { digestOf } from './cartDisk';
import type { CartDisk, FileState } from './cartDisk';
import { CartDocuments } from './cartDocuments';
import { isTextFile, keyOf } from './cartFiles';
import type { CartFiles } from './cartFiles';
import { IncludeMarks } from './includeMarks';
import type { Renamed } from './includeMarks';
import { KeptVersions } from './keptVersions';
import type { KeptVersion, WriteBack } from './keptVersions';
import { delay } from './ownFiles';

// How long the changes of a cart that VS Code reports stand still before it is read (m7 Call 14), how far apart two equal
// readings of a cart are that may just be written, and how long one is given that looks cut short (m7 flow Call 8).
const WAIT_MS = 300, STILL_MS = 8, CUT_MS = 100;
// What a look finds within so long after VS Code said that it saves the cart, or has saved it, VS Code has written.
const SAVE_MS = 1000;
// So many of the carts that no document holds are worked at the same time.
const AT_ONCE = 8;

// What the services that follow the text of the carts take of them.
export interface CartTexts {
  // A cart at hand with its text restored, as it stands on the disk or, where it is held as it is or could not be written,
  // as it is to stand there: found, changed, saved in VS Code, or gone (bytes undefined).
  readonly onDidRead: vscode.Event<{ cart: vscode.Uri; bytes: Uint8Array | undefined }>;
  // The cart as onDidRead tells it, read now; undefined where it is gone or not at hand. Rejects where it cannot be read.
  read(cart: vscode.Uri): Promise<Uint8Array | undefined>;
  // The tool has put the line that includes the file into the document of the cart (on), or has taken it out (m7 flow Call 9);
  // was: it put it in the place of the lines that included the file of this name (m7 review F2), and strings: those of the cart's
  // code as it stood then (Ruling 14). To be awaited before the document is saved.
  included(cart: vscode.Uri, name: string, on: boolean, was?: string, strings?: readonly string[]): Promise<void>;
  // The file that the cart's line named before the tool renamed it, and the strings of the cart's code then, while that change
  // is held against a PICO-8 that may still run the cart with that line (m7 review F2, Rulings 12 and 14); and the path key of
  // each file that it gives so for a cart no longer, or now, or with other strings.
  renamedFrom(cart: vscode.Uri): Renamed | undefined;
  readonly onDidChangeRenamed: vscode.Event<string>;
}

// A cart as it was read, or as it is to be.
interface Reading extends FileState { bytes: Uint8Array }

// What the next look at a cart is to do. answers: a program may be writing the cart. anew: what is known of it has changed, so
// that it is worked also where it is as the last look left it. readers: those who wait for the cart as that look tells it.
interface Due { answers: boolean; anew: boolean; readers: Reader[] }
interface Reader { resolve(bytes: Uint8Array | undefined): void; reject(error: unknown): void }

// What a look makes of a cart: the cart as it is to be; rest: that is what is known at once, and more may come of this;
// include: its #include line was put in or taken out so; file and remember as in Restored.
interface Outcome extends Partial<Pick<Restored, 'file' | 'remember'>> { cart: Reading; rest?(): Promise<Outcome>; include?: IncludeChange }

// A version kept of a cart whose write was cut off, and whose file another program has changed since.
export interface CutWrite { cart: vscode.Uri; version: KeptVersion }

interface Cart {
  readonly uri: vscode.Uri;
  readonly key: string;
  // Its looks, one after the other, and what the next one is to do, while that has not begun.
  looks: Promise<void>;
  due?: Due;
  // The wait after a change that VS Code reported.
  timer?: ReturnType<typeof setTimeout>;
  isFound?: boolean;
  // Its file as the last look left it, and whether it is as it is to be there: not where it could not be written, or where it
  // stays, as what git put there.
  file?: FileState;
  isDone?: boolean;
  // As the last look left it: its sections, of an open cart those that PICO-8 writes of it; the generated files that its
  // #include lines name; and, where there are some, the keys of the carts that it includes.
  sections: readonly SectionName[];
  files: readonly string[];
  shares: ReadonlySet<string>;
  // The digest of the bytes that onDidRead told last, and whether VS Code has saved the cart since.
  told?: string;
  isSaved?: boolean;
  // The lines of its code that are not ASCII: those that the file held at the looks since a document held the cart, undefined
  // before the first of these looks and empty where a reading found no cart; and those that VS Code saved before any look had
  // found them.
  seen?: Set<string>;
  readonly typed: Set<string>;
  // The reading of the look whose write met another program's hold, which writes no more; and what was said of the bytes of
  // the last write-back that was refused or met such a hold, which is said once for them.
  busy?: Reading;
  said?: { digest: string; kinds: Set<'refused' | 'busy'> };
}
// The lines that are not ASCII, without the space around them: one that is indented later is the same.
const notAscii = (text: string) => text.split(/\r\n|\r|\n/).filter(line => /[^\0-\x7f]/.test(line)).map(line => line.trim());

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
// This service reads each cart that CartFiles knows when it is found and after each change on the disk, and tells it with the
// text and the line back. It writes them into the file where a document holds the cart, where the line was put in or taken
// out, where PICO-8 has saved over the file, and where git does not track it; any other cart is told and left as it is
// (Rulings 47, 54 and 64). An open cart is answered at once, within the time that VS Code takes to look at a changed file, so
// that its editor never shows what PICO-8 wrote. The looks at one cart run one after the other, and no open cart waits for
// another; the others are worked eight at a time, as a window can open on thousands, and git can change as many at once.
// Every write keeps the version that it replaces, is checked against the reading that its text was made of, and is flushed; a
// write that was cut off is put back before the next look at its cart (m7 flow Rulings 75 and 83).
export class TextRestore implements CartTexts, vscode.Disposable {
  private readonly documents = new CartDocuments();
  private readonly codes: CartCodes;
  private readonly marks: IncludeMarks;
  private readonly kept: KeptVersions;
  private readonly carts = new Map<string, Cart>();
  // The carts with a generated file that include the cart of the key: it uses that file too.
  private readonly sharers = new Map<string, Set<Cart>>();
  // The carts that no document holds whose turn has not come, and how many are worked.
  private readonly queue: Cart[] = [];
  private working = 0;
  // The carts that VS Code saves or has just saved.
  private readonly saves = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly subscriptions: vscode.Disposable[];
  private disposed = false;
  private readonly tells = new vscode.EventEmitter<{ cart: vscode.Uri; bytes: Uint8Array | undefined }>();
  readonly onDidRead = this.tells.event;
  private readonly cuts = new vscode.EventEmitter<CutWrite>();
  // Told once, in one window, for the person to compare the cart with the version.
  readonly onDidCut = this.cuts.event;
  readonly onDidChangeRenamed: vscode.Event<string>;

  constructor(private readonly cartFiles: CartFiles, private readonly disk: CartDisk, storage: vscode.Uri,
    private readonly log: Pick<vscode.LogOutputChannel, 'error' | 'warn'>) {
    this.codes = new CartCodes(disk, storage, log);
    this.marks = new IncludeMarks(this.documents, storage, log);
    this.onDidChangeRenamed = this.marks.onDidChangeRenamed;
    this.kept = new KeptVersions(disk, vscode.Uri.joinPath(storage, 'kept').fsPath, log, (cart, version) => {
      if (!this.disposed) this.cuts.fire({ cart: vscode.Uri.file(cart), version });
    });
    // The carts at hand that were put back are looked at anew, as after a save by PICO-8.
    void this.kept.settleAll().then(carts => {
      for (const cart of carts.map(file => vscode.Uri.file(file))) if (!this.disposed && cartFiles.knows(cart)) this.ask(this.cartOf(cart), { answers: true, anew: true });
    }, error => log.error('The writes of carts that were cut off could not be looked for:', error));
    const answer = (file: vscode.Uri) => {
      if (cartFiles.knows(file)) this.ask(this.cartOf(file), { answers: true });
    };
    // The search of the workspace, which may take seconds, has not come to the cart yet, or leaves it out. cartFiles may hear of
    // the document after this.
    const opens = ({ uri }: vscode.TextDocument) => {
      if (cartFiles.knows(uri)) this.now(this.cartOf(uri));
    };
    this.subscriptions = [
      this.marks,
      this.documents,
      this.tells,
      this.cuts,
      cartFiles.onDidFind(file => this.finds(file)),
      cartFiles.onDidWrite(answer),
      cartFiles.onDidChangeFile(file => this.changes(file)),
      vscode.workspace.onDidOpenTextDocument(opens),
      // VS Code has read the file again, as after a change that no watch told, or has saved it.
      vscode.workspace.onDidChangeTextDocument(({ document }) => {
        if (!document.isDirty) answer(document.uri);
      }),
      vscode.workspace.onWillSaveTextDocument(({ document }) => this.willSave(document)),
      vscode.workspace.onDidSaveTextDocument(({ uri }) => {
        if (!cartFiles.knows(uri)) return;
        this.noteSave(uri);
        this.cartOf(uri).isSaved = true;
        answer(uri);
      }),
    ];
    vscode.workspace.textDocuments.forEach(opens);
  }

  dispose(): void {
    this.disposed = true;
    this.queue.length = 0;
    this.carts.forEach(({ timer }) => clearTimeout(timer));
    this.saves.forEach(timer => clearTimeout(timer));
    this.subscriptions.forEach(subscription => subscription.dispose());
  }

  // By a look of its own, which waits for no other cart.
  async read(uri: vscode.Uri): Promise<Uint8Array | undefined> {
    if (!this.cartFiles.knows(uri)) return undefined;
    const cart = this.cartOf(uri);
    return new Promise((resolve, reject) => this.now(cart, { answers: true, readers: [{ resolve, reject }] }));
  }

  // Settles once the change is remembered, without waiting for the look at the cart, which tells it.
  async included(cart: vscode.Uri, name: string, on: boolean, was?: string, strings?: readonly string[]): Promise<void> {
    await this.marks.set(cart, name, on, was, strings);
    if (this.cartFiles.knows(cart)) this.ask(this.cartOf(cart), { anew: true });
  }

  renamedFrom(cart: vscode.Uri): Renamed | undefined {
    return this.marks.renamedFrom(cart);
  }

  // The versions that the tool's writes replaced of the cart, the one kept last first (m7 flow Task 10).
  versions(cart: vscode.Uri): Promise<KeptVersion[]> {
    return this.kept.versions(cart.fsPath);
  }

  keptBytes(version: string): Promise<Uint8Array | undefined> {
    return this.kept.bytesOf(version);
  }

  // Writes the version over the cart, after the looks at it so far, as another program's save, and looks at it as after a save
  // by PICO-8. false where the version or the cart is gone, or the cart could not be written; an error goes to the log too.
  async restoreKept(uri: vscode.Uri, version: string): Promise<boolean> {
    const restore = () => this.kept.restore(uri.fsPath, version).catch(error => {
      this.log.error(`${uri.fsPath} could not be written back as it was in the version that was chosen:`, error);
      return false;
    });
    if (!this.cartFiles.knows(uri)) return restore();
    const cart = this.cartOf(uri);
    let isDone = false;
    await (cart.looks = cart.looks.then(async () => { isDone = await restore(); }));
    this.now(cart, { answers: true, anew: true });
    return isDone;
  }

  private cartOf(uri: vscode.Uri): Cart {
    const key = keyOf(uri.fsPath);
    const cart = this.carts.get(key) ?? { uri, key, looks: Promise.resolve(), sections: [], files: [], shares: new Set<string>(), typed: new Set<string>() };
    this.carts.set(key, cart);
    return cart;
  }

  // A cart that comes to hand again is told again. One that was told before the search of the workspace came to it is not.
  private finds(file: vscode.Uri): void {
    const cart = this.cartOf(file);
    if (cart.isFound) cart.told = undefined;
    cart.isFound = true;
    this.ask(cart);
  }

  // A cart that is new is answered as soon as an open one, since a developer who saves under another name runs that next.
  private changes(file: vscode.Uri): void {
    if (!this.cartFiles.knows(file)) return;
    const cart = this.cartOf(file);
    clearTimeout(cart.timer);
    if (cart.told === undefined) this.ask(cart, { answers: true });
    else cart.timer = setTimeout(() => this.ask(cart, { answers: this.cartFiles.isOpen(file) }), WAIT_MS);
  }

  private noteSave(file: vscode.Uri): void {
    const key = keyOf(file.fsPath);
    clearTimeout(this.saves.get(key));
    this.saves.set(key, setTimeout(() => this.saves.delete(key), SAVE_MS));
  }

  // A line that VS Code saves and that the file held at no look before was typed there (m7 flow Ruling 46). One that was cut and
  // is pasted after a save was held. A cart that was not looked at yet has none; in one that was found empty, as New File and
  // Save As make it, every line is typed (Ruling 58).
  private willSave(document: vscode.TextDocument): void {
    if (!this.cartFiles.knows(document.uri)) return;
    this.noteSave(document.uri);
    const { seen, typed } = this.cartOf(document.uri);
    if (seen !== undefined) for (const line of notAscii(document.getText())) if (!seen.has(line)) typed.add(line);
  }

  // One look does what was asked since the last one began.
  private owes(cart: Cart, { answers = false, anew = false, readers = [] }: Partial<Due>): void {
    const due = cart.due ?? { answers: false, anew: false, readers: [] };
    cart.due = { answers: answers || due.answers, anew: anew || due.anew, readers: [...due.readers, ...readers] };
  }

  private now(cart: Cart, due: Partial<Due> = {}): void {
    this.owes(cart, due);
    void this.next(cart);
  }

  private ask(cart: Cart, due: Partial<Due> = {}): void {
    if (this.cartFiles.isOpen(cart.uri)) return this.now(cart, due);
    this.owes(cart, due);
    this.queue.push(cart);
    if (this.working < AT_ONCE) this.codes.keepDuring(this.work());
  }

  private async work(): Promise<void> {
    this.working++;
    for (let cart = this.queue.shift(); cart !== undefined; cart = this.queue.shift()) await this.next(cart);
    this.working--;
  }

  // The looks of a cart keep nothing of it, so its bytes go with those who read them.
  private next(cart: Cart): Promise<void> {
    return cart.looks = cart.looks.then(async () => {
      const due = cart.due;
      if (due === undefined) return;
      cart.due = undefined;
      try {
        const bytes = this.disposed || !this.cartFiles.knows(cart.uri) ? undefined : await this.step(cart, due);
        due.readers.forEach(({ resolve }) => resolve(bytes));
      } catch (error) {
        this.log.error(`${cart.uri.fsPath} could not be read:`, error);
        due.readers.forEach(({ reject }) => reject(error));
      }
    });
  }

  // One look, which gives the cart as it tells it. A cart that was written while it was worked, as by a second save, is worked
  // again from the start, so that no text is written over one that it was not made of. A write that fails is logged, and the
  // next change tries again. The writes of the cart that were cut off are looked for beside its first reading, and one that
  // was put back as it was before makes the look read again, as after a save by PICO-8 (m7 flow Task 10, Ruling 83).
  private async step(cart: Cart, due: Due): Promise<Uint8Array | undefined> {
    const wasRead = this.documents.reads(cart.uri), settled = this.kept.settle(cart.uri.fsPath).catch(error => {
      this.log.error(`The writes of ${cart.uri.fsPath} that were cut off could not be looked for:`, error);
      return false;
    });
    const [isBack, first] = await Promise.all([settled, this.firstReading(cart, due.answers)]);
    let answers = isBack || due.answers, reading = isBack ? await this.firstReading(cart, true) : first;
    const anew = isBack || due.anew;
    wasRead();
    while (!this.disposed) {
      if (reading === undefined) return this.goes(cart);
      if (!anew && this.isAsLeft(cart, reading)) {
        if (this.cartFiles.isOpen(cart.uri)) this.leaves(cart, textOf(reading.bytes));
        return this.tell(cart, reading);
      }
      let outcome = await this.restored(cart, reading), file: Reading | undefined = reading;
      // An open cart gets what is known at once before VS Code looks at the file. The change of the #include line is one of
      // the reading, which the write of what comes later finds made.
      if (outcome.rest !== undefined && this.cartFiles.isOpen(cart.uri)) file = await this.put(cart, file, outcome.cart, answers, outcome.include);
      if (outcome.rest !== undefined && file !== undefined) outcome = await outcome.rest();
      const stays = await this.stays(cart, reading, outcome);
      // Where the write locks, a reading that it needs no write of is told only once it stands still, so that the follow never
      // takes up a part of a save. One that has changed meanwhile is looked at at once, as the rest of a save needs a write.
      if (this.disk.locks && answers && file === reading && (stays || outcome.cart.digest === reading.digest)) {
        const still = await this.still(cart, reading, true);
        if (still?.digest !== reading.digest) {
          reading = still;
          continue;
        }
      }
      if (file !== undefined && !stays) file = await this.put(cart, file, outcome.cart, answers, file === reading ? outcome.include : undefined);
      if (file !== undefined) {
        cart.isDone = file.digest === outcome.cart.digest;
        if (cart.isDone || stays) cart.file = { id: file.id, digest: file.digest };
        this.tell(cart, outcome.cart);
        await outcome.remember?.(cart.isDone || stays ? cart.file : undefined);
        return outcome.cart.bytes;
      }
      reading = await this.firstReading(cart, true);
      answers = true;
    }
    return undefined;
  }

  // The reading that a look starts from. Where a program may be writing the cart it is one that stands still, but where the
  // write locks the cart: the write compares under the lock what is on the disk with the reading, so that one made while PICO-8
  // still wrote is written over by nothing, and the look begins again (m7 flow Ruling 83).
  private firstReading(cart: Cart, answers: boolean): Promise<Reading | undefined> {
    return answers && !this.disk.locks ? this.still(cart) : this.readingOf(cart);
  }

  // Whether nothing has happened to the cart since the last look, which left it as it is to be.
  private isAsLeft(cart: Cart, { id, digest }: Reading): boolean {
    return cart.isDone === true && cart.file?.id === id && cart.file.digest === digest && (cart.seen !== undefined || !this.cartFiles.isOpen(cart.uri));
  }

  // Whether the file stays as it is although its text could come back (m7 flow Rulings 47, 54 and 64). PICO-8 saves a cart in
  // place, while git puts another file there, and would count a cart that it tracks and that is written then as changed by the
  // developer, and refuse the next change of branch or pull; a new file tells nothing of who made it, git or PICO-8's save under
  // another name. So what no document holds and git tracks is written only where PICO-8 has saved over the file that a look
  // left, in this window or one before: the same id with other bytes. git is asked last, and only where the text would change.
  // Where git is still writing the repository, or did not answer in time, the cart stays for now and is looked at again once git
  // is done, which takes no place among the carts that are worked meanwhile (Ruling 71).
  private async stays(cart: Cart, { id, digest }: Reading, { cart: next, file, include }: Outcome): Promise<boolean> {
    if (include !== undefined || next.digest === digest || this.cartFiles.isOpen(cart.uri)) return false;
    const left = cart.file ?? file;
    if (left !== undefined && left.id === id && left.digest !== digest) return false;
    const tracked = await this.disk.tracks(cart.uri.fsPath);
    if (typeof tracked !== 'boolean') void tracked.again.then(() => { if (!this.disposed) this.ask(cart); });
    return tracked !== false;
  }

  // Writes the cart as it is to be over the file, the reading that it was made of, and gives the file as it is then, the same
  // where nothing was written; undefined where it has changed since that reading. The write keeps the version that it
  // replaces, and is checked against the reading before the cart is locked: it may change no more than the characters that a
  // line shows for the bytes that PICO-8 holds, and the #include line where include says so (m7 flow Task 10). The lock then
  // finds the file the same as the reading, or nothing is written. Where the write does not lock, a reading that answers no
  // change waits until the cart stands still, as before.
  private async put(cart: Cart, file: Reading, next: Reading, answers: boolean, include?: IncludeChange): Promise<Reading | undefined> {
    if (next.digest === file.digest || cart.busy === file) return file;
    await this.marks.writes(cart.uri, next.digest);
    const was = this.disk.locks || answers ? file : await this.still(cart, file);
    if (this.disposed || was === undefined || was.digest !== file.digest) return undefined;
    let written: WriteBack;
    try {
      written = await this.kept.write(cart.uri.fsPath, was.bytes, next.bytes, current => allowsWrite(current, next.bytes, include));
    } catch (error) {
      this.log.error(`The text of ${cart.uri.fsPath} could not be written back after a save by PICO-8:`, error);
      return file;
    }
    if (written === 'busy') cart.busy = file;
    if (written === 'refused' || written === 'busy') this.says(cart, file, written);
    return written === 'changed' ? undefined : written === 'written' ? next : file;
  }

  // A write-back that the check refused, or that met another program's hold of the cart, is told once for the bytes that it was
  // made of, however often it is tried (m7 flow Ruling 83).
  private says(cart: Cart, { digest }: Reading, kind: 'refused' | 'busy'): void {
    if (cart.said?.digest !== digest) cart.said = { digest, kinds: new Set() };
    if (cart.said.kinds.has(kind)) return;
    cart.said.kinds.add(kind);
    const { fsPath } = cart.uri;
    this.log.error(kind === 'refused' ? `The text of ${fsPath} was not written back: it differs from the file in more than the characters that PICO-8 rewrote.`
      : `The text of ${fsPath} could not be written back after a save by PICO-8: another program kept the file open.`);
  }

  // An open cart that a reading finds without a cart in it, as the empty file that New File or Save As makes, has seen nothing yet,
  // so that what is saved into it first was typed there (m7 flow Ruling 58), also where the save comes before the look is over.
  private async readingOf(cart: Cart): Promise<Reading | undefined> {
    const read = await this.disk.read(cart.uri.fsPath);
    if (read === undefined) return undefined;
    if (cart.seen === undefined && this.cartFiles.isOpen(cart.uri) && layoutOf(latin1(read.bytes)) === undefined) cart.seen = new Set();
    return { ...read, digest: digestOf(read.bytes) };
  }

  // The cart once two readings in a row are equal. One that looks cut short is given more time, and is then taken as it is.
  // first: what a reading made just now gave. isEager: the first reading of a cart that is there and is not first is given
  // as it is.
  private async still(cart: Cart, first?: FileState, isEager = false): Promise<Reading | undefined> {
    let last = first ?? await this.readingOf(cart), wait = STILL_MS, isGiven = false;
    for (;;) {
      await delay(wait);
      if (this.disposed) return undefined;
      const again = await this.readingOf(cart);
      if (isEager && again !== undefined && again.digest !== last?.digest) return again;
      if (again?.digest !== last?.digest) wait = STILL_MS;
      else if (isGiven || !this.looksCut(cart, again)) return again;
      else {
        isGiven = true;
        wait = CUT_MS;
      }
      last = again;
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

  private goes(cart: Cart): undefined {
    cart.file = cart.isDone = undefined;
    cart.sections = [];
    this.uses(cart, [], []);
    this.tell(cart, undefined);
    return undefined;
  }

  private tell(cart: Cart, now: Reading | undefined): Uint8Array | undefined {
    if (now?.digest !== cart.told || cart.isSaved) {
      cart.told = now?.digest;
      cart.isSaved = false;
      this.tells.fire({ cart: cart.uri, bytes: now?.bytes });
    }
    return now?.bytes;
  }

  // The cart as it is to be, with its #include line and its text back. A cart of plain ASCII that names no generated file and has
  // no mark, as most of a workspace are, costs only a look at its bytes; one that is not exact UTF-8, or no cart, is left as it
  // is.
  private async restored(cart: Cart, reading: Reading): Promise<Outcome> {
    const { bytes, id, digest } = reading, isOpen = this.cartFiles.isOpen(cart.uri);
    // Another window can have put the line in since the cart was found here.
    const hasMark = await this.marks.knows(cart.uri, isOpen || (cart.file !== undefined && digest !== cart.file.digest));
    const text = hasMark || isOpen || /[\x80-\xff]|\.text\.lua/i.test(latin1(bytes)) ? textOf(bytes) : undefined;
    const layout = text === undefined ? undefined : layoutOf(text);
    this.leaves(cart, text, layout);
    if (text === undefined || layout === undefined) {
      this.uses(cart, [], []);
      return { cart: reading };
    }
    const code = luaCode(text, layout);
    this.sees(cart, code);
    const held = !hasMark ? text : await this.marks.held(cart.uri, text, {
      id, digest, saved: isSavedCode(code.split('\n')), byEditor: this.saves.has(cart.key),
    });
    const include = held === text ? undefined : this.marks.change(cart.uri);
    const names = /\.text\.lua/i.test(held) ? includeNames(held) : [];
    const pathsOf = (is: (name: string) => boolean) => names.filter(is).map(name => fileInFolderOf(cart.uri.fsPath, name, process.platform));
    this.uses(cart, pathsOf(isTextFile), pathsOf(name => cartFormat(name) === 'p8'));
    const heldLayout = held === text ? layout : layoutOf(held)!, heldCode = held === text ? code : luaCode(held, heldLayout);
    const made = (back: string): Reading => {
      const out = back === heldCode ? held : withCode(held, heldLayout, back);
      if (out === text) return reading;
      const its = new TextEncoder().encode(out);
      return { bytes: its, id, digest: digestOf(its) };
    };
    const last = ({ code: back, file, remember }: Restored): Outcome => {
      this.sees(cart, back);
      return {
        cart: made(back), file, include,
        remember: async left => {
          await remember(left);
          if (isOpen) void this.codes.readAhead(back);
        },
      };
    };
    const first = await this.codes.restored(cart.uri, heldCode, this.filesOf(cart), cart.typed);
    return 'rest' in first ? { cart: made(first.code), include, rest: async () => last(await first.rest()) } : last(first);
  }

  // The sections that the look leaves, of an open cart those that PICO-8 writes of it. PICO-8 writes no section that holds only
  // what a blank cart holds, so its first save of a cart opened as another editor wrote it would else look cut short and wait,
  // also where a look while the cart was closed left it as it is (m7 flow Rulings 68 and 73).
  private leaves(cart: Cart, text: string | undefined, layout = text === undefined ? undefined : layoutOf(text)): void {
    cart.sections = this.cartFiles.isOpen(cart.uri) && text !== undefined && layout !== undefined ? savedSections(text, layout) : sectionsOf(layout);
  }

  private sees(cart: Cart, code: string): void {
    if (cart.seen === undefined && !this.cartFiles.isOpen(cart.uri)) return;
    cart.seen ??= new Set();
    for (const line of notAscii(code)) cart.seen.add(line);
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
      if (shared !== undefined && files.some(file => !known.includes(file))) this.ask(shared, { anew: true });
      this.sharers.set(key, (this.sharers.get(key) ?? new Set()).add(cart));
    }
    cart.files = files;
    cart.shares = shares;
    if (files.length > 0) this.cartFiles.watchPico8Folder();
  }
}
