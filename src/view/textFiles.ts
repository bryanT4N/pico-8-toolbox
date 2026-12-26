import * as path from 'path';
import * as vscode from 'vscode';
import { roomIn } from '../cart/blank';
import { place } from '../cart/runs';
import type { Run } from '../cart/runs';
import type { EditRefusal } from '../cart/refusal';
import { CODE_BYTES, CODE_CHARACTERS, CODE_TOKENS } from '../text/codeSize';
import { isOver, oneText, sizeBeside, sizePacked, sizeWithData, textsOf } from '../text/fileTexts';
import type { CodeSize, Content, FileTexts, Sized } from '../text/fileTexts';
import { dataFilesOf, formOf } from '../text/forms';
import { FONT_CODES, isDataName, isDataOf, recordLine } from '../text/generated';
import type { TextRecord } from '../text/generated';
import { moreText } from '../text/moreText';
import { keyOf } from './cartFiles';
import type { CartFiles } from './cartFiles';
import { FontChanges } from './fontChanges';
import type { FontChange, FontRefused } from './fontChanges';
import type { FontStore, FoundFont } from './fontStore';
import { asItStands, GeneratedFiles, isBlank, isByHand, isFree, isThere, sweep, textsAt } from './generatedFiles';
import type { KeptFile, Work } from './generatedFiles';
import type { TextFault, TextFileShown, TextFontShown, TextOver, TextRoomShown, TextShown } from './protocol';
import { aloneIn, decoded, documentOf, sizeIn, textAt, TextCarts, tokensIn } from './textCarts';
import type { CartUse, Code, TextCart } from './textCarts';
import type { CartTexts } from './textRestore';
import { faultsOf, TextSources } from './textSources';

export type { FontChange, FontRefused } from './fontChanges';

// What the follow keeps of a generated file between its steps (m7 Call 11). worked: the text that it worked out at its last
// step; own: the text of the file that it counts as its own, its last write or the text that it last found in step, whichever
// came later, and none where it left something there that it would write otherwise (m7 flow Call 6); replaced: the texts of the
// file that it has replaced since worked last changed; logged: whether it has logged a leaving since it last found the file in
// step.
export interface Followed { worked: string; own: string | undefined; replaced: readonly string[]; logged: boolean }

// What a step of the follow does with the text that it works out and the file's text, and what it keeps of the file then, from
// what it kept before, last (m7 Call 11). While the text that it works out stands, it replaces a text of the file that is
// neither its own last write nor the text it last found in step once and not a second time: where a text that it has replaced
// comes back, it leaves the file, and logs that once until it finds the file in step again. A file found in step holds the text
// that the follow would write, so it counts as the follow's own, as after its own write, whether this window wrote it or found
// it so, as after a clone. What tells a second writer, as a second window with another version of a font, from a change of the
// code is that the same text comes back, whatever the time between. write: the step writes text, and keeps followed only once
// it has; log: the step logs the leaving.
export function writeOrLeave(last: Followed | undefined, text: string, file: string): { followed: Followed; write: boolean; log: boolean } {
  const kept: Followed = { worked: text, own: last?.own, replaced: last?.worked === text ? last.replaced : [], logged: last?.logged ?? false };
  if (file === text) return { followed: { ...kept, own: text, logged: false }, write: false, log: false };
  if (file === kept.own) return { followed: { ...kept, own: text }, write: true, log: false };
  if (kept.replaced.includes(file)) return { followed: { ...kept, logged: true }, write: false, log: !kept.logged };
  return { followed: { ...kept, own: text, replaced: [...kept.replaced, file] }, write: true, log: false };
}

// How long a text stands still before its change counts (m7 flow Call 6), and how long after what failed it is tried again.
const WAIT_MS = 300, AGAIN_MS = 1000;
// How long a generated file waits for the code that another program wrote with it, after the last of that was written or told.
const TOLD_MS = 1000;
// As many carts are read before VS Code gets a turn, which takes some milliseconds in all.
const READS_A_TURN = 8;
// The largest code that PICO-8 exports.
const LARGEST: CodeSize = { bytes: CODE_BYTES, characters: CODE_CHARACTERS };

