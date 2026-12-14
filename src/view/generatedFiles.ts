import * as path from 'path';
import * as vscode from 'vscode';
import { fileInFolderOf, includeLines, recordFile } from '../code/includes';
import { contentOf, isOver, lineBreakOf, sizeOf, sizeWithData, textsOf } from '../text/fileTexts';
import type { CodeSize, Content, FileTexts } from '../text/fileTexts';
import { formOf } from '../text/forms';
import { dataName, isDataCart, isGenerated, readRecord, recordLine } from '../text/generated';
import type { TextRecord } from '../text/generated';
import { countTokens } from '../text/tokens';
import { keyOf } from './codeReads';
import type { FontStore, KnownFont } from './fontStore';
import { Shelf } from './shelf';
import { isTextFile } from './textCarts';
import type { CartUse, Code } from './textCarts';
import type { Followed } from './textFiles';

// The records of as many files are remembered (m7 flow Call 5).
const KEPT_RECORDS = 256;
// The data goes beside the code where with it the code of some cart takes more than the first, and back into it where that of
// every cart takes less than the second, so that typing at the edge does not turn it back and forth (m7 flow Call 7).
const FULL: CodeSize = { bytes: 15460, characters: 65000 }, ROOMY: CodeSize = { bytes: 15000, characters: 64000 };
// As many sizes are worked out where they are asked for, the others one by one while nothing else waits.
const AT_ONCE = 4;

// What the service keeps of a generated file that a cart uses.
export interface KeptFile {
  readonly key: string;
  readonly uri: vscode.Uri;
  // What its last step found or wrote (writeOrLeave), undefined before the first.
  followed: Followed | undefined;
  // Where that step left a text that holds more than is wanted: what it had worked out.
  left: string | undefined;
  // The code of a cart that was known already is another since the last step.
  isTouched: boolean;
  // That step found a text of another program while code of the carts that was written too was still to be read anew.
  isHeld: boolean;
  // A size that its form depends on is not known yet.
  isOpen: boolean;
  // The line of the record that the file had last, undefined where it had none.
  line: string | undefined;
  content: Content | undefined;
  // The tokens of its code in the form that it has.
  tokens: number;
  // What the files become once no cart uses them any more, where a person took the last font of this cart away while the cart
  // on the disk still included them.
  leaving: { cart: vscode.Uri; texts: FileTexts } | undefined;
  // What the views of each cart were told last of the file, by the path key of the cart.
  readonly shown: Map<string, string>;
}

// What the tool writes for a record whose fonts are found. beside: the path of the data file from the folder of the carts,
// where the data can lie there; isBeside: it does. reloads: the code of one of the carts names reload.
export interface Work { record: TextRecord; content: Content; texts: FileTexts; beside: string | undefined; isBeside: boolean; reloads: boolean }

// A generated file that a cart's text uses: its name as the #include line has it, the indexes of all lines that include it, and
// its text, undefined where it is not there.
export interface UsedText { file: string; name: string; lines: number[]; lua: string | undefined }

const dataUri = (file: vscode.Uri) => vscode.Uri.file(dataName(file.fsPath));
export const isBlank = (text: string | undefined): boolean => (text ?? '').trim() === '';
export const isByHand = (lua: string | undefined): boolean => lua !== undefined && !isGenerated(lua);
// Two texts of a data file are the same whatever line breaks git has given them.
const isSame = (a: string | undefined, b: string | undefined) => a?.replace(/\r\n/g, '\n') === b?.replace(/\r\n/g, '\n');

export const isThere = (file: vscode.Uri) => vscode.workspace.fs.stat(file).then(() => true, () => false);

// Undefined where there is no file. A file that is there and cannot be read is an error, as it may be the developer's.
export async function textAt(file: vscode.Uri): Promise<string | undefined> {
  return await isThere(file) ? new TextDecoder().decode(await vscode.workspace.fs.readFile(file)) : undefined;
}

export const textsAt = async (file: vscode.Uri): Promise<FileTexts> => ({ lua: await textAt(file), data: await textAt(dataUri(file)) });

async function remove(file: vscode.Uri): Promise<void> {
  try {
    await vscode.workspace.fs.delete(file);
  } catch (error) {
    if (await isThere(file)) throw error;
  }
}

const write = (file: vscode.Uri, text: string) => vscode.workspace.fs.writeFile(file, new TextEncoder().encode(text));

