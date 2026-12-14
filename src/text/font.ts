// Pixel fonts: a BDF or PCF file, plain or in gzip, or a TrueType, OpenType, WOFF or WOFF 2 file whose outlines lie on a
// pixel grid or that holds a strike of 1 bit, read into glyphs as BDF holds them. Nothing in a file makes a function here
// throw: what cannot be read is a refusal for the file or a missing glyph (m7 Call 3, m7 flow Call 14).
import { readBdf } from './bdf';
import { cffOutlines } from './cff';
import { outlineFont } from './outlines';
import { readPcf } from './pcf';
import { readTables } from './sfnt';
import type { Tables } from './sfnt';
import { strikeFont } from './strikes';
import { glyfOutlines, readCmap } from './truetype';
import { readWoff2 } from './woff2';

// A glyph as BDF holds it: the box of its bitmap, x and y the offset of the box's lower left corner from the origin on
// the baseline, rows from the top, bit c of a row for column c of the box. A row holds 32 columns at most.
export interface Glyph { advance: number; w: number; h: number; x: number; y: number; rows: number[] }
export interface PixelFont { size: number; ascent: number; descent: number; glyph(codePoint: number): Glyph | undefined }
export interface Cell { width: number; rows: number[] }
export type FontRefusal = 'format' | 'notPixel' | 'tooTall' | 'unreadable';
// What the host unpacks data with. Each throws on damaged data, and on data that unpacks to more than the host lets it.
export interface Unpack { inflate(data: Uint8Array): Uint8Array; brotli(data: Uint8Array): Uint8Array; gunzip(data: Uint8Array): Uint8Array }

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

// The font of a file, or why it is not one. A font lives as long as the window, and each change of a text asks for its glyphs
// again, so each glyph is read once, when it is first asked for, and kept.
export function readFont(bytes: Uint8Array, unpack: Unpack): PixelFont | { refusal: FontRefusal } {
  const font = fontOf(bytes, unpack);
  if (typeof font === 'string') return { refusal: font };
  // A size under 1, a negative ascent or descent, or a line without a row is no pixel font's.
  if (font.size < 1 || font.ascent < 0 || font.descent < 0 || font.ascent + font.descent < 1) return { refusal: 'unreadable' };
  // The generated code draws a line of 16 rows at most (m7 Call 3).
  if (Math.max(font.ascent, 5) + Math.max(font.descent, 1) > 16) return { refusal: 'tooTall' };
  const glyphs = new Map<number, Glyph | undefined>();
  return {
    ...font,
    glyph: codePoint => {
      if (!glyphs.has(codePoint)) glyphs.set(codePoint, font.glyph(codePoint));
      return glyphs.get(codePoint);
    },
  };
}

// The format is told by the file's first bytes, never by its name (m7 Call 3). A file in gzip, as PCF and BDF are given
// out, is read as the file that it holds.
function fontOf(bytes: Uint8Array, unpack: Unpack): PixelFont | FontRefusal {
  if (!startsWith(bytes, '\x1f\x8b')) return plainFont(bytes, unpack);
  let held: Uint8Array;
  try {
    held = unpack.gunzip(bytes);
  } catch {
    return 'unreadable';
  }
  return plainFont(held, unpack);
}

function plainFont(bytes: Uint8Array, unpack: Unpack): PixelFont | FontRefusal {
  const starts = (signature: string) => startsWith(bytes, signature);
  if (starts('STARTFONT')) return readBdf(bytes) ?? 'unreadable';
  if (starts('\x01fcp')) return readPcf(bytes) ?? 'unreadable';
  if (starts('wOF2')) return tablesFont(readWoff2(bytes, unpack.brotli));
  if (starts('\x00\x01\x00\x00') || starts('true') || starts('OTTO') || starts('wOFF')) return tablesFont(readTables(bytes, unpack.inflate));
  return starts('ttcf') ? 'format' : 'unreadable';
}

function startsWith(bytes: Uint8Array, signature: string): boolean {
  return bytes.length >= signature.length && [...signature].every((c, i) => bytes[i] === c.charCodeAt(0));
}

// Outlines on a pixel grid, else the smallest strike of 1 bit, else no pixel font; outlines of CFF2 are not read.
function tablesFont(tables: Tables | 'format' | 'unreadable'): PixelFont | FontRefusal {
  if (typeof tables === 'string') return tables;
  const cmap = readCmap(tables.get('cmap'));
  if (!cmap) return 'unreadable';
  const outlines = glyfOutlines(tables) ?? cffOutlines(tables);
  if (outlines === 'unreadable') return outlines;
  return (outlines && outlineFont(outlines, cmap)) ?? strikeFont(tables, cmap) ?? (tables.has('CFF2') ? 'format' : 'notPixel');
}
