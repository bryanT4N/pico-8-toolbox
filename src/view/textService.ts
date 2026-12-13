import * as path from 'path';
import { isDeepStrictEqual } from 'util';
import * as vscode from 'vscode';
import { cartFormat } from '../cart/cart';
import { readP8, sectionLines } from '../cart/p8';
import { includedFile } from '../code/includes';
import { lsApiVersion, lsCartStrings, lsPresent } from '../code/ls';
import type { CartStrings } from '../code/ls';
import type { Literal } from '../text/characters';
import { generate } from '../text/generate';
import type { FontInput, Generated } from '../text/generate';
import { fileText, generatedName, isGenerated, readRecord, recordLine } from '../text/generated';
import type { TextRecord } from '../text/generated';
import type { CartFiles } from './cartFiles';
import { CodeReads, filesOf, keyOf } from './codeReads';
import type { CartEntry } from './codeReads';
import type { FontFiles, FontState } from './fontFiles';
import type { TextFontShown, TextShown } from './protocol';
import { generatedFile, generatedIncludes, MAX_FONTS, ownInclude, recordOf, settingOf } from './textSettings';
import type { GeneratedIncludes, TextFont, TextSetting, TextSettingStore } from './textSettings';

// A string literal of the cart's code: file, the uri of the file it starts in, as PICO-8-LS gives it; raw and value, as
// the characters that the cart wants are told by them (m7 Call 6).
export interface TextString { file: string; raw: string; value: string }

// The reading of the strings of a cart's code (m7 Call 9). read: the literals in reading order, without those of the
// cart's own generated file where PICO-8 Toolbox generated it. needsLs: no PICO-8-LS gives version 4 of its interface;
// install: VS Code has none at all, kept in the reading so that its coming or going is another reading. unreadable: no
// answer, a cart that PICO-8-LS did not read, or code cut by an error before any reading.
export type TextReading = { kind: 'read'; strings: TextString[] } | { kind: 'needsLs'; install: boolean } | { kind: 'unreadable' };

// The state of a cart's text, for the text of the cart given (m7 Call 9). setting: the cart's fonts as stored, or taken
// from a record, or none. fonts: each font of the setting, by code, with the state of its file. reading: the latest
// reading, undefined before the first. includes: the generated files that the text includes. record: that of the
// setting, which Generate writes; none without a font. generated: what Generate would give, while the setting has a
// font, every font reads and the reading is read. generate: Generate would change something, as the cart does not
// include its own generated file or that file's record differs from the setting's.
export interface TextState {
  setting: TextSetting;
  fonts: { font: TextFont; state: FontState }[];
  reading: TextReading | undefined;
  includes: GeneratedIncludes;
  record: TextRecord | undefined;
  generated: Generated | undefined;
  generate: boolean;
}

// What the keeping in step keeps of a cart between its steps (m7 Call 11). worked: the text that it worked out for the
// cart's generated file at its last step; own: the text of that file that it counts as its own, its last write or the
// text it last found in step, whichever came later; replaced: the texts of the file that it has replaced since worked
// last changed; logged: whether it has logged a leaving since it last found the file in step.
export interface Followed { worked: string; own: string | undefined; replaced: readonly string[]; logged: boolean }

// What the service keeps of a cart besides its reading. generated: what generate last gave the cart, with what it was
// given, which the state of a cart whose reading, fonts and included files have not changed gives again without
// building the stream again. followed: what the keeping in step keeps of it.
interface Kept {
  generated: { reading: TextReading; left: string | undefined; fonts: FontInput[]; result: Generated };
  followed: Followed;
}
type CartText = CartEntry<TextReading, Kept>;

const uriKey = (uri: string) => keyOf(vscode.Uri.parse(uri).fsPath);

