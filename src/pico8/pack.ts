// What PICO-8 exports of a cart: the cart as it is, or a packed copy where the data of its glyphs lies in a file beside the
// cart, which an exported game does not have, or where its code is over one of PICO-8's limits with that data (m7 flow Call
// 11). In the copy the data lies in the blank parts of the cart's own sheet, map and sfx. All is judged by and made
// of the files on the disk alone, and none of them is changed, but for the size of the cart's own code where neither the cart
// nor its copy is exported, which PICO-8 judges on another copy (cause), and but for the text of a generated file that the
// text tool gives for the cart alone, where the file holds the characters of other carts too (m7 review F2).
import * as path from 'path';
import { fill, roomIn } from '../cart/blank';
import { place } from '../cart/runs';
import type { Run } from '../cart/runs';
import { MUSIC } from '../cart/memory';
import { layoutOf } from '../cart/p8';
import { applyReplaces, writeGraphics, writeSound } from '../cart/write';
import type { TextReplace } from '../cart/write';
import { fileInFolderOf, includeEdit, includeLines, pathKey } from '../code/includes';
import { codeOf, hasTabs, pasted } from '../code/pasted';
import type { Part } from '../code/pasted';
import { mentions } from '../code/tokens';
import { CODE_CHARACTERS, CODE_TOKENS } from '../text/codeSize';
import { codeAround, dataFilesOf, packed, readForm } from '../text/forms';
import type { TextCode } from '../text/forms';
import { dataMemory, dataName, isGenerated, readRecord } from '../text/generated';
import { bytesOf, sameBytes } from '../text/p8scii';
import { countTokens } from '../text/tokens';
import { opensAnywhere } from './locate';

// The files of the copy by their names, all in one folder. cart: the name of the cart among them, its own, since PICO-8
// writes it into an HTML export, where a game can load itself by it; cart.p8 where PICO-8 may not open that (cartPath.ts).
export interface PackedCart { files: Map<string, Uint8Array>; cart: string }

// Where a copy has the data of its glyphs: in its code, or in the blank parts of the cart, the longest first, with what they do
// not take in the code.
export type Placement = 'code' | 'packed';

// What there is to export of a cart.
// - unreadable: nothing, since the game would stop at its start. file: the name of the generated file, or of the file of its
//   glyphs, that is not there or not whole.
// - readable: isWhole: the cart as it is has its glyphs in it, if it has any, they are the cart's own, and it is no longer
//   than PICO-8 exports. copy gives a copy with its glyphs placed so: none of a cart without glyphs, nor one that is longer
//   than that, nor one with more tokens than PICO-8 runs, unless the cart as it is has more too; with the data in the code,
//   none where the cart as it is has that already, nor where the data lies beside the cart, whose copy goes into the blank
//   parts at once. cause gives why a cart with glyphs is exported neither as it is nor as its copies, none for a cart without
//   them; fits tells whether PICO-8 exports a copy that cause makes.
export type Packing =
  | { kind: 'unreadable'; file: string }
  | {
    kind: 'readable'; isWhole: boolean; copy: (placement: Placement) => Promise<PackedCart | undefined>;
    cause: (fits: (copy: PackedCart) => Promise<boolean>) => Promise<Cause | undefined>;
  };

// What takes the room of a cart that is not exported (m7 review F3): its own code, without its generated code, which is longer
// (tooLong) or larger (tooLarge) than PICO-8 exports by itself, or else the text (noRoom). stores: the code calls cstore and the
// cart has blank parts, which the text then does not take (blank.ts).
export type Cause = { kind: 'tooLarge' } | { kind: 'tooLong' } | { kind: 'noRoom'; stores: boolean };

// Gives the bytes of a file by its path, undefined where it cannot be read; and its text so.
type Read = (file: string) => Promise<Uint8Array | undefined>;
type ReadText = (file: string) => Promise<string | undefined>;

