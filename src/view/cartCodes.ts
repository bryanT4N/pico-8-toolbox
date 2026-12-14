import * as path from 'path';
import type * as vscode from 'vscode';
import { heldBy } from '../text/build';
import { isSaved, restoreTokens } from '../text/byBytes';
import { readForm } from '../text/forms';
import { dataMemory, dataName, isGenerated } from '../text/generated';
import { read } from '../text/p8scii';
import { merge, pieces, wholeLines } from '../text/restore';
import { digestOf } from './cartDisk';
import type { CartDisk } from './cartDisk';
import { keyOf } from './codeReads';
import { Shelf } from './shelf';

// Of as many carts the code is remembered (m7 Call 14).
const KEPT = 512;
// Of as many lines that a cart holds no more.
const EARLIER = 500;
// How long the remembered codes are gone through before what else waits in the extension host has its turn.
const TURN_MS = 10;

const folderOf = (file: string) => keyOf(path.dirname(file));
// The name by which the carts of one generated file are told, the same in every folder.
const nameOf = (file: string) => path.basename(file).toLowerCase();

const isAscii = (text: string) => !/[^\0-\x7f]/.test(text);
// isSaved of a code by those of its lines that can tell it, which costs a tenth of the whole.
export const isSavedCode = (lines: readonly string[]) => isSaved(lines.filter(line => !isAscii(line)).join('\n'));

// What a line that is not ASCII is to PICO-8. key: its bytes, the same for two lines that PICO-8 holds as one. characters:
// those outside PICO-8's set, which make it a line of text. mayBeRewritten: some of PICO-8's own characters in it have the
// bytes of one outside its set.
interface Line { text: string; key: string; characters: readonly string[]; mayBeRewritten: boolean }
const isText = (line: Line) => line.characters.length > 0;

// Lines by their texts, each worked out once, since a code is gone through several times and copies of a cart share most of
// their lines.
class Lines {
  private readonly known = new Map<string, Line>();

  // undefined for a line of ASCII, as most are.
  at(text: string): Line | undefined {
    if (isAscii(text)) return undefined;
    const line = this.known.get(text) ?? this.read(text);
    this.known.set(text, line);
    return line;
  }

  of(texts: readonly string[]): Line[] {
    return texts.flatMap(text => this.at(text) ?? []);
  }

  private read(text: string): Line {
    const cut = pieces(read(text)), key = Buffer.from(cut.flatMap(piece => piece.bytes)).toString('latin1');
    const characters = cut.filter(piece => piece.char).map(piece => piece.text);
    return { text, key, characters, mayBeRewritten: cut.some(piece => !piece.char && piece.bytes.length > 1) };
  }
}

// merge of the two codes, by their lines. merge goes through every line of both, which would take half of the time in which
// an open cart is answered. A line that has the bytes of one before comes back as a line with those bytes was written there;
// so where this holds for every line that PICO-8 may have rewritten, and all with the same bytes were written alike, as after
// nearly every save, the pairing of the lines decides nothing.
function asRemembered(before: string, now: readonly string[], lines: Lines): string[] {
  const written = new Map<string, Set<string>>();
  for (const { key, text } of lines.of(before.split('\n'))) written.set(key, (written.get(key) ?? new Set()).add(text));
  const out = now.map(text => {
    const line = lines.at(text), [was, other] = written.get(line?.key ?? '') ?? [];
    return line?.mayBeRewritten !== true ? text : was === undefined || other !== undefined ? undefined : wholeLines(was, text);
  });
  return out.every(line => line !== undefined) ? out : merge(before, now.join('\n')).split('\n');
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
  // were judged by those.
  judged: readonly string[];
}

// undefined for a file that is not whole, as one that another window is writing.
function rememberedOf(bytes: Uint8Array | undefined): Remembered | undefined {
  const areLines = (value: unknown) => Array.isArray(value) && value.every(line => typeof line === 'string');
  if (bytes === undefined) return undefined;
  try {
    const { cart, code, files, earlier, judged } = JSON.parse(new TextDecoder().decode(bytes));
    const isWhole = typeof cart === 'string' && typeof code === 'string' && [files, earlier, judged].every(areLines);
    return isWhole ? { cart, code, files, earlier, judged } : undefined;
  } catch {
    return undefined;
  }
}

