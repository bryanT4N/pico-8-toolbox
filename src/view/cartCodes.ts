import * as path from 'path';
import type * as vscode from 'vscode';
import { heldBy } from '../text/build';
import { isSaved, restoreTokens, stateOf } from '../text/byBytes';
import { textIn } from '../text/fileTexts';
import { dataFilesOf } from '../text/forms';
import { dataName, isGenerated } from '../text/generated';
import { textOf } from '../text/p8scii';
import { lineOf, merge, wholeLines } from '../text/restore';
import type { Line as LineOfCode } from '../text/restore';
import { digestOf } from './cartDisk';
import type { CartDisk, FileState } from './cartDisk';
import { keyOf } from './cartFiles';
import { Shelf } from './shelf';

// Of as many carts the code is remembered (m7 Call 14).
const KEPT = 512;
// Of as many lines that a cart holds no more.
const EARLIER = 500;
// How long a work goes on before what else waits in the extension host has its turn.
const TURN_MS = 10;

const folderOf = (file: string) => keyOf(path.dirname(file));
// The name by which the carts of one generated file are told, the same in every folder.
const nameOf = (file: string) => path.basename(file).toLowerCase();

const isAscii = (text: string) => !/[^\0-\x7f]/.test(text);
const notAscii = (lines: readonly string[]) => lines.filter(line => !isAscii(line));
// isSaved of a code by those of its lines that can tell it, which costs a tenth of the whole.
export const isSavedCode = (lines: readonly string[]) => isSaved(notAscii(lines).join('\n'));

// A line of a code as PICO-8 holds it. characters: those outside PICO-8's set, which make it a line of text. mayBeRewritten:
// some of PICO-8's own characters in it have the bytes of one outside its set.
interface Line extends LineOfCode { characters: readonly string[]; mayBeRewritten: boolean }
const isText = ({ characters }: Pick<Line, 'characters'>) => characters.length > 0;

function readLine(text: string): Line {
  const line = lineOf(text), characters = line.cut.filter(piece => piece.char).map(piece => piece.text);
  return { ...line, characters, mayBeRewritten: line.cut.some(piece => !piece.char && piece.bytes.length > 1) };
}

// What a line gives, worked out once for each text, since a code is gone through several times and copies of a cart share most
// of their lines.
class Once<T> {
  private readonly known = new Map<string, T>();

  constructor(private readonly of: (text: string) => T) {}

  readonly at = (text: string): T => {
    const found = this.known.get(text) ?? this.of(text);
    this.known.set(text, found);
    return found;
  };
}

// What is remembered of a cart.
interface Remembered {
  cart: string;
  // The last code of it that holds text, or lines that were judged.
  code: string;
  // The names of the generated files that it used then.
  files: readonly string[];
  // The lines of text that it held before and holds no more, the one that went last first.
  earlier: readonly string[];
  // Its lines, also earlier ones, that have the bytes of characters outside PICO-8's set and stayed as they are when they
  // were judged by those. A line counts as one of them whatever space stands around it, since its author can indent it.
  judged: readonly string[];
  // Its file as the last look left it.
  file?: FileState;
}

// undefined for a file that is not whole, as one that another window is writing.
function rememberedOf(bytes: Uint8Array | undefined): Remembered | undefined {
  const areTexts = (value: unknown) => Array.isArray(value) && value.every(text => typeof text === 'string');
  if (bytes === undefined) return undefined;
  try {
    const { cart, code, files, earlier, judged, file } = JSON.parse(new TextDecoder().decode(bytes));
    const isWhole = typeof cart === 'string' && typeof code === 'string' && [files, earlier, judged].every(areTexts);
    return isWhole ? { cart, code, files, earlier, judged, file: areTexts([file?.id, file?.digest]) ? file : undefined } : undefined;
  } catch {
    return undefined;
  }
}

// What a look makes of the code of a cart. file: the cart's file as the look before left it, undefined where nothing is
// remembered of the cart or its code is ASCII. remember: to be called at the end of the look, with the file as that has left
// it, or without one where it could not be written.
export interface Restored { code: string; file?: FileState; remember(file?: FileState): Promise<void> }
// The code as the quick steps make it, where they leave a line that the others may bring back.
export interface Begun { code: string; rest(): Promise<Restored> }

// A code on its way back from a save by PICO-8: as it was read, and as the steps so far have made it.
class WayBack {
  private lines: readonly string[];
  private settled?: Set<string>;

  // First step: the code as the remembered one of the cart has it. line: reads a line.
  constructor(readonly given: readonly string[], private readonly last: Remembered | undefined, readonly line: (text: string) => Line) {
    this.lines = last === undefined ? given : merge(last.code, given.join('\n'), this.line).split('\n');
  }

