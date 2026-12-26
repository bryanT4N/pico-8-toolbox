// What PICO-8 exports of a game: its cart as it is, or a copy of its files, all in one folder. It is a copy where the export
// takes further carts along, where the data of its glyphs lies in files beside the cart, where a generated file holds the
// characters of other carts too (m7 review F2), and where the code is over one of PICO-8's limits with that data (m7 flow Call
// 11). All is judged by and made of the files on the disk alone, and none of them is changed, but for the text of a generated
// file that the text tool gives for one cart alone, and but for the size of the cart's own code where a format that holds one
// cart takes neither the cart nor its copy, which PICO-8 judges on another copy (cause).
import * as path from 'path';
import { fill, roomIn } from '../cart/blank';
import { cartFormat } from '../cart/cart';
import { place } from '../cart/runs';
import type { Run } from '../cart/runs';
import { blankMemory, MUSIC, sfxBase } from '../cart/memory';
import { layoutOf, readP8 } from '../cart/p8';
import { applyReplaces, writeGraphics, writeSound } from '../cart/write';
import type { TextReplace } from '../cart/write';
import { fileInFolderOf, includeEdit, includeLines, pathKey } from '../code/includes';
import { codeOf, hasTabs, pasted } from '../code/pasted';
import type { Part } from '../code/pasted';
import { mentions } from '../code/tokens';
import { CODE_CHARACTERS, CODE_TOKENS } from '../text/codeSize';
import { beside, codeAround, dataFilesOf, packed, readForm } from '../text/forms';
import type { TextCode } from '../text/forms';
import { dataCart, dataMemory, dataName, isGenerated, readRecord } from '../text/generated';
import { bytesOf, sameBytes } from '../text/p8scii';
import { countTokens } from '../text/tokens';
import { opensAnywhere } from './locate';

// The files of the copy by their names, all in one folder. cart: the name of the game's cart among them, its own, since PICO-8
// writes it into an HTML export, where a game can load itself by it; another where PICO-8 may not open that (cartPath.ts).
// further: the names of the other carts among them, first those of the game, then those that hold glyphs.
export interface PackedCart { files: Map<string, Uint8Array>; cart: string; further: string[] }

// By the path of a generated file, its text for one cart alone in the form in the code, as the text tool gives it where it
// finds the fonts (m7 review F2). The copies hold it in the place of the text of the file, which can hold the characters of
// other carts too; a file of which it gives none goes into them as it is.
export type OwnTexts = ReadonlyMap<string, string>;

// A further cart that the export takes along. name: that by which the game reads it there.
export interface TakenCart { path: string; name: string; own: OwnTexts }

// Nothing can be exported of a game that would stop at its start. file: the name of the generated file, or of a file of its
// glyphs, that is not there or not whole.
interface Unreadable { kind: 'unreadable'; file: string }

// What there is to export of a game. isWhole: its cart as it lies is all of it: it reads no further cart that the export takes
// along, its glyphs are in it and are its own, and it is no longer than PICO-8 exports. copies: what to export next, each where
// PICO-8 finds the code of the one before too large; undefined for a copy that is longer than PICO-8 exports, or that has more
// tokens than PICO-8 runs while the cart as it lies has not. longest: the name of the cart with the longest code, which is the
// one to name where everything is too long. cause: why a cart with glyphs is not exported to a format that holds one cart;
// fits tells whether PICO-8 exports a copy that cause makes.
export type Packing =
  | Unreadable
  | {
    kind: 'readable'; isWhole: boolean; copies: readonly (() => Promise<PackedCart | undefined>)[]; longest: string;
    cause: (fits: (copy: PackedCart) => Promise<boolean>) => Promise<Cause | undefined>;
  };

// What takes the room of a cart that is not exported (m7 review F3): its own code, without its generated code, which is longer
// (tooLong) or larger (tooLarge) than PICO-8 exports by itself, or else the text (noRoom). stores: the code calls cstore and the
// cart has blank parts, which the text then does not take (blank.ts).
export type Cause = { kind: 'tooLarge' } | { kind: 'tooLong' } | { kind: 'noRoom'; stores: boolean };

// Where a copy has the data of a generated file: in its code; in carts of its own; or in the blank parts of the cart, the
// longest first, with what they do not take in the code.
type DataPlace = 'code' | 'beside' | 'blank';

