import * as path from 'path';
import { cartFormat, P8Layout } from '../cart/cart';
import { readP8, sectionLines } from '../cart/p8';

// PICO-8 0.2.7 reads #include lines in the code of the __lua__ sections, joined in file order, before Lua reads that
// code: a line that starts with optional spaces or tabs, then "#include " in lower case with its space, outside the
// strings and comments of the code.
const CANDIDATE = /(?<=^|\n)[ \t]*(#include )/dg;

const OPENS = /["'[]|--|\/\//g;

function lineEnd(code: string, i: number): number {
  const end = code.indexOf('\n', i);
  return end < 0 ? code.length : end;
}

function shortStringEnd(code: string, i: number): number {
  for (let j = i + 1; j < code.length; j++) {
    if (code[j] === code[i]) return j + 1;
    if (code[j] === '\n') return j;
    if (code[j] === '\\') j++;
  }
  return code.length;
}

// The long bracket that opens at i, if one does: end is after its closing bracket, undefined when the code does not
// close it.
function longBracketAt(code: string, i: number): { end: number | undefined } | undefined {
  let j = i + 1;
  while (code[j] === '=') j++;
  if (code[i] !== '[' || code[j] !== '[') return undefined;
  const close = ']' + '='.repeat(j - i - 1) + ']';
  const at = code.indexOf(close, j + 1);
  return { end: at < 0 ? undefined : at + close.length };
}

// PICO-8 0.2.7 steps over strings and comments in its own way: a short string ends at a line break that no \
// escapes, a long string that is not closed runs to the end of the code, a -- comment is long only when the code
// closes the long bracket after it, else it runs to the end of its line, and so does a // comment, even when [[
// follows.
function skipOver(code: string, i: number, open: string): number {
  if (open === '"' || open === '\'') return shortStringEnd(code, i);
  if (open === '[') {
    const bracket = longBracketAt(code, i);
    return bracket ? bracket.end ?? code.length : i + 1;
  }
  if (open === '--') return longBracketAt(code, i + 2)?.end ?? lineEnd(code, i);
  return lineEnd(code, i);
}

// Scans the code from `from`, stepping over strings and comments. Returns `to` when `to` lies outside them, else the
// end of the string or comment that holds `to`.
function codeTo(code: string, from: number, to: number): number {
  let i = from;
  for (;;) {
    OPENS.lastIndex = i;
    const open = OPENS.exec(code);
    if (!open || open.index >= to) return to;
    i = skipOver(code, open.index, open[0]);
    if (i > to) return i;
  }
}

// PICO-8 0.2.7 drops every character up to a space and every non-ASCII character from both ends of the name, and
// takes the name up to its first colon as the file, whatever its extension; the rest is the tab.
function fileName(written: string): string {
  const name = written.replace(/^[^\x21-\x7f]+|[^\x21-\x7f]+$/g, '');
  const colon = name.indexOf(':');
  return colon < 0 ? name : name.slice(0, colon);
}

// PICO-8 0.2.7 opens no file for a name that starts with /, ends with / or \, or has a character outside ASCII, whatever
// is on the disk, and PICO-8-LS reads such a name in the same way.
const opens = (name: string) => !name.startsWith('/') && !/[\\/]$/.test(name) && !/[^\0-\x7f]/.test(name);

// An #include line that PICO-8 reads: the name of the file it opens, and the index of the line in the cart's text.
export interface IncludeLine { name: string; line: number }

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
    const name = fileName(code.slice(nameStart, at));
    if (name === '' || !opens(name)) continue;
    for (; counted < hash; counted++) if (code[counted] === '\n') row++;
    found.push({ name, line: rows[row] });
  }
  return found;
}

export function includeNames(cartText: string): string[] {
  return includeLines(cartText).map(include => include.name);
}

// New lines after a line, with a break first where that line is the last one and has none, as the writers of the
// sections add them.
function insertAfter(layout: P8Layout, index: number, lines: string[]): { start: number; end: number; text: string } {
  const line = layout.lines[index];
  const text = line.next > line.end ? lines.map(l => l + layout.eol).join('') : layout.eol + lines.join(layout.eol);
  return { start: line.next, end: line.next, text };
}

const INCLUDE_AT = /^[ \t]*#include /;
const OPENS_LONG_COMMENT = /^--\[=*\[/;

// The one replacement that puts #include and the name into the cart, and the index of the line that it then stands on
// (m7 Call 7). replace: the index of an #include line, whose name is replaced. Else the line goes after the leading
// lines of the code that are line comments, since PICO-8 reads the title and the author from the first two; and into
// a cart without code with a __lua__ line, before its first section, where PICO-8 saves the code, else at its end, so
// that a line that no section holds stays outside the code.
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

const pathsOf = (platform: NodeJS.Platform) => platform === 'win32' ? path.win32 : path.posix;

// PICO-8 0.2.7 finds an included file from the cart's folder, and a name that starts with \ stays in that folder,
// as join keeps it there.
function fileInFolderOf(cartPath: string, name: string, platform: NodeJS.Platform): string {
  const paths = pathsOf(platform);
  return paths.join(paths.dirname(cartPath), name);
}

export function includedFiles(cartPath: string, cartText: string, platform: NodeJS.Platform): string[] {
  return includeNames(cartText).map(name => fileInFolderOf(cartPath, name, platform));
}

// The file that an #include line of the cart names, from the name as written on the line; undefined for a name that
// PICO-8 does not open.
export function includedFile(cartPath: string, written: string, platform: NodeJS.Platform): string | undefined {
  const name = fileName(written);
  return opens(name) ? fileInFolderOf(cartPath, name, platform) : undefined;
}

// A font's file as the record of the generated file names it: its path from the cart's folder with /, where the font lies
// in that folder or under it, else its base name, since that file may be published (m7 Call 7).
export function recordFile(cartPath: string, fontPath: string, platform: NodeJS.Platform): string {
  const paths = pathsOf(platform);
  const relative = paths.relative(paths.dirname(cartPath), fontPath);
  const parts = relative.split(paths.sep);
  return relative === '' || paths.isAbsolute(relative) || parts[0] === '..' ? paths.basename(fontPath) : parts.join('/');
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
