import * as vscode from 'vscode';
import { layoutOf, luaCode } from '../cart/p8';
import { includesFile } from '../code/includes';
import { codeOf, pasted } from '../code/pasted';
import { mentions } from '../code/tokens';
import { tellingStrings, wanted } from '../text/characters';
import { sizeOf } from '../text/fileTexts';
import type { CodeSize } from '../text/fileTexts';
import { FONT_CODES, isCutShort, isGenerated } from '../text/generated';
import { countTokens } from '../text/tokens';
import { isTextFile, keyOf } from './cartFiles';
import type { CartFiles } from './cartFiles';
import type { CartTexts } from './textRestore';

// Whether a cart's text may include such a file, asked before the cart is read, since most carts of a workspace include none.
const mayInclude = (cartText: string): boolean => /#include [^\r\n]*\.text\.lua/i.test(cartText);

// The code of a cart as PICO-8 runs it, without its generated files, and what these take from it: the strings that want
// something of a font, and whether it names reload and cstore. size and tokens: once they were asked for, since the size of a
// large game takes 20 ms to work out, and the room of each cart that a view shows has both (m7 room, m7 review F4).
export interface Code { text: string; strings: readonly string[]; reloads: boolean; stores: boolean; size?: CodeSize; tokens?: number }

export const sizeIn = (code: Code): CodeSize => code.size ??= sizeOf(code.text);
export const tokensIn = (code: Code): number => code.tokens ??= countTokens(code.text);

// A generated file that a cart includes, or a file of such a name that is not there. isBlank: there is no file, or one cut short.
export interface UsedFile { key: string; path: string; isBlank: boolean }

// A cart as it stands in one place: its code, the generated files that it includes, and the path keys of the other files of its
// code, whether they are there or not.
export interface CartState { code: Code; uses: readonly UsedFile[]; files: ReadonlySet<string> }

// A cart that includes a file of such a name. alone: a cart of nothing but its code as it stands on the disk; undefined where
// that includes no such file. onDisk and edited: the cart as PICO-8 finds it on the disk, and as PICO-8 finds it once every
// document is saved, where the cart or a file of its code has unsaved changes (m7 flow Call 6). edits: the documents with these
// changes, each at its version. isSaved: VS Code has saved the cart or a file of its code since the cart was read.
export interface TextCart {
  uri: vscode.Uri; key: string; eol: string; alone?: string; onDisk?: CartState; edited?: CartState; edits?: string; isSaved?: boolean;
}

// A cart that uses a generated file, with those of its states that do. isHeld: it uses the file only as PICO-8 may still run it
// with the line that named the file before the tool renamed it, with the strings of its code then and its code on the disk
// otherwise (m7 review F2, Rulings 12 and 14).
export interface CartUse { cart: Pick<TextCart, 'uri' | 'key' | 'eol'>; states: CartState[]; isHeld?: boolean }

// What became of a cart that was read again. uses: the generated files that it includes, and those that it included before.
// isNew: the cart was not known before. changed: the path keys of the files of which it wants something else since a person
// changed it in VS Code, by unsaved changes or by a save, and not another program (m7 flow Call 6).
export interface CartRead { uses: UsedFile[]; isNew: boolean; changed: ReadonlySet<string> }

// An included file of these carts. text: what it held when it was told or read last, undefined where it was not there. reading:
// the reading that every cart takes its text from, of a cart at hand until that is told, of another file until no cart waits.
// isUnread: it is there, and could not be read last.
interface IncludedFile { readonly uri: vscode.Uri; text?: string; reading?: Promise<string | undefined>; isUnread: boolean }

const statesOf = ({ onDisk, edited }: Pick<TextCart, 'onDisk' | 'edited'>) => [onDisk, edited].filter(state => state !== undefined);

// What strings want of fonts, whichever these are, as a text.
function wantOf(strings: readonly string[]): string {
  const { styled, scaled, all, after } = wanted(strings, FONT_CODES);
  return [styled, scaled, ...[all, ...after.values()].map(characters => characters.join(''))].join('\n');
}

// The code of a cart's text as a cart of its own, so that the sheets and the sounds of hundreds of backups are not kept, with
// its line break. A text that is no cart has no code.
export function aloneIn(text: string): { alone: string; eol: string } {
  const layout = layoutOf(text), code = layout === undefined ? '' : luaCode(text, layout);
  return { alone: `pico-8 cartridge // http://www.pico-8.com\nversion 42\n__lua__\n${code}`, eol: layout?.eol ?? '\n' };
}