// Gives the bytes of a file by its path, undefined where it cannot be read; and its text so.
type Read = (file: string) => Promise<Uint8Array | undefined>;
type ReadText = (file: string) => Promise<string | undefined>;

// The text of a cart with a character for each byte, which gives every byte back whatever the game's own text is.
const byteText = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1');
const textsOf = (read: Read): ReadText => file => read(file).then(bytes => bytes && new TextDecoder().decode(bytes));
const baseName = (file: string) => /[^\\/]*$/.exec(file)![0];

// A cart of the game as the disk has it. text: as byteText gives it. generated: the glyphs that its generated files bring in.
// isOwn: they are all the cart's own. code: all of its code but that of the data, which calls reload itself in the form beside.
interface ReadCart { kind: 'read'; name: string; text: string; parts: Part[]; generated: Map<Part, Glyphs>; isOwn: boolean; code: string }

// The files of a copy as they are made. cart: the name of the game's cart among them. nameOf: gives a file its name. copies: the
// names of those that several #include lines may share, by their paths.
interface Folder { files: Map<string, Uint8Array>; cart: string; nameOf: (file: string) => string; copies: Map<string, string> }

// further: the further carts of the game for a format that takes them along; undefined for one that holds a single cart.
export async function packCart(cartPath: string, read: Read, platform: NodeJS.Platform, own: OwnTexts = new Map(), further?: readonly TakenCart[]): Promise<Packing> {
  const readBytes = readOnce(read, platform), textOf = textsOf(readBytes), carts: ReadCart[] = [];
  const cartName = (platform === 'win32' ? path.win32 : path.posix).basename(cartPath);
  // The further carts that a copy holds as they are, as the image of a cart.
  const images = new Map<string, Uint8Array>();
  for (const { path: file, name, own: ownTexts } of [{ path: cartPath, name: cartName, own }, ...further ?? []]) {
    const bytes = await readBytes(file);
    const cart = bytes && cartFormat(file) === 'p8' ? await readCart(file, name, byteText(bytes), ownTexts, textOf, platform) : undefined;
    if (cart?.kind === 'unreadable') return cart;
    if (cart !== undefined) carts.push(cart);
    // PICO-8 says itself that a cart cannot be read.
    else if (file === cartPath) return { kind: 'readable', isWhole: true, longest: cartName, copies: [], cause: async () => undefined };
    else if (bytes !== undefined) images.set(name, bytes);
  }
  const [main] = carts, glyphs = carts.flatMap(({ generated }) => [...generated.values()]);

  const newFolder = (): Folder => {
    const names = [cartName, ...(further ?? []).map(({ name }) => name), ...carts.flatMap(({ text }) => includeLines(text).map(({ name }) => name))];
    const nameOf = copyNames(names);
    return { files: new Map(), cart: opensAnywhere(cartName, platform) ? cartName : nameOf('cart.p8'), nameOf, copies: new Map() };
  };

  // Puts the files that the #include lines of a cart name into the folder of a copy, and gives the edits of these lines that name
  // them there; texts: its generated files, each with the name of its copy. bare: only the generated code is left out of its
  // file, whose copy keeps the developer's code on both sides of it; where nothing else is left, the file has no copy and its
  // line is left out, as an empty line.
  const linked = async ({ text, parts, generated }: ReadCart, { files, nameOf, copies }: Folder, bare: boolean) => {
    const layout = layoutOf(text)!;
    // One for each #include line, in their order.
    const included = parts.filter(part => part.file !== undefined);
    const edits: TextReplace[] = [], texts: { name: string; glyphs: Glyphs }[] = [];
    for (const [k, { line, tab }] of includeLines(text).entries()) {
      const part = included[k], file = part.file!, key = pathKey(file, platform), found = generated.get(part);
      // Its line stays, so that PICO-8 names the file as the developer does.
      if (part.missing) continue;
      const kept = found !== undefined && bare ? withoutGenerated(found.text) : undefined;
      if (kept === '') {
        edits.push({ start: layout.lines[line].start, end: layout.lines[line].end, text: '' });
        continue;
      }
      // A generated file has a copy for each of its lines, since its code takes the data out of the memory as it runs.
      const name = (found === undefined ? copies.get(key) : undefined) ?? nameOf(file);
      if (kept !== undefined) files.set(name, Buffer.from(kept));
      else if (found !== undefined) texts.push({ name, glyphs: found });
      else {
        copies.set(key, name);
        files.set(name, (await readBytes(file))!);
      }
      edits.push(includeEdit(text, tab === undefined ? name : `${name}:${tab}`, line));
    }
    return { edits, texts };
  };
  // The code that PICO-8 runs of a cart with this text in the folder of a copy.
  const codeIn = async (text: string, { files }: Folder) => {
    const byPath = new Map([...files].map(([name, bytes]) => [pathKey(fileInFolderOf(cartPath, name, platform), platform), bytes]));
    return codeOf(await partsOf(cartPath, text, textsOf(async file => byPath.get(pathKey(file, platform))), platform));
  };

  const copyOf = async (placeOf: (glyphs: Glyphs) => DataPlace): Promise<PackedCart | undefined> => {
    const folder = newFolder(), { files, nameOf } = folder, glyphCarts: string[] = [];
    for (const cart of carts) {
      const { parts, code } = cart, { edits, texts } = await linked(cart, folder, false);
      const reloads = mentions(code, 'reload'), renamed = applyReplaces(cart.text, edits), room = roomIn(renamed, mentions(code, 'cstore'))!;
      // Every byte of the cart's text is its own but for the data in its blank parts and for the names on the #include lines.
      let { memory } = room, left: readonly Run[] = room.runs;
      for (const { name, glyphs: found } of texts) {
        const { text } = found, where = placeOf(found);
        if (where === 'beside') {
          const dataNames: string[] = [], { code: reading, memories } = beside(text, number => (dataNames[number - 1] ??= nameOf('glyphs.p8')), reloads);
          files.set(name, Buffer.from(reading));
          memories.forEach((data, k) => files.set(dataNames[k], Buffer.from(dataCart(data))));
          glyphCarts.push(...dataNames);
        } else {
          const placed = place(where === 'blank' ? left : [], text.stream.length);
          memory = fill(memory, placed, text.stream);
          left = leftOf(left, placed);
          files.set(name, Buffer.from(packed(text, placed, reloads)));
        }
      }
      const filled = withMemory(renamed, room.memory, memory), copied = await codeIn(filled, folder);
      if (countTokens(copied) > CODE_TOKENS && isCounted(parts) && countTokens(codeOf(parts)) <= CODE_TOKENS) return undefined;
      if (isTooLong(copied, parts)) return undefined;
      files.set(cart === main ? folder.cart : cart.name, Buffer.from(further?.length ? withData(filled) : filled, 'latin1'));
    }
    for (const [name, bytes] of images) files.set(name, bytes);
    return { files, cart: folder.cart, further: [...carts.slice(1).map(({ name }) => name), ...images.keys(), ...glyphCarts] };
  };

  // The cart's own code is the cause where the copy of the cart without its generated code has more characters than PICO-8
  // exports, as counted here, or where PICO-8 does not export that copy, by fits; the text otherwise (m7 review F3, Ruling 7).
  // Where further carts can hold the text, it is always the code.
  const cause = async (fits: (copy: PackedCart) => Promise<boolean>): Promise<Cause | undefined> => {
    if (glyphs.length === 0 || further !== undefined) return undefined;
    const folder = newFolder(), { edits } = await linked(main, folder, true), text = applyReplaces(main.text, edits), code = await codeIn(text, folder);
    if (isTooLong(code, main.parts)) return { kind: 'tooLong' };
    if (!await fits({ files: folder.files.set(folder.cart, Buffer.from(text, 'latin1')), cart: folder.cart, further: [] })) return { kind: 'tooLarge' };
    return { kind: 'noRoom', stores: mentions(code, 'cstore') && (roomIn(main.text, false)?.runs.length ?? 0) > 0 };
  };

  const isBeside = glyphs.some(found => found.isBeside), inCode = () => copyOf(() => 'code');
  const isWhole = carts.length + images.size === 1 && !isBeside && main.isOwn && !isTooLong(codeOf(main.parts), main.parts);
  const copies: (() => Promise<PackedCart | undefined>)[] = [];
  if (further !== undefined) {
    if (!isWhole) copies.push(() => copyOf(found => (found.isBeside ? 'beside' : 'code')));
    if (glyphs.some(found => !found.isBeside)) copies.push(() => copyOf(() => 'beside'));
    // The code that reads the blank parts takes fewer bytes than the one that reads files.
    if (glyphs.length > 0) copies.push(() => copyOf(() => 'blank'));
  } else if (glyphs.length > 0) {
    if (!isBeside && !main.isOwn) copies.push(inCode);
    // All of the data in the code takes the fewest tokens. A cart without data beside it is exported so already.
    copies.push(async () => await copyOf(() => 'blank') ?? (isBeside ? inCode() : undefined));
  }
  const longest = carts.reduce((a, b) => (charactersOf(b.code) > charactersOf(a.code) ? b : a)).name;
  return { kind: 'readable', isWhole, copies, longest, cause };
}

