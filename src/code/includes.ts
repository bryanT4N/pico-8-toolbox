import * as path from 'path';
import { cartFormat } from '../cart/cart';
import { layoutOf, readP8, sectionLines } from '../cart/p8';
import { insertAfter, TextReplace } from '../cart/write';
import { lineEnd, nextToken } from './tokens';

// PICO-8 0.2.7 reads #include lines in the code of the __lua__ sections, joined in file order, before Lua reads that
// code: a line that starts with optional spaces or tabs, then "#include " in lower case with its space, outside the
// strings and comments of the code.
const CANDIDATE = /(?<=^|\n)[ \t]*(#include )/dg;

// Scans the code from `from`, stepping over strings and comments as PICO-8 does where it looks for #include lines.
// Returns `to` when `to` lies outside them, else the end of the string or comment that holds `to`.
function codeTo(code: string, from: number, to: number): number {
  let i = from;
  for (;;) {
    const token = nextToken(code, i, false);
    if (token === undefined || token.start >= to) return to;
    i = token.end;
    if (i > to) return i;
  }
}

// PICO-8 0.2.7 drops every character up to a space and every non-ASCII character from both ends of the name, and
// takes the name up to its first colon as the file, whatever its extension; the rest is the tab.
function included(written: string): { name: string; tab?: string } {
  const name = written.replace(/^[^\x21-\x7f]+|[^\x21-\x7f]+$/g, '');
  const colon = name.indexOf(':');
  return colon < 0 ? { name } : { name: name.slice(0, colon), tab: name.slice(colon + 1) };
}

// PICO-8 0.2.7 opens no file for a name that starts with /, ends with / or \, or has a character outside ASCII, whatever
// is on the disk, and PICO-8-LS reads such a name in the same way.
const opens = (name: string) => !name.startsWith('/') && !/[\\/]$/.test(name) && !/[^\0-\x7f]/.test(name);

// An #include line that PICO-8 reads: the name of the file it opens, the index of the line in the cart's text, and the
// tab it names, which is what follows the first colon.
export interface IncludeLine { name: string; line: number; tab?: string }

export function includeLines(cartText: string): IncludeLine[] {
  // Every #include line holds this text, and a search for it costs far less than reading the cart, which a lookup of
  // includers does for every cart in a folder.
  if (!cartText.includes('#include ')) return [];
  const read = readP8(cartText);
  if (read.kind !== 'cart' || !read.cart.layout) return [];
  const layout = read.cart.layout;
  const rows = layout.sections.filter(s => s.name === 'lua').flatMap(s => s.rows);
  const code = sectionLines(cartText, layout, 'lua').join('\n');
  const found: IncludeLine[] = [];
  // row: the index in rows of the line of the code that holds the offset counted.
  let at = 0, row = 0, counted = 0;
  for (const candidate of code.matchAll(CANDIDATE)) {
    const [hash, nameStart] = candidate.indices![1];
    if (hash < at) continue;
    at = codeTo(code, at, hash);
    if (at !== hash) continue;
    // PICO-8 0.2.7 takes the rest of an #include line as the name, so the scan goes on at the end of the line.
    at = lineEnd(code, hash);
    const include = included(code.slice(nameStart, at));
    if (include.name === '' || !opens(include.name)) continue;
    for (; counted < hash; counted++) if (code[counted] === '\n') row++;
    found.push({ ...include, line: rows[row] });
  }
  return found;
}

export function includeNames(cartText: string): string[] {
  return includeLines(cartText).map(include => include.name);
}

const INCLUDE_AT = /^[ \t]*#include /;
const OPENS_LONG_COMMENT = /^--\[=*\[/;

// The one replacement that puts #include and the name into the cart, and the index of the line that it then stands on
// (m7 Call 7). replace: the index of an #include line, whose name is replaced. Else the line goes after the leading
// lines of the code that are line comments, since PICO-8 reads the title and the author from the first two. In a cart
// without code, the line goes with a new __lua__ line before the cart's first section, where PICO-8 saves the code, or
// at the cart's end, so that a line that no section holds stays outside the code.
export function includeEdit(cartText: string, name: string, replace?: number): { start: number; end: number; text: string; line: number } {
  const read = readP8(cartText);
  if (read.kind !== 'cart') throw new Error('The text is not a .p8 cart.');
  const layout = read.cart.layout!;
  const lineText = (index: number) => cartText.slice(layout.lines[index].start, layout.lines[index].end);
  const include = '#include ' + name;
  if (replace !== undefined) {
    const written = replace >= 0 && replace < layout.lines.length ? INCLUDE_AT.exec(lineText(replace)) : null;
    if (written === null) throw new Error(`Line ${replace} is not an #include line.`);
    const { start, end } = layout.lines[replace];
    return { start: start + written[0].length, end, text: name, line: replace };
  }
  const lua = layout.sections.find(s => s.name === 'lua');
  if (lua !== undefined) {
    let after = lua.header;
    for (const row of lua.rows) {
      if (!lineText(row).startsWith('--') || OPENS_LONG_COMMENT.test(lineText(row))) break;
      after = row;
    }
    return { ...insertAfter(layout, after, [include]), line: after + 1 };
  }
  const first = layout.sections[0];
  const after = first !== undefined ? first.header - 1 : layout.lines.length - 1;
  // PICO-8 0.2.7 reads section names from the third line on, so a cart of one line gets a blank second line first.
  const lines = after < 1 ? ['', '__lua__', include] : ['__lua__', include];
  return { ...insertAfter(layout, after, lines), line: after + lines.length };
}

// The replacements that take these lines, by their indexes, out of the cart's text, as its #include lines of a generated
// file (m7 flow Call 5): a line goes with its line break, the last line of a text that ends without one with the break
// before it, and lines in a row go in one replacement.
export function includeRemoval(cartText: string, lines: readonly number[]): TextReplace[] {
  const all = layoutOf(cartText)?.lines ?? [], gone = new Set(lines);
  const replaces: TextReplace[] = [];
  for (let i = 0; i < all.length; i++) {
    if (!gone.has(i)) continue;
    const first = i;
    while (i + 1 < all.length && gone.has(i + 1)) i++;
    const unbroken = all[i].next === all[i].end && first > 0;
    replaces.push({ start: unbroken ? all[first - 1].end : all[first].start, end: all[i].next, text: '' });
  }
  return replaces;
}

const pathsOf = (platform: NodeJS.Platform) => platform === 'win32' ? path.win32 : path.posix;

// PICO-8 0.2.7 finds an included file from the cart's folder, and a name that starts with \ stays in that folder,
// as join keeps it there.
export function fileInFolderOf(cartPath: string, name: string, platform: NodeJS.Platform): string {
  const paths = pathsOf(platform);
  return paths.join(paths.dirname(cartPath), name);
}

export function includedFiles(cartPath: string, cartText: string, platform: NodeJS.Platform): string[] {
  return includeNames(cartText).map(name => fileInFolderOf(cartPath, name, platform));
}

// The file that an #include line of the cart names, from the name as written on the line; undefined for a name that
// PICO-8 does not open.
export function includedFile(cartPath: string, written: string, platform: NodeJS.Platform): string | undefined {
  const { name } = included(written);
  return opens(name) ? fileInFolderOf(cartPath, name, platform) : undefined;
}

// A font's file as the record of the generated file at filePath names it: its path from that file's folder with /, where
// the font lies in that folder or under it, and with .. where both lie in root, the workspace folder; else its base
// name, since the generated file may be published (m7 flow Call 3).
export function recordFile(filePath: string, fontPath: string, platform: NodeJS.Platform, root?: string): string {
  const paths = pathsOf(platform), folder = paths.dirname(filePath);
  const lies = (file: string, within: string) => {
    const relative = paths.relative(within, file);
    return !paths.isAbsolute(relative) && relative.split(paths.sep)[0] !== '..';
  };
  const named = lies(fontPath, folder) || (root !== undefined && lies(fontPath, root) && lies(folder, root));
  return named ? paths.relative(folder, fontPath).split(paths.sep).join('/') : paths.basename(fontPath);
}

export function pathKey(file: string, platform: NodeJS.Platform): string {
  const normal = pathsOf(platform).normalize(file);
  return platform === 'win32' ? normal.toLowerCase() : normal;
}

export function includesFile(cartPath: string, cartText: string, filePath: string, platform: NodeJS.Platform): boolean {
  const key = pathKey(filePath, platform);
  return includedFiles(cartPath, cartText, platform).some(file => pathKey(file, platform) === key);
}

export async function findIncluders(filePath: string, platform: NodeJS.Platform,
  io: { list(folder: string): Promise<string[]>; read(path: string): Promise<string> }): Promise<string[]> {
  const paths = pathsOf(platform);
  const folder = paths.dirname(filePath);
  const carts = (await io.list(folder))
    .filter(name => cartFormat(name) === 'p8')
    .map(name => paths.join(folder, name));
  // A cart that cannot be read, such as one deleted since the folder was listed, includes nothing.
  const including = await Promise.all(carts.map(cart =>
    io.read(cart).then(text => includesFile(cart, text, filePath, platform), () => false)));
  return carts.filter((_, k) => including[k]).sort();
}

export function chooseCart(includers: readonly string[], recent: readonly string[], platform: NodeJS.Platform): string | undefined {
  for (const cart of recent) {
    const key = pathKey(cart, platform);
    const includer = includers.find(file => pathKey(file, platform) === key);
    if (includer !== undefined) return includer;
  }
  return includers[0];
}
