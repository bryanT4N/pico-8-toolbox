import * as vscode from 'vscode';
import { layoutOf, luaCode } from '../cart/p8';
import { includesFile } from '../code/includes';
import { codeOf, pasted } from '../code/pasted';
import { mentions } from '../code/tokens';
import { tellingStrings } from '../text/characters';
import type { CodeSize } from '../text/fileTexts';
import { isGenerated } from '../text/generated';
import { keyOf } from './codeReads';

// Whether the tool may have generated the file, by its name.
export const isTextFile = (file: string): boolean => /\.text\.lua$/i.test(file);
// Whether a cart's text may include such a file, asked before the cart is read, since most carts of a workspace include none.
export const mayInclude = (cartText: string): boolean => /#include [^\r\n]*\.text\.lua/i.test(cartText);

// The code of a cart as PICO-8 runs it, without its generated files, and what these take from it: the strings that want
// something of a font, and whether it names reload and cstore. size: once it was asked for, since that of a large game takes
// 20 ms to work out.
export interface Code { text: string; strings: readonly string[]; reloads: boolean; stores: boolean; size?: CodeSize }

// A generated file that a cart includes, or a file of such a name that is not there. isBlank: there is no file, or nothing but
// blank lines in it.
export interface UsedFile { key: string; path: string; isBlank: boolean }

// A cart as it stands in one place: its code, the generated files that it includes, and the path keys of the other files of its
// code, whether they are there or not.
export interface CartState { code: Code; uses: readonly UsedFile[]; files: ReadonlySet<string> }

// A cart that includes a file of such a name. alone: a cart of nothing but its code as it stands on the disk; undefined where
// that includes no such file. onDisk and edited: the cart as PICO-8 finds it on the disk, and as PICO-8 finds it once every
// document is saved, where the cart or a file of its code has unsaved changes (m7 flow Call 6).
export interface TextCart { uri: vscode.Uri; key: string; eol: string; alone?: string; onDisk?: CartState; edited?: CartState }

// A cart that uses a generated file, with those of its states that do.
export interface CartUse { cart: Pick<TextCart, 'uri' | 'key' | 'eol'>; states: CartState[] }

// What became of a cart that was read again. uses: the generated files that it includes, and those that it included before.
// isNew: the cart was not known before; isOther: its strings hold other characters than before, or it uses other files.
export interface CartRead { uses: UsedFile[]; isNew: boolean; isOther: boolean }

const statesOf = ({ onDisk, edited }: TextCart) => [onDisk, edited].filter(state => state !== undefined);
const sorted = (items: Iterable<string>) => [...new Set(items)].sort().join('\0');
// What tells two readings of a cart apart by the characters that they want, wherever these stand in the code, and by the files.
const wantOf = (states: readonly CartState[]) =>
  [sorted(states.flatMap(({ code }) => code.strings).join('')), sorted(states.flatMap(({ uses }) => uses.map(({ key }) => key)))].join('\n');

// The code of a cart's text as a cart of its own, so that the sheets and the sounds of hundreds of backups are not kept, with
// its line break. A text that is no cart has no code.
function aloneIn(text: string): { alone: string; eol: string } {
  const layout = layoutOf(text), code = layout === undefined ? '' : luaCode(text, layout);
  return { alone: `pico-8 cartridge // http://www.pico-8.com\nversion 42\n__lua__\n${code}`, eol: layout?.eol ?? '\n' };
}

// The documents of files, and those of them that have unsaved changes, by path key.
const documents = () => vscode.workspace.textDocuments.filter(({ uri }) => uri.scheme === 'file');
const unsaved = () => new Map(documents().filter(({ isDirty }) => isDirty).map(document => [keyOf(document.uri.fsPath), document]));
export const documentOf = (key: string): vscode.TextDocument | undefined => documents().find(({ uri }) => keyOf(uri.fsPath) === key);

// What the code of the carts at hand takes of their generated files (m7 flow Call 6). Only the carts that include a file of such
// a name are kept, and each is read again only once its code or a file of it is another, so that a folder of hundreds of
// backups costs one reading. A cart at hand counts as it was told: what PICO-8 has just written there is not restored yet.
export class TextCarts {
  private readonly carts = new Map<string, TextCart>();
  // The carts to read again, in the order in which they came.
  private readonly stale = new Set<TextCart>();
  // The readings under way, each by its cart.
  private readonly reads = new Map<TextCart, Promise<CartRead>>();
  private readonly told = new Set<string>();
  // The texts of the included files while carts are read, so that a file of three hundred backups is read once.
  private readonly texts = new Map<string, Promise<string | undefined>>();
  // The text of each cart at hand that another includes, as it was told last.
  private readonly included = new Map<string, Promise<string | undefined>>();
  // One for all carts with the same code, as backups are that differ in their sheets alone.
  private codes = new Map<string, Code>();

  // isAtHand: whether CartTexts tells the cart.
  constructor(private readonly isAtHand: (cart: vscode.Uri) => boolean) {}

  // The text of a cart on the disk, undefined once it is gone.
  tell(cart: vscode.Uri, text: string | undefined): void {
    const key = keyOf(cart.fsPath);
    this.told.add(key);
    if (this.included.has(key)) this.included.set(key, Promise.resolve(text));
    const own = text !== undefined && mayInclude(text) ? aloneIn(text) : undefined, known = this.carts.get(key);
    if (known !== undefined) Object.assign(known, own ?? { alone: undefined });
    else if (own !== undefined) this.carts.set(key, { uri: cart, key, ...own });
    this.outdate(cart);
  }