// What a cart tells the others that use a generated file of the same name: its lines of text, earlier ones too, and those that
// were judged.
interface Teller { cart: string; files: readonly string[]; lines: readonly Line[]; judged: readonly Line[] }

// What the carts tell that used a generated file of one name: each line by its bytes, as the first of them writes it; the keys
// of the lines that were judged; and the characters outside PICO-8's set.
class Kin {
  readonly lines = new Map<string, string>();
  readonly judged = new Set<string>();
  readonly characters = new Set<string>();

  add({ lines, judged }: Teller): void {
    for (const { key, text, characters } of [...lines, ...judged]) {
      if (!this.lines.has(key)) this.lines.set(key, text);
      characters.forEach(character => this.characters.add(character));
    }
    judged.forEach(({ key }) => this.judged.add(key));
  }
}

// The codes of the carts as they were last, in the storage of the extension, the same in every window, and the way back of
// a code from a save by PICO-8 (m7 flow Call 8).
export class CartCodes {
  private readonly shelf: Shelf;
  // What is kept while codes are worked, which are hundreds where a project with many copies of a cart is opened: what every
  // remembered code tells, what those of one generated file tell the carts of one folder, and what the generated files hold,
  // by the digests of their texts. It goes with the last of those codes, since another window remembers more.
  private working = 0;
  private lines = new Lines();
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
    this.lines = new Lines();
    this.tellers = undefined;
    this.kin.clear();
    this.held.clear();
  }

  // The code with the text back that PICO-8 rewrote in it. files: the generated files that the cart uses, in the order of their
  // lines. typed: its lines that were typed in VS Code. remember: to be called once the cart has the code.
  async restored(cart: vscode.Uri, code: string, files: readonly string[], typed: ReadonlySet<string>): Promise<{ code: string; remember: () => Promise<void> }> {
    const last = isAscii(code) ? undefined : rememberedOf(await this.shelf.read(keyOf(cart.fsPath))), names = [...new Set(files.map(nameOf))];
    // Most carts are as they were when the window closed.
    if (isAscii(code) || (code === last?.code && names.every(name => last.files.includes(name)))) return { code, remember: async () => undefined };
    this.working++;
    try {
      const lines = new Lines(), { back, judged } = await this.judge(cart, code.split('\n'), last, files, typed, lines);
      return { code: back.join('\n'), remember: () => this.remember(cart.fsPath, last, back, names, judged, lines) };
    } finally {
      this.rests();
    }
  }

  // Three steps, the surer first: the code as the remembered one of the cart has it; a whole line as the cart had it earlier, or
  // as the carts have it that used a generated file of the same name; and what is left by its bytes alone. The carts and the
  // bytes are asked only for a cart that uses a generated file. What was judged already, in this cart or in one of those
  // others, stays as it is: so the kana that its author wrote stay whatever the generated file holds later, while text that
  // PICO-8 rewrote before the cart's first font, where nothing is judged, comes back with that font. The bytes do not judge
  // the lines typed in VS Code, and judge the others as if those were not there: what PICO-8 saved is still that where its
  // author has added lines since. judged: the lines that were judged now and stay as they are.
  private async judge(cart: vscode.Uri, given: readonly string[], last: Remembered | undefined, files: readonly string[], typed: ReadonlySet<string>,
    lines: Lines): Promise<{ back: string[]; judged: string[] }> {
    if (!lines.of(given).some(line => line.mayBeRewritten)) return { back: [...given], judged: [] };
    const earlier = lines.of(last?.earlier ?? []), settled = new Set(lines.of(last?.judged ?? []).map(line => line.key));
    let out = last === undefined ? [...given] : asRemembered(last.code, given, lines), isJudged = false;
    const open = () => out.flatMap((text, i) => {
      const line = lines.at(text);
      return line?.mayBeRewritten === true && !settled.has(line.key) ? [{ i, ...line }] : [];
    });
    const takeFrom = (known: ReadonlyMap<string, string>) => {
      for (const { i, key, text } of open()) if (known.has(key)) out[i] = wholeLines(known.get(key)!, text);
    };
    // The first of two with the same bytes counts.
    takeFrom(new Map(earlier.map(({ key, text }): [string, string] => [key, text]).reverse()));
    const used = open().length === 0 ? undefined : await this.used(files);
    if (used !== undefined) {
      const kin = await this.kinOf(cart.fsPath, used.name);
      takeFrom(kin.lines);
      kin.judged.forEach(key => settled.add(key));
      const own = [...lines.of(last?.code.split('\n') ?? []), ...earlier, ...lines.of(out)].flatMap(line => line.characters);
      const known = new Set([...used.characters, ...kin.characters, ...own]), left = new Set(open().map(({ i }) => i));
      const isTyped = given.map(line => typed.has(line)), others = out.map((line, i) => (isTyped[i] ? '' : line));
      const back = restoreTokens(others.join('\n'), known, i => !left.has(i), isSavedCode(given.filter((_, i) => !isTyped[i]))).split('\n');
      out = out.map((line, i) => (isTyped[i] ? line : back[i]));
      isJudged = true;
    }
    // Each step keeps the bytes that PICO-8 holds. This is the last look before a developer's source is written.
    const back = given.map((line, i) => (lines.at(line) !== undefined && lines.at(out[i])?.key === lines.at(line)?.key ? out[i] : line));
    return { back, judged: isJudged ? lines.of(back).filter(line => line.mayBeRewritten).map(line => line.text) : [] };
  }

  // A code without text and without judged lines leaves what is remembered as it is, since PICO-8 may still have the older
  // cart, whose next save brings its lines back. For the same reason the lines are kept that go.
  private async remember(cart: string, last: Remembered | undefined, code: readonly string[], names: readonly string[], judged: readonly string[],
    lines: Lines): Promise<void> {
    if (judged.length === 0 && !lines.of(code).some(isText)) return;
    const now = new Set(code), gone = (texts: readonly string[]) => [...new Set(texts)].filter(text => !now.has(text)).slice(0, EARLIER);
    const next: Remembered = {
      cart, code: code.join('\n'),
      // When the window opens, a cart can be read before the one that includes it, whose file it uses too.
      files: names.length > 0 ? names : last?.files ?? [],
      earlier: gone([...lines.of(last?.code.split('\n') ?? []).filter(isText).map(line => line.text), ...(last?.earlier ?? [])]),
      judged: [...new Set([...judged, ...(last?.judged.filter(text => now.has(text)) ?? []), ...gone(last?.judged ?? [])])],
    };
    await this.shelf.write(keyOf(cart), new TextEncoder().encode(JSON.stringify(next)));
    if (this.tellers === undefined || next.files.length === 0) return;
    const teller = this.tellerOf(next), tellers = await this.tellers;
    tellers.push(teller);
    for (const [key, kin] of this.kin) if (next.files.some(name => key.startsWith(`${name}\n`))) (await kin).add(teller);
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

  // The characters that a generated file holds, whose data may lie in the cart beside it; none where the file is not there or
  // cannot be read; undefined for one that the developer wrote.
  private async charactersIn(file: string): Promise<ReadonlySet<string> | undefined> {
    const [lua, data] = await Promise.all([file, dataName(file)].map(name => this.disk.read(name).then(found => found?.bytes, () => undefined)));
    const textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
    if (lua === undefined) return new Set();
    if (!isGenerated(textOf(lua))) return undefined;
    const key = [lua, data].map(bytes => bytes && digestOf(bytes)).join();
    let held = this.held.get(key);
    if (held === undefined) {
      const form = readForm(textOf(lua), data === undefined ? undefined : dataMemory(textOf(data)));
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
    return { cart, files, lines: [...this.lines.of(code.split('\n')).filter(isText), ...this.lines.of(earlier)], judged: this.lines.of(judged) };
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
