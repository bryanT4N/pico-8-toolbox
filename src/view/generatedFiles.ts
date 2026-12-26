import * as path from 'path';
import * as vscode from 'vscode';
import { fileInFolderOf, includeLines } from '../code/includes';
import { drawnBy } from '../text/build';
import { wanted, withCharacters } from '../text/characters';
import { contentOf, heldIn, isOver, lineBreakOf, oneText, sizeWithData, textIn, textsOf } from '../text/fileTexts';
import type { CodeSize, Content, FileTexts, Form, Sized } from '../text/fileTexts';
import { dataFilesOf, formOf } from '../text/forms';
import { dataName, isCutShort, isDataCart, isGenerated, readRecord, recordLine, withTexts } from '../text/generated';
import type { TextRecord } from '../text/generated';
import { countTokens } from '../text/tokens';
import { isTextFile, keyOf } from './cartFiles';
import type { FontStore, FoundFont } from './fontStore';
import { renamed, TEMP_MS } from './ownFiles';
import { Shelf } from './shelf';
import { decoded, sizeIn, textAt } from './textCarts';
import type { CartUse, Code } from './textCarts';
import type { Followed } from './textFiles';
import type { TextSource, TextSources } from './textSources';

// The records of as many files are remembered (m7 flow Call 5).
const KEPT_RECORDS = 256;
// The data goes beside the code where with it the code of some cart takes more than the first, and back into it where that of
// every cart takes less than the second, so that typing at the edge does not turn it back and forth (m7 flow Call 7).
const FULL: CodeSize = { bytes: 15460, characters: 65000 }, ROOMY: CodeSize = { bytes: 15000, characters: 64000 };
// As many sizes are worked out where a step asks for them, more of them one by one while nothing else waits.
const AT_ONCE = 4;

// What the service keeps of a generated file that a cart uses.
export interface KeptFile {
  readonly key: string;
  readonly uri: vscode.Uri;
  // What its last step found or wrote (writeOrLeave), undefined before the first.
  followed: Followed | undefined;
  // A person has changed in VS Code what the code of its carts wants since that step.
  isTouched: boolean;
  // That step found a text of another program, or was to judge a person's change, while code of the carts that another program
  // wrote was still to be read anew.
  isHeld: boolean;
  // That step failed, which the log says.
  isFailing: boolean;
  // The codes whose sizes its form waits for, the longest first.
  unsized: readonly Code[];
  // The line of the record that the file had last, undefined where it had none.
  line: string | undefined;
  // What its carts want, and what it holds, which can be more.
  exact: Content | undefined;
  content: Content | undefined;
  // The text files of its record, and the characters that it drew when one of these was not found, which stay until that is found
  // or taken off the record, since nothing tells which of them are its own.
  sources: readonly TextSource[];
  drawn: readonly string[];
  // The tokens of its code in the form that it has.
  tokens: number;
  // What the views of each cart were told last of the file, by the path key of the cart.
  readonly shown: Map<string, string>;
  // The text of each cart's own strings and the text files as it was worked out last, with the strings of both and with drawn, by
  // the path key of the cart (ownOf).
  readonly owns: Map<string, { strings: readonly string[]; drawn: readonly string[]; content: Content }>;
}

// What a step makes of a record whose fonts are found. exact: what the carts and the text files want; content: what the files hold
// then, which is texts. isLeft: something of what is there stays that the tool would make otherwise. unsized: the codes whose
// sizes the form waits for. sources and drawn: as KeptFile has them.
export interface Work extends Pick<KeptFile, 'sources' | 'drawn'> {
  record: TextRecord; exact: Content; content: Content; texts: FileTexts; isLeft: boolean; unsized: readonly Code[];
}

// A generated file that a cart's text uses: its name as the #include line has it, the indexes of all lines that include it, and
// its text, undefined where it is not there.
export interface UsedText { file: string; name: string; lines: number[]; lua: string | undefined }

