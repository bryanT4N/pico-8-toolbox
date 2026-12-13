import * as path from 'path';
import type * as vscode from 'vscode';
import { includedFile, includeLines, pathKey, recordFile } from '../code/includes';
import { generatedName, readRecord } from '../text/generated';
import type { TextRecord } from '../text/generated';
import { CartSetting } from './cartSetting';
import { GlobalSetting } from './globalSetting';

// A font of a cart: its code, from 1 to 9, the absolute path of its file, and only where it holds only the characters
// written after its code, which the default font never does (m7 Call 8).
export interface TextFont { code: number; file: string; only?: true }
// The fonts by code and the default, one of their codes, which a setting without a font has not.
export interface TextSetting { fonts: TextFont[]; default?: number }

// \^f takes one digit, and \^f0 is PICO-8's own font.
export const MAX_FONTS = 9;
export const isFontCode = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_FONTS;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const pathsOf = (platform: NodeJS.Platform) => (platform === 'win32' ? path.win32 : path.posix);

// What is stored, read as m7 Call 8 says: the fonts of codes 1 to 9 with a file, each code once, its first, and by code;
// the default stored where it is one of them, else the lowest; only never on the default. A value that is no setting is
// read as nothing stored.
export function textSettingOf(stored: unknown): TextSetting | undefined {
  if (!isObject(stored) || !Array.isArray(stored.fonts)) return undefined;
  const fonts = new Map<number, TextFont>();
  for (const font of stored.fonts) {
    if (!isObject(font) || !isFontCode(font.code) || typeof font.file !== 'string' || font.file === '' || fonts.has(font.code)) continue;
    fonts.set(font.code, font.only === true ? { code: font.code, file: font.file, only: true } : { code: font.code, file: font.file });
  }
  const sorted = [...fonts.values()].sort((a, b) => a.code - b.code);
  if (sorted.length === 0) return { fonts: [] };
  const defaultCode = typeof stored.default === 'number' && fonts.has(stored.default) ? stored.default : sorted[0].code;
  return { fonts: sorted.map(font => (font.code === defaultCode ? { code: font.code, file: font.file } : font)), default: defaultCode };
}

// The fonts of each cart, by its uri; extension.ts gives it the global state (m7 Call 8, Ruling 22).
export class TextSettingStore extends CartSetting<TextSetting | undefined> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.text:', textSettingOf);
  }
}

// The folder of the font file that a dialog of Add Font… gave last, from any cart, as the string of its uri; none until
// a dialog has given one, or where something else is stored (m7 Call 8).
export class FontFolderStore extends GlobalSetting<string | undefined> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.fontFolder', stored => (typeof stored === 'string' ? stored : undefined));
  }
}

// Whether the file is that of a font of the setting, in the letters of the file system.
export function hasFile(setting: TextSetting, file: string, platform: NodeJS.Platform): boolean {
  const key = pathKey(file, platform);
  return setting.fonts.some(font => pathKey(font.file, platform) === key);
}

// The setting with the font of the file (m7 Call 8): in the place of the first font, by code, whose file is not found
// and has the file's base name, with its code, default and only; else with the lowest free code, the default where it is
// the first. notFound: the codes of the fonts whose files are not found. undefined: the file is a font of the cart
// already, or the cart has nine fonts and none to replace, and nothing changes.
export function withFont(setting: TextSetting, file: string, notFound: ReadonlySet<number>, platform: NodeJS.Platform): TextSetting | undefined {
  const paths = pathsOf(platform), name = pathKey(paths.basename(file), platform);
  if (hasFile(setting, file, platform)) return undefined;
  const replaced = setting.fonts.find(font => notFound.has(font.code) && pathKey(paths.basename(font.file), platform) === name);
  if (replaced !== undefined) return { ...setting, fonts: setting.fonts.map(font => (font === replaced ? { ...font, file } : font)) };
  const code = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(free => !setting.fonts.some(font => font.code === free));
  if (code === undefined) return undefined;
  const fonts = [...setting.fonts, { code, file }].sort((a, b) => a.code - b.code);
  return { fonts, default: setting.default ?? code };
}

// Without the font of the code; the default goes to the lowest code left, which then holds every character.
export function withoutFont(setting: TextSetting, code: number): TextSetting {
  const fonts = setting.fonts.filter(font => font.code !== code);
  if (fonts.length === setting.fonts.length) return setting;
  if (fonts.length === 0) return { fonts: [] };
  const defaultCode = setting.default === code ? fonts[0].code : setting.default;
  return { fonts: fonts.map(font => (font.code === defaultCode ? { code: font.code, file: font.file } : font)), default: defaultCode };
}

