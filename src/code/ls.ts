import * as vscode from 'vscode';

// The interface that PICO-8-LS gives other extensions as the exports of bryanT4N.pico-8-ls. The types copy those of
// version 4 of the interface, in PICO-8-LS 0.8.5 (client/src/api.ts), whose server side says which calls are given,
// which arguments have a value and when a call is certain. Version 1, in 0.8.2, gives the sprite, map and sound calls;
// version 2, in 0.8.3, adds the pal calls, with the items of a table constructor or of a split string given as an
// argument, and marks a last argument that may pass more values; version 3, in 0.8.4, adds the palt calls, with the
// truth of a literal true, false or nil given as an argument; version 4 adds the string literals of a cart's code, in an
// answer of their own. PICO-8 Toolbox never imports the PICO-8-LS package: it finds the extension at run time and
// checks every answer, and an extension that is absent, older than 0.8.2 or fails a request gives no answer.

export const PICO8_LS = 'bryanT4N.pico-8-ls';

// An LSP range in the text of its file.
export interface LsRange { start: { line: number; character: number }; end: { line: number; character: number } }

export type CallName = 'sfx' | 'music' | 'spr' | 'sspr' | 'fget' | 'fset' | 'mget' | 'mset' | 'map' | 'pal' | 'palt';
// An item of a table constructor given to pal, in the order written. positional: an item without a key, whose key is
// its place among such items, from 1. Otherwise key is the value of a [k] whose k is a literal number, and is absent for
// name = v and any other key. range and value: those of the item's value, as an argument's.
export interface TableItem { positional: boolean; key?: number; range: LsRange; value?: number }
// An item of the string given to split, in order, whose key is its place, from 1. value: absent where PICO-8's reading of
// the item is not known. range: the item's text in the string, or the whole string where the string's text is not its
// value, as with an escape.
export interface SplitItem { range: LsRange; value?: number }
// separator: the one character between the items.
export interface Split { separator: string; items: SplitItem[] }
// Only the arguments of palt have truth: true for the literal true, false for the literal false or nil, which palt reads
// alike. Only the arguments of pal have table, split and spreads, and at most one of value, table and split. spreads: the
// last argument, a call or ... whose values Lua passes on, so that the arguments after it may be present.
export interface Arg { range: LsRange; value?: number; truth?: boolean; table?: TableItem[]; split?: Split; spreads?: true }
// range: the call, or its part in file for a call that runs from one file into another. args: the arguments as written,
// in order, each without its outer parentheses. An argument whose text is not all in file, or holds an #include line,
// has no value, truth, table or split, and its range is in the file it starts in.
export interface Call { name: CallName; file: string; range: LsRange; certain: boolean; args: Arg[] }
// syntax-error: the calls or strings given are among those that end before it, and some of these can be missing, as
// those of the statement it is in. missing-include: the file's calls and strings are not given. not-read: the cart has
// no code to give.
export type Incomplete =
  | { kind: 'syntax-error'; file: string; range: LsRange; message: string }
  | { kind: 'missing-include'; file: string; range: LsRange; name: string }
  | { kind: 'not-read'; message: string };
// version: the editor's version of an open file, null for one read from the disk. carts: the .p8 files that include it,
// [ the cart ] for the cart.
export interface CodeFile { uri: string; version: number | null; carts: string[] }
// files: the cart, then each file pasted in, once, in reading order. calls: in reading order.
export interface CartCode { complete: boolean; incomplete: Incomplete[]; files: CodeFile[]; calls: Call[] }
// A string literal of any form wherever it stands: quoted or long, as an argument of f"...", as a key [k]. file: the
// file it starts in. range: the literal, or its part in file for one that runs from one file into another. raw: its
// text in file, quotes or long brackets included. value: the bytes PICO-8 holds for it, each as the text a .p8 file
// holds for that byte.
export interface CartString { file: string; range: LsRange; raw: string; value: string }
// complete, incomplete and files: as CartCode gives them. strings: in reading order, those of a file pasted in twice
// once, at their first reading.
export interface CartStrings { complete: boolean; incomplete: Incomplete[]; files: CodeFile[]; strings: CartString[] }

