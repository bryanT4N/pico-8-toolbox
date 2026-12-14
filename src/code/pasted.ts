// The code of a cart as PICO-8 runs it, with the text of each included file in the place of its #include line (m7 flow
// Call 2).
import { layoutOf, luaCode, sectionLines, sectionRows } from '../cart/p8';
import { fileInFolderOf, includeLines } from './includes';

// A part of that code: lines of the cart, or what an #include line brings in. file: the path of the included file;
// missing: PICO-8 does not include it, since the file cannot be read or does not have the tab that the line names.
export interface Part { text: string; file?: string; missing?: true }

// As many tabs as PICO-8 takes of a file.
const TABS = 16;

// Whether PICO-8 makes tabs of a file that does not start as a cart, which it does where its path has .lua, be it in the
// name of a folder.
export const hasTabs = (file: string): boolean => /\.lua/i.test(file);

// What PICO-8 0.2.7 pastes of a file. It cuts a file that starts as a cart into its tabs, and so it does any other file
// with .lua in its path. It takes the tab that the line names after the colon, a hexadecimal number from 0 to f, and says
// that it could not include the file where that has no such tab, for which this gives undefined. For no number and for -1
// it takes all tabs with nothing between them, and for any other number nothing. It takes a file that is neither whole.
// Two line feeds follow the last tab of a .lua that is no cart, and one a file that is neither; both are read without
// their CRs and a BOM. This is the code that PICO-8 exports and, for the tabs of a .lua and for a file that is neither,
// its count of the characters of a program over its limit (PICO-8-LS's test of its limits).
function textPasted(file: string, text: string, tab: string | undefined): string | undefined {
  const layout = layoutOf(text), plain = text.replace(/^\ufeff|\r/g, '');
  if (layout === undefined && !hasTabs(file)) return plain + '\n';
  const tabs = (layout === undefined ? plain + '\n\n' : luaCode(text, layout)).split('\n-->8\n').slice(0, TABS);
  const named = parseInt(tab ?? '', 16);
  if (Number.isNaN(named) || named === -1) return tabs.join('');
  return named >= 0 && named < TABS ? tabs[named] : '';
}

// The parts of the code in order; none for a text that is no cart. textOf gives the text of a file by its path, or
// undefined where it cannot be read. PICO-8 follows no #include line of an included file, and it drops the last line
// break of a cart's code, but not after an #include line.
export async function pasted(cartPath: string, cartText: string, textOf: (file: string) => Promise<string | undefined>,
  platform: NodeJS.Platform): Promise<Part[]> {
  const layout = layoutOf(cartText);
  if (layout === undefined) return [];
  const included = new Map(await Promise.all(includeLines(cartText).map(async ({ name, line, tab }): Promise<[number, Part]> => {
    const file = fileInFolderOf(cartPath, name, platform), whole = await textOf(file);
    const text = whole === undefined ? undefined : textPasted(file, whole, tab);
    return [line, text === undefined ? { text: '', file, missing: true } : { text, file }];
  })));
  const parts: Part[] = [], rows = sectionRows(layout, 'lua');
  // The lines of the cart since the last included file.
  let own = '';
  const endOwn = () => {
    if (own !== '') parts.push({ text: own });
    own = '';
  };
  sectionLines(cartText, layout, 'lua').forEach((line, k) => {
    const part = included.get(rows[k]);
    if (part === undefined) own += line;
    else {
      endOwn();
      parts.push(part);
    }
    if (part !== undefined || k + 1 < rows.length) own += '\n';
  });
  endOwn();
  return parts;
}

export function codeOf(parts: readonly Part[]): string {
  return parts.map(part => part.text).join('');
}
