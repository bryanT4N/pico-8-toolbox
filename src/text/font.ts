// Pixel fonts: a BDF file, or a TrueType or WOFF 1 file whose outlines lie on a pixel grid or that holds a strike of
// 1 bit, read into glyphs as BDF holds them. Nothing in a file makes a function here throw: what cannot be read is a
// refusal for the file or a missing glyph (m7 Call 3).
import { readBdf } from './bdf';
import { readTables } from './sfnt';
import { strikeFont } from './strikes';
import { outlineFont, readCmap } from './truetype';

// A glyph as BDF holds it: the box of its bitmap, x and y the offset of the box's lower left corner from the origin on
// the baseline, rows from the top, bit c of a row for column c of the box. A row holds 32 columns at most.
export interface Glyph { advance: number; w: number; h: number; x: number; y: number; rows: number[] }
export interface PixelFont { size: number; ascent: number; descent: number; glyph(codePoint: number): Glyph | undefined }
export interface Cell { width: number; rows: number[] }
export type FontRefusal = 'format' | 'notPixel' | 'tooTall' | 'unreadable';

// The glyph in its cell of advance columns and ascent + descent rows, rows from the top, low bit left. Ink outside the
// cell is cut on every side, so that a glyph never draws over its neighbours.
export function cell(font: PixelFont, glyph: Glyph): Cell {
  const height = Math.max(font.ascent + font.descent, 0);
  const inside = glyph.advance >= 32 ? 0xffffffff : 2 ** Math.max(glyph.advance, 0) - 1;
  const rows = new Array<number>(height).fill(0);
  const top = font.ascent - (glyph.y + glyph.h);
  for (let r = Math.max(-top, 0); r < Math.min(glyph.h, height - top); r++) rows[top + r] = (shift(glyph.rows[r], glyph.x) & inside) >>> 0;
  return { width: glyph.advance, rows };
}

function shift(bits: number, x: number): number {
  if (x >= 32 || x <= -32) return 0;
  return x >= 0 ? bits << x : bits >>> -x;
}

export function readFont(bytes: Uint8Array, inflate: (data: Uint8Array) => Uint8Array): PixelFont | { refusal: FontRefusal } {
  const font = fontOf(bytes, inflate);
  if (typeof font === 'string') return { refusal: font };
  // A size under 1, a negative ascent or descent, or a line without a row is no pixel font's.
  if (font.size < 1 || font.ascent < 0 || font.descent < 0 || font.ascent + font.descent < 1) return { refusal: 'unreadable' };
  // The generated code draws a line of 16 rows at most (m7 Call 3).
  if (Math.max(font.ascent, 5) + Math.max(font.descent, 1) > 16) return { refusal: 'tooTall' };
  return font;
}

// The format is told by the file's first bytes, never by its name (m7 Call 3).
function fontOf(bytes: Uint8Array, inflate: (data: Uint8Array) => Uint8Array): PixelFont | FontRefusal {
  const starts = (signature: string) => bytes.length >= signature.length && [...signature].every((c, i) => bytes[i] === c.charCodeAt(0));
  if (starts('STARTFONT')) return readBdf(bytes) ?? 'unreadable';
  if (starts('\x00\x01\x00\x00') || starts('true') || starts('wOFF')) return sfntFont(bytes, inflate);
  if (starts('OTTO') || starts('wOF2') || starts('ttcf') || starts('\x01fcp')) return 'format';
  return 'unreadable';
}

// Outlines on a pixel grid, else the smallest strike of 1 bit, else no pixel font.
function sfntFont(bytes: Uint8Array, inflate: (data: Uint8Array) => Uint8Array): PixelFont | FontRefusal {
  const tables = readTables(bytes, inflate);
  if (typeof tables === 'string') return tables;
  const cmap = readCmap(tables.get('cmap'));
  if (!cmap) return 'unreadable';
  const outlines = outlineFont(tables, cmap);
  if (outlines !== 'noGrid') return outlines;
  return strikeFont(tables, cmap) ?? 'notPixel';
}