// Each function takes a file URI as vscode.Uri.toString() gives it, and every file in its answer is a file URI of that
// form. It answers once the server has scanned the workspace, and rejects when the server fails to answer, as
// when the server stops while answering.
interface Pico8LsApi {
  apiVersion: number;
  cartCode(cart: string): Promise<unknown>;
  // From version 4 on.
  cartStrings?(cart: string): Promise<unknown>;
  // The .p8 files that include the file, directly or through other files, sorted by path.
  cartsIncluding(file: string): Promise<unknown>;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isString = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number';
const isArrayOf = <T>(value: unknown, isItem: (item: unknown) => item is T): value is T[] => Array.isArray(value) && value.every(isItem);
const isAbsentOr = (value: unknown, isGiven: (given: unknown) => boolean) => value === undefined || isGiven(value);

const isPosition = (value: unknown) => isObject(value) && isNumber(value.line) && isNumber(value.character);
const isRange = (value: unknown): value is LsRange => isObject(value) && isPosition(value.start) && isPosition(value.end);

const CALL_NAMES: ReadonlySet<unknown> = new Set<CallName>(['sfx', 'music', 'spr', 'sspr', 'fget', 'fset', 'mget', 'mset', 'map', 'pal', 'palt']);

const isTableItem = (value: unknown): value is TableItem => isObject(value) && typeof value.positional === 'boolean'
  && isAbsentOr(value.key, isNumber) && isRange(value.range) && isAbsentOr(value.value, isNumber);

const isSplitItem = (value: unknown): value is SplitItem => isObject(value) && isRange(value.range) && isAbsentOr(value.value, isNumber);

const isSplit = (value: unknown): value is Split => isObject(value) && isString(value.separator) && isArrayOf(value.items, isSplitItem);

const isArg = (value: unknown): value is Arg => isObject(value) && isRange(value.range)
  && [value.value, value.table, value.split].filter(given => given !== undefined).length <= 1
  && isAbsentOr(value.value, isNumber) && isAbsentOr(value.truth, truth => typeof truth === 'boolean')
  && isAbsentOr(value.table, table => isArrayOf(table, isTableItem)) && isAbsentOr(value.split, isSplit)
  && isAbsentOr(value.spreads, spreads => spreads === true);

const isCall = (value: unknown): value is Call => isObject(value) && CALL_NAMES.has(value.name) && isString(value.file)
  && isRange(value.range) && typeof value.certain === 'boolean' && isArrayOf(value.args, isArg);

const isNamed = (value: unknown): value is { name: string } => isObject(value) && isString(value.name);

function isIncomplete(value: unknown): value is Incomplete {
  if (!isObject(value)) return false;
  switch (value.kind) {
    case 'syntax-error': return isString(value.file) && isRange(value.range) && isString(value.message);
    case 'missing-include': return isString(value.file) && isRange(value.range) && isString(value.name);
    case 'not-read': return isString(value.message);
    default: return false;
  }
}

const isCodeFile = (value: unknown): value is CodeFile => isObject(value) && isString(value.uri)
  && (value.version === null || isNumber(value.version)) && isArrayOf(value.carts, isString);

// What both answers give alike for the same reading of the cart (m7 Call 1).
type Reading = Pick<CartCode, 'complete' | 'incomplete' | 'files'>;

const isReading = (value: unknown): value is Reading & Record<string, unknown> => isObject(value)
  && typeof value.complete === 'boolean' && isArrayOf(value.incomplete, isIncomplete) && isArrayOf(value.files, isCodeFile);

// The answer without the calls whose name is not a CallName; undefined for an answer of another shape. A later version of
// the interface may give calls of a name that CallName does not hold, as version 2 added pal and version 3 palt: such a
// call is left out unread, so that the known calls keep serving.
export function cartCodeOf(value: unknown): CartCode | undefined {
  if (!isReading(value) || !isArrayOf(value.calls, isNamed)) return undefined;
  const calls = value.calls.filter(call => CALL_NAMES.has(call.name));
  return isArrayOf(calls, isCall) ? { complete: value.complete, incomplete: value.incomplete, files: value.files, calls } : undefined;
}

const isCartString = (value: unknown): value is CartString => isObject(value) && isString(value.file) && isRange(value.range)
  && isString(value.raw) && isString(value.value);

// The answer as it is; undefined for an answer of another shape.
export function cartStringsOf(value: unknown): CartStrings | undefined {
  if (!isReading(value) || !isArrayOf(value.strings, isCartString)) return undefined;
  return { complete: value.complete, incomplete: value.incomplete, files: value.files, strings: value.strings };
}

// The interface promises that every file in its answer is a file URI, so an answer with a file that is not one, or that
// VS Code cannot parse, is one of another shape.
function isFileUri(value: string): boolean {
  try {
    return vscode.Uri.parse(value).scheme === 'file';
  } catch {
    return false;
  }
}

// The files that an answer names: those it reads, their carts, the file of each of its calls or strings, and those of
// what keeps it from being complete.
const filesOf = (answer: Reading, items: readonly { file: string }[]): string[] => [
  ...answer.files.map(file => file.uri),
  ...answer.files.flatMap(file => file.carts),
  ...items.map(item => item.file),
  ...answer.incomplete.flatMap(entry => (entry.kind === 'not-read' ? [] : [entry.file])),
];

// A later version of the interface only adds to it, so any version from 1 on serves the calls that version 1 gives.
// Reading the palette and the transparent colours asks for version 3, the first with the palt calls (m6 Call 2), and
// reading the text of the code for version 4, the first with the strings (m7 Call 1).
const isApi = (value: unknown): value is Pico8LsApi => isObject(value) && isNumber(value.apiVersion) && value.apiVersion >= 1
  && typeof value.cartCode === 'function' && typeof value.cartsIncluding === 'function';

// PICO-8-LS counts as absent when VS Code does not give it, as when it is not installed or is disabled, when its
// activation fails, and when it has no interface, as 0.8.1, whose exports are empty.
async function pico8Ls(): Promise<Pico8LsApi | undefined> {
  const extension = vscode.extensions.getExtension(PICO8_LS);
  if (extension === undefined) return undefined;
  try {
    const exports: unknown = extension.isActive ? extension.exports : await extension.activate();
    return isApi(exports) ? exports : undefined;
  } catch {
    return undefined;
  }
}

// The version of the interface that PICO-8-LS gives; undefined where it gives none.
export async function lsApiVersion(): Promise<number | undefined> {
  return (await pico8Ls())?.apiVersion;
}

// Whether VS Code gives the extension at all, installed and enabled; a result offers to install PICO-8-LS only when it
// does not, since installing helps nothing for one that is there and gives no answer (Call 18).
export function lsPresent(): boolean {
  return vscode.extensions.getExtension(PICO8_LS) !== undefined;
}

const WAIT_SHOWN_AFTER_MS = 500;

// PICO-8-LS answers once it has scanned the workspace, which takes seconds in a large one after VS Code starts. A command
// that waits for an answer longer than WAIT_SHOWN_AFTER_MS shows a notification until the answer comes, so that the user
// sees why nothing happens yet; a quicker answer shows nothing.
export async function showingWait<T>(answer: Promise<T>): Promise<T> {
  const timer = setTimeout(() => {
    const title = vscode.l10n.t('Waiting for PICO-8-LS to read the workspace…');
    void vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, () => answer.then(() => undefined, () => undefined));
  }, WAIT_SHOWN_AFTER_MS);
  try {
    return await answer;
  } finally {
    clearTimeout(timer);
  }
}