// The text of a cart with a character for each byte, which gives every byte back whatever the game's own text is.
const byteText = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');
const textsOf = (read: Read): ReadText => file => read(file).then(bytes => bytes && new TextDecoder().decode(bytes));
const baseName = (file: string) => /[^\\/]*$/.exec(file)![0];

// own: by the path of a generated file, its text for this cart alone in the form in the code, as the text tool gives it where
// it finds the fonts (m7 review F2). The copies hold it in the place of the text of the file, which can hold the characters of
// other carts too; a file of which it gives none goes into them as it is.
export async function packCart(cartPath: string, read: Read, platform: NodeJS.Platform, own: ReadonlyMap<string, string> = new Map()): Promise<Packing> {
  const readBytes = readOnce(read, platform), textOf = textsOf(readBytes), bytes = await readBytes(cartPath);
  // PICO-8 says itself that a cart cannot be read.
  if (bytes === undefined) return { kind: 'readable', isWhole: true, copy: async () => undefined, cause: async () => undefined };
  const cartText = byteText(bytes), parts = await partsOf(cartPath, cartText, textOf, platform), generated = new Map<Part, TextCode>();
  const owns = new Map([...own].map(([file, text]) => [pathKey(file, platform), readForm(text)]));
  // isOwn: every generated file holds the cart's own text.
  let isBeside = false, isOwn = true;
  for (const part of parts) {
    const glyphs = await glyphsOf(cartPath, part, textOf, platform);
    if (glyphs?.kind === 'unreadable') return glyphs;
    if (glyphs === undefined) continue;
    const text = owns.get(pathKey(part.file!, platform)) ?? glyphs.text;
    generated.set(part, text);
    isBeside ||= glyphs.isBeside;
    isOwn &&= isSameCode(text, glyphs.text);
  }

  // Where a file or a tab is not there, PICO-8 says so, which the length of the rest must not hide, and what it makes of a
  // file that is no text, as of the image of a cart, is not known here.
  const isCounted = parts.every(part => !part.missing && !part.text.includes('\0'));
  // PICO-8 exports a code over the limit without a word, as a broken game (findings 59). It takes a byte that is no UTF-8
  // for one character.
  const isTooLong = (code: string) => isCounted && bytesOf(code.replace(/\ufffd/g, ' ')).length > CODE_CHARACTERS;

  // The name of the cart's copy, the copies of the other files that its #include lines name, all in one folder, and the edits of
  // these lines that name them; texts: the generated files, each with the name of its copy. bare: only the generated code is
  // left out of its file, whose copy keeps the developer's code on both sides of it; where nothing else is left, the file has
  // no copy and its line is left out, as an empty line.
  const linked = async (bare: boolean) => {
    const cartName = (platform === 'win32' ? path.win32 : path.posix).basename(cartPath), cart = opensAnywhere(cartName, platform) ? cartName : 'cart.p8';
    const lines = includeLines(cartText), layout = layoutOf(cartText)!;
    const nameOf = copyNames([cart, ...lines.map(({ name }) => name)]), others = new Map<string, Uint8Array>(), copies = new Map<string, string>();
    // One for each #include line, in their order.
    const included = parts.filter(part => part.file !== undefined);
    const edits: TextReplace[] = [], texts: { name: string; text: TextCode }[] = [];
    for (const [k, { line, tab }] of lines.entries()) {
      const part = included[k], file = part.file!, key = pathKey(file, platform), text = generated.get(part);
      // Its line stays, so that PICO-8 names the file as the developer does.
      if (part.missing) continue;
      const kept = text !== undefined && bare ? withoutGenerated(text) : undefined;
      if (kept === '') {
        edits.push({ start: layout.lines[line].start, end: layout.lines[line].end, text: '' });
        continue;
      }
      // A generated file has a copy for each of its lines, since its code takes the data out of the memory as it runs.
      const name = (text === undefined ? copies.get(key) : undefined) ?? nameOf(file);
      if (kept !== undefined) others.set(name, Buffer.from(kept));
      else if (text !== undefined) texts.push({ name, text });
      else {
        copies.set(key, name);
        others.set(name, (await readBytes(file))!);
      }
      edits.push(includeEdit(cartText, tab === undefined ? name : `${name}:${tab}`, line));
    }
    return { cart, others, edits, texts };
  };
  // The code that PICO-8 runs of a copy.
  const codeIn = async ({ files, cart }: PackedCart) => {
    const byPath = new Map([...files].map(([name, bytes]) => [pathKey(fileInFolderOf(cartPath, name, platform), platform), bytes]));
    return codeOf(await partsOf(cartPath, byteText(files.get(cart)!), textsOf(async file => byPath.get(pathKey(file, platform))), platform));
  };

  const copy = async (placement: Placement): Promise<PackedCart | undefined> => {
    if (generated.size === 0 || (placement === 'code' && (isBeside || isOwn))) return undefined;
    const { cart, others, edits, texts } = await linked(false);
    // All of the code but that of the data, which calls reload itself in the form beside. A .lua can have code of the developer
    // after the generated code.
    const code = codeOf(parts.map(part => {
      const text = generated.get(part);
      return text === undefined ? part : { text: text.before + text.after };
    }));
    const reloads = mentions(code, 'reload'), renamed = applyReplaces(cartText, edits), room = roomIn(renamed, mentions(code, 'cstore'))!;
    // Every byte of the cart's text is its own but for the data in these runs and for the names on the #include lines.
    const filesWith = (runs: readonly Run[]) => {
      const files = new Map(others);
      let { memory } = room, left = runs;
      for (const { name, text } of texts) {
        const placed = place(left, text.stream.length);
        memory = fill(memory, placed, text.stream);
        left = leftOf(left, placed);
        files.set(name, Buffer.from(packed(text, placed, reloads)));
      }
      return files.set(cart, Buffer.from(withMemory(renamed, room.memory, memory), 'latin1'));
    };
    let files = filesWith(placement === 'code' ? [] : room.runs), pastedCode = await codeIn({ files, cart });
    if (isCounted && countTokens(pastedCode) > CODE_TOKENS && countTokens(codeOf(parts)) <= CODE_TOKENS) {
      // All of the data in the code takes the fewest tokens. A cart without data beside it is exported so already, as it is or as
      // its copy with the data in the code.
      if (placement === 'code' || !isBeside) return undefined;
      files = filesWith([]);
      pastedCode = await codeIn({ files, cart });
    }
    return isTooLong(pastedCode) ? undefined : { files, cart };
  };
  // The cart's own code is the cause where the copy of the cart without its generated code has more characters than PICO-8
  // exports, as counted here, or where PICO-8 does not export that copy, by fits; the text otherwise (m7 review F3, Ruling 7).
  const cause = async (fits: (copy: PackedCart) => Promise<boolean>): Promise<Cause | undefined> => {
    if (generated.size === 0) return undefined;
    const { cart, others, edits } = await linked(true), judged = { files: others.set(cart, Buffer.from(applyReplaces(cartText, edits), 'latin1')), cart };
    const code = await codeIn(judged);
    if (isTooLong(code)) return { kind: 'tooLong' };
    if (!await fits(judged)) return { kind: 'tooLarge' };
    return { kind: 'noRoom', stores: mentions(code, 'cstore') && (roomIn(cartText, false)?.runs.length ?? 0) > 0 };
  };
  return { kind: 'readable', isWhole: !isBeside && isOwn && !isTooLong(codeOf(parts)), copy, cause };
}

