// The texts of a generated file and of the data files beside it, for the fonts of its record and for what the code of its carts
// wants of them, in the form that these carts take (m7 flow Calls 6 and 7).
import type { Run } from '../cart/runs';
import { drawnFrom } from './build';
import type { Wanted } from './characters';
import { codeSize } from './codeSize';
import { beside, dataFilesOf, formOf, inCode, packed, readForm } from './forms';
import type { TextCode } from './forms';
import { generate } from './generate';
import type { FontInput, Generated } from './generate';
import { dataCart, dataMemory, dataName, fileText } from './generated';
import { bytesOf } from './p8scii';

// What PICO-8 counts of a code: its bytes, compressed, and its characters.
export interface CodeSize { bytes: number; characters: number }

export function sizeOf(code: string): CodeSize {
  const bytes = bytesOf(code);
  return { bytes: codeSize(bytes), characters: bytes.length };
}

// The generated file and its data files in the order of their numbers, each undefined where it is not there.
export interface FileTexts { lua?: string; data: readonly (string | undefined)[] }

// The text that the files hold, undefined where they cannot be read.
export const textIn = ({ lua = '', data }: FileTexts): TextCode | undefined => readForm(lua, data.map(text => (text === undefined ? undefined : dataMemory(text))));

// What a generated file holds in either form. line: its record. size: what the code with its data in it adds to a cart's code,
// once it was asked for.
export interface Content { line: string; fonts: readonly FontInput[]; want: Wanted; generated: Generated; size?: CodeSize }
// What the sizes of a generated file are worked out from, which a file as it stands gives as well.
export type Sized = Pick<Content, 'line' | 'generated' | 'size'>;

// beside: the path of the generated file from the folder of the carts, where the data lies in files beside it. reloads: the code
// of one of the carts names reload.
export interface Form { beside: string | undefined; reloads: boolean }

// before: a content that is given again where nothing of it is another, since the stream of a large game takes a while to build.
export function contentOf(line: string, fonts: readonly FontInput[], want: Wanted, before: Content | undefined): Content {
  if (before?.line === line && sameWants(before.fonts, before.want, want)) return before;
  return { line, fonts, want, generated: generate(fonts, want) };
}

const sameCharacters = (a: readonly string[] = [], b: readonly string[] = []) => a.length === b.length && a.every((char, k) => char === b[k]);
// The characters that the default font, the first, is said to lack depend on where they are written.
const sameWants = (fonts: readonly FontInput[], a: Wanted, b: Wanted) => a.styled === b.styled && a.scaled === b.scaled && sameCharacters(a.all, b.all)
  && a.uncoded.size === b.uncoded.size && [...a.uncoded].every(char => b.uncoded.has(char))
  && fonts.every(({ code, only }, k) => (!only && k > 0) || sameCharacters(a.after.get(code), b.after.get(code)));

// eol: the line break of the generated file. The data files have line feeds.
export function textsOf({ line, generated: { text } }: Content, { beside: file, reloads }: Form, eol: string): FileTexts {
  if (file === undefined) return { lua: fileText(line, inCode(text), eol), data: [] };
  const { code, memories } = beside(text, number => dataName(file, number), reloads);
  return { lua: fileText(line, code, eol), data: memories.map(dataCart) };
}

// PICO-8 adds two line breaks to the file where it pastes it into the code (pasted.ts).
const asPasted = (line: string, code: string) => `${fileText(line, code, '\n')}\n\n`;

export const sizeWithData = (content: Sized): CodeSize => content.size ??= sizeOf(asPasted(content.line, inCode(content.generated.text)));
// What the code adds to a cart's in an export, where these blank parts of the cart take the data (m7 flow Call 11).
export const sizePacked = ({ line, generated: { text } }: Sized, runs: readonly Run[], reloads: boolean): CodeSize =>
  sizeOf(asPasted(line, packed(text, runs, reloads)));
// What it adds where the data lies in files beside the cart. file: the path of the generated file from the cart's folder.
export const sizeBeside = ({ line, generated: { text } }: Sized, file: string, reloads: boolean): CodeSize =>
  sizeOf(asPasted(line, beside(text, number => dataName(file, number), reloads).code));

// Whether two codes together take more than the limit.
export const isOver = (a: CodeSize, b: CodeSize, limit: CodeSize): boolean => a.bytes + b.bytes > limit.bytes || a.characters + b.characters > limit.characters;

// All files as one text, by which what is there is compared with what is to be there. A data file counts only where the Lua
// reads it, and with either line break, as git gives it.
export const oneText = ({ lua = '', data }: FileTexts): string =>
  [lua, ...dataFilesOf(lua).map((_, k) => (data[k] ?? '').replace(/\r\n/g, '\n'))].join('\0');

export const lineBreakOf = (text: string): string | undefined => /\r\n|\r|\n/.exec(text)?.[0];

// The codes of styles that a file may hold: none, the styled, and the styled that also scales, each with all before it.
const LEVELS = [{ styled: false, scaled: false }, { styled: true, scaled: false }, { styled: true, scaled: true }];

// What the files hold, where nothing is wrong with them (m7 flow Call 6): they are what the tool writes for what is wanted,
// exact, or where the characters that they draw are wanted besides. They may also have the code for styles, for wide and
// tall print or for reload without a cart here that asks for it, and the data beside where it would fit the code. before:
// as for contentOf.
export function heldIn(there: FileTexts, exact: Content, form: Form, before: Content | undefined): { content: Content; reloads: boolean } | undefined {
  const { lua = '' } = there, { line, fonts, want } = exact, reads = formOf(lua) === 'beside', eol = lineBreakOf(lua), own = oneText(there);
  if (eol === undefined || (reads && form.beside === undefined)) return undefined;
  const asHeld = (content: Content) => {
    const reloads = (reads && !form.reloads ? [false, true] : [form.reloads])
      .find(extra => oneText(textsOf(content, { beside: reads ? form.beside : undefined, reloads: extra }, eol)) === own);
    return reloads === undefined ? undefined : { content, reloads };
  };
  const held = asHeld(exact);
  if (held !== undefined) return held;
  const text = textIn(there), drawn = text && drawnFrom(text, fonts.map(({ font }) => font));
  for (const level of drawn === undefined ? [] : LEVELS.filter(({ styled, scaled }) => (styled || !want.styled) && (scaled || !want.scaled))) {
    const more = asHeld(contentOf(line, fonts, withDrawn(fonts, want, drawn!, level), before));
    if (more !== undefined) return more;
  }
  return undefined;
}

// The wants with the characters that a text draws from each font. One that a font draws of everything that is wanted is wanted
// of every such font.
function withDrawn(fonts: readonly FontInput[], want: Wanted, drawn: readonly string[][], level: Pick<Wanted, 'styled' | 'scaled'>): Wanted {
  const joined = (...lists: (readonly string[])[]) => [...new Set(lists.flat())].sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!);
  return {
    ...want,
    ...level,
    all: joined(want.all, ...drawn.filter((_, k) => !fonts[k].only)),
    after: new Map(fonts.map(({ code }, k) => [code, joined(want.after.get(code) ?? [], drawn[k])])),
  };
}