const dataUri = (file: vscode.Uri, number: number) => vscode.Uri.file(dataName(file.fsPath, number));
// A file that is not there, or cut short (m7 flow Task 10).
export const isBlank = (text: string | undefined): boolean => text === undefined || isCutShort(text);
export const isByHand = (lua: string | undefined): boolean => lua !== undefined && !isGenerated(lua);
// A data file that the tool may write and delete, as no cart of the developer is there.
export const isFree = (data: string | undefined): boolean => data === undefined || isDataCart(data);
// Two texts of a data file are the same whatever line breaks git has given them.
const isSame = (a: string | undefined, b: string | undefined) => a?.replace(/\r\n/g, '\n') === b?.replace(/\r\n/g, '\n');

export const isThere = (file: vscode.Uri) => vscode.workspace.fs.stat(file).then(() => true, () => false);

// The data files are as many as the Lua reads, and those of the numbers after them as long as one is there.
export async function textsAt(file: vscode.Uri): Promise<FileTexts> {
  const lua = await textAt(file), count = dataFilesOf(lua ?? '').length, data: (string | undefined)[] = [];
  for (;;) {
    const text = await textAt(dataUri(file, data.length + 1));
    if (text === undefined && data.length >= count) return { lua, data };
    data.push(text);
  }
}

// What a generated file holds as it stands, its form read as it is, with the data files that it reads, and the tokens of its code;
// undefined where it cannot be read so. Its numbers are those that a view shows where a font of its record is not found, as the
// file is not worked out again then and still runs (m7 flow Ruling 59).
export async function asItStands(file: vscode.Uri, lua: string): Promise<{ held: Sized; tokens: number } | undefined> {
  const read = readRecord(lua), text = lua.replace(/\r\n?/g, '\n');
  if (read === undefined) return undefined;
  const code = text.slice(text.indexOf(read.line) + read.line.length).replace(/^\n/, '');
  const generated = textIn({ lua: code, data: await Promise.all(dataFilesOf(code).map((_, k) => textAt(dataUri(file, k + 1)))) });
  return generated && { held: { line: read.line, generated: { text: generated, fonts: [] } }, tokens: countTokens(lua) };
}

async function remove(file: vscode.Uri): Promise<void> {
  try {
    await vscode.workspace.fs.delete(file);
  } catch (error) {
    if (await isThere(file)) throw error;
  }
}

const tempOf = (file: vscode.Uri) => vscode.Uri.file(`${file.fsPath}.tmp`);

// A file is written whole into the file of its name and .tmp beside it, which is renamed into its place in one step, so that
// PICO-8 never reads it written in part and a crash leaves it as it was (m7 flow Task 10, Ruling 84).
async function write(file: vscode.Uri, text: string): Promise<void> {
  const temp = tempOf(file);
  await vscode.workspace.fs.writeFile(temp, new TextEncoder().encode(text));
  try {
    await renamed(temp.fsPath, file.fsPath);
  } catch (error) {
    await vscode.workspace.fs.delete(temp).then(undefined, () => undefined);
    throw error;
  }
}

// Takes away a temporary file of the generated file or of its data files that a window left as it ended, which only a person
// would else (m7 flow Ruling 84). One younger than TEMP_MS can be a write under way. count: how many data files are there; the
// next one can have been under way too, as they are written in the order of their numbers.
export async function sweep(file: vscode.Uri, count: number): Promise<void> {
  for (const temp of [file, ...Array.from({ length: count + 1 }, (_, k) => dataUri(file, k + 1))].map(tempOf)) {
    const time = await vscode.workspace.fs.stat(temp).then(({ mtime }) => mtime, () => undefined);
    if (time !== undefined && Date.now() - time > TEMP_MS) await vscode.workspace.fs.delete(temp).then(undefined, () => undefined);
  }
}

// Makes of the files that are there the next ones, and writes only what is another. The data files come before the Lua that
// reads them and go after the Lua that reads them no more, the last first, so that PICO-8 finds no Lua without its data (m7 flow
// Call 7). What the developer wrote under one of the names stays.
export async function writeTexts(file: vscode.Uri, there: FileTexts, next: FileTexts): Promise<void> {
  if (isByHand(there.lua)) return;
  const written: number[] = [];
  try {
    for (const [k, data] of next.data.entries()) {
      if (data === undefined || !isFree(there.data[k]) || isSame(data, there.data[k])) continue;
      await write(dataUri(file, k + 1), data);
      written.push(k);
    }
    if (next.lua !== undefined && next.lua !== there.lua) await write(file, next.lua);
  } catch (error) {
    // The Lua that stays reads the data that was there.
    for (const k of written.reverse()) {
      const data = dataUri(file, k + 1), before = there.data[k];
      await (before === undefined ? remove(data) : write(data, before)).then(undefined, () => undefined);
    }
    throw error;
  }
  if (next.lua === undefined && there.lua !== undefined) await remove(file);
  for (let k = there.data.length - 1; k >= 0; k--) {
    if (next.data[k] === undefined && there.data[k] !== undefined && isFree(there.data[k])) await remove(dataUri(file, k + 1));
  }
}