// Makes of the files that are there the next ones, and writes only what is another. The data file comes before the Lua that
// reads it and goes after the Lua that reads it no more, so that PICO-8 finds no Lua without its data (m7 flow Call 7). What
// the developer wrote under either name stays.
export async function writeTexts(file: vscode.Uri, there: FileTexts, next: FileTexts): Promise<void> {
  if (isByHand(there.lua)) return;
  const data = dataUri(file), isOwn = there.data === undefined || isDataCart(there.data);
  const isWritten = next.data !== undefined && isOwn && !isSame(next.data, there.data);
  if (isWritten) await write(data, next.data!);
  try {
    if (next.lua !== undefined && next.lua !== there.lua) await write(file, next.lua);
  } catch (error) {
    // The Lua that stays reads the data that was there.
    if (isWritten) await (there.data === undefined ? remove(data) : write(data, there.data)).then(undefined, () => undefined);
    throw error;
  }
  if (next.lua === undefined && there.lua !== undefined) await remove(file);
  if (next.data === undefined && there.data !== undefined && isOwn) await remove(data);
}

const isUnder = (a: CodeSize, b: CodeSize, limit: CodeSize) => a.bytes + b.bytes < limit.bytes && a.characters + b.characters < limit.characters;
// The size of a code, or the most that it can be where it is not known yet: PICO-8 counts no more than three characters for a
// unit of text, and stores no code in more bytes than it has characters.
const atMost = ({ size, text }: Code): CodeSize => size ?? { bytes: 3 * text.length, characters: 3 * text.length };

// The generated files that the carts at hand use, and what the tool writes into them.
export class GeneratedFiles {
  private readonly kept = new Map<string, KeptFile>();
  private readonly shelf: Shelf;
  // The line that this window remembered last for each file, and the file of each name that was used last, by path keys.
  private readonly lines = new Map<string, string>();
  private readonly last = new Map<string, string>();
  private readonly unmeasured = new Set<Code>();

  constructor(private readonly fonts: FontStore, storage: vscode.Uri, log: Pick<vscode.LogOutputChannel, 'error'>) {
    this.shelf = new Shelf(storage, 'textRecords', KEPT_RECORDS, log);
  }

  all(): KeptFile[] {
    return [...this.kept.values()];
  }

  find(key: string): KeptFile | undefined {
    return this.kept.get(key);
  }

  at(file: string): KeptFile {
    const key = keyOf(file), known = this.kept.get(key);
    if (known !== undefined) return known;
    const kept: KeptFile = {
      key, uri: vscode.Uri.file(file), followed: undefined, left: undefined, isTouched: false, isHeld: false, isOpen: false, line: undefined,
      content: undefined, tokens: 0, leaving: undefined, shown: new Map(),
    };
    this.kept.set(key, kept);
    return kept;
  }

  forget(kept: KeptFile): void {
    this.kept.delete(kept.key);
  }

  // The generated file that a cart uses (m7 flow Call 5): that of the first #include line whose file has a name in .text.lua and
  // is generated or not there. One that the developer wrote is passed over.
  async usedBy(cart: vscode.Uri, cartText: string): Promise<UsedText | undefined> {
    for (const { name } of includeLines(cartText)) {
      const file = fileInFolderOf(cart.fsPath, name, process.platform), lua = isTextFile(name) ? await textAt(vscode.Uri.file(file)) : undefined;
      if (isTextFile(name) && !isByHand(lua)) return { file, name, lua, lines: linesOf(cart, cartText, file) };
    }
    return undefined;
  }

  // The record of a generated file: its own, else the one remembered of it, else that of the file of the same name that was used
  // last, as where a cart was moved or saved elsewhere without its file (m7 flow Call 5).
  async recordOf(file: string, lua: string | undefined): Promise<TextRecord | undefined> {
    const own = readRecord(lua ?? '') ?? readRecord(decoded(await this.shelf.read(keyOf(file))));
    if (own !== undefined) return own.record;
    const named = (await this.shelf.all()).map(decoded).find(text => nameKey(text.split('\n', 1)[0]) === nameKey(file));
    return readRecord(named ?? '')?.record;
  }

  // Remembers the record of a file that is used. The path stands before the record, whose line is read as that of a file.
  async remember(file: string, record: TextRecord): Promise<void> {
    const key = keyOf(file), name = nameKey(file), line = recordLine(record);
    if (this.lines.get(key) === line && this.last.get(name) === key) return;
    this.lines.set(key, line);
    this.last.set(name, key);
    await this.shelf.write(key, new TextEncoder().encode(`${file}\n${line}`));
  }

  // Nothing is remembered of the file any more, so that it is not made again for a cart that still includes it.
  async forgetRecord(file: string): Promise<void> {
    this.lines.delete(keyOf(file));
    await this.shelf.forget(keyOf(file));
  }