// The documents of files, and those of them that have unsaved changes, by path key.
const documents = () => vscode.workspace.textDocuments.filter(({ uri }) => uri.scheme === 'file');
const unsaved = () => new Map(documents().filter(({ isDirty }) => isDirty).map(document => [keyOf(document.uri.fsPath), document]));
export const documentOf = (key: string): vscode.TextDocument | undefined => documents().find(({ uri }) => keyOf(uri.fsPath) === key);

export const decoded = (bytes: Uint8Array | undefined): string | undefined => bytes && new TextDecoder().decode(bytes);

const isFile = (file: vscode.Uri) => vscode.workspace.fs.stat(file).then(({ type }) => (type & vscode.FileType.Directory) === 0, () => false);

// Undefined where there is no file. A file that is there and cannot be read is an error, as it may be the developer's.
export async function textAt(file: vscode.Uri): Promise<string | undefined> {
  if (!await isFile(file)) return undefined;
  try {
    return decoded(await vscode.workspace.fs.readFile(file));
  } catch (error) {
    // It can have gone since.
    if (await isFile(file)) throw error;
    return undefined;
  }
}

// What the code of the carts at hand takes of their generated files (m7 flow Call 6). Only the carts that include a file of such
// a name are kept, and each is read again only once its code or a file of it is another, so that a folder of hundreds of
// backups costs one reading. A cart at hand counts as CartTexts tells it: what PICO-8 has just written there is not restored yet.
export class TextCarts {
  private readonly carts = new Map<string, TextCart>();
  // The carts to read again, in the order in which they came.
  private readonly stale = new Set<TextCart>();
  // The readings under way, each by its cart.
  private readonly reads = new Map<TextCart, Promise<CartRead>>();
  private readonly included = new Map<string, IncludedFile>();
  // One for all carts with the same code, as backups are that differ in their sheets alone.
  private codes = new Map<string, Code>();
  // What strings want, by these strings, while carts are read, since most backups of a game hold the same.
  private readonly wants = new Map<string, string>();
  // The code of a cart that counts for a file by the strings of its code before the tool renamed its line, by its code (heldCode).
  private readonly held = new WeakMap<Code, Code>();

  constructor(private readonly atHand: Pick<CartFiles, 'knows'>, private readonly texts: Pick<CartTexts, 'read' | 'renamedFrom'>,
    private readonly log: Pick<vscode.LogOutputChannel, 'error'>) {}

  // The text of a cart as CartTexts tells it, or as VS Code has just saved it; undefined once it is gone. isSaved: told after
  // a save in VS Code.
  tell(cart: vscode.Uri, text: string | undefined, isSaved = false): void {
    const key = keyOf(cart.fsPath), included = this.included.get(key);
    if (included !== undefined) Object.assign(included, { text, reading: Promise.resolve(text), isUnread: false });
    const own = text !== undefined && mayInclude(text) ? aloneIn(text) : undefined, known = this.carts.get(key);
    if (known !== undefined) Object.assign(known, own ?? { alone: undefined });
    else if (own !== undefined) this.carts.set(key, { uri: cart, key, ...own });
    this.outdate(cart, isSaved);
  }

  // The file is another on the disk or in an editor, where VS Code has saved it or not: it is read again, and so is every cart
  // whose code holds it. A cart at hand stays as it was told.
  outdate(file: vscode.Uri, isSaved = false): void {
    const key = keyOf(file.fsPath), own = this.carts.get(key) ?? this.edited(file, key), included = this.included.get(key);
    for (const cart of this.carts.values()) {
      if (cart !== own && !statesOf(cart).some(({ files }) => files.has(key))) continue;
      cart.isSaved ||= isSaved;
      this.stale.add(cart);
    }
    if (included === undefined) return;
    if (!this.atHand.knows(file)) included.reading = undefined;
    // A reading under way may have the text that the file had before.
    this.outdateReads();
  }

  private outdateReads(): void {
    for (const cart of this.reads.keys()) this.stale.add(cart);
  }

  // A cart whose document alone includes a generated file, as where the first font was added beside unsaved changes.
  private edited(cart: vscode.Uri, key: string): TextCart | undefined {
    const text = this.atHand.knows(cart) ? unsaved().get(key)?.getText() : undefined;
    if (text === undefined || !mayInclude(text)) return undefined;
    const own = { uri: cart, key, eol: aloneIn(text).eol };
    this.carts.set(key, own);
    return own;
  }

  // The cart, where it includes a file of such a name.
  find(cart: vscode.Uri): TextCart | undefined {
    return this.carts.get(keyOf(cart.fsPath));
  }

  // The paths of the generated files that the cart includes.
  filesOf(cart: TextCart): string[] {
    return [...new Map(statesOf(cart).flatMap(({ uses }) => uses.map(({ key, path }) => [key, path]))).values()];
  }

