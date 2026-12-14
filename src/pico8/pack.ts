// The copy of a cart that PICO-8 exports in its place where the data of the glyphs lies in a file beside the cart, which an
// exported game does not have, or where the code is too large with that data (m7 flow Call 11). In the copy the data lies in
// the blank parts of the cart's own sheet, map, flags and sfx. The copy is made of the files on the disk alone, and none of
// them is changed.
import * as path from 'path';
import { fill, place, roomIn } from '../cart/blank';
import type { Run } from '../cart/blank';
import { MUSIC } from '../cart/memory';
import { applyReplaces, writeGraphics, writeSound } from '../cart/write';
import type { TextReplace } from '../cart/write';
import { fileInFolderOf, includedFiles, includeEdit, includeLines, pathKey } from '../code/includes';
import { codeOf, hasTabs, pasted } from '../code/pasted';
import type { Part } from '../code/pasted';
import { dataFileOf, formOf, packed, readForm } from '../text/forms';
import type { TextCode } from '../text/forms';
import { dataMemory, dataName, isGenerated } from '../text/generated';
import { sameBytes } from '../text/p8scii';

// The files of the copy by their names, all in one folder. cart: the name of the cart among them, its own, since PICO-8
// writes it into an HTML export, where a game can load itself by it.
export interface PackedCart { files: Map<string, Uint8Array>; cart: string }

// Gives the bytes of a file by its path, undefined where it cannot be read.
type Read = (file: string) => Promise<Uint8Array | undefined>;

// The text of a cart with a character for each byte, which gives every byte back whatever the game's own text is.
const byteText = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');
// Gives the text of a file by its path.
const textsOf = (read: Read) => (file: string) => read(file).then(bytes => bytes && new TextDecoder().decode(bytes));

// Whether a cart includes a generated file that reads its data from a file beside the cart.
export async function dataBeside(cartPath: string, read: Read, platform: NodeJS.Platform): Promise<boolean> {
  const own = await read(cartPath);
  if (own === undefined) return false;
  const texts = await Promise.all(includedFiles(cartPath, byteText(own), platform).map(textsOf(read)));
  return texts.some(text => text !== undefined && isGenerated(text) && formOf(text) === 'beside');
}

// Undefined where the cart includes no generated file with glyphs whose data is there. Every byte of the copy's text is the
// cart's own but for the data and for the names on the #include lines, which name the copies of their files. The line of a
// file that is not there stays, so that PICO-8 names that file.
export async function packCart(cartPath: string, read: Read, platform: NodeJS.Platform): Promise<PackedCart | undefined> {
  const bytesOf = readOnce(read, platform), own = await bytesOf(cartPath);
  if (own === undefined) return undefined;
  const textOf = textsOf(bytesOf);
  const cartText = byteText(own), lines = includeLines(cartText), parts = await pasted(cartPath, cartText, textOf, platform);
  // One for each #include line, in their order.
  const included = parts.filter(part => part.file !== undefined), generated = new Map<Part, TextCode>();
  for (const part of included) {
    // A line can name a tab that its file does not have, and brings in nothing then.
    const text = part.text === '' ? undefined : await glyphsOf(cartPath, part.file!, textOf, platform);
    if (text !== undefined && text.stream.length > 0) generated.set(part, text);
  }
  if (generated.size === 0) return undefined;

  const cart = (platform === 'win32' ? path.win32 : path.posix).basename(cartPath), nameOf = copyNames([cart, ...lines.map(({ name }) => name)]);
  const files = new Map<string, Uint8Array>(), copies = new Map<string, string>();
  const edits: TextReplace[] = [], texts: { copy: string; text: TextCode }[] = [];
  for (const [k, { line, tab }] of lines.entries()) {
    const part = included[k], file = part.file!, key = pathKey(file, platform), text = generated.get(part);
    if (part.missing) continue;
    // A generated file has a copy for each of its lines, since its code takes the data out of the memory as it runs.
    const copy = (text === undefined ? copies.get(key) : undefined) ?? nameOf(file);
    if (text !== undefined) texts.push({ copy, text });
    else {
      copies.set(key, copy);
      files.set(copy, (await bytesOf(file))!);
    }
    edits.push(includeEdit(cartText, tab === undefined ? copy : `${copy}:${tab}`, line));
  }

  const code = codeOf(parts.filter(part => !generated.has(part))), reloads = /\breload\b/.test(code), stores = /\bcstore\b/.test(code);
  const renamed = applyReplaces(cartText, edits), room = roomIn(renamed, stores)!;
  let { memory, runs } = room;
  for (const { copy, text } of texts) {
    const placed = place(runs, text.stream.length);
    memory = fill(memory, placed, text.stream);
    runs = leftOf(runs, placed);
    files.set(copy, Buffer.from(packed(text, placed, reloads)));
  }
  files.set(cart, Buffer.from(withMemory(renamed, room.memory, memory), 'latin1'));
  return { files, cart };
}