// The font of the code as the default, which holds every character.
export function withDefault(setting: TextSetting, code: number): TextSetting {
  if (!setting.fonts.some(font => font.code === code)) return setting;
  return { fonts: setting.fonts.map(font => (font.code === code ? { code: font.code, file: font.file } : font)), default: code };
}

// only set or cleared on the font of the code, which is not the default.
export function withOnly(setting: TextSetting, code: number, only: boolean): TextSetting {
  if (code === setting.default || !setting.fonts.some(font => font.code === code)) return setting;
  return { ...setting, fonts: setting.fonts.map(font => (font.code !== code ? font : only ? { code, file: font.file, only: true } : { code, file: font.file })) };
}

// The setting that a record of a generated file gives a cart: each font's path is its file from the cart's folder (m7
// Call 8).
export function settingOf(record: TextRecord, cartPath: string, platform: NodeJS.Platform): TextSetting {
  const paths = pathsOf(platform), folder = paths.dirname(cartPath);
  return textSettingOf({ fonts: record.fonts.map(font => ({ ...font, file: paths.join(folder, font.file) })), default: record.default })!;
}

// The record of the setting that Generate writes into the generated file of the cart; none for a setting without a font.
export function recordOf(setting: TextSetting, cartPath: string, platform: NodeJS.Platform): TextRecord | undefined {
  if (setting.default === undefined) return undefined;
  const fonts = setting.fonts.map(({ code, file, only }) => ({ code, file: recordFile(cartPath, file, platform), ...(only ? { only } : {}) }));
  return { fonts, default: setting.default };
}

// The record of a generated file and its line as written.
export type ReadRecord = NonNullable<ReturnType<typeof readRecord>>;

// The generated files that a cart's text includes (m7 Calls 8 and 10). name and path: those of the cart's own generated
// file. own: its #include line, by its index in the text, where the text includes it, with the file's record where it
// has one. other: the first #include line of another file whose name ends in .text.lua and that has a record, as that of
// the cart of which this one is a copy, and the file's path.
export interface GeneratedIncludes {
  name: string;
  path: string;
  own?: { line: number; record?: ReadRecord };
  other?: { line: number; path: string; record: ReadRecord };
}

// The path of the cart's own generated file, beside the cart (m7 Call 7).
export function generatedFile(cartPath: string, platform: NodeJS.Platform): string {
  const paths = pathsOf(platform);
  return paths.join(paths.dirname(cartPath), generatedName(paths.basename(cartPath)));
}

// The #include lines of the cart's text, each with the path of the file it names, where PICO-8 opens one.
function includedPaths(cartPath: string, cartText: string, platform: NodeJS.Platform): { name: string; line: number; file: string }[] {
  return includeLines(cartText).flatMap(include => {
    const file = includedFile(cartPath, include.name, platform);
    return file === undefined ? [] : [{ ...include, file }];
  });
}

// The index of the first line of the cart's text that includes its own generated file; undefined where none does.
export function ownInclude(cartPath: string, cartText: string, platform: NodeJS.Platform): number | undefined {
  const own = pathKey(generatedFile(cartPath, platform), platform);
  return includedPaths(cartPath, cartText, platform).find(include => pathKey(include.file, platform) === own)?.line;
}

// textOf gives the text of a file by its path, or undefined where it cannot be read.
export async function generatedIncludes(cartPath: string, cartText: string, platform: NodeJS.Platform,
  textOf: (file: string) => Promise<string | undefined>): Promise<GeneratedIncludes> {
  const paths = pathsOf(platform);
  const own = generatedFile(cartPath, platform), ownKey = pathKey(own, platform);
  const found: GeneratedIncludes = { name: paths.basename(own), path: own };
  const recordIn = async (file: string) => {
    const text = await textOf(file);
    return text === undefined ? undefined : readRecord(text);
  };
  for (const include of includedPaths(cartPath, cartText, platform)) {
    const file = include.file;
    if (pathKey(file, platform) === ownKey) {
      if (found.own !== undefined) continue;
      const record = await recordIn(file);
      found.own = record === undefined ? { line: include.line } : { line: include.line, record };
    } else if (found.other === undefined && /\.text\.lua$/i.test(include.name)) {
      const record = await recordIn(file);
      if (record !== undefined) found.other = { line: include.line, path: file, record };
    }
  }
  return found;
}
