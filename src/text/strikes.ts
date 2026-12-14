// Embedded bitmaps of 1 bit, EBLC and EBDT or CBLC and CBDT (m7 Call 3): index subtable formats 1 to 5 and image
// formats 1, 2, 5, 6 and 7. A glyph of another format is missing.
import type { Glyph, PixelFont } from './font';
import type { Tables } from './sfnt';
import type { Cmap } from './truetype';

interface Strike { ppem: number; ascent: number; descent: number; array: number; count: number }
interface Metrics { h: number; w: number; bx: number; by: number; advance: number }

// A glyph id has 16 bits, so an index has no more tables, and a table no more glyphs, than this. A larger count is damaged
// data and would make the search for a glyph long.
const MAX_GLYPHS = 0x10000;

// The font of the smallest strike of 1 bit, undefined where there is none.
export function strikeFont(tables: Tables, cmap: Cmap): PixelFont | 'unreadable' | undefined {
  const index = tables.get('EBLC') ?? tables.get('CBLC'), data = tables.get('EBDT') ?? tables.get('CBDT');
  if (!index || !data) return undefined;
  let strike: Strike | undefined;
  try {
    for (let s = 0; s < index.getUint32(4); s++) {
      const o = 8 + s * 48, ppem = index.getUint8(o + 45);
      if (index.getUint8(o + 46) !== 1 || (strike && strike.ppem <= ppem)) continue;
      strike = {
        ppem, ascent: index.getInt8(o + 16), descent: 0 - index.getInt8(o + 17),
        array: index.getUint32(o), count: Math.min(index.getUint32(o + 8), MAX_GLYPHS),
      };
    }
  } catch {
    return 'unreadable';
  }
  if (!strike) return undefined;
  const chosen = strike, glyphs = new Map<number, Glyph | undefined>();
  const read = (codePoint: number): Glyph | undefined => {
    const gid = cmap(codePoint);
    if (gid <= 0) return undefined;
    try {
      return strikeGlyph(index, data, chosen, gid);
    } catch {
      return undefined;
    }
  };
  return {
    size: chosen.ppem, ascent: chosen.ascent, descent: chosen.descent,
    glyph: codePoint => {
      if (!glyphs.has(codePoint)) glyphs.set(codePoint, read(codePoint));
      return glyphs.get(codePoint);
    },
  };
}

function metricsAt(view: DataView, o: number): Metrics {
  return { h: view.getUint8(o), w: view.getUint8(o + 1), bx: view.getInt8(o + 2), by: view.getInt8(o + 3), advance: view.getUint8(o + 4) };
}

// Where the image of a glyph lies in the data, its format and, for index formats 2 and 5, the metrics the index holds.
function locate(index: DataView, strike: Strike, gid: number): { format: number; offset: number; metrics?: Metrics } | undefined {
  for (let i = 0; i < strike.count; i++) {
    const a = strike.array + i * 8;
    if (gid < index.getUint16(a) || gid > index.getUint16(a + 2)) continue;
    const t = strike.array + index.getUint32(a + 4), k = gid - index.getUint16(a);
    const indexFormat = index.getUint16(t), format = index.getUint16(t + 2), base = index.getUint32(t + 4);
    if (indexFormat === 1 || indexFormat === 3) {
      const at = (j: number) => (indexFormat === 1 ? index.getUint32(t + 8 + j * 4) : index.getUint16(t + 8 + j * 2));
      const start = at(k), end = at(k + 1);
      return end > start ? { format, offset: base + start } : undefined;
    }
    if (indexFormat === 2) return { format, offset: base + k * index.getUint32(t + 8), metrics: metricsAt(index, t + 12) };
    if (indexFormat === 4) {
      for (let j = 0; j < Math.min(index.getUint32(t + 8), MAX_GLYPHS); j++) {
        if (index.getUint16(t + 12 + j * 4) === gid) return { format, offset: base + index.getUint16(t + 14 + j * 4) };
      }
      return undefined;
    }
    if (indexFormat === 5) {
      const size = index.getUint32(t + 8);
      for (let j = 0; j < Math.min(index.getUint32(t + 20), MAX_GLYPHS); j++) {
        if (index.getUint16(t + 24 + j * 2) === gid) return { format, offset: base + j * size, metrics: metricsAt(index, t + 12) };
      }
      return undefined;
    }
    return undefined;
  }
  return undefined;
}

// The glyph cut to its ink: the image's top row lies by pixels above the baseline, its left column bx right of the
// origin.
function strikeGlyph(index: DataView, data: DataView, strike: Strike, gid: number): Glyph | undefined {
  const at = locate(index, strike, gid);
  if (!at) return undefined;
  let metrics = at.metrics, p = at.offset, bitAligned: boolean;
  if (at.format === 1 || at.format === 2) {
    metrics = metricsAt(data, p);
    p += 5;
    bitAligned = at.format === 2;
  } else if (at.format === 6 || at.format === 7) {
    metrics = metricsAt(data, p);
    p += 8;
    bitAligned = at.format === 7;
  } else if (at.format === 5 && metrics) bitAligned = true;
  else return undefined;
  const m = metrics!, stride = bitAligned ? m.w : Math.ceil(m.w / 8) * 8, columns = Math.min(m.w, 32);
  const rows: number[] = [];
  let x0 = 32, x1 = -1, y0 = -1, y1 = -1;
  for (let r = 0; r < m.h; r++) {
    let bits = 0;
    for (let c = 0; c < columns; c++) {
      const bit = r * stride + c;
      if (data.getUint8(p + (bit >> 3)) & (0x80 >> (bit & 7))) {
        bits |= 1 << c;
        x0 = Math.min(x0, c);
        x1 = Math.max(x1, c);
      }
    }
    rows.push(bits >>> 0);
    if (bits) {
      if (y0 < 0) y0 = r;
      y1 = r;
    }
  }
  if (y0 < 0) return { advance: m.advance, w: 0, h: 0, x: 0, y: 0, rows: [] };
  return { advance: m.advance, w: x1 - x0 + 1, h: y1 - y0 + 1, x: m.bx + x0, y: m.by - y1 - 1, rows: rows.slice(y0, y1 + 1).map(bits => bits >>> x0) };
}