// Whether the developer wrote a cart under one of the names that the data of these texts needs. there: the files that were read.
async function isTaken(file: vscode.Uri, there: FileTexts, texts: FileTexts): Promise<boolean> {
  const found = await Promise.all(texts.data.map((_, k) => (k < there.data.length ? there.data[k] : textAt(dataUri(file, k + 1)))));
  return !found.every(isFree);
}

const isUnder = (a: CodeSize, b: CodeSize, limit: CodeSize) => a.bytes + b.bytes < limit.bytes && a.characters + b.characters < limit.characters;
// The size of a code, or the most that it can be where it is not known yet: PICO-8 counts no more than three characters for a
// unit of text, and stores no code in more bytes than it has characters.
const atMost = ({ size, text }: Code): CodeSize => size ?? { bytes: 3 * text.length, characters: 3 * text.length };

// Whether the data goes beside the code. was: whether it lies there, which stays so while sizes are not known that the form
// depends on, those of the codes unsized, the longest first.
function goesBeside(codes: readonly Code[], content: Content, was: boolean): { isBeside: boolean; unsized: Code[] } {
  const added = sizeWithData(content), isRoomy = (code: Code) => isUnder(atMost(code), added, ROOMY);
  const isFull = ({ size }: Code) => size !== undefined && isOver(size, added, FULL);
  let unsized = codes.some(isFull) ? [] : codes.filter(code => code.size === undefined && !isRoomy(code));
  if (unsized.length <= AT_ONCE) {
    unsized.forEach(sizeIn);
    unsized = [];
  }
  return { isBeside: codes.some(isFull) || (was && !codes.every(isRoomy)), unsized: unsized.sort((a, b) => b.text.length - a.text.length) };
}

const literalsIn = (sources: readonly TextSource[]) => sources.flatMap(({ literals }) => literals);

// Whether a person has changed in an editor what the text files want, before: as the last step read them.
const isEdited = (before: readonly TextSource[], sources: readonly TextSource[]) => sources.some(({ key, version, literals }) => {
  const last = before.find(source => source.key === key);
  return last !== undefined && last.version !== version && !isSameList(last.literals, literals);
});

// The generated files that the carts at hand use, and what the tool writes into them.
export class GeneratedFiles {
  private readonly kept = new Map<string, KeptFile>();
  private readonly shelf: Shelf;