// undefined for a text that is no cart.
async function readCart(file: string, name: string, text: string, own: OwnTexts, textOf: ReadText, platform: NodeJS.Platform): Promise<ReadCart | Unreadable | undefined> {
  if (layoutOf(text) === undefined) return undefined;
  const parts = await partsOf(file, text, textOf, platform), generated = new Map<Part, Glyphs>();
  const owns = new Map([...own].map(([ownFile, ownText]) => [pathKey(ownFile, platform), readForm(ownText)]));
  let isOwn = true;
  for (const part of parts) {
    const glyphs = await glyphsOf(file, part, textOf, platform);
    if (glyphs === undefined) continue;
    if ('file' in glyphs) return glyphs;
    const ownText = owns.get(pathKey(part.file!, platform)) ?? glyphs.text;
    generated.set(part, { text: ownText, isBeside: glyphs.isBeside });
    isOwn &&= isSameCode(ownText, glyphs.text);
  }
  // A .lua can have code of the developer after the generated code.
  const code = codeOf(parts.map(part => {
    const glyphs = generated.get(part);
    return glyphs === undefined ? part : { text: glyphs.text.before + glyphs.text.after };
  }));
  return { kind: 'read', name, text, parts, generated, isOwn, code };
}

// Where a file or a tab is not there, PICO-8 says so, which the length of the rest must not hide, and what it makes of a
// file that is no text, as of the image of a cart, is not known here.
const isCounted = (parts: readonly Part[]) => parts.every(part => !part.missing && !part.text.includes('\0'));
// PICO-8 takes a byte that is no UTF-8 for one character.
const charactersOf = (code: string) => bytesOf(code.replace(/\ufffd/g, ' ')).length;
// PICO-8 exports a code over the limit without a word, as a broken game (findings 59). parts: those of the cart as it lies.
const isTooLong = (code: string, parts: readonly Part[]) => isCounted(parts) && charactersOf(code) > CODE_CHARACTERS;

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

