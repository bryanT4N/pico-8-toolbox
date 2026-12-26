// What the tests of the text after a save by PICO-8 and of the #include line held against one share: the services on the
// stub's disk and the clock of a test, and what PICO-8, VS Code and git do to a cart there. The stub goes first, so that
// the services find it in place of the vscode module.
import { cartDisk, disk, host, resetHost, StubUri, stubUri, writeInPlace } from './vscodeStub';
import * as assert from 'assert';
import type * as vscode from 'vscode';
import { readP8, sectionLines } from '../src/cart/p8';
import { build } from '../src/text/build';
import type { PixelFont } from '../src/text/font';
import { beside, inCode } from '../src/text/forms';
import { dataCart, dataName, fileText, recordLine } from '../src/text/generated';
import { CartFiles } from '../src/view/cartFiles';
import { TextRestore } from '../src/view/textRestore';
import { asSaved, cartText, fakeClock } from './helpers';

export const uriOf = (file: StubUri) => file as unknown as vscode.Uri;
export const encode = (text: string) => new TextEncoder().encode(text);
export const decode = (bytes: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);

// A cart of these lines of code.
export const cart = (...lines: string[]) => cartText([['__lua__', lines]]);
// The lines of __lua__ of a cart's text, joined by a line feed.
export function codeOf(text: string): string {
  const read = readP8(text);
  if (read.kind !== 'cart') assert.fail('not a cart');
  return sectionLines(text, read.cart.layout!, 'lua').join('\n');
}

// A cart of the workspace folder /ws, which a search of its files finds, with this text on the disk.
export function onDisk(file: StubUri, contents: string | Uint8Array): void {
  if (file.path.startsWith('/ws/')) {
    host.workspaceFolders = ['/ws'];
    host.files.push(file);
  }
  disk.set(file.toString(), typeof contents === 'string' ? encode(contents) : contents);
}
export const textOn = (file: StubUri) => {
  const bytes = disk.get(file.toString());
  return bytes === undefined ? undefined : decode(bytes);
};
// PICO-8 saves the cart that it holds as this text.
export const pico8Saves = (file: StubUri, text: string) => writeInPlace(file, asSaved(text));
// The texts that the services wrote into the cart, in order.
export const writes = (file: StubUri) => host.cartWrites.filter(({ path }) => path === file.path).map(({ text }) => text);

// A font that has a glyph of its own for every character.
const FONT: PixelFont = {
  size: 8, ascent: 7, descent: 1,
  glyph: code => ({ advance: 8, w: 8, h: 8, x: 0, y: -1, rows: Array.from({ length: 8 }, (_, row) => (code * (2 * row + 3) >> row) & 255) }),
};
const RECORD = recordLine({ fonts: [{ code: 1, file: 'a.bdf' }], default: 1 });
// The text of a generated file that holds these characters. file: its name where its data lies in the carts beside it, whose
// texts are data, and not in its code.
export function generated(characters: string, file?: string): { lua: string; data: string[] } {
  const { text } = build([{ font: FONT, code: 1, chars: [...characters] }], false);
  const { code, memories } = file === undefined ? { code: inCode(text), memories: [] } : beside(text, number => dataName(file, number), false);
  return { lua: fileText(RECORD, code, '\n'), data: memories.map(dataCart) };
}

// The hooks of a describe of these tests, and what they work with. Every test that sees nothing happen must also see nothing
// logged; one that makes an operation fail empties the log itself.
export function cartHooks() {
  const clock = fakeClock(), logged: string[] = [], made: vscode.Disposable[] = [];
  const close = () => made.splice(0).forEach(disposable => disposable.dispose());
  beforeEach(() => {
    logged.length = 0;
    clock.install();
  });
  afterEach(() => {
    close();
    clock.uninstall();
    resetHost();
    assert.deepStrictEqual(logged, []);
  });
  // The services of a window, started as the extension starts them, with what onDidRead tells: the path of each cart and its
  // text, undefined for one that is gone.
  function window(pico8Folder?: () => Promise<string>) {
    const line = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); }, log = { error: line, warn: line };
    const cartFiles = new CartFiles(cartDisk, pico8Folder, 'win32');
    const restore = new TextRestore(cartFiles, cartDisk, uriOf(stubUri('/storage')), log);
    const told: [string, string | undefined][] = [];
    restore.onDidRead(({ cart: file, bytes }) => told.push([file.path, bytes && decode(bytes)]));
    made.push(restore, cartFiles);
    cartFiles.start();
    return { cartFiles, restore, told };
  }
  return { clock, logged, window, close };
}