  // Each step keeps the bytes that PICO-8 holds, and a line that does not stays as it was read: this is the last look before a
  // developer's source is written.
  code(): string {
    return this.given.map((text, i) => (text === this.lines[i] || this.line(text).key === this.line(this.lines[i]).key ? this.lines[i] : text)).join('\n');
  }

  // The lines that the steps so far may have left as PICO-8 wrote them, but for those with the bytes of one that was judged.
  open(): { i: number; key: string; text: string }[] {
    const left = this.lines.flatMap((text, i) => (!isAscii(text) && this.line(text).mayBeRewritten ? [{ i, ...this.line(text) }] : []));
    return left.length === 0 ? [] : left.filter(({ text }) => !this.judged().has(this.line(text.trim()).key));
  }

  // Lines that were judged in other carts, by their bytes without the space around them.
  settle(keys: Iterable<string>): void {
    for (const key of keys) this.judged().add(key);
  }

  private judged(): Set<string> {
    return this.settled ??= new Set((this.last?.judged ?? []).map(text => this.line(text.trim()).key));
  }

  // Takes each open line that stands among these lines of text, by their bytes, as it stands there.
  take(known: ReadonlyMap<string, string>): void {
    const lines = [...this.lines];
    for (const { i, key, text } of this.open()) if (known.has(key)) lines[i] = wholeLines(known.get(key)!, text, this.line);
    this.lines = lines;
  }

  // The lines that the cart had earlier. The first of two with the same bytes counts.
  takeEarlier(): void {
    if (this.last === undefined || this.last.earlier.length === 0 || this.open().length === 0) return;
    this.take(new Map(this.last.earlier.map((text): [string, string] => [this.line(text).key, text]).reverse()));
  }

  // The open lines by their bytes alone, but for those that were typed in VS Code. known: the characters that the cart is known
  // to hold besides its own. What the whole code tells is asked of it as it was read, without the typed lines (m7 flow Ruling
  // 41): what the steps before have put back no longer tells what PICO-8 wrote.
  judge(known: ReadonlySet<string>, typed: ReadonlySet<string>): void {
    const isTyped = (text: string) => typed.has(text.trim()), open = new Set(this.open().flatMap(({ i }) => (isTyped(this.given[i]) ? [] : [i])));
    if (open.size === 0) return;
    const own = [this.last?.code.split('\n') ?? [], this.last?.earlier ?? [], this.lines].flatMap(notAscii).flatMap(text => this.line(text).characters);
    const all = new Set([...known, ...own]), state = stateOf(this.given.filter(text => !isTyped(text)).join('\n'), all);
    this.lines = restoreTokens(this.lines.join('\n'), all, i => !open.has(i), state).split('\n');
  }
}

// A line as other carts need it, without its pieces, which would take the memory of all the codes many times over.
type Told = Pick<Line, 'text' | 'key' | 'characters'>;
const toldLine = (text: string): Told => {
  const { key, characters } = readLine(text);
  return { text, key, characters };
};

// What a cart tells the others that use a generated file of the same name: its lines of text, earlier ones too, and those that
// were judged, by their bytes without the space around them.
interface Teller { cart: string; files: readonly string[]; lines: readonly Told[]; judged: readonly string[] }

// What the carts tell that used a generated file of one name: each line by its bytes, as the first of them writes it; the keys
// of the lines that were judged; and the characters outside PICO-8's set.
class Kin {
  readonly lines = new Map<string, string>();
  readonly judged = new Set<string>();
  readonly characters = new Set<string>();

  add({ lines, judged }: Teller): void {
    for (const { key, text, characters } of lines) {
      if (!this.lines.has(key)) this.lines.set(key, text);
      characters.forEach(character => this.characters.add(character));
    }
    judged.forEach(key => this.judged.add(key));
  }
}

// The codes of the carts as they were last, in the storage of the extension, the same in every window, and the way back of
// a code from a save by PICO-8 (m7 flow Call 8).
export class CartCodes {
  private readonly shelf: Shelf;
  // The lines of the open cart that was looked at last, as they stand there and as PICO-8 will write them.
  private ahead: ReadonlyMap<string, Line> = new Map();
  // What is kept while codes are worked, which are hundreds where a project with many copies of a cart is opened: what every
  // remembered code tells, what those of one generated file tell the carts of one folder, and what the generated files hold,
  // by the digests of their texts. It goes with the last of those codes, since another window remembers more.
  private working = 0;
  private told = new Once(toldLine);
  private tellers?: Promise<Teller[]>;
  private readonly kin = new Map<string, Promise<Kin>>();
  private readonly held = new Map<string, ReadonlySet<string>>();

