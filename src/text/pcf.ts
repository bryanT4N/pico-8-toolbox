// PCF pixel fonts (m7 flow Call 14), the compiled form of BDF, as FontForge's "The X11 PCF bitmap font file format"
// describes it. The first word of a table says how its numbers, rows and bits are written; that word and the directory of
// the file have their low byte first.
import { charsetOf } from './charset';
import type { Charset } from './charset';
import type { Glyph, PixelFont } from './font';
import { viewOf } from './sfnt';

// The kinds of tables that are read.
const PROPERTIES = 1, ACCELERATORS = 2, METRICS = 4, BITMAPS = 8, ENCODINGS = 32, BDF_ACCELERATORS = 256;
const KINDS = [PROPERTIES, ACCELERATORS, METRICS, BITMAPS, ENCODINGS, BDF_ACCELERATORS];

// low: whether its numbers have their low byte first, as a DataView asks.
interface Table { view: DataView; format: number; low: boolean }

// The font, undefined where a table that it needs is missing or damaged or where it has no glyph, or 'format' where the
// runtime has no decoder for its character set. A glyph is read when it is asked for, and one that is damaged is left out.
export function readPcf(bytes: Uint8Array): PixelFont | 'format' | undefined {
  try {
    return pcfFont(bytes);
  } catch {
    return undefined;
  }
}

function pcfFont(bytes: Uint8Array): PixelFont | 'format' {
  const directory = viewOf(bytes), tables = new Map<number, Table>();
  for (let i = 0; i < directory.getUint32(4, true); i++) {
    const entry = 8 + i * 16, kind = directory.getUint32(entry, true);
    if (!KINDS.includes(kind)) continue;
    // A table ends with the file at the latest: bdftopcf, which writes accelerators of 48 bytes at the end of a file, gives
    // them a length of 100.
    const offset = directory.getUint32(entry + 12, true), view = viewOf(bytes.subarray(offset, offset + directory.getUint32(entry + 8, true)));
    const format = view.getUint32(0, true);
    tables.set(kind, { view, format, low: (format & 4) === 0 });
  }
  const table = (kind: number): Table => {
    const found = tables.get(kind);
    if (!found) throw new RangeError('a table missing');
    return found;
  };
  // Those of the BDF tell of the glyphs that have a character alone, which are the ones that are drawn.
  const accelerators = tables.get(BDF_ACCELERATORS) ?? table(ACCELERATORS);
  const ascent = accelerators.view.getInt32(12, accelerators.low), descent = accelerators.view.getInt32(16, accelerators.low);
  const properties = tables.get(PROPERTIES), property = (name: string) => properties && propertyOf(properties, name);
  const size = property('PIXEL_SIZE'), characterOf = charsetOf(property);
  if (!characterOf) return 'format';
  const read = glyphReader(table(METRICS), table(BITMAPS), table(ENCODINGS), characterOf, { ascent, descent });
  return {
    size: typeof size === 'number' ? size : ascent + descent, ascent, descent,
    glyph: codePoint => {
      try {
        return read(codePoint);
      } catch {
        return undefined;
      }
    },
  };
}

// A property by its name, a string or a number; undefined where the font has none of that name.
function propertyOf({ view, low }: Table, name: string): string | number | undefined {
  const wanted = [...`${name}\0`].map(c => c.charCodeAt(0)), count = view.getUint32(4, low);
  // The properties, of 9 bytes each, are filled up to a whole number of words; the length of all strings follows, and the
  // strings, each ended by a 0.
  const strings = 8 + count * 9 + (-count & 3) + 4;
  for (let i = 0; i < count; i++) {
    const entry = 8 + i * 9, at = strings + view.getUint32(entry, low);
    if (!wanted.every((c, k) => view.getUint8(at + k) === c)) continue;
    const value = view.getInt32(entry + 5, low);
    if (!view.getUint8(entry + 4)) return value;
    let text = '';
    // The name of a font, the longest string that is asked for, has 255 characters at most.
    for (let c = strings + value; text.length < 255 && view.getUint8(c) !== 0; c++) text += String.fromCharCode(view.getUint8(c));
    return text;
  }
  return undefined;
}

// The rows that a line of the font has over the baseline and under it.
interface Line { ascent: number; descent: number }

function glyphReader(metrics: Table, bitmaps: Table, encodings: Table, characterOf: Charset, line: Line): (codePoint: number) => Glyph | undefined {
  // The glyph of each character by its index. A code stands at the row of its high byte and the column of its low byte, of
  // the rows and columns that the font has.
  const indexes = new Map<number, number>();
  const [left, right, top, bottom] = [4, 6, 8, 10].map(at => encodings.view.getUint16(at, encodings.low));
  for (let row = top; row <= Math.min(bottom, 255); row++) {
    for (let column = left; column <= Math.min(right, 255); column++) {
      const index = encodings.view.getUint16(14 + ((row - top) * (right - left + 1) + column - left) * 2, encodings.low);
      const character = index === 0xffff ? undefined : characterOf(row << 8 | column);
      if (character !== undefined) indexes.set(character, index);
    }
  }

  // Five numbers for each glyph: where its box starts and ends from the origin on, its advance, and how far the box reaches
  // over the baseline and under it. Compressed metrics have a byte for each, 0x80 more than the number.
  const compressed = (metrics.format & 0x100) !== 0;
  if ((compressed ? metrics.view.getUint16(4, metrics.low) : metrics.view.getUint32(4, metrics.low)) === 0) throw new RangeError('no glyph');
  const metric = (index: number, k: number) =>
    (compressed ? metrics.view.getUint8(6 + index * 5 + k) - 0x80 : metrics.view.getInt16(8 + index * 12 + k * 2, metrics.low));

  // Rows are filled up to a whole number of pad bytes. Where the bytes of a number and the bits of a byte go different ways,
  // the bytes of each unit stand the other way round.
  const pad = 1 << (bitmaps.format & 3), unit = 1 << (bitmaps.format >> 4 & 3), highBit = (bitmaps.format & 8) !== 0;
  const turn = highBit === bitmaps.low ? unit - 1 : 0, data = 8 + bitmaps.view.getUint32(4, bitmaps.low) * 4 + 16;
  return codePoint => {
    const index = indexes.get(codePoint);
    if (index === undefined) return undefined;
    const [start, end, advance, over, under] = [0, 1, 2, 3, 4].map(k => metric(index, k));
    const w = end - start, h = over + under;
    if (w < 0 || h < 0) return undefined;
    const bitmap = data + bitmaps.view.getUint32(8 + index * 4, bitmaps.low), stride = Math.ceil(w / (8 * pad)) * pad, columns = Math.min(w, 32);
    // Of the rows, counted from the top, only those that the line shows are read: a damaged glyph can have 65,534.
    const first = Math.max(over - line.ascent, 0), last = Math.max(Math.min(h, over + line.descent), first);
    const rows = Array.from({ length: last - first }, (_, r) => {
      let bits = 0;
      for (let c = 0; c < columns; c++) {
        const byte = bitmaps.view.getUint8(bitmap + (((first + r) * stride + (c >> 3)) ^ turn));
        if (byte & (highBit ? 0x80 >> (c & 7) : 1 << (c & 7))) bits |= 1 << c;
      }
      return bits >>> 0;
    });
    return { advance, w: columns, h: rows.length, x: start, y: over - last, rows };
  };
}
