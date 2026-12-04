import * as vscode from 'vscode';

// The interface that PICO-8-LS gives other extensions as the exports of bryanT4N.pico-8-ls. The types copy those of
// PICO-8-LS 0.8.2 (client/src/api.ts), whose server side says which calls are given, which arguments have a value and
// when a call is certain. PICO-8 Toolbox never imports the PICO-8-LS package: it finds the extension at run time and
// checks every answer, and an extension that is absent, older than 0.8.2 or fails a request gives no answer.

export const PICO8_LS = 'bryanT4N.pico-8-ls';

// An LSP range in the text of its file.
export interface LsRange { start: { line: number; character: number }; end: { line: number; character: number } }

export type CallName = 'sfx' | 'music' | 'spr' | 'sspr' | 'fget' | 'fset' | 'mget' | 'mset' | 'map';
export interface Arg { range: LsRange; value?: number }
// range: the call, or its part in file for a call that runs from one file into another. args: the arguments as written,
// in order, each without its outer parentheses. An argument whose text is not all in file, or holds an #include line,
// has no value, and its range is in the file it starts in.
export interface Call { name: CallName; file: string; range: LsRange; certain: boolean; args: Arg[] }
// syntax-error: the calls given are among those that end before it, and some of these can be missing, as the calls of the
// statement it is in. missing-include: the file's calls are not given. not-read: the cart has no code to give.
export type Incomplete =
  | { kind: 'syntax-error'; file: string; range: LsRange; message: string }
  | { kind: 'missing-include'; file: string; range: LsRange; name: string }
  | { kind: 'not-read'; message: string };
// version: the editor's version of an open file, null for one read from the disk. carts: the .p8 files that include it,
// [ the cart ] for the cart.
export interface CodeFile { uri: string; version: number | null; carts: string[] }
// files: the cart, then each file pasted in, once, in reading order. calls: in reading order.
export interface CartCode { complete: boolean; incomplete: Incomplete[]; files: CodeFile[]; calls: Call[] }

// Each function takes a file URI as vscode.Uri.toString() gives it, and every file in its answer is a file URI of that
// form. It answers once the server has scanned the workspace, and rejects when the server fails to answer, as
// when the server stops while answering.
interface Pico8LsApi {
  apiVersion: number;
  cartCode(cart: string): Promise<unknown>;
  // The .p8 files that include the file, directly or through other files, sorted by path.
  cartsIncluding(file: string): Promise<unknown>;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isString = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number => typeof value === 'number';
const isArrayOf = <T>(value: unknown, isItem: (item: unknown) => item is T): value is T[] => Array.isArray(value) && value.every(isItem);

const isPosition = (value: unknown) => isObject(value) && isNumber(value.line) && isNumber(value.character);
const isRange = (value: unknown): value is LsRange => isObject(value) && isPosition(value.start) && isPosition(value.end);

const CALL_NAMES: ReadonlySet<unknown> = new Set<CallName>(['sfx', 'music', 'spr', 'sspr', 'fget', 'fset', 'mget', 'mset', 'map']);

const isArg = (value: unknown): value is Arg =>
  isObject(value) && isRange(value.range) && (value.value === undefined || isNumber(value.value));

const isCall = (value: unknown): value is Call => isObject(value) && CALL_NAMES.has(value.name) && isString(value.file)
  && isRange(value.range) && typeof value.certain === 'boolean' && isArrayOf(value.args, isArg);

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

export function isCartCode(value: unknown): value is CartCode {
  return isObject(value) && typeof value.complete === 'boolean' && isArrayOf(value.incomplete, isIncomplete)
    && isArrayOf(value.files, isCodeFile) && isArrayOf(value.calls, isCall);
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

const filesOfCode = (code: CartCode): string[] => [
  ...code.files.map(file => file.uri),
  ...code.files.flatMap(file => file.carts),
  ...code.calls.map(call => call.file),
  ...code.incomplete.flatMap(entry => (entry.kind === 'not-read' ? [] : [entry.file])),
];

// A later version of the interface only adds to it, so any version from 1 on serves.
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

// Whether VS Code gives the extension at all, installed and enabled; a result offers to install PICO-8-LS only when it
// does not, since installing helps nothing for one that is there and gives no answer (Call 18).
export async function lsPresent(): Promise<boolean> {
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
    const answer = await ls.cartCode(cart.toString());
    return isCartCode(answer) && filesOfCode(answer).every(isFileUri) ? answer : undefined;
  } catch {
    return undefined;
  }
}
