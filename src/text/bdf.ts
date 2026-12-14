// BDF pixel fonts (m7 Call 3). The text is read once, line by line: a font of tens of thousands of glyphs is read
// whole.
import { charsetOf } from './charset';
import type { Glyph, PixelFont } from './font';

// The font, undefined where it has no ascent and descent or no glyph, or 'format' where the runtime has no decoder for its
// character set. A glyph of a negative encoding, of one that the set does not hold, or whose lines cannot be read is left
// out.
export function readBdf(bytes: Uint8Array): PixelFont | 'format' | undefined {
  const lines = new TextDecoder('latin1').decode(bytes).split('\n');
  const header = new Map<string, string>();
  let i = 0;
  for (; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (line.startsWith('CHARS ') || line.startsWith('STARTCHAR')) break;
    const space = line.indexOf(' ');
    if (space > 0) header.set(line.slice(0, space), line.slice(space + 1));
  }
  // The strings of properties stand in quotes.
  const characterOf = charsetOf(name => header.get(name)?.replace(/^\s*"?|"$/g, ''));
  if (!characterOf) return 'format';

  const glyphs = new Map<number, Glyph>();
  let code = -1, advance: number | undefined, box: number[] | undefined;
  for (; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (line.startsWith('STARTCHAR')) {
      code = -1;
      advance = box = undefined;
    } else if (line.startsWith('ENCODING ')) code = integers(line.slice(9), 1)?.[0] ?? -1;
    else if (line.startsWith('DWIDTH ')) advance = integers(line.slice(7), 1)?.[0];
    else if (line.startsWith('BBX ')) box = integers(line.slice(4), 4);
    else if (line === 'BITMAP') {
      const [w, h, x, y] = box ?? [-1, 0, 0, 0];
      const columns = Math.min(w, 32), rows: number[] = [];
      let readable = w >= 0 && h >= 0 && advance !== undefined;
      for (; rows.length < h && i + 1 < lines.length; i++) {
        const next = lines[i + 1].trimEnd();
        if (next === 'ENDCHAR') break;
        const row = hexRow(next, columns);
        if (row === undefined) readable = false;
        rows.push(row ?? 0);
      }
      const character = readable && rows.length === h && code >= 0 ? characterOf(code) : undefined;
      if (character !== undefined) glyphs.set(character, { advance: advance!, w: columns, h, x, y, rows });
    }
  }

  const first = (key: string) => integers(header.get(key) ?? '', 1)?.[0];
  const bounds = integers(header.get('FONTBOUNDINGBOX') ?? '', 4);
  const ascent = first('FONT_ASCENT') ?? (bounds && bounds[1] + bounds[3]);
  const descent = first('FONT_DESCENT') ?? (bounds && 0 - bounds[3]);
  if (ascent === undefined || descent === undefined || glyphs.size === 0) return undefined;
  return { size: first('PIXEL_SIZE') ?? ascent + descent, ascent, descent, glyph: codePoint => glyphs.get(codePoint) };
}

// The first count integers of a line's fields after its keyword, undefined where there are fewer.
function integers(fields: string, count: number): number[] | undefined {
  const values = fields.split(' ').filter(field => field !== '').slice(0, count).map(Number);
  return values.length === count && values.every(Number.isInteger) ? values : undefined;
}

// A row of BITMAP, bit c for column c (the high bit of the first byte is column 0), undefined where the line holds
// anything but hex digits or too few of them for its columns.
function hexRow(line: string, columns: number): number | undefined {
  if (line.length * 4 < columns) return undefined;
  let bits = 0;
  for (let k = 0; k < line.length; k++) {
    const digit = hexDigit(line.charCodeAt(k));
    if (digit < 0) return undefined;
    for (let b = 0; b < 4; b++) if (digit & (8 >> b) && k * 4 + b < columns) bits |= 1 << (k * 4 + b);
  }
  return bits >>> 0;
}

function hexDigit(c: number): number {
  if (c >= 48 && c <= 57) return c - 48;
  if (c >= 65 && c <= 70) return c - 55;
  if (c >= 97 && c <= 102) return c - 87;
  return -1;
}