// Reads each file once, so that the copy of a file is what was judged of it, also where the file is saved meanwhile.
function readOnce(read: Read, platform: NodeJS.Platform): Read {
  const found = new Map<string, ReturnType<Read>>();
  return file => {
    const key = pathKey(file, platform), bytes = found.get(key) ?? read(file);
    found.set(key, bytes);
    return bytes;
  };
}

// The text of a generated file; undefined for any other file, for one that is not whole and for one whose data is not there.
async function glyphsOf(cartPath: string, file: string, textOf: (file: string) => Promise<string | undefined>,
  platform: NodeJS.Platform): Promise<TextCode | undefined> {
  const code = await textOf(file);
  if (code === undefined || !isGenerated(code)) return undefined;
  const named = dataFileOf(code);
  if (named === undefined) return readForm(code);
  // PICO-8 reads the data file by the name in the code, from the cart's folder. Where both files were moved or renamed by
  // hand, it lies beside the generated file.
  for (const data of [fileInFolderOf(cartPath, named, platform), dataName(file)]) {
    const memory = dataMemory(await textOf(data) ?? '');
    if (memory !== undefined) return readForm(code, memory);
  }
  return undefined;
}

// Gives each copy its name: that of the file with a number before it. names: the cart's and those on its #include lines, of
// which no copy has one, in any case of the letters, so that PICO-8 does not read it in the place of a file that is not
// there. PICO-8 makes tabs of a file by the .lua in its path, so the name of its copy has one then.
function copyNames(names: readonly string[]): (file: string) => string {
  const taken = new Set(names.map(name => pathKey(name, 'win32')));
  let number = 0;
  return file => {
    const base = /[^\\/]*$/.exec(file)![0], tabs = hasTabs(file) && !hasTabs(base) ? '.lua' : '';
    for (;;) {
      const name = `${++number}${tabs}-${base}`;
      if (!taken.has(pathKey(name, 'win32'))) return name;
    }
  };
}

// What is left of the runs after data that place has laid into the first of them.
const leftOf = (runs: readonly Run[], placed: readonly Run[]): Run[] => runs.flatMap(({ address, length }, k) => {
  const taken = placed[k]?.length ?? 0;
  return taken < length ? [{ address: address + taken, length: length - taken }] : [];
});

// The text of a cart with another memory, which differs from its own in runs that roomIn gave. A writer throws where a
// section of its part cannot be read, of which roomIn gives no run, so each is called only where its part differs.
function withMemory(text: string, own: Uint8Array, next: Uint8Array): string {
  const drawn = new Uint8Array(own);
  drawn.set(next.subarray(0, MUSIC));
  const graphics = sameBytes(drawn, own) ? text : applyReplaces(text, writeGraphics(text, drawn));
  if (sameBytes(drawn, next)) return graphics;
  const sound = writeSound(graphics, next);
  if (sound.kind === 'refused') throw new Error('The sound of the packed cart was refused, which roomIn rules out.');
  return applyReplaces(graphics, sound.edits);
}