  wasTold(cart: vscode.Uri): boolean {
    return this.told.has(keyOf(cart.fsPath));
  }

  // The file is another on the disk or in an editor: it is read again, and so is every cart whose code holds it.
  outdate(file: vscode.Uri): void {
    const key = keyOf(file.fsPath), own = this.carts.get(key) ?? this.edited(file, key);
    if (own !== undefined) this.stale.add(own);
    for (const cart of this.carts.values()) if (statesOf(cart).some(({ files }) => files.has(key))) this.stale.add(cart);
    // A reading under way may have the text that the file had before.
    if (this.texts.delete(key) || this.included.has(key)) this.outdateReads();
  }

  private outdateReads(): void {
    for (const cart of this.reads.keys()) this.stale.add(cart);
  }

  // A cart whose document alone includes a generated file, as where the first font was added beside unsaved changes.
  private edited(cart: vscode.Uri, key: string): TextCart | undefined {
    const text = this.isAtHand(cart) ? unsaved().get(key)?.getText() : undefined;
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

  // The files of the code are read from the disk again whatever was told of them.
  readAgain(): void {
    this.texts.clear();
    this.outdateReads();
  }

  // Where the cart is being read already, it is read once more after that, so that the last reading counts.
  async read(cart: TextCart): Promise<CartRead> {
    while (this.reads.has(cart)) await this.reads.get(cart)!.then(() => undefined, () => undefined);
    this.stale.delete(cart);
    const read = this.readNow(cart);
    this.reads.set(cart, read);
    try {
      return await read;
    } finally {
      this.reads.delete(cart);
      if (this.stale.size === 0 && this.reads.size === 0) this.rest();
    }
  }

  private async readNow(cart: TextCart): Promise<CartRead> {
    const before = statesOf(cart), changes = unsaved(), own = changes.get(cart.key)?.getText();
    const onDisk = cart.alone === undefined ? undefined : await this.stateOf(cart.uri, cart.alone, new Map());
    const isEdited = own !== undefined || [...onDisk?.files ?? []].some(file => changes.has(file));
    const text = own === undefined ? cart.alone : mayInclude(own) ? aloneIn(own).alone : undefined;
    const edited = !isEdited || text === undefined ? undefined : await this.stateOf(cart.uri, text, changes);
    Object.assign(cart, { onDisk, edited });
    const after = statesOf(cart);
    if (after.length === 0 && !this.stale.has(cart)) this.carts.delete(cart.key);
    const uses = new Map([...before, ...after].flatMap(state => state.uses).map(file => [file.key, file]));
    return { uses: [...uses.values()], isNew: before.length === 0, isOther: wantOf(before) !== wantOf(after) };
  }

  // The carts at hand that use the generated file of the path key.
  usersOf(key: string): CartUse[] {
    return [...this.carts.values()].flatMap(cart => {
      const states = statesOf(cart).filter(({ uses }) => uses.some(file => file.key === key));
      return states.length === 0 || !this.isAtHand(cart.uri) ? [] : [{ cart, states }];
    });
  }

  // The path keys of the carts at hand that include the file, on the disk and in an editor, by their texts alone, so that a
  // change of the fonts waits for no cart that is still to be read.
  including(file: string): { onDisk: Set<string>; edited: Set<string> } {
    const includes = (cart: vscode.Uri, text: string) => this.isAtHand(cart) && mayInclude(text) && includesFile(cart.fsPath, text, file, process.platform);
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
    const { uri } = document, { alone, eol } = aloneIn(document.getText());
    return { cart: { uri, key: keyOf(uri.fsPath), eol }, states: [await this.stateOf(uri, alone, unsaved())] };
  }

  // changes: the documents whose texts count in the place of their files.
  private async stateOf(cart: vscode.Uri, alone: string, changes: ReadonlyMap<string, vscode.TextDocument>): Promise<CartState> {
    const uses = new Map<string, UsedFile>(), files = new Set<string>();
    const parts = await pasted(cart.fsPath, alone, async file => {
      const key = keyOf(file), text = await this.textOf(vscode.Uri.file(file), key);
      // The strings of a generated file are no text of the cart, while those of a file of such a name that the developer wrote are.
      if (isTextFile(file) && (text === undefined || isGenerated(text))) {
        uses.set(key, { key, path: file, isBlank: (text ?? '').trim() === '' });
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

  // The text of an included file on the disk, undefined where it cannot be read.
  private textOf(file: vscode.Uri, key: string): Promise<string | undefined> {
    const texts = this.isAtHand(file) ? this.included : this.texts, known = texts.get(key);
    if (known !== undefined) return known;
    const read = Promise.resolve(vscode.workspace.fs.readFile(file)).then(bytes => new TextDecoder().decode(bytes), () => undefined);
    texts.set(key, read);
    return read;
  }

  // No cart waits any more: what only their reading needs goes, and what no cart holds any more.
  private rest(): void {
    this.texts.clear();
    const states = [...this.carts.values()].flatMap(statesOf);
    for (const key of this.included.keys()) if (!states.some(({ files }) => files.has(key))) this.included.delete(key);
    if (this.codes.size > 2 * states.length + 8) this.codes = new Map(states.map(({ code }) => [code.text, code]));
  }
}
