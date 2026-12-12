import type { Arg, Call, CartCode, LsRange } from './ls';
import type { CodePalette, PalettePlace } from './palette';

// PICO-8 draws a sprite without its transparent colours, which by default is colour 0 alone (m6 design 2.1).
export const DEFAULT_TRANSPARENT: readonly boolean[] = Object.freeze(Array.from({ length: 16 }, (_, colour) => colour === 0));

// Where the code makes a colour transparent or opaque: the call that does.
export interface TransparencyPlace { file: string; range: LsRange; transparent: boolean }

// The transparent colours that the code sets (m6 design 2.3, m6 Call 3). transparent: each of the 16, the default for one
// that no call sets. places: where the code sets each, the first call that does, and none for a colour that no call
// sets. first: the first call that sets any colour, and firstIndex its index among the calls of the answer, which tells
// whether it comes before the first call that sets the palette.
export type CodeTransparency =
  | { kind: 'set'; transparent: boolean[]; places: (TransparencyPlace | null)[]; first: PalettePlace; firstIndex: number }
  | { kind: 'none' }
  | { kind: 'unreadable' };

// Whether an argument t of palt(c, t) makes colour c transparent, where it is literal: any number does, 0 among them,
// and false and nil do not, which PICO-8-LS gives as the truth false (m6 Call 1).
const truthOf = (arg: Arg): boolean | undefined => (arg.value !== undefined ? true : arg.truth);

// What a call that PICO-8 reads sets, each colour with whether it is transparent; undefined where an argument that it
// needs is not literal (m6 Call 3, m6-palt findings). palt(n) sets every colour c by bit 15 - c of the whole part of n;
// palt(c, t) sets the colour of the low 4 bits of the whole part of c, and the arguments after t change nothing.
function settingsOf(call: Call): [number, boolean][] | undefined {
  const [first, second] = call.args;
  if (first.value === undefined) return undefined;
  if (second === undefined) {
    const bits = Math.floor(first.value) & 0xffff;
    return DEFAULT_TRANSPARENT.map((_, colour) => [colour, ((bits >> (15 - colour)) & 1) === 1]);
  }
  const transparent = truthOf(second);
  return transparent === undefined ? undefined : [[Math.floor(first.value) & 15, transparent]];
}

// The transparent colours that the palt calls of the code set, read in their order. palt() resets them, as pal() does,
// and neither is read (m6 design 2.3). The colours cannot be read where a call that sets them may not be PICO-8's palt,
// where an argument that a call needs is not literal, and where two calls set a colour differently: which runs last is
// not read. Every call is read on its own, each reading of a call of a file pasted in twice as well (m6 Ruling 1).
export function readTransparency(code: CartCode): CodeTransparency {
  const transparent = [...DEFAULT_TRANSPARENT];
  const places: (TransparencyPlace | null)[] = Array(16).fill(null);
  let first: { place: PalettePlace; index: number } | undefined;
  for (const [index, call] of code.calls.entries()) {
    if (call.name !== 'palt' || call.args.length === 0) continue;
    const settings = call.certain ? settingsOf(call) : undefined;
    if (settings === undefined) return { kind: 'unreadable' };
    for (const [colour, clear] of settings) {
      const place = places[colour];
      if (place === null) {
        places[colour] = { file: call.file, range: call.range, transparent: clear };
        transparent[colour] = clear;
      } else if (place.transparent !== clear) {
        return { kind: 'unreadable' };
      }
    }
    first ??= { place: { file: call.file, range: call.range }, index };
  }
  if (first === undefined) return { kind: 'none' };
  return { kind: 'set', transparent, places, first: first.place, firstIndex: first.index };
}

// The reading of an answer of PICO-8-LS, given the cart's last reading, decided as decidePalette decides the palette's:
// no answer, and one for a cart that was not read, is unreadable; a syntax error keeps the last reading, and before any is
// unreadable; a missing include leaves the calls of the other files to read.
export function decideTransparency(code: CartCode | undefined, last: CodeTransparency | undefined): CodeTransparency {
  if (code === undefined || code.incomplete.some(part => part.kind === 'not-read')) return { kind: 'unreadable' };
  if (!code.incomplete.some(part => part.kind === 'syntax-error')) return readTransparency(code);
  return last ?? { kind: 'unreadable' };
}

// What shows without a try: the transparent colours that the code sets, else the default (m6 design 2.2), which an
// unreadable reading shows as well (m6 design 2.3).
export function givenTransparency(code: CodeTransparency | undefined): boolean[] {
  return [...(code?.kind === 'set' ? code.transparent : DEFAULT_TRANSPARENT)];
}

// The current transparent colours of a cart: those tried, else what shows without a try (m6 Call 4).
export function currentTransparency(tried: readonly boolean[] | undefined, code: CodeTransparency | undefined): boolean[] {
  return tried ? [...tried] : givenTransparency(code);
}

export function sameTransparency(a: readonly boolean[], b: readonly boolean[]): boolean {
  return a.length === b.length && a.every((on, colour) => on === b[colour]);
}

// The calls that make PICO-8 draw with these transparent colours from the default: one for each colour that differs from
// it, in colour order, else palt() (m6 Call 6).
export function paltCall(transparent: readonly boolean[]): string {
  const calls = transparent.flatMap((on, colour) => (on === DEFAULT_TRANSPARENT[colour] ? [] : [`palt(${colour},${on})`]));
  return calls.length === 0 ? 'palt()' : calls.join(' ');
}

// The colour that a transparent pixel of an image becomes: the lowest transparent colour, else 0 (m6 Call 10).
export function transparentValue(transparent: readonly boolean[]): number {
  return Math.max(0, transparent.indexOf(true));
}

// The first call of the answer that sets the palette or a transparent colour, which Set by the code opens (m6 Call 5);
// undefined where neither reading is set.
export function firstSettingCall(palette: CodePalette | undefined, transparency: CodeTransparency | undefined): PalettePlace | undefined {
  const firsts = [
    ...(palette?.kind === 'set' ? [{ place: palette.first, index: palette.firstIndex }] : []),
    ...(transparency?.kind === 'set' ? [{ place: transparency.first, index: transparency.firstIndex }] : []),
  ];
  return firsts.sort((a, b) => a.index - b.index)[0]?.place;
}