// The .p8 files that include the file, as file paths; undefined when PICO-8-LS gives no answer.
export async function lsCartsIncluding(file: vscode.Uri): Promise<string[] | undefined> {
  const ls = await pico8Ls();
  if (ls === undefined) return undefined;
  try {
    const answer = await ls.cartsIncluding(file.toString());
    return isArrayOf(answer, isString) && answer.every(isFileUri) ? answer.map(uri => vscode.Uri.parse(uri).fsPath) : undefined;
  } catch {
    return undefined;
  }
}

// The calls in the code of the cart and the files that it reads; undefined when PICO-8-LS gives no answer.
export async function lsCartCode(cart: vscode.Uri): Promise<CartCode | undefined> {
  const ls = await pico8Ls();
  if (ls === undefined) return undefined;
  try {
    const code = cartCodeOf(await ls.cartCode(cart.toString()));
    return code !== undefined && filesOf(code, code.calls).every(isFileUri) ? code : undefined;
  } catch {
    return undefined;
  }
}

// The string literals in the code of the cart and the files that it reads; undefined when PICO-8-LS gives no answer, or
// an interface under version 4, which it is not asked.
export async function lsCartStrings(cart: vscode.Uri): Promise<CartStrings | undefined> {
  const ls = await pico8Ls();
  if (ls === undefined || ls.apiVersion < 4 || typeof ls.cartStrings !== 'function') return undefined;
  try {
    const strings = cartStringsOf(await ls.cartStrings(cart.toString()));
    return strings !== undefined && filesOf(strings, strings.strings).every(isFileUri) ? strings : undefined;
  } catch {
    return undefined;
  }
}