// The literals of a reading that generate is given, without those of the file of the path key left, the first included
// generated file of another name: they are that file's stream and code, which no text of the cart writes (m7 Call 9).
const literalsOf = (reading: { strings: TextString[] }, left: string | undefined): Literal[] =>
  reading.strings.filter(s => left === undefined || uriKey(s.file) !== left).map(({ raw, value }) => ({ raw, value }));

const UNREADABLE: TextReading = { kind: 'unreadable' };

// The reading of an answer (m7 Call 9). The cart's own generated file may be missing, as before the first Generate or
// once deleted by hand. The strings of the file of its name are left out unless byHand: they are the generated code's,
// which no text of the cart writes, while those of a file of that name that the developer wrote are the cart's own text.
// A cart being typed into is cut and whole by turns, so a syntax error or another missing include keeps the last reading.
function readingOf(cart: vscode.Uri, answer: CartStrings | undefined, last: TextReading | undefined, byHand: boolean): TextReading {
  if (answer === undefined || answer.incomplete.some(part => part.kind === 'not-read')) return UNREADABLE;
  const own = keyOf(generatedFile(cart.fsPath, process.platform));
  const whole = answer.incomplete.every(part => {
    const file = part.kind === 'missing-include' ? includedFile(cart.fsPath, part.name, process.platform) : undefined;
    return file !== undefined && keyOf(file) === own;
  });
  if (!whole) return last?.kind === 'read' ? last : UNREADABLE;
  const strings = answer.strings.filter(s => byHand || uriKey(s.file) !== own).map(({ file, raw, value }) => ({ file, raw, value }));
  return { kind: 'read', strings };
}

// The text of a file on the disk; undefined where it cannot be read. A generated file is read from the disk alone, for
// its record too: Generate, its Undo, the keeping in step and PICO-8 read and write the file on the disk, and a document
// of it may hold an older text, or outlive its deleted file (m7 Call 9).
async function diskText(file: string): Promise<string | undefined> {
  try {
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.file(file)));
  } catch {
    return undefined;
  }
}

// Whether the answer holds strings of the file of the cart's generated file's name and that file on the disk is one that
// the developer wrote, not generated and readable (m7 Call 9). The file is read only where the answer holds a string of
// it, so a cart without one costs no read.
async function ownByHand(cart: vscode.Uri, answer: CartStrings): Promise<boolean> {
  const file = generatedFile(cart.fsPath, process.platform), own = keyOf(file);
  if (!answer.strings.some(s => uriKey(s.file) === own)) return false;
  const text = await diskText(file);
  return text !== undefined && !isGenerated(text);
}

// The setting that a cart whose setting is not stored takes from a record (m7 Call 8): that of its own generated file
// where its text includes it, else that of the first other generated file that it includes.
function recordSetting(cart: vscode.Uri, includes: GeneratedIncludes): TextSetting | undefined {
  const found = includes.own?.record ?? includes.other?.record;
  return found === undefined ? undefined : settingOf(found.record, cart.fsPath, process.platform);
}

// A symbolic link to a file is a file.
async function isFile(file: string): Promise<boolean> {
  try {
    return ((await vscode.workspace.fs.stat(vscode.Uri.file(file))).type & vscode.FileType.File) !== 0;
  } catch {
    return false;
  }
}

// The text of a cart: that of its open document, else of its file; undefined where neither can be read (m7 Call 11).
async function cartTextOf(cart: vscode.Uri): Promise<string | undefined> {
  const key = cart.toString();
  return vscode.workspace.textDocuments.find(document => document.uri.toString() === key)?.getText() ?? diskText(cart.fsPath);
}

// The code of a cart's text: its __lua__ lines joined by a line feed; undefined for a text that is no cart.
function codeOf(cartText: string): string | undefined {
  const read = readP8(cartText);
  return read.kind === 'cart' && read.cart.layout !== undefined ? sectionLines(cartText, read.cart.layout, 'lua').join('\n') : undefined;
}

