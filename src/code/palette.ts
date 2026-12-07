import { samePalette, shownColour, STANDARD_PALETTE } from '../cart/palette';
import type { CodeEdit } from './codeEdit';
import type { Arg, Call, CartCode, LsRange } from './ls';

// Where the code sets a colour, or where a call is.
export interface PalettePlace { file: string; range: LsRange }

// What Write to Code rewrites (m5 palette Call 17): argument 0 of the one setting call, or by colour argument 1 of the
// one call that sets that colour, and nothing for a colour that no call or several calls set.
export type PaletteTarget =
  | { kind: 'table'; place: PalettePlace }
  | { kind: 'entries'; places: (PalettePlace | undefined)[] };

// The display palette that the code sets. values: what each of the 16 colours shows. places: where the code sets each,
// the first place in reading order, and none for a colour that no call sets. first: the first setting call, by its
// range. target: absent where nothing can be rewritten. needsLs: no PICO-8-LS gives version 2 of the interface, the
// first with the pal calls (m5 palette Call 5).
export type CodePalette =
  | { kind: 'set'; values: number[]; places: (PalettePlace | undefined)[]; first: PalettePlace; target?: PaletteTarget }
  | { kind: 'none' }
  | { kind: 'unreadable' }
  | { kind: 'needsLs' };

// PICO-8 cuts every number by rounding it down, a negative one too (m5 palette Call 2, m5 findings §5). A colour, which
// is c0, a key or a position, is then taken & 15, so that position 16 is colour 0 (m5 findings §2, §5).
const colourOf = (n: number) => Math.floor(n) & 15;
// pal stores a value cut and taken & 255, and that byte shows byte & 0x8f, so that 253 shows 141 and 16 shows 0
// (m5 findings §1, §2, §5).
const shownOf = (value: number) => shownColour(Math.floor(value) & 255);
// p names the display palette where, cut, it is 1. It is taken as that whole number, not as a byte or by its low bits:
// 1.999 names it, and 0.999, -0.5, 17, 257 and -255 do not (m5 findings §5).
const namesDisplay = (p: number) => Math.floor(p) === 1;

// Argument k, or undefined where it is absent. An argument past the last is absent, unless the last may pass more
// values: it is then present and not literal, and stands here as an argument without a value at the range of the last
// (m5 palette Call 3).
function argument(call: Call, k: number): Arg | undefined {
  if (k < call.args.length) return call.args[k];
  const last = call.args.at(-1);
  return last?.spreads ? { range: last.range } : undefined;
}

type Role = 'sets' | 'may' | 'neither';

// Whether a call sets the display palette, may set it, or does neither (m5 palette Call 3, m5 design 4.3). An argument
// is literal where it has a value. p is argument 2 where argument 0 is a literal number, and argument 1 where it is a
// table or a split. Where argument 0 is present and none of these, the form of the call is not known, and it may set the
// palette where argument 1 or 2 could be a p that names it. pal() and pal(1) reset the display palette and are not read
// (m5 findings §2), and a call that may not be PICO-8's pal may set it wherever it would.
function roleOf(call: Call): Role {
  const first = argument(call, 0);
  let role: Role;
  if (first === undefined) role = 'neither';
  else if (first.value === undefined && first.table === undefined && first.split === undefined) {
    const couldName = (arg: Arg | undefined) => arg !== undefined && (arg.value === undefined || namesDisplay(arg.value));
    role = couldName(argument(call, 1)) || couldName(argument(call, 2)) ? 'may' : 'neither';
  } else {
    const p = argument(call, first.value !== undefined ? 2 : 1);
    role = p === undefined ? 'neither' : p.value === undefined ? 'may' : namesDisplay(p.value) ? 'sets' : 'neither';
  }
  return role === 'sets' && !call.certain ? 'may' : role;
}

// A colour that a setting call sets, the colour it shows, and where.
interface Setting { colour: number; shown: number; place: PalettePlace }

// What a setting call sets, or undefined where a colour or a value is not a literal number (m5 palette Call 4).
// pal(c0, c1, p) sets colour c0 at the range of c1. A table sets the colour of each item's key at the item: a positional
// item's key is its place among them, and an item without a key, name = v or [k] = v with k not a literal number, sets
// no colour that can be told. A split sets colour n by its item n, from 1, the last one too (m5 findings §5).
function settingsOf(call: Call): Setting[] | undefined {
  const [first, second] = call.args;
  const setting = (colour: number | undefined, value: number | undefined, range: LsRange): Setting | undefined =>
    (colour === undefined || value === undefined ? undefined
      : { colour: colourOf(colour), shown: shownOf(value), place: { file: call.file, range } });
  const settings = first.value !== undefined ? [setting(first.value, second.value, second.range)]
    : first.table !== undefined ? first.table.map(item => setting(item.key, item.value, item.range))
    : first.split !== undefined ? first.split.items.map((item, i) => setting(i + 1, item.value, item.range))
    : [undefined];
  return settings.every(given => given !== undefined) ? settings : undefined;
}