  // The next cart that waits to be read again.
  next(): TextCart | undefined {
    const [cart] = this.stale;
    return cart;
  }

  // The files of the code are asked for again whatever was told of them.
  readAgain(): void {
    for (const file of this.included.values()) file.reading = undefined;
    this.outdateReads();
  }

  // Whether a file of the code is there that could not be read.
  get hasUnread(): boolean {
    return [...this.included.values()].some(({ isUnread }) => isUnread);
  }

  // Tries these files once more, each by itself, as hundreds of carts can include one, and the carts of those that can be read
  // now wait to be read again.
  async retry(): Promise<void> {
    for (const file of this.included.values()) {
      if (!file.isUnread) continue;
      await this.readFile(file);
      if (!file.isUnread) this.outdate(file.uri);
    }
  }

  // Where the cart is being read already, it is read once more after that, so that the last reading counts.
  async read(cart: TextCart): Promise<CartRead> {
    while (this.reads.has(cart)) await this.reads.get(cart)!.then(() => undefined, () => undefined);
    this.stale.delete(cart);
    const read = this.statesNow(cart);
    this.reads.set(cart, read);
    try {
      return await read;
    } finally {
      this.reads.delete(cart);
      if (this.stale.size === 0 && this.reads.size === 0) this.rest();
    }
  }

  private async statesNow(cart: TextCart): Promise<CartRead> {
    const last = { ...cart }, changes = unsaved(), own = changes.get(cart.key)?.getText();
    cart.isSaved = false;
    const onDisk = cart.alone === undefined ? undefined : await this.stateOf(cart.uri, cart.alone, new Map());
    const isEdited = own !== undefined || [...onDisk?.files ?? []].some(file => changes.has(file));
    const text = own === undefined ? cart.alone : mayInclude(own) ? aloneIn(own).alone : undefined;
    const edited = !isEdited || text === undefined ? undefined : await this.stateOf(cart.uri, text, changes);
    const code = new Set([cart.key, ...[onDisk, edited].flatMap(state => [...state?.files ?? []])]);
    const edits = [...changes].filter(([key]) => code.has(key)).map(([key, { version }]) => `${key} ${version}`).join('\n');
    Object.assign(cart, { onDisk, edited, edits });
    const before = statesOf(last), after = statesOf(cart);
    if (after.length === 0 && !this.stale.has(cart)) this.carts.delete(cart.key);
    const uses = [...new Map([...before, ...after].flatMap(state => state.uses).map(file => [file.key, file])).values()];
    const isByPerson = last.isSaved || edits !== (last.edits ?? '');
    const isChanged = (key: string) => this.wantsOf(before, key) !== undefined && this.wantsOf(before, key) !== this.wantsOf(after, key);
    return { uses, isNew: before.length === 0, changed: new Set(isByPerson ? uses.map(({ key }) => key).filter(isChanged) : []) };
  }

  // What the states want of the generated file of the path key, wherever that stands in their code, by which two readings are
  // told apart; undefined where none of them uses it.
  private wantsOf(states: readonly CartState[], key: string): string | undefined {
    const using = states.filter(({ uses }) => uses.some(file => file.key === key));
    if (using.length === 0) return undefined;
    const strings = [...new Set(using.flatMap(({ code }) => code.strings))], all = strings.join('\0'), want = this.wants.get(all) ?? wantOf(strings);
    this.wants.set(all, want);
    return want;
  }

  // The carts at hand that use the generated file of the path key, also each cart whose line named it before the tool renamed it,
  // while a PICO-8 that had the cart then may still run it so: the file keeps the characters of that cart's strings of then
  // until then, and not of those that came since (m7 review F2, Rulings 12 and 14).
  usersOf(key: string): CartUse[] {
    return [...this.carts.values()].flatMap((cart): CartUse[] => {
      if (!this.atHand.knows(cart.uri)) return [];
      const states = statesOf(cart).filter(({ uses }) => uses.some(file => file.key === key));
      if (states.length > 0) return [{ cart, states }];
      const renamed = this.texts.renamedFrom(cart.uri);
      if (cart.onDisk === undefined || renamed?.file !== key) return [];
      return [{ cart, states: [{ ...cart.onDisk, code: this.heldCode(cart.onDisk.code, renamed.strings) }], isHeld: true }];
    });
  }

  // The code with the strings of a cart whose line the tool renamed, one for each code and these strings, so that its size, which
  // tells the form of the file, is worked out once.
  private heldCode(code: Code, strings: readonly string[]): Code {
    const known = this.held.get(code);
    if (known?.strings === strings) return known;
    const held = { ...code, strings };
    this.held.set(code, held);
    return held;
  }