// The carts of the folder of a file whose name is that of their generated file, by the names that the folder lists;
// none where the folder cannot be listed.
async function cartsNamed(file: vscode.Uri): Promise<vscode.Uri[]> {
  const folder = vscode.Uri.joinPath(file, '..'), name = keyOf(path.posix.basename(file.path));
  try {
    return (await vscode.workspace.fs.readDirectory(folder))
      .filter(([entry]) => cartFormat(entry) === 'p8' && keyOf(generatedName(entry)) === name)
      .map(([entry]) => vscode.Uri.joinPath(folder, entry));
  } catch {
    return [];
  }
}

const sameInputs = (a: readonly FontInput[], b: readonly FontInput[]) =>
  a.length === b.length && a.every((input, k) => input.code === b[k].code && input.font === b[k].font && input.only === b[k].only);

// What the keeping in step works from for one cart (m7 Call 11). cart: its path; cartText: its text; generated: the text
// of its generated file on the disk, undefined where there is none; other: the path of the first generated file of
// another name with a record that it includes (m7 Call 9); setting: its fonts; fonts: the state of each font file of the
// setting by its path; reading: the latest reading of its strings.
export interface Follow {
  cart: string;
  cartText: string;
  generated: string | undefined;
  other: string | undefined;
  setting: TextSetting;
  fonts: ReadonlyMap<string, FontState>;
  reading: TextReading | undefined;
}

// The text that the keeping in step works out for a cart's generated file, or undefined where it follows nothing (m7
// Call 11). It follows a cart whose text includes the file, whose file has a record, each of whose record's fonts is a
// font of the setting with the same code and base name whose file reads, and whose reading is read. The record decides,
// not the setting: its line as written, its fonts and their codes, its default and its restrictions, so that a setting
// changed and not yet generated does not reach the file by itself. The text has the line break that the file has after
// its first line.
export function followedText(follow: Follow): string | undefined {
  const { generated, reading } = follow, platform = process.platform;
  if (generated === undefined || reading?.kind !== 'read' || ownInclude(follow.cart, follow.cartText, platform) === undefined) return undefined;
  const found = readRecord(generated);
  if (found === undefined) return undefined;
  const { record, line } = found;
  const name = (file: string) => keyOf(path.basename(file));
  const byCode = [...record.fonts].sort((a, b) => a.code - b.code);
  const inputs: FontInput[] = [];
  for (const font of [...byCode.filter(f => f.code === record.default), ...byCode.filter(f => f.code !== record.default)]) {
    const own = follow.setting.fonts.find(f => f.code === font.code && name(f.file) === name(font.file));
    const state = own === undefined ? undefined : follow.fonts.get(own.file);
    if (state === undefined || typeof state === 'string') return undefined;
    inputs.push({ code: font.code, font: state, only: font.only === true });
  }
  const eol = /\r\n|\r|\n/.exec(generated)![0];
  return fileText(line, generate(inputs, literalsOf(reading, follow.other === undefined ? undefined : keyOf(follow.other))).code, eol);
}

// What a step of the keeping in step does with the text that it works out and the file's text, and what it keeps of the
// cart then, from what it kept before, last (m7 Call 11). While the text that it works out stands, it replaces a text of
// the file that is neither its own last write nor the text it last found in step once and not a second time: where a
// text that it has replaced comes back, it leaves the file, and logs that once until it finds the file in step again. A
// file found in step holds the text that the follow would write, so it counts as the follow's own, as after its own
// write, whether this window wrote it or found it so, as after a clone. What tells a second writer, as a second window
// with another version of a font, from a change of the code is that the same text comes back, whatever the time
// between. write: the step writes text, and keeps followed only once it has; log: the step logs the leaving.
export function writeOrLeave(last: Followed | undefined, text: string, file: string): { followed: Followed; write: boolean; log: boolean } {
  const kept: Followed = { worked: text, own: last?.own, replaced: last?.worked === text ? last.replaced : [], logged: last?.logged ?? false };
  if (file === text) return { followed: { ...kept, own: text, logged: false }, write: false, log: false };
  if (file === kept.own) return { followed: { ...kept, own: text }, write: true, log: false };
  if (kept.replaced.includes(file)) return { followed: { ...kept, logged: true }, write: false, log: !kept.logged };
  return { followed: { ...kept, own: text, replaced: [...kept.replaced, file] }, write: true, log: false };
}