  constructor(private readonly disk: CartDisk, storage: vscode.Uri, log: Pick<vscode.LogOutputChannel, 'error'>) {
    this.shelf = new Shelf(storage, 'codes', KEPT, log);
  }

  // Keeps what is read for one code until this work is done too.
  keepDuring(work: Promise<void>): void {
    this.working++;
    void work.then(() => this.rests());
  }

  private rests(): void {
    if (--this.working > 0) return;
    this.told = new Once(toldLine);
    this.tellers = undefined;
    this.kin.clear();
    this.held.clear();
  }

  // The code with the text back that PICO-8 rewrote in it, in three steps, the surer first: as the remembered code of the cart
  // has it; a whole line as the cart had it earlier, or as the carts have it that used a generated file of the same name; and
  // what is left by its bytes alone. The other carts and the bytes are asked only for a cart that uses a generated file, and
  // only once the code as the quick steps make it is given, since they can take longer than an open cart has time.
  // files: the generated files that the cart uses, in the order of their lines. typed: the lines that VS Code saved first,
  // without the space around them.
  async restored(cart: vscode.Uri, code: string, files: readonly string[], typed: ReadonlySet<string>): Promise<Restored | Begun> {
    // PICO-8 may still have the cart as it was before its text went, so what is remembered stays.
    if (isAscii(code)) return { code, remember: async () => undefined };
    const last = rememberedOf(await this.shelf.read(keyOf(cart.fsPath))), names = [...new Set(files.map(nameOf))];
    // Most carts are as they were when the window closed.
    if (code === last?.code && names.every(name => last.files.includes(name))) return { code, file: last.file, remember: file => this.follow(last, file) };
    const { ahead } = this, back = new WayBack(code.split('\n'), last, new Once(text => ahead.get(text) ?? readLine(text)).at);
    back.takeEarlier();
    const done = (isJudged: boolean): Restored => {
      const now = back.code();
      return { code: now, file: last?.file, remember: file => this.remember(cart.fsPath, last, now.split('\n'), names, isJudged, back.line, file) };
    };
    if (files.length === 0 || back.open().length === 0) return done(false);
    return {
      code: back.code(),
      rest: async () => {
        this.working++;
        try {
          return done(await this.judged(cart.fsPath, back, files, typed));
        } finally {
          this.rests();
        }
      },
    };
  }

  // Reads the lines of an open cart before PICO-8 saves it again, which is most of the work of an answer. The first save would
  // else take several times as long as those after it, as JavaScript that has not run yet does.
  async readAhead(code: string): Promise<void> {
    const ahead = new Map<string, Line>(), othersTurn = turns();
    const read = (text: string): Line => {
      const line = this.ahead.get(text) ?? readLine(text);
      ahead.set(text, line);
      return line;
    };
    for (const text of notAscii(code.split('\n'))) {
      await othersTurn();
      read(read(text).cut.map(piece => (piece.char ? textOf(piece.bytes) : piece.text)).join(''));
    }
    this.ahead = ahead;
  }

  // Whether the cart uses a generated file, so that its lines are judged now. What was judged already, in this cart or in one of
  // those others, stays as it is: so the kana that its author wrote stay whatever the generated file holds later, while text
  // that PICO-8 rewrote before the cart's first font, where nothing is judged, comes back with that font.
  private async judged(cart: string, back: WayBack, files: readonly string[], typed: ReadonlySet<string>): Promise<boolean> {
    const used = await this.used(files);
    if (used === undefined) return false;
    const kin = await this.kinOf(cart, used.name);
    back.take(kin.lines);
    back.settle(kin.judged);
    back.judge(new Set([...used.characters, ...kin.characters]), typed);
    return true;
  }