  constructor(private readonly fonts: FontStore, private readonly textSources: TextSources, storage: vscode.Uri, log: Pick<vscode.LogOutputChannel, 'error'>) {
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
      key, uri: vscode.Uri.file(file), followed: undefined, isTouched: false, isHeld: false, isFailing: false, unsized: [], line: undefined,
      exact: undefined, content: undefined, sources: [], drawn: [], tokens: 0, shown: new Map(), owns: new Map(),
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

  // The record of a generated file: its own, else the one remembered of it, else that of the file of the same name that a person
  // changed or ran last, as where a cart was moved or saved elsewhere without its file (m7 flow Call 5).
  async recordOf(file: string, lua: string | undefined): Promise<TextRecord | undefined> {
    const own = readRecord(lua ?? '') ?? readRecord(remembered(await this.shelf.read(keyOf(file))).line);
    if (own !== undefined) return own.record;
    const named = (await this.shelf.all()).map(remembered).filter(other => nameKey(other.file) === nameKey(file)).sort((a, b) => b.used - a.used);
    for (const { file: from, line } of named) {
      const record = readRecord(line)?.record;
      if (record !== undefined) return this.withTextsOf(record, from, file);
    }
    return undefined;
  }

  // The record of the file at from with its text files as the file at to names them.
  async withTextsOf(record: TextRecord, from: string, to: string): Promise<TextRecord> {
    return record.texts === undefined ? record : withTexts(record, await this.textSources.namesFor(to, await this.textSources.pathsOf(from, record.texts)));
  }

  // Remembers the record of a file. isUsed: a person has changed it or run its cart now, and not only opened the project. Another
  // window may have forgotten or changed what is remembered, so that is read each time. Gives whether nothing was.
  async remember(file: string, record: TextRecord, isUsed: boolean): Promise<boolean> {
    const key = keyOf(file), line = recordLine(record), known = remembered(await this.shelf.read(key));
    if (isUsed || known.line !== line) await this.shelf.write(key, new TextEncoder().encode([file, line, isUsed ? Date.now() : known.used].join('\n')));
    return known.line === '';
  }

  // Nothing is remembered of the file any more, so that it is not made again for a cart that still includes it.
  async forgetRecord(file: string): Promise<void> {
    await this.shelf.forget(keyOf(file));
  }

  // What the tool makes of the file for the record and the carts that use it; missing: the names of the font files that are not
  // found. Where nothing is wrong with what is there, characters that are wanted no more stay, and so does the form of a file
  // that another program has put there (m7 flow Call 6); isExact, or once a person has edited a text file: they do not. waits: as
  // for found.
  async work(kept: KeptFile, record: TextRecord, users: readonly CartUse[], there: FileTexts, isExact: boolean, waits = false):
    Promise<Work | { missing: string[] }> {
    const { found, record: now } = await this.found(kept.uri, record, waits);
    const missing = record.fonts.filter((_, k) => found[k] === undefined).map(({ file }) => path.basename(file));
    if (missing.length > 0) return { missing };
    const byCode = now.fonts.map(({ code, only }, k) => ({ code, font: found[k]!.font, only: only === true })).sort((a, b) => a.code - b.code);
    // A text starts in the default font.
    const fonts = [...byCode.filter(({ code }) => code === now.default), ...byCode.filter(({ code }) => code !== now.default)];
    const codes = [...new Set(users.flatMap(({ states }) => states.map(({ code }) => code)))];
    const sources = await this.textSources.read(kept.uri.fsPath, now.texts ?? []);
    const text = sources.some(({ fault }) => fault !== undefined) ? textIn(there) : undefined, drawn = text === undefined ? [] : drawnBy(text);
    const strings = [...codes.flatMap(code => code.strings), ...literalsIn(sources)];
    const want = withCharacters(wanted(strings, fonts.map(({ code }) => code)), drawn);
    const exact = contentOf(recordLine(now), fonts, want, kept.exact);
    const form: Form = { beside: besideOf(kept.uri.fsPath, users), reloads: codes.some(code => code.reloads) };
    const held = isExact || isEdited(kept.sources, sources) ? undefined : heldIn(there, exact, form, kept.content);
    const left = held?.content === exact && kept.followed?.own === oneText(there) ? undefined : held, content = left?.content ?? exact;
    // Where the generated file is gone, its first data file tells the form that it had.
    const was = isBlank(there.lua) ? !isBlank(there.data[0]) : formOf(there.lua!) === 'beside', { isBeside, unsized } = goesBeside(codes, content, was);
    const eol = (isBlank(there.lua) ? undefined : lineBreakOf(there.lua!)) ?? users[0].cart.eol;
    // The data stays in the code where the developer wrote a cart under one of the names that it needs.
    const textsFor = async (of: Content, lies: Form) => {
      const texts = textsOf(of, lies, eol);
      return await isTaken(kept.uri, there, texts) ? textsOf(of, { ...lies, beside: undefined }, eol) : texts;
    };
    const own = await textsFor(exact, { ...form, beside: isBeside ? form.beside : undefined });
    if (left === undefined) return { record: now, exact, content, sources, drawn, texts: own, isLeft: false, unsized };
    const texts = await textsFor(content, { beside: isBeside || was ? form.beside : undefined, reloads: left.reloads });
    return { record: now, exact, content, sources, drawn, texts, isLeft: unsized.length > 0 || oneText(texts) !== oneText(own), unsized };
  }

  // Each font of the record where it is found, and the record with their ids, which are others where a font was redrawn. The
  // path of a font stays as the record has it, wherever the font is found, so that opening a project changes no file: it
  // changes only with a change of the fonts (m7 flow Ruling 63). waits: a person waits for the answer, which then waits for a
  // font that is looked for by its name (FontStore.find).
  async found(file: vscode.Uri, record: TextRecord, waits = false): Promise<{ found: (FoundFont | undefined)[]; record: TextRecord }> {
    const folder = path.dirname(file.fsPath), found = await Promise.all(record.fonts.map(font => this.fonts.find(font, folder, waits)));
    const fonts = record.fonts.map((font, k) => (found[k] === undefined ? font : { ...font, id: found[k]!.id }));
    return { found, record: { ...record, fonts } };
  }

  // A file whose form waits for sizes.
  unsized(): KeptFile | undefined {
    return this.all().find(({ unsized }) => unsized.length > 0);
  }

  // Works out the next size that the file waits for. true: its form is known, as one cart has no room for the data in its code or
  // as this was the last size.
  measure(kept: KeptFile): boolean {
    const [code, ...others] = kept.unsized;
    kept.unsized = isOver(sizeIn(code), sizeWithData(kept.content!), FULL) ? [] : others;
    return kept.unsized.length === 0;
  }

  // Makes these texts of the files, with the line of their record. false: another program wrote one of the files since they were
  // read, so that they are to be read again first, and nothing was written.
  async put(kept: KeptFile, there: FileTexts, texts: FileTexts, line: string): Promise<boolean> {
    const now = await textsAt(kept.uri);
    if (now.lua !== there.lua || !isSameList(now.data, there.data)) return false;
    await writeTexts(kept.uri, there, texts);
    kept.line = line;
    return true;
  }

  // The files are as was worked out, which a view shows of them.
  took(kept: KeptFile, { exact, content, sources, drawn, texts, unsized }: Work): void {
    Object.assign(kept, { exact, content, sources, drawn, unsized, tokens: countTokens(texts.lua!) });
  }

  // The text that the strings of the cart's code alone want of the fonts of the file with the text files of its record, as the
  // file was worked out last: what the export of the cart carries and its page shows, where the file holds the characters of
  // other carts too (m7 review F2); undefined before the file was worked out. The last one of each cart is kept, so that a cart
  // whose strings are as they were costs nothing, and one whose strings want what all the carts of the file want takes the file's.
  ownOf(kept: KeptFile, cart: string, code: Code): Content | undefined {
    const { content, exact, drawn } = kept, last = kept.owns.get(cart), strings = [...code.strings, ...literalsIn(kept.sources)];
    if (content === undefined) return undefined;
    if (last?.content.line === content.line && isSameList(last.strings, strings) && isSameList(last.drawn, drawn)) return last.content;
    const own = contentOf(content.line, content.fonts, withCharacters(wanted(strings, content.fonts.map(font => font.code)), drawn), exact);
    kept.owns.set(cart, { strings, drawn, content: own });
    return own;
  }
}

const isSameList = (a: readonly (string | undefined)[], b: readonly (string | undefined)[]) =>
  a === b || (a.length === b.length && a.every((item, k) => item === b[k]));

// The indexes of the lines of a cart's text that include the file.
export function linesOf(cart: vscode.Uri, cartText: string, file: string): number[] {
  return includeLines(cartText).filter(({ name }) => keyOf(fileInFolderOf(cart.fsPath, name, process.platform)) === keyOf(file)).map(({ line }) => line);
}

const nameKey = (file: string) => keyOf(path.basename(file));

// What is remembered of a file: its path, the line of its record, and when a person changed or ran it last, in milliseconds.
function remembered(bytes: Uint8Array | undefined): { file: string; line: string; used: number } {
  const [file = '', line = '', used = '0'] = (decoded(bytes) ?? '').split('\n');
  return { file, line, used: Number(used) };
}

// The path of the generated file from the folder of the carts, whose code names the data files beside it. Undefined where the
// carts lie in several folders, so that no such name is that of the file for all of them (m7 flow Call 7).
function besideOf(file: string, users: readonly CartUse[]): string | undefined {
  const folders = new Map(users.map(({ cart }) => path.dirname(cart.uri.fsPath)).map(folder => [keyOf(folder), folder]));
  if (folders.size !== 1) return undefined;
  const [folder] = folders.values();
  return path.relative(folder, file).split(path.sep).join('/');
}