// What Write to Code would rewrite (m5 palette Call 17): argument 0 of the one setting call where it is a table or a
// split; else, where every setting call is pal(c0, c1, p), argument 1 of the one call of each colour.
function targetOf(setting: readonly Call[]): PaletteTarget | undefined {
  const forms = setting.map(call => call.args[0]);
  if (forms.length === 1 && (forms[0].table !== undefined || forms[0].split !== undefined)) {
    return { kind: 'table', place: { file: setting[0].file, range: forms[0].range } };
  }
  const colours = forms.map(form => (form.value === undefined ? undefined : colourOf(form.value)));
  if (colours.includes(undefined)) return undefined;
  const places = Array.from({ length: 16 }, (_, colour): PalettePlace | undefined => {
    const calls = setting.filter((_, i) => colours[i] === colour);
    return calls.length === 1 ? { file: calls[0].file, range: calls[0].args[1].range } : undefined;
  });
  return { kind: 'entries', places };
}

// The display palette that the pal calls of the code set, read in their order (m5 palette Calls 3 and 4). It is
// unreadable where a call may set it, where a colour or a value of a setting call is not a literal number, and where two
// places give one colour different values, in one table or in two calls: which runs last, or which item Lua puts in the
// table last, is not read. Every call is read on its own, each reading of a call that a file pasted in twice leaves open
// as well. Of what the code lacks only whether it lacks anything counts, for the target.
export function readPalette(code: CartCode): CodePalette {
  const values = [...STANDARD_PALETTE];
  const places: (PalettePlace | undefined)[] = Array(16).fill(undefined);
  const setting: Call[] = [];
  for (const call of code.calls) {
    if (call.name !== 'pal') continue;
    const role = roleOf(call);
    if (role === 'neither') continue;
    const settings = role === 'sets' ? settingsOf(call) : undefined;
    if (settings === undefined) return { kind: 'unreadable' };
    for (const { colour, shown, place } of settings) {
      if (places[colour] === undefined) {
        values[colour] = shown;
        places[colour] = place;
      } else if (values[colour] !== shown) {
        return { kind: 'unreadable' };
      }
    }
    setting.push(call);
  }
  if (setting.length === 0) return { kind: 'none' };
  const first = { file: setting[0].file, range: setting[0].range };
  // Write to Code is offered only for code that PICO-8-LS read whole (m5 palette Call 5).
  const target = code.complete ? targetOf(setting) : undefined;
  return target === undefined ? { kind: 'set', values, places, first } : { kind: 'set', values, places, first, target };
}

// The reading of an answer of PICO-8-LS, given the cart's last reading (m5 palette Call 5). No answer, and one for a cart
// that was not read, is unreadable. Code cut by a syntax error keeps the last reading without what could be written,
// since a cart being typed into is cut and whole by turns; the syntax error decides so whatever else the answer holds. A
// missing include leaves the calls of the other files to read, and nothing to write.
export function decidePalette(code: CartCode | undefined, last: CodePalette | undefined): CodePalette {
  if (code === undefined || code.incomplete.some(part => part.kind === 'not-read')) return { kind: 'unreadable' };
  if (!code.incomplete.some(part => part.kind === 'syntax-error')) return readPalette(code);
  if (last === undefined || last.kind === 'needsLs') return { kind: 'unreadable' };
  return last.kind === 'set' ? { kind: 'set', values: last.values, places: last.places, first: last.first } : last;
}

// What shows without a try: the palette that the code sets, else the standard one (m5 palette Call 7).
export function givenPalette(code: CodePalette | undefined): readonly number[] {
  return code?.kind === 'set' ? code.values : STANDARD_PALETTE;
}

// A palette as a table on one line: {[0]=v0,v1,…,v15}.
const tableOf = (values: readonly number[]) => `{[0]=${values.join(',')}}`;

export function palCall(values: readonly number[]): string {
  return `pal(${tableOf(values)},1)`;
}

export function entryCall(colour: number, value: number): string {
  return `pal(${colour},${value},1)`;
}

// The edits that make the code set tried (m5 palette Call 17): undefined wherever nothing can be rewritten, as for a
// reading without a target or where a colour that the try changes has no call of its own; else [] where the code sets
// tried already. Numbers are written in decimal and a table on one line, so that the text of an edit holds no line break.
export function paletteEdits(code: CodePalette, tried: readonly number[]): CodeEdit[] | undefined {
  if (code.kind !== 'set' || code.target === undefined) return undefined;
  if (samePalette(code.values, tried)) return [];
  const { target } = code;
  if (target.kind === 'table') return [{ file: target.place.file, range: target.place.range, text: tableOf(tried) }];
  const edits: CodeEdit[] = [];
  for (let colour = 0; colour < 16; colour++) {
    if (tried[colour] === code.values[colour]) continue;
    const place = target.places[colour];
    if (place === undefined) return undefined;
    edits.push({ file: place.file, range: place.range, text: String(tried[colour]) });
  }
  return edits;
}