// The state of the text of every cart that a view shows (m7 Calls 8 and 9): the latest reading of the strings of each
// cart's code, read and awaited as the palette is, and also after a change on disk that CartFiles reports, its fonts,
// and what Generate would give. onDidChange also tells that the fonts of a cart changed, or its generated file as
// Generate wrote it. The service also keeps the generated file of every cart that cartFiles knows in step with the
// cart's code (m7 Call 11).
export class TextService extends CodeReads<TextReading, Kept> {
  // Whether the restoration of the cart's text after a save by PICO-8 would leave its code as it is (m7 Calls 11 and
  // 14); the keeping in step leaves a cart alone until then. code: the cart's __lua__ lines joined by a line feed.
  settled: (cart: vscode.Uri, code: string) => Promise<boolean> = async () => true;
  // The steps of the keeping in step, one at a time, so that the carts found at activation are worked one after the
  // other and no two steps of one cart overlap.
  private steps: Promise<void> = Promise.resolve();
  private disposed = false;

  constructor(readonly settings: TextSettingStore, readonly files: FontFiles, private readonly cartFiles: CartFiles,
    private readonly log: Pick<vscode.LogOutputChannel, 'error' | 'warn'>) {
    super();
    this.subscriptions.push(
      settings.onDidChange(uri => this.changed.fire(uri)),
      cartFiles.onDidFind(cart => this.queue(cart)),
      cartFiles.onDidChangeFile(file => void this.fileChanged(file)),
    );
  }

  override dispose(): void {
    this.disposed = true;
    super.dispose();
  }

  // The fonts of the cart as stored, or none.
  setting(cart: vscode.Uri): TextSetting {
    return this.settings.get(cart) ?? { fonts: [] };
  }

  // Asks PICO-8-LS now and gives the latest reading of the cart. Only the answer of the cart's latest read counts, and
  // an earlier read gives what the latest gives. An answer that is missing leaves the files to watch as they were.
  read(cart: vscode.Uri): Promise<TextReading> {
    const entry = this.entryOf(cart);
    const request = ++entry.request;
    const latest = (async (): Promise<TextReading> => {
      const version = await lsApiVersion();
      const needsLs = version === undefined || version < 4;
      const answer = needsLs ? undefined : await lsCartStrings(cart);
      if (request !== entry.request) return entry.latest!;
      const byHand = answer !== undefined && await ownByHand(cart, answer);
      if (request !== entry.request) return entry.latest!;
      if (answer !== undefined) entry.files = filesOf(cart, answer);
      const reading: TextReading = needsLs ? { kind: 'needsLs', install: !lsPresent() } : readingOf(cart, answer, entry.reading, byHand);
      if (entry.reading === undefined || !isDeepStrictEqual(entry.reading, reading)) {
        entry.reading = reading;
        this.changed.fire(entry.uri);
      }
      return entry.reading;
    })();
    entry.latest = latest;
    return latest;
  }

  // The state of the cart changed outside the service, as when Generate or its Undo wrote its generated file.
  refresh(cart: vscode.Uri): void {
    this.changed.fire(cart);
  }

