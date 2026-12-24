// What is generated for the fonts of a cart and what its strings want of them: the stream of glyphs and the code around the
// Lua of its data, with what each font takes of the stream and lacks (m7 flow Call 6).
import { build } from './build';
import type { Wanted } from './characters';
import type { PixelFont } from './font';
import type { TextCode } from './forms';

// code: from 1 to 9, each once. only: the font holds only the characters written after its code.
export interface FontInput { code: number; font: PixelFont; only: boolean }
// text: what every form of the code is made of. For each font in the order given: its share of the stream, and the
// characters outside PICO-8's set that are wanted of it and that it has no glyph for, since PICO-8 draws those of its own set
// that a font lacks. Of the default font only those that it draws, written before any code or after its own: one written only
// after the code of another font is that font's.
export interface Generated { text: TextCode; fonts: { code: number; bytes: number; missing: string[] }[] }

// fonts: the default first, as a text starts in the first font, then the others by code. want: what the strings of the code
// want of the codes of these fonts.
export function generate(fonts: readonly FontInput[], want: Wanted): Generated {
  const built = build(fonts.map(({ code, font, only }) => ({ font, code, chars: only ? want.after.get(code) ?? [] : want.all })), want.styled, want.scaled);
  const own = new Set(want.after.get(fonts[0]?.code));
  const isAsked = (char: string, k: number) => want.outside.has(char) && (k > 0 || want.uncoded.has(char) || own.has(char));
  return {
    text: built.text,
    fonts: fonts.map(({ code }, k) => ({ code, bytes: built.shares[k], missing: built.missing[k].filter(char => isAsked(char, k)) })),
  };
}