  // A code without text and without judged lines leaves the remembered one as it is, since PICO-8 may still have the older
  // cart, whose next save brings its lines back. For the same reason the lines are kept that go.
  private async remember(cart: string, last: Remembered | undefined, code: readonly string[], names: readonly string[], isJudged: boolean,
    line: (text: string) => Line, file: FileState | undefined): Promise<void> {
    const judged = isJudged ? notAscii(code).filter(text => line(text).mayBeRewritten) : [];
    if (judged.length === 0 && !notAscii(code).some(text => isText(line(text)))) {
      if (last !== undefined) await this.follow(last, file);
      return;
    }
    const now = new Set(code), gone = (texts: readonly string[]) => [...new Set(texts)].filter(text => !now.has(text)).slice(0, EARLIER);
    const next: Remembered = {
      cart, code: code.join('\n'),
      // When the window opens, a cart can be read before the one that includes it, whose file it uses too.
      files: names.length > 0 ? names : last?.files ?? [],
      earlier: gone([...notAscii(last?.code.split('\n') ?? []).filter(text => isText(line(text))), ...(last?.earlier ?? [])]),
      judged: [...new Set([...judged, ...(last?.judged.filter(text => now.has(text)) ?? []), ...gone(last?.judged ?? [])])],
      file: file ?? last?.file,
    };
    await this.write(next);
    if (this.tellers === undefined || next.files.length === 0) return;
    const teller = this.tellerOf(next), tellers = await this.tellers;
    tellers.push(teller);
    for (const [key, kin] of this.kin) if (next.files.some(name => key.startsWith(`${name}\n`))) (await kin).add(teller);
  }

  // The remembered code, with the file as it is now: another one than before with the same code, as git puts it there where the
  // sheet alone has changed, or changed by another save.
  private async follow(last: Remembered, file: FileState | undefined): Promise<void> {
    if (file !== undefined && (file.id !== last.file?.id || file.digest !== last.file.digest)) await this.write({ ...last, file });
  }

  private write(next: Remembered): Promise<void> {
    return this.shelf.write(keyOf(next.cart), new TextEncoder().encode(JSON.stringify(next)));
  }

  // The generated file that counts for the cart, by its name and the characters that are known to be in it: the first that
  // the developer has not written under such a name (m7 flow Call 5).
  private async used(files: readonly string[]): Promise<{ name: string; characters: ReadonlySet<string> } | undefined> {
    for (const file of files) {
      const characters = await this.charactersIn(file);
      if (characters !== undefined) return { name: nameOf(file), characters };
    }
    return undefined;
  }

  // The characters that a generated file holds, whose data may lie in carts beside it; none where the file is not there or
  // cannot be read; undefined for one that the developer wrote.
  private async charactersIn(file: string): Promise<ReadonlySet<string> | undefined> {
    const bytesAt = (name: string) => this.disk.read(name).then(found => found?.bytes, () => undefined), bytes = await bytesAt(file);
    if (bytes === undefined) return new Set();
    const decode = (from: Uint8Array) => new TextDecoder().decode(from), lua = decode(bytes);
    if (!isGenerated(lua)) return undefined;
    const data = await Promise.all(dataFilesOf(lua).map((_, k) => bytesAt(dataName(file, k + 1))));
    const key = [bytes, ...data].map(of => of && digestOf(of)).join();
    let held = this.held.get(key);
    if (held === undefined) {
      const form = textIn({ lua, data: data.map(of => of && decode(of)) });
      held = form === undefined ? new Set() : heldBy(form);
      this.held.set(key, held);
    }
    return held;
  }

  private kinOf(cart: string, name: string): Promise<Kin> {
    const folder = folderOf(cart), key = `${name}\n${folder}`, kin = this.kin.get(key) ?? this.readKin(name, folder);
    this.kin.set(key, kin);
    return kin;
  }

  // Those of the cart's folder count first, and among them, as among the others, those remembered last.
  private async readKin(name: string, folder: string): Promise<Kin> {
    const all = (await (this.tellers ??= this.readAll())).filter(({ files }) => files.includes(name)), kin = new Kin(), othersTurn = turns();
    const isNear = ({ cart }: Teller) => folderOf(cart) === folder;
    for (const teller of [...all.filter(isNear), ...all.filter(one => !isNear(one))]) {
      await othersTurn();
      kin.add(teller);
    }
    return kin;
  }

  private async readAll(): Promise<Teller[]> {
    const tellers: Teller[] = [], othersTurn = turns();
    for (const bytes of await this.shelf.all()) {
      await othersTurn();
      const remembered = rememberedOf(bytes);
      if (remembered !== undefined && remembered.files.length > 0) tellers.push(this.tellerOf(remembered));
    }
    return tellers;
  }

  private tellerOf({ cart, code, files, earlier, judged }: Remembered): Teller {
    const told = (lines: readonly string[]) => notAscii(lines).map(this.told.at);
    return { cart, files, lines: [...told(code.split('\n')).filter(isText), ...told(earlier)], judged: told(judged.map(text => text.trim())).map(({ key }) => key) };
  }
}

// To be awaited in a long work, after each part of it: lets what else waits in the extension host go first, once the parts
// since the last time have taken TURN_MS.
function turns(): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < TURN_MS) return;
    await new Promise(resolve => setImmediate(resolve));
    since = performance.now();
  };
}
