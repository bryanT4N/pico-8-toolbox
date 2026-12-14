// What Generate gives for a cart's fonts and the string literals of its code: the stream of glyphs and the code that
// draws text from it, with their sizes and what each font lacks (m7 Call 9).
import { build } from './build';
import { wanted } from './characters';
import type { PixelFont } from './font';
import { countTokens } from './tokens';

// code: from 1 to 9, each once. only: the font holds only the characters written after its code.
export interface FontInput { code: number; font: PixelFont; only: boolean }
// bytes: the stream's length; tokens: PICO-8's count of the code's tokens. For each font in the order given: its share
// of the stream, and the characters outside PICO-8's set that are wanted of it and that it has no glyph for, since PICO-8
// draws those of its own set that a font lacks.
export interface Generated { code: string; bytes: number; tokens: number; fonts: { code: number; bytes: number; missing: string[] }[] }

// fonts: the default first, as a text starts in the first font, then the others by code. strings: the literals as they
// are written. known: the characters outside PICO-8's set that the generated file holds.
export function generate(fonts: readonly FontInput[], strings: readonly string[], known: ReadonlySet<string>): Generated {
  const want = wanted(strings, fonts.map(font => font.code), known);
  const built = build(fonts.map(({ code, font, only }) => ({ font, code, chars: only ? want.after.get(code) ?? [] : want.all })), want.styled);
  return {
    code: built.code,
    bytes: built.bytes.length,
    tokens: countTokens(built.code),
    fonts: fonts.map(({ code }, k) => ({ code, bytes: built.shares[k], missing: built.missing[k].filter(char => want.outside.has(char)) })),
  };
}