// Whether two texts of generated code are the same, whatever their form, as the form lies in the Lua of their data alone.
const isSameCode = (a: TextCode, b: TextCode) => sameBytes(a.stream, b.stream) && a.before === b.before && a.after === b.after;

// Reads each file once, so that the copy of a file is what was judged of it, also where the file is saved meanwhile.
function readOnce(read: Read, platform: NodeJS.Platform): Read {
  const found = new Map<string, ReturnType<Read>>();
  return file => {
    const key = pathKey(file, platform), bytes = found.get(key) ?? read(file);
    found.set(key, bytes);
    return bytes;
  };
}

// The parts of the code as pasted gives them, the cart's own with their characters. cartText: as byteText gives it.
async function partsOf(cartPath: string, cartText: string, textOf: ReadText, platform: NodeJS.Platform): Promise<Part[]> {
  const parts = await pasted(cartPath, cartText, textOf, platform);
  return parts.map(part => (part.file === undefined ? { text: Buffer.from(part.text, 'latin1').toString() } : part));
}

// The text of a generated file, and whether its data lies beside it; unreadable as in Packing.
type Glyphs = { kind: 'read'; text: TextCode; isBeside: boolean } | { kind: 'unreadable'; file: string };

// The glyphs that a part brings in; undefined where it brings in none, as a part of the cart, any other file than a
// generated one, and one that is blank or has no glyph.
async function glyphsOf(cartPath: string, part: Part, textOf: ReadText, platform: NodeJS.Platform): Promise<Glyphs | undefined> {
  const { file } = part;
  if (file === undefined) return undefined;
  const code = await textOf(file), unreadable = (name: string) => ({ kind: 'unreadable' as const, file: baseName(name) });
  // Only a file with the name of a generated one counts as broken. Others can hold generated code as well: a cart that was
  // exported to .p8.png and converted back has it in its own, with the record in its first lines, and the developer can have
  // moved it from there into a .lua. In the form of an export it is not read here, but it runs.
  const broken = /\.text\.lua$/i.test(file) ? unreadable(file) : undefined;
  if (code === undefined) return broken;
  if (part.text.trim() === '' || layoutOf(code) !== undefined || !isGenerated(part.text)) return undefined;
  const memories: Uint8Array[] = [];
  for (const [k, named] of dataFilesOf(code).entries()) {
    // PICO-8 reads a data file by the name in the code, from the cart's folder. Where the files were moved or renamed by hand, it
    // lies beside the generated file.
    let data: Uint8Array | undefined;
    for (const found of [fileInFolderOf(cartPath, named, platform), dataName(file, k + 1)]) data ??= dataMemory(await textOf(found) ?? '');
    if (data === undefined) return unreadable(named);
    memories.push(data);
  }
  // The bytes of a text that is no UTF-8 would not be the same in the copy.
  const text = code.includes('\ufffd') ? undefined : readForm(code, memories);
  if (text === undefined) return broken;
  if (text.stream.length > 0) return { kind: 'read', text, isBeside: memories.length > 0 };
  // A file cut short in its first lines has no code either, but no record that can be read.
  return readRecord(code) === undefined ? broken : undefined;
}

// Gives each copy its name: that of the file with a number before it. names: the cart's and those on its #include lines, of
// which no copy has one, in any case of the letters, so that PICO-8 does not read it in the place of a file that is not
// there. PICO-8 makes tabs of a file by the .lua in its path, so the name of its copy has one then.
function copyNames(names: readonly string[]): (file: string) => string {
  const taken = new Set(names.map(name => pathKey(name, 'win32')));
  let number = 0;
  return file => {
    const base = baseName(file), tabs = hasTabs(file) && !hasTabs(base) ? '.lua' : '';
    for (;;) {
      const name = `${++number}${tabs}-${base}`;
      if (!taken.has(pathKey(name, 'win32'))) return name;
    }
  };
}

// The developer's file without its generated code: the code on both sides of it. Before a tab's mark the line break that ends
// the generated code stays, without which PICO-8 would not take the mark for one (pasted.ts), so that each tab of the copy is
// that tab of the file without the generated code, and each #include line names the same tab as in the cart.
function withoutGenerated(text: TextCode): string {
  const { before, after } = codeAround(text);
  return before + (/^-->8(?:\n|$)/.test(after) ? '\n' : '') + after;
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