  // The state of the cart for its text as given. A cart whose setting is not stored takes it from the record of its own
  // generated file where its text includes it, else from that of the first other generated file that it includes, and
  // stores it, once; a store that fails is tried again by the next state (m7 Call 8).
  async state(cart: vscode.Uri, cartText: string): Promise<TextState> {
    const platform = process.platform;
    const includes = await generatedIncludes(cart.fsPath, cartText, platform, diskText);
    const setting = this.settings.get(cart) ?? await this.fromRecord(cart, includes) ?? { fonts: [] };
    const fonts = await Promise.all(setting.fonts.map(async font => ({ font, state: await this.files.state(font.file) })));
    const reading = this.last(cart);
    const record = recordOf(setting, cart.fsPath, platform);
    const generated = this.generated(this.entryOf(cart), setting, fonts, reading, includes);
    const ownRecord = includes.own?.record;
    const generate = generated !== undefined && record !== undefined && (ownRecord === undefined || recordLine(ownRecord.record) !== recordLine(record));
    return { setting, fonts, reading, includes, record, generated, generate };
  }

  // The state of the cart's text as a view of it shows it (m7 Call 9).
  async shown(cart: vscode.Uri, cartText: string): Promise<TextShown> {
    const reading = this.last(cart);
    if (reading?.kind === 'needsLs') return { kind: 'needsLs', install: reading.install };
    return textShown(await this.state(cart, cartText));
  }

  private async fromRecord(cart: vscode.Uri, includes: GeneratedIncludes): Promise<TextSetting | undefined> {
    const setting = recordSetting(cart, includes);
    if (setting !== undefined) await Promise.resolve(this.settings.set(cart, setting)).then(undefined, () => undefined);
    return setting;
  }

  // A cart that CartFiles knows waits for a change of the text of its code whether a view watches it or not, as its
  // generated file follows that code (m7 Call 11), so the closing of its last view ends no wait.
  protected override waits(entry: CartText): boolean {
    return super.waits(entry) || this.cartFiles.knows(entry.uri);
  }

  // A cart that is watched is read at once, as the palette's service reads it, and its step of the follow takes that
  // reading, so that one change asks PICO-8-LS once (m7 Call 11).
  protected override waited(entry: CartText): void {
    this.queue(entry.uri, entry.watches > 0 ? this.read(entry.uri) : undefined);
  }

  // A step that fails, as a write of the file, is logged, and the next change tries again.
  private queue(cart: vscode.Uri, reading?: Promise<TextReading>): void {
    this.steps = this.steps.then(() => this.step(cart, reading)).then(undefined, error => {
      this.log.error(`The generated file of ${cart.fsPath} could not be kept in step:`, error);
    });
  }

  // A file changed, appeared or went on the disk: each cart of which it is the cart itself, a file of its code or its
  // generated file waits anew, as for a change of a document (m7 Call 11).
  private async fileChanged(file: vscode.Uri): Promise<void> {
    const key = keyOf(file.fsPath), carts = this.cartsOfFile(key);
    if (this.cartFiles.knows(file) && !carts.some(entry => entry.key === key)) carts.push(this.entryOf(file));
    if (/\.text\.lua$/i.test(file.path)) {
      for (const cart of await cartsNamed(file)) if (this.cartFiles.knows(cart)) carts.push(this.entryOf(cart));
    }
    if (!this.disposed) new Set(carts).forEach(entry => this.wait(entry));
  }