// The text of a generated file, and whether its data lies beside it.
interface Glyphs { text: TextCode; isBeside: boolean }

// The glyphs that a part brings in; undefined where it brings in none, as a part of the cart, any other file than a
// generated one, and one that is blank or has no glyph; unreadable as in Packing.
async function glyphsOf(cartPath: string, part: Part, textOf: ReadText, platform: NodeJS.Platform): Promise<Glyphs | Unreadable | undefined> {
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
  if (text.stream.length > 0) return { text, isBeside: memories.length > 0 };
  // A file cut short in its first lines has no code either, but no record that can be read.
  return readRecord(code) === undefined ? broken : undefined;
}

// Gives each copy its name: that of the file with a number before it. names: the carts' and those on their #include lines, of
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

// The text of a cart that an exported web page runs when load brings it in, which it does not where all of the cart's data is
// blank. The bit is the one by which PICO-8's editor shows the first sfx as pitches or as a tracker.
function withData(text: string): string {
  const read = readP8(text);
  if (read.kind !== 'cart' || read.cart.unreadable.length > 0 || !sameBytes(read.cart.memory, blankMemory())) return text;
  const memory = new Uint8Array(read.cart.memory);
  memory[sfxBase(0) + 64] |= 1;
  return withMemory(text, read.cart.memory, memory);
}