  // The path keys of the carts at hand that include the file, on the disk and in an editor, by their texts alone, so that a
  // change of the fonts waits for no cart that is still to be read.
  including(file: string): { onDisk: Set<string>; edited: Set<string> } {
    const includes = (cart: vscode.Uri, text: string) =>
      this.atHand.knows(cart) && mayInclude(text) && includesFile(cart.fsPath, text, file, process.platform);
    return {
      onDisk: new Set([...this.carts.values()].filter(({ uri, alone }) => alone !== undefined && includes(uri, alone)).map(({ key }) => key)),
      edited: new Set([...unsaved()].filter(([, document]) => includes(document.uri, document.getText())).map(([key]) => key)),
    };
  }

  // The code of a cart as it stands where a person works on it: in the editors, else on the disk.
  codeOf(cart: vscode.Uri): Code | undefined {
    const known = this.find(cart);
    return (known?.edited ?? known?.onDisk)?.code;
  }

  // A cart as its document has it, whether that includes a generated file or not.
  async look(document: vscode.TextDocument): Promise<CartUse> {
    const { uri } = document, { alone, eol } = aloneIn(document.getText()), state = await this.stateOf(uri, alone, unsaved());
    if (this.stale.size === 0 && this.reads.size === 0) this.endReadings();
    return { cart: { uri, key: keyOf(uri.fsPath), eol }, states: [state] };
  }

  // A cart as its text has it, with the unsaved changes of the files that it includes, for a cart that is not known, as one
  // without a generated file (m7 room).
  async stateFor(cart: vscode.Uri, cartText: string): Promise<CartState> {
    const state = await this.stateOf(cart, aloneIn(cartText).alone, unsaved());
    if (this.stale.size === 0 && this.reads.size === 0) this.endReadings();
    return state;
  }

  // changes: the documents whose texts count in the place of their files.
  private async stateOf(cart: vscode.Uri, alone: string, changes: ReadonlyMap<string, vscode.TextDocument>): Promise<CartState> {
    const uses = new Map<string, UsedFile>(), files = new Set<string>();
    const parts = await pasted(cart.fsPath, alone, async file => {
      const key = keyOf(file), text = await this.textOf(vscode.Uri.file(file), key);
      // The strings of a generated file are no text of the cart, while those of a file of such a name that the developer wrote are.
      if (isTextFile(file) && (text === undefined || isGenerated(text))) {
        uses.set(key, { key, path: file, isBlank: text === undefined || isCutShort(text) });
        return undefined;
      }
      files.add(key);
      return changes.get(key)?.getText() ?? text;
    }, process.platform);
    return { code: this.codeIn(codeOf(parts)), uses: [...uses.values()], files };
  }

  private codeIn(text: string): Code {
    const known = this.codes.get(text);
    if (known !== undefined) return known;
    const code = { text, strings: tellingStrings(text), reloads: mentions(text, 'reload'), stores: mentions(text, 'cstore') };
    this.codes.set(text, code);
    return code;
  }

  // The text of an included file on the disk, undefined where it is not there.
  private textOf(file: vscode.Uri, key: string): Promise<string | undefined> {
    const included = this.included.get(key) ?? { uri: file, isUnread: false };
    this.included.set(key, included);
    return included.reading ??= this.readFile(included);
  }

  // One that is there and cannot be read, as where another program holds it, leaves what was known of it (m7 flow Call 6).
  private async readFile(file: IncludedFile): Promise<string | undefined> {
    try {
      file.text = await (this.atHand.knows(file.uri) ? this.texts.read(file.uri).then(decoded) : textAt(file.uri));
      file.isUnread = false;
    } catch (error) {
      if (!file.isUnread) this.log.error(`${file.uri.fsPath} could not be read:`, error);
      file.isUnread = true;
    }
    return file.text;
  }

  // No cart waits any more: what only their reading needs goes, and what no cart holds any more.
  private rest(): void {
    this.endReadings();
    const states = [...this.carts.values()].flatMap(statesOf);
    const held = new Set(states.flatMap(({ files, uses }) => [...files, ...uses.map(({ key }) => key)]));
    for (const key of this.included.keys()) if (!held.has(key)) this.included.delete(key);
    if (this.codes.size > 2 * states.length + 8) this.codes = new Map(states.map(({ code }) => [code.text, code]));
    this.wants.clear();
  }

  // The next cart reads the files of its code again, but for the carts at hand, which are told.
  private endReadings(): void {
    for (const file of this.included.values()) if (file.isUnread || !this.atHand.knows(file.uri)) file.reading = undefined;
  }
}