  // One step of the keeping in step of a cart (m7 Call 11): where CartFiles knows the cart and its generated file lies
  // beside it, and the restoration of its text would change nothing, the file gets the text that followedText works out
  // from the cart's text, the file's text on the disk, the setting and the reading, where writeOrLeave writes it. A cart
  // whose setting is not stored has the one that its generated file records, as its view would take it, which is not
  // stored here. reading: the read that the wait made for a view, else the step asks PICO-8-LS itself.
  private async step(cart: vscode.Uri, reading: Promise<TextReading> | undefined): Promise<void> {
    const platform = process.platform, file = generatedFile(cart.fsPath, platform);
    if (this.disposed || !this.cartFiles.knows(cart) || !await isFile(file)) return;
    const entry = this.entryOf(cart);
    const cartText = await cartTextOf(cart);
    const code = cartText === undefined ? undefined : codeOf(cartText);
    if (cartText === undefined || code === undefined || !await this.settled(cart, code)) return;
    const read = await (reading ?? this.read(cart));
    const generated = await diskText(file);
    const own = keyOf(file);
    const includes = await generatedIncludes(cart.fsPath, cartText, platform, async named => (keyOf(named) === own ? generated : diskText(named)));
    const setting = this.settings.get(cart) ?? recordSetting(cart, includes) ?? { fonts: [] };
    const fonts = new Map(await Promise.all(setting.fonts.map(async font => [font.file, await this.files.state(font.file)] as const)));
    const text = followedText({ cart: cart.fsPath, cartText, generated, other: includes.other?.path, setting, fonts, reading: read });
    if (text === undefined || generated === undefined || this.disposed) return;
    const next = writeOrLeave(entry.followed, text, generated);
    if (!next.write) {
      entry.followed = next.followed;
      if (next.log) this.log.warn(`${file} holds a text again that was already replaced once; it is left as it is until the cart's code or its `
        + 'fonts change.');
      return;
    }
    // A file written meanwhile, as by Generate, is left to the step that its change starts.
    if (await diskText(file) !== generated || this.disposed) return;
    await vscode.workspace.fs.writeFile(vscode.Uri.file(file), new TextEncoder().encode(text));
    entry.followed = next.followed;
  }

  // What Generate would give: the default font first, then the others by code, from the literals of the reading without
  // those of the first included generated file of another name, whether Generate would replace it or not, since they
  // are generated code either way (m7 Calls 9 and 10).
  private generated(entry: CartText, setting: TextSetting, fonts: TextState['fonts'], reading: TextReading | undefined,
    includes: GeneratedIncludes): Generated | undefined {
    if (reading?.kind !== 'read' || fonts.length === 0) return undefined;
    const ordered = [...fonts.filter(({ font }) => font.code === setting.default), ...fonts.filter(({ font }) => font.code !== setting.default)];
    const inputs: FontInput[] = [];
    for (const { font, state } of ordered) {
      if (typeof state === 'string') return undefined;
      inputs.push({ code: font.code, font: state, only: font.only === true });
    }
    const left = includes.other === undefined ? undefined : keyOf(includes.other.path);
    const kept = entry.generated;
    if (kept !== undefined && kept.reading === reading && kept.left === left && sameInputs(kept.fonts, inputs)) return kept.result;
    const result = generate(inputs, literalsOf(reading, left));
    entry.generated = { reading, left, fonts: inputs, result };
    return result;
  }
}

// The state as a view shows it: the fonts by code, with their sizes or the problems of their files, and what Generate
// would give (m7 Call 9).
export function textShown(state: TextState): TextShown {
  const { setting, fonts, reading, includes, generated } = state;
  const shownFonts = fonts.map(({ font, state: read }): TextFontShown => {
    const share = generated?.fonts.find(entry => entry.code === font.code);
    return {
      code: font.code,
      name: path.basename(font.file),
      ...(typeof read === 'string' ? { problem: read } : { size: read.size }),
      only: font.only === true,
      ...(share === undefined ? {} : { bytes: share.bytes }),
      missing: share?.missing ?? [],
    };
  });
  return {
    kind: 'fonts',
    fonts: shownFonts,
    ...(setting.default === undefined ? {} : { default: setting.default }),
    canAdd: setting.fonts.length < MAX_FONTS,
    code: reading === undefined ? 'notRead' : reading.kind === 'read' ? 'read' : 'unreadable',
    generate: state.generate,
    ...(includes.own?.record === undefined ? {} : { file: { name: includes.name, line: includes.own.line + 1 } }),
    ...(generated === undefined ? {} : { bytes: generated.bytes, tokens: generated.tokens }),
  };
}