const turn = () => new Promise<void>(resolve => { setImmediate(resolve); });

async function isOneThere(users: readonly CartUse[]): Promise<boolean> {
  for (const { cart } of users) if (await isThere(cart.uri)) return true;
  return false;
}

// Keeps the generated file of every cart at hand in step with the code of all the carts that include it (m7 flow Call 6) and with
// the text files that its record names, and changes the fonts and the text files of a cart (Calls 5 and 10). Whatever writes
// these files runs one after the other. What a person asked for goes first and waits for no other cart; the files take their
// steps once every cart that was told is read, as the first of three hundred backups alone would take the characters of the
// others out of their file.
export class TextFiles implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  // The text of a cart shows otherwise.
  readonly onDidChange: vscode.Event<vscode.Uri> = this.changed.event;
  private readonly subscriptions: vscode.Disposable[];
  private readonly carts: TextCarts;
  private readonly sources: TextSources;
  private readonly files: GeneratedFiles;
  private readonly changes: FontChanges;
  // The one wait of each file after a change of it, by its path key.
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  // The files that another program wrote and that are not taken up yet, by their path keys, and the wait for them, which ends
  // TOLD_MS after the last of them.
  private readonly awaited = new Set<string>();
  private quiet: ReturnType<typeof setTimeout> | undefined;
  // The carts that VS Code has saved and that are not told again yet, by their path keys.
  private readonly saved = new Set<string>();
  // The wait until the files of the code that could not be read are tried again.
  private again: ReturnType<typeof setTimeout> | undefined;
  private readonly due = new Set<KeptFile>();
  // The carts without a generated file whose text a view showed, by their path keys, with their code as it was worked out
  // from their own, alone, and the path keys of the files that it includes, until one of these changes: so that the bars of
  // the room show such a change as well, and a show of a cart whose code is the same, as at each stroke of a drawing, takes
  // no reading of its files (m7 room).
  private readonly shownCarts = new Map<string, { uri: vscode.Uri; alone: string; code: Code; files: ReadonlySet<string> }>();
  private readonly jobs: (() => Promise<void>)[] = [];
  private isReading = false;
  private isWorking = false;
  private isDisposed = false;

  constructor(private readonly texts: CartTexts, private readonly atHand: Pick<CartFiles, 'knows' | 'onDidChangeFile'>, fonts: FontStore,
    storage: vscode.Uri, private readonly log: Pick<vscode.LogOutputChannel, 'error' | 'warn'>) {
    this.carts = new TextCarts(atHand, texts, log);
    this.sources = new TextSources(storage, log);
    this.files = new GeneratedFiles(fonts, this.sources, storage, log);
    this.changes = new FontChanges(this.files, this.sources, this.carts, texts, log);
    // Another scheme at the path of a file, as the other side of a diff, is not its text.
    const typed = ({ uri }: vscode.TextDocument) => { if (uri.scheme === 'file') this.renewLater(uri); };
    this.subscriptions = [
      texts.onDidRead(({ cart, bytes }) => {
        const key = keyOf(cart.fsPath);
        // The carts of a large pull are told a few at a time.
        if (this.awaited.delete(key)) this.waitOn();
        this.carts.tell(cart, decoded(bytes), this.saved.delete(key));
        this.start();
      }),
      atHand.onDidChangeFile(file => this.wrote(file)),
      // A cart counts for the file no longer, or now, as PICO-8 may run it with the line that named the file before the tool
      // renamed it (m7 review F2, Ruling 12): the file takes a step as after a change of that cart's code, which takes out what
      // that cart alone wanted.
      texts.onDidChangeRenamed(key => {
        const kept = this.files.find(key);
        if (kept === undefined) return;
        kept.isTouched = true;
        this.queue([kept]);
      }),
      vscode.workspace.onDidChangeTextDocument(({ document }) => typed(document)),
      vscode.workspace.onDidOpenTextDocument(typed),
      vscode.workspace.onDidCloseTextDocument(document => {
        const key = keyOf(document.uri.fsPath);
        this.shownCarts.delete(key);
        // The text of the cart's own strings is worked out again once it is shown or exported.
        this.files.all().forEach(kept => kept.owns.delete(key));
        typed(document);
      }),
      vscode.workspace.onDidSaveTextDocument(document => {
        const { uri } = document;
        if (uri.scheme !== 'file') return;
        // What was saved counts until the cart is told again, since PICO-8's characters in it may come back as text (m7 flow
        // Call 6).
        if (atHand.knows(uri)) {
          this.saved.add(keyOf(uri.fsPath));
          this.carts.tell(uri, document.getText());
        }
        this.renew(uri, true);
      }),
      fonts.onDidChange(() => this.queue(this.files.all())),
      this.sources,
      this.sources.onDidChange(() => this.queue(this.files.all().filter(({ sources }) => sources.length > 0))),
    ];
  }

  dispose(): void {
    this.isDisposed = true;
    for (const timer of [...this.timers.values(), this.quiet, this.again]) clearTimeout(timer);
    this.subscriptions.forEach(subscription => subscription.dispose());
    this.changed.dispose();
  }

  // The text of the cart for its text as given: the numbers of its own strings, in the fonts that the last step of its generated
  // file worked out, and the tokens of that file as it stands, which PICO-8 runs (m7 review F2). Where a font of its record is
  // not found, the file takes no step, and the numbers are those of the file as it stands (m7 flow Ruling 59).
  async shown(cart: vscode.Uri, cartText: string): Promise<TextShown> {
    const none: TextShown = { fonts: [], canAdd: true, texts: [] };
    try {
      const used = await this.files.usedBy(cart, cartText);
      const read = used && await this.files.recordOf(used.file, used.lua);
      const code = this.carts.codeOf(cart) ?? this.codeShown(cart, cartText) ?? await this.codeToShow(cart, cartText);
      if (used === undefined || read === undefined) return { ...none, room: this.room(code, cartText).room };
      const { found, record } = await this.files.found(vscode.Uri.file(used.file), read, true), kept = this.files.find(keyOf(used.file));
      const isFound = !found.includes(undefined);
      const content = isFound && kept?.content?.line === recordLine(record) ? this.files.ownOf(kept, keyOf(cart.fsPath), code) : undefined;
      const numbers = content !== undefined ? { held: content, tokens: kept!.tokens }
        : isFound || used.lua === undefined ? undefined : await asItStands(vscode.Uri.file(used.file), used.lua);
      const fonts = record.fonts.map(({ code, file, only }, k): TextFontShown => {
        const font = found[k]?.font, share = content?.generated.fonts.find(own => own.code === code);
        return {
          code, name: path.basename(file), ...(font && { size: font.size }), only: only === true,
          ...(share && { bytes: share.bytes }), missing: share?.missing ?? [],
        };
      });
      const isBeside = used.lua !== undefined && formOf(used.lua) === 'beside', name = path.basename(used.file);
      return {
        fonts: fonts.sort((a, b) => a.code - b.code), default: record.default, canAdd: fonts.length < FONT_CODES.length,
        texts: await this.textsShown(used.file, record, kept), file: { name, line: used.lines[0] + 1 },
        ...(numbers && { tokens: numbers.tokens }), ...this.room(code, cartText, numbers && { ...numbers, isBeside, name }),
      };
    } catch (error) {
      this.log.error(`The generated file of ${cart.fsPath} could not be read:`, error);
      return none;
    }
  }

  // The text files of the record of the generated file, with what the last step of it found wrong with them.
  private async textsShown(generated: string, { texts = [] }: TextRecord, kept: KeptFile | undefined): Promise<TextFileShown[]> {
    const paths = await this.sources.pathsOf(generated, texts);
    const shown = texts.map((file, k): TextFileShown => {
      const fault = kept?.sources.find(({ key }) => key === keyOf(paths[k]))?.fault;
      return { file, name: path.basename(file), path: paths[k], ...(fault && { fault }) };
    });
    return shown.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }

  // The generated files of the cart in step with its code as it is now, as before a run. It waits for no other cart and for no
  // step of another file but the one under way, and never rejects: what fails is in the log. isRun: Run or an export asks, which
  // makes the record of each file the one used last of its name (m7 flow Call 5); the first show of a view asks too, and VS Code
  // shows its views again as it starts.
  async inStep(cart: vscode.Uri, isRun = false): Promise<void> {
    if (!this.atHand.knows(cart)) return;
    try {
      // PICO-8 may have just written it, or VS Code has only just started, so that it is not told yet.
      this.carts.tell(cart, decoded(await this.texts.read(cart)));
    } catch (error) {
      this.log.error(`${cart.fsPath} could not be read:`, error);
    }
    const own = this.carts.find(cart);
    if (own !== undefined) {
      this.carts.readAgain();
      await this.read(own);
    }
    const files = own === undefined ? [] : this.carts.filesOf(own).map(file => this.files.at(file));
    if (files.length === 0) return this.start();
    await this.asked(async () => {
      for (const kept of files) {
        this.due.delete(kept);
        await this.stepped(kept, true, isRun);
      }
    });
  }

  // The text of each generated file that the cart includes on the disk for the strings of its code there alone, in the form in
  // the code, by the path of the file: what the export of the cart carries (m7 review F2). None for a file one of whose fonts is
  // not found, or that was not worked out for its record, which is exported as it stands. Never rejects: what fails is in the
  // log, and that file is exported as it stands.
  async ownTexts(cart: vscode.Uri): Promise<Map<string, string>> {
    const texts = new Map<string, string>(), own = this.carts.find(cart);
    if (own?.onDisk === undefined) return texts;
    const { code, uses } = own.onDisk;
    for (const { path: file } of uses) {
      try {
        const uri = vscode.Uri.file(file), lua = await textAt(uri), kept = this.files.find(keyOf(file));
        const read = kept === undefined || isBlank(lua) || isByHand(lua) ? undefined : await this.files.recordOf(file, lua);
        if (kept === undefined || read === undefined) continue;
        const { found, record } = await this.files.found(uri, read, true);
        const content = !found.includes(undefined) && kept.content?.line === recordLine(record) ? this.files.ownOf(kept, own.key, code) : undefined;
        if (content !== undefined) texts.set(file, textsOf(content, { beside: undefined, reloads: false }, '\n').lua!);
      } catch (error) {
        this.log.error(`The text of ${cart.fsPath} for its export could not be worked out from ${file}:`, error);
      }
    }
    return texts;
  }

  // The font of the file added to the fonts of the document's cart. undefined: the cart has it already, or has nine.
  add(document: vscode.TextDocument, file: vscode.Uri, found: FoundFont): Promise<FontChange | FontRefused | undefined> {
    return this.changeOf(document, async () => {
      const change = await this.changes.add(document, file, found);
      // The store has the font from now on, which the file of another cart may have lacked.
      this.files.all().forEach(kept => this.due.add(kept));
      return change;
    });
  }

  // The text of the files counts for the fonts of the document's cart from now on, but for those with a fault, by their paths. made:
  // undefined where the text of all others counted before, or the cart has no font.
  async addTexts(document: vscode.TextDocument, files: readonly vscode.Uri[]):
    Promise<{ made: FontChange | FontRefused | undefined; faults: ReadonlyMap<string, TextFault> }> {
    const faults = await faultsOf(files), readable = files.filter(({ fsPath }) => !faults.has(fsPath));
    return { made: await this.changeOf(document, () => this.changes.addTexts(document, readable)), faults };
  }

  // The fonts of the document's cart as next makes them of the record of its generated file; undefined, from next, for none.
  change(document: vscode.TextDocument, next: (record: TextRecord) => TextRecord | undefined): Promise<FontChange | FontRefused | undefined> {
    return this.changeOf(document, () => this.changes.change(document, next));
  }

  // Whether a change can be undone: the record and the document are as it left them.
  holds(change: FontChange): boolean {
    return this.changes.holds(change);
  }

  undo(document: vscode.TextDocument, change: FontChange): Promise<{ refusal: EditRefusal } | undefined> {
    return this.changeOf(document, () => this.changes.undo(document, change));
  }

  private async changeOf<T>(document: vscode.TextDocument, change: () => Promise<T>): Promise<T | { refusal: EditRefusal }> {
    try {
      return await this.asked(change);
    } catch (error) {
      this.log.error(`The fonts of ${document.uri.fsPath} could not be changed:`, error);
      return { refusal: { kind: 'unexpected' } };
    } finally {
      // The change may have remembered the first record of its file's name.
      this.queue(this.unrecorded());
      this.renew(document.uri);
    }
  }

  // The files of which no record is known, as one that a cart includes and that is not there. A record of their name that is
  // remembered now can make them (m7 flow Call 5), as where the carts of a clone are told in any order.
  private unrecorded(): KeptFile[] {
    return this.files.all().filter(({ line }) => line === undefined);
  }

  // Whether the file is taken up once it is told: a cart at hand, but for a data file, which is a cart too.
  private isCart(file: vscode.Uri): boolean {
    return this.atHand.knows(file) && !isDataName(file.path);
  }

  // Another program wrote the file or took it away. A cart that an editor holds is told before this, another one some 300 ms
  // later, and none that is as it was (m7 flow Call 8).
  private wrote(file: vscode.Uri): void {
    const key = keyOf(file.fsPath), isCart = this.isCart(file);
    if (isCart && documentOf(key) !== undefined) return;
    this.awaited.add(key);
    this.waitOn();
    if (!isCart) this.renewLater(file);
  }

  private waitOn(): void {
    clearTimeout(this.quiet);
    this.quiet = setTimeout(() => {
      this.awaited.clear();
      this.start();
    }, TOLD_MS);
  }

  // Whether another program wrote a file of the code that uses the generated file, and that is not taken up yet.
  private isCodeAwaited(kept: KeptFile): boolean {
    const users = this.awaited.size === 0 ? [] : this.carts.usersOf(kept.key);
    return users.some(({ cart, states }) => [cart.key, ...states.flatMap(({ files }) => [...files])].some(key => this.awaited.has(key)));
  }

  private renewLater(file: vscode.Uri, wait = WAIT_MS): void {
    const key = keyOf(file.fsPath);
    clearTimeout(this.timers.get(key));
    if (!this.isDisposed) this.timers.set(key, setTimeout(() => this.renew(file), wait));
  }

  // The text of the file is another, on the disk or in an editor, where VS Code has saved it or not: the carts whose code holds
  // it are read again, and where it is a generated file, one of its data files or a text file of its record, that file takes a
  // step.
  private renew(file: vscode.Uri, isSaved = false): void {
    const key = keyOf(file.fsPath);
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
    if (!this.isCart(file)) this.awaited.delete(key);
    for (const [cart, { uri, files }] of this.shownCarts) {
      if (!files.has(key)) continue;
      this.shownCarts.delete(cart);
      this.changed.fire(uri);
    }
    this.carts.outdate(file, isSaved);
    for (const kept of this.files.all()) {
      const isSource = kept.sources.some(source => source.key === key);
      if (isSource && isSaved) kept.isTouched = true;
      if (isSource || kept.key === key || isDataOf(kept.key, key)) this.due.add(kept);
    }
    this.start();
  }

  private tryAgain(): void {
    if (this.again !== undefined || this.isDisposed || !this.carts.hasUnread) return;
    this.again = setTimeout(() => void this.carts.retry().then(() => {
      this.again = undefined;
      this.start();
      this.tryAgain();
    }), AGAIN_MS);
  }

  private queue(files: readonly KeptFile[]): void {
    files.forEach(kept => this.due.add(kept));
    this.start();
  }

  private asked<T>(job: () => Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      this.jobs.push(() => job().then(resolve, reject));
      this.start();
    });
  }

  private start(): void {
    if (this.isDisposed) return;
    if (this.carts.next() !== undefined) void this.readCarts();
    void this.work();
  }

  private async readCarts(): Promise<void> {
    if (this.isReading) return;
    this.isReading = true;
    for (let cart = this.carts.next(), count = 1; cart !== undefined && !this.isDisposed; cart = this.carts.next(), count++) {
      await this.read(cart);
      if (count % READS_A_TURN === 0) await turn();
    }
    this.isReading = false;
    this.start();
  }

  private async read(cart: TextCart): Promise<void> {
    try {
      const { uses, isNew, changed } = await this.carts.read(cart);
      for (const { key, path: file, isBlank: isGone } of uses) {
        const kept = this.files.at(file);
        kept.isTouched ||= changed.has(key);
        // When VS Code starts the carts of a folder are told one after the other, so the first step of their file waits until
        // no more come. A file that is not there is made at once, since PICO-8 stops without it.
        if (isNew && kept.followed === undefined && !isGone) this.renewLater(kept.uri);
        else this.due.add(kept);
      }
    } catch (error) {
      this.log.error(`The code of ${cart.uri.fsPath} could not be read:`, error);
    }
    this.tryAgain();
  }

  private async work(): Promise<void> {
    if (this.isWorking) return;
    this.isWorking = true;
    for (let task = this.next(); task !== undefined; task = this.next()) {
      await task();
      await turn();
    }
    this.isWorking = false;
  }

  private next(): (() => Promise<void>) | undefined {
    if (this.isDisposed) return undefined;
    const job = this.jobs.shift();
    if (job !== undefined || this.isReading) return job;
    const kept = [...this.due].find(file => !(file.isHeld && this.isCodeAwaited(file)));
    if (kept !== undefined) {
      this.due.delete(kept);
      return () => this.stepped(kept, false);
    }
    const unsized = this.files.unsized();
    return unsized && (async () => { if (this.files.measure(unsized)) this.due.add(unsized); });
  }

  // A step that fails is in the log once, and is tried again every second and with the next change.
  private async stepped(kept: KeptFile, isAsked: boolean, isRun = false): Promise<void> {
    const { isTouched } = kept;
    kept.isTouched = false;
    try {
      const isDone = await this.step(kept, isTouched, isAsked, isRun);
      kept.isFailing = false;
      if (isDone) return;
      this.due.add(kept);
    } catch (error) {
      if (!kept.isFailing) this.log.error(`${kept.uri.fsPath} could not be kept in step:`, error);
      kept.isFailing = true;
      this.renewLater(kept.uri, AGAIN_MS);
    }
    kept.isTouched ||= isTouched;
  }

  // One step of a generated file (m7 flow Call 6). A file that no cart uses, that the developer wrote or one of whose fonts is
  // not found is left. false: the step is to be taken again. One that a person asked for waits for a font that is looked for
  // by its name; any other does not, so that it holds up no step of another file (m7 flow Ruling 63). A temporary file of its
  // name that a window left as it ended goes first (Ruling 84).
  private async step(kept: KeptFile, isTouched: boolean, isAsked: boolean, isRun: boolean): Promise<boolean> {
    const there = await textsAt(kept.uri), users = this.carts.usersOf(kept.key);
    await sweep(kept.uri, there.data.length);
    if (users.length === 0) {
      this.files.forget(kept);
      return true;
    }
    if (isByHand(there.lua)) {
      // What was generated is the developer's now, and its strings are the text of the carts.
      this.files.forget(kept);
      for (const { cart } of users) {
        this.renew(cart.uri);
        this.changed.fire(cart.uri);
      }
      return true;
    }
    // git puts the code and the generated file there together and takes them away together, so a file that another program wrote
    // is not held against the code of before. Nor is a person's change, which makes the file exact: a cart renamed outside VS Code
    // and saved at once under its new name still wants its characters under the old one until that is told gone (m7 flow
    // Ruling 72).
    kept.isHeld = !isAsked && (isTouched || oneText(there) !== kept.followed?.own) && (this.isReading || this.isCodeAwaited(kept));
    if (kept.isHeld) return false;
    // VS Code does not tell of the carts in a folder that is renamed or deleted, and nothing is made where they were.
    if (there.lua === undefined && !await isOneThere(users)) return true;
    const record = await this.files.recordOf(kept.uri.fsPath, there.lua);
    kept.line = record && recordLine(record);
    const work = record && await this.files.work(kept, record, users, there, isTouched, isAsked);
    if (this.isDisposed) return true;
    if (record !== undefined && work !== undefined) {
      // Without one of its fonts the file is not judged, so the change still counts once that is found.
      if ('missing' in work) kept.isTouched ||= isTouched;
      else if (!await this.follow(kept, there, work, isAsked)) return false;
      if (await this.files.remember(kept.uri.fsPath, 'missing' in work ? record : work.record, isRun)) this.unrecorded().forEach(other => this.due.add(other));
    }
    this.tell(kept, users, work === undefined ? '' : 'missing' in work ? work.missing : undefined);
    return true;
  }

  // false: another program wrote one of the files meanwhile, so that the step is to be taken again.
  private async follow(kept: KeptFile, there: FileTexts, work: Work, isAsked: boolean): Promise<boolean> {
    const worked = oneText(work.texts), own = oneText(there), last = kept.followed;
    // A file that is not there is no text of another program, however often it goes. A person who runs the cart has it put right.
    const isGone = isBlank(there.lua) || dataFilesOf(there.lua!).some((_, k) => isBlank(there.data[k]));
    const next = writeOrLeave(last && (isGone || isAsked) ? { ...last, replaced: [] } : last, worked, own);
    const isStray = own === worked && there.data.slice(work.texts.data.length).some(data => data !== undefined && isFree(data));
    if ((next.write || isStray) && !await this.files.put(kept, there, work.texts, work.content.line)) return false;
    if (next.log) {
      this.log.warn(`${kept.uri.fsPath} holds a text again that was already replaced once; it is left as it is until the code or its fonts change.`);
    }
    kept.followed = work.isLeft ? { ...next.followed, own: undefined } : next.followed;
    this.files.took(kept, work);
    return true;
  }

  // Tells the views of the carts that use the file where what they show of it is another. lacks: why there are no numbers.
  private tell(kept: KeptFile, users: readonly CartUse[], lacks: string | string[] | undefined): void {
    const { tokens } = kept;
    for (const { cart, isHeld } of users) {
      // The page of a cart that uses the file only as PICO-8 may still run it so shows the file that its line names.
      if (isHeld) continue;
      // Only a cart that an editor holds is shown, and to work out the sizes of hundreds takes seconds.
      const code = documentOf(cart.key) && this.carts.codeOf(cart.uri);
      // Its page shows the text of its own strings, which changes with them also where the file stays as it is (m7 review F2).
      const text = (code && lacks === undefined ? this.files.ownOf(kept, cart.key, code) : undefined) ?? kept.content;
      // The bars of the room show the size and the tokens of the cart's own code, which a file that it includes changes as well,
      // and whether the code names cstore and reload, by which the export packs the data. The form of the file, which decides
      // whether it is packed, changes the tokens of its code.
      const numbers = [tokens, text?.generated.text.stream.length, text?.generated.fonts, code && [sizeIn(code), tokensIn(code), code.stores, code.reloads]];
      const shown = JSON.stringify([kept.line, kept.sources.map(({ fault }) => fault), lacks ?? numbers]);
      if (kept.shown.get(cart.key) === shown) continue;
      kept.shown.set(cart.key, shown);
      this.changed.fire(cart.uri);
    }
  }

  // The code of a cart that is not known as a view showed it last, where it is the same.
  private codeShown(cart: vscode.Uri, cartText: string): Code | undefined {
    const shown = this.shownCarts.get(keyOf(cart.fsPath));
    return shown !== undefined && shown.alone === aloneIn(cartText).alone ? shown.code : undefined;
  }

  // The code of a cart that is not known, whose files the view of the cart follows from now on.
  private async codeToShow(cart: vscode.Uri, cartText: string): Promise<Code> {
    const { code, files } = await this.carts.stateFor(cart, cartText);
    this.shownCarts.set(keyOf(cart.fsPath), { uri: cart, alone: aloneIn(cartText).alone, code, files });
    return code;
  }

  // What the text of the cart takes of the room of its code and memory in an export (m7 room), and how far the cart is then
  // over what PICO-8 runs and exports, where it is (m7 flow Call 11, m7 review F4), or else about how many more characters of
  // text it holds, which needs the fonts of what the file holds. The data stays in the code where the generated file holds it
  // there and the code has room for it; otherwise it lies in the blank parts of the memory, the longest first, and the code
  // holds what they do not take, as the export packs it, also a file beside the cart whose data would fit the code (m7 review
  // F6). What one cart does not take so lies in further carts, which only an export of several carts has, and beyond says how far
  // it was over. file: the numbers of the generated file as a view shows them, with its name and whether it holds its data beside
  // the cart; none without a font or before they are worked out.
  private room(code: Code, cartText: string, file?: { held: Sized | Content; tokens: number; isBeside: boolean; name: string }):
    Pick<TextShown, 'over' | 'beyond' | 'more'> & { room: TextRoomShown } {
    const size = sizeIn(code), tokens = { own: tokensIn(code), text: file?.tokens ?? 0 };
    const base = { own: size.bytes, text: 0, runs: [], tokens, stores: code.stores };
    if (file === undefined) return { room: base };
    const { held } = file, inCode = sizeWithData(held), isInCode = !file.isBeside && !isOver(size, inCode, LARGEST);
    const blank = roomIn(cartText, code.stores)?.runs ?? [], data = held.generated.text.stream.length, runs = isInCode ? [] : place(blank, data);
    const inOne = isInCode ? inCode : sizePacked(held, runs, code.reloads), pastOne = overOf(past(size, inOne));
    const inFurther = pastOne && sizeBeside(held, file.name, code.reloads);
    const isSpread = inFurther !== undefined && (!isOver(size, inFurther, LARGEST) || inFurther.bytes < inOne.bytes);
    const added = isSpread ? inFurther : inOne, over = overOf({ tokens: tokens.own + tokens.text - CODE_TOKENS, ...past(size, added) });
    const beyond = isOver(size, added, LARGEST) ? undefined : pastOne;
    const room = { ...base, text: added.bytes, runs: isSpread ? [] : runs };
    if (over !== undefined || beyond !== undefined || !('want' in held)) return { room, ...(over && { over }), ...(beyond && { beyond }) };
    const free = { bytes: CODE_BYTES - size.bytes - added.bytes + data - lengthOf(runs), characters: CODE_CHARACTERS - size.characters - added.characters };
    return { room, more: moreText(held, free, lengthOf(blank)) };
  }
}

const lengthOf = (runs: readonly Run[]) => runs.reduce((sum, { length }) => sum + length, 0);

// How far two codes together are past the largest that PICO-8 exports, less than nothing where they are not.
const past = (a: CodeSize, b: CodeSize): CodeSize => ({ bytes: a.bytes + b.bytes - LARGEST.bytes, characters: a.characters + b.characters - LARGEST.characters });

// The limits that a cart is over, each by as much as it is; undefined where it is over none.
function overOf(by: TextOver): TextOver | undefined {
  const over: TextOver = Object.fromEntries(Object.entries(by).filter(([, value]) => value > 0));
  return Object.keys(over).length > 0 ? over : undefined;
}