  // What the tool writes for the record and the carts that use the file; missing: the names of the font files that are not found.
  async work(kept: KeptFile, record: TextRecord, users: readonly CartUse[], there: FileTexts): Promise<Work | { missing: string[] }> {
    const { found, record: now } = await this.found(kept.uri, record);
    const missing = record.fonts.filter((_, k) => found[k] === undefined).map(({ file }) => path.basename(file));
    if (missing.length > 0) return { missing };
    const byCode = now.fonts.map(({ code, only }, k) => ({ code, font: found[k]!.font, only: only === true })).sort((a, b) => a.code - b.code);
    // A text starts in the default font.
    const fonts = [...byCode.filter(({ code }) => code === now.default), ...byCode.filter(({ code }) => code !== now.default)];
    const codes = [...new Set(users.flatMap(({ states }) => states.map(({ code }) => code)))];
    const content = contentOf(recordLine(now), fonts, codes.flatMap(({ strings }) => strings), kept.content);
    const reloads = codes.some(code => code.reloads), beside = besideOf(kept.uri.fsPath, users, there);
    // Where the generated file is gone, its data file tells the form that it had.
    const was = isBlank(there.lua) ? !isBlank(there.data) : formOf(there.lua!) === 'beside';
    const isBeside = this.goesBeside(kept, codes, content, was) && beside !== undefined;
    const eol = (isBlank(there.lua) ? undefined : lineBreakOf(there.lua!)) ?? users[0].cart.eol;
    return { record: now, content, texts: textsOf(content, { beside: isBeside ? beside : undefined, reloads }, eol), beside, isBeside, reloads };
  }

  // Each font of the record where it is found, and the record with their ids. A font that lies elsewhere in the project than the
  // record says, as after the cart was moved with its file, gets the path from there, by which other computers find it too.
  async found(file: vscode.Uri, record: TextRecord): Promise<{ found: (KnownFont | undefined)[]; record: TextRecord }> {
    const folder = path.dirname(file.fsPath), root = vscode.workspace.getWorkspaceFolder(file)?.uri.fsPath;
    const found = await Promise.all(record.fonts.map(font => this.fonts.find(font, folder)));
    const fonts = record.fonts.map((font, k) => {
      const at = found[k];
      if (at?.path === undefined) return at === undefined ? font : { ...font, id: at.id };
      const named = recordFile(file.fsPath, at.path, process.platform, root);
      return { ...font, id: at.id, file: keyOf(path.join(folder, named)) === keyOf(at.path) ? named : font.file };
    });
    return { found, record: { ...record, fonts } };
  }

  // Whether the data goes beside the code. While a size is not known that it depends on, the form stays as it is.
  private goesBeside(kept: KeptFile, codes: readonly Code[], content: Content, was: boolean): boolean {
    const added = sizeWithData(content), open = codes.filter(code => code.size === undefined && !isUnder(atMost(code), added, ROOMY));
    kept.isOpen = open.length > AT_ONCE;
    for (const code of open) {
      if (kept.isOpen) this.unmeasured.add(code);
      else code.size = sizeOf(code.text);
    }
    return codes.some(({ size }) => size !== undefined && isOver(size, added, FULL)) || (was && !codes.every(code => isUnder(atMost(code), added, ROOMY)));
  }

  get isMeasured(): boolean {
    return this.unmeasured.size === 0;
  }

  // Works out the next size that is not known yet, and gives the files that waited for the last of them.
  measure(): KeptFile[] {
    const [code] = this.unmeasured;
    code.size ??= sizeOf(code.text);
    this.unmeasured.delete(code);
    return this.isMeasured ? this.all().filter(kept => kept.isOpen) : [];
  }

  // Writes what was worked out. false: another program wrote one of the files since they were read, so that they are to be read
  // again first, and nothing was written.
  async put(kept: KeptFile, there: FileTexts, work: Work): Promise<boolean> {
    const now = await textsAt(kept.uri);
    if (now.lua !== there.lua || now.data !== there.data) return false;
    await writeTexts(kept.uri, there, work.texts);
    kept.line = work.content.line;
    return true;
  }

  // What a view shows of the file is what was worked out.
  took(kept: KeptFile, { content, texts }: Work): void {
    kept.content = content;
    kept.tokens = countTokens(texts.lua!);
  }
}

// The indexes of the lines of a cart's text that include the file.
export function linesOf(cart: vscode.Uri, cartText: string, file: string): number[] {
  return includeLines(cartText).filter(({ name }) => keyOf(fileInFolderOf(cart.fsPath, name, process.platform)) === keyOf(file)).map(({ line }) => line);
}

const decoded = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes);
const nameKey = (file: string) => keyOf(path.basename(file));

// The path of the data file from the folder of the carts, whose code names it. Undefined where the data cannot lie there: where
// the carts lie in several folders, or where the developer wrote a file of its name (m7 flow Call 7).
function besideOf(file: string, users: readonly CartUse[], there: FileTexts): string | undefined {
  const folders = new Map(users.map(({ cart }) => path.dirname(cart.uri.fsPath)).map(folder => [keyOf(folder), folder]));
  if (folders.size !== 1 || (there.data !== undefined && !isDataCart(there.data))) return undefined;
  const [folder] = folders.values();
  return path.relative(folder, dataName(file)).split(path.sep).join('/');
}
