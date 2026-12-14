// The cmap of a font and TrueType outlines (m7 Call 3): cmap formats 4 and 12, loca, and glyf with composite glyphs.
import { hold, readMetrics } from './outlines';
import type { Held, Outlines, Point } from './outlines';
import { tableOf } from './sfnt';
import type { Tables } from './sfnt';

// The glyph id of a code point, 0 where the font has none.
export type Cmap = (codePoint: number) => number;

// The best Unicode subtable, format 12 before format 4; undefined where there is none.
export function readCmap(table: DataView | undefined): Cmap | undefined {
  if (!table) return undefined;
  let lookup: Cmap | undefined;
  try {
    lookup = cmapLookup(table);
  } catch {
    return undefined;
  }
  return lookup && (codePoint => {
    try {
      return lookup!(codePoint);
    } catch {
      return 0;
    }
  });
}

function cmapLookup(cmap: DataView): Cmap | undefined {
  let best: { format: number; offset: number } | undefined;
  for (let i = 0; i < cmap.getUint16(2); i++) {
    const platform = cmap.getUint16(4 + i * 8), encoding = cmap.getUint16(6 + i * 8), offset = cmap.getUint32(8 + i * 8);
    const format = cmap.getUint16(offset);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (!unicode || (format !== 4 && format !== 12)) continue;
    if (!best || (format === 12 && best.format === 4)) best = { format, offset };
  }
  if (!best) return undefined;
  const o = best.offset;
  if (best.format === 12) {
    const groups = cmap.getUint32(o + 12);
    return code => {
      let lo = 0, hi = groups - 1;
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2), group = o + 16 + mid * 12;
        const start = cmap.getUint32(group), end = cmap.getUint32(group + 4);
        if (code < start) hi = mid - 1;
        else if (code > end) lo = mid + 1;
        else return cmap.getUint32(group + 8) + code - start;
      }
      return 0;
    };
  }
  const segments = cmap.getUint16(o + 6) >> 1;
  const endAt = o + 14, startAt = endAt + segments * 2 + 2, deltaAt = startAt + segments * 2, rangeAt = deltaAt + segments * 2;
  return code => {
    if (code > 0xffff) return 0;
    for (let i = 0; i < segments; i++) {
      if (code > cmap.getUint16(endAt + i * 2)) continue;
      const start = cmap.getUint16(startAt + i * 2);
      if (code < start) return 0;
      const delta = cmap.getInt16(deltaAt + i * 2), range = cmap.getUint16(rangeAt + i * 2);
      if (!range) return (code + delta) & 0xffff;
      const gid = cmap.getUint16(rangeAt + i * 2 + range + (code - start) * 2);
      return gid ? (gid + delta) & 0xffff : 0;
    }
    return 0;
  };
}

// The outlines of glyf, undefined where the font has none.
export function glyfOutlines(tables: Tables): Outlines | 'unreadable' | undefined {
  const glyf = tables.get('glyf');
  if (!glyf) return undefined;
  try {
    return readOutlines(tables, glyf);
  } catch {
    return 'unreadable';
  }
}

function readOutlines(tables: Tables, glyf: DataView): Outlines {
  const loca = tableOf(tables, 'loca'), longOffsets = tableOf(tables, 'head').getInt16(50) !== 0;
  const numGlyphs = tableOf(tables, 'maxp').getUint16(4);
  const offset = (gid: number) => (longOffsets ? loca.getUint32(gid * 4) : loca.getUint16(gid * 2) * 2);

  // The contours of a glyph in font units; a glyph whose data runs out of its table, or that holds more than a glyph
  // can, throws.
  function contours(gid: number, held: Held, depth: number): Point[][] {
    if (gid >= numGlyphs) throw new RangeError('a component past the last glyph');
    const start = offset(gid), end = offset(gid + 1);
    if (end <= start) return [];
    const n = glyf.getInt16(start);
    let p = start + 10;
    if (n >= 0) {
      hold(held, n);
      const ends: number[] = [];
      for (let i = 0; i < n; i++, p += 2) ends.push(glyf.getUint16(p));
      const count = n ? ends[n - 1] + 1 : 0;
      hold(held, count);
      p += 2 + glyf.getUint16(p);
      const flags: number[] = [];
      while (flags.length < count) {
        const f = glyf.getUint8(p++);
        flags.push(f);
        if (f & 8) for (let r = glyf.getUint8(p++); r > 0; r--) flags.push(f);
      }
      const coordinates = (short: number, same: number) => {
        const values: number[] = [];
        let v = 0;
        for (const f of flags) {
          if (f & short) {
            const d = glyf.getUint8(p++);
            v += f & same ? d : -d;
          } else if (!(f & same)) {
            v += glyf.getInt16(p);
            p += 2;
          }
          values.push(v);
        }
        return values;
      };
      const xs = coordinates(2, 16), ys = coordinates(4, 32);
      const out: Point[][] = [];
      let s = 0;
      for (const e of ends) {
        if (e < s - 1 || e >= count) throw new RangeError('contour ends out of order');
        const contour: Point[] = [];
        for (let i = s; i <= e; i++) contour.push({ x: xs[i], y: ys[i], kind: flags[i] & 1 ? 'on' : 'quadratic' });
        out.push(contour);
        s = e + 1;
      }
      return out;
    }
    if (depth > 8) return [];
    const out: Point[][] = [];
    let flags: number;
    do {
      hold(held, 1);
      flags = glyf.getUint16(p);
      const child = glyf.getUint16(p + 2);
      p += 4;
      let a: number, b: number;
      if (flags & 1) {
        a = glyf.getInt16(p);
        b = glyf.getInt16(p + 2);
        p += 4;
      } else {
        a = glyf.getInt8(p);
        b = glyf.getInt8(p + 1);
        p += 2;
      }
      let xx = 1, xy = 0, yx = 0, yy = 1;
      const f2 = () => {
        const v = glyf.getInt16(p) / 16384;
        p += 2;
        return v;
      };
      if (flags & 8) xx = yy = f2();
      else if (flags & 0x40) {
        xx = f2();
        yy = f2();
      } else if (flags & 0x80) {
        xx = f2();
        xy = f2();
        yx = f2();
        yy = f2();
      }
      // Point matching (ARGS_ARE_XY_VALUES clear) is not read: the component is placed at its own origin.
      const dx = flags & 2 ? a : 0, dy = flags & 2 ? b : 0;
      for (const c of contours(child, held, depth + 1)) out.push(c.map(q => ({ x: q.x * xx + q.y * yx + dx, y: q.x * xy + q.y * yy + dy, kind: q.kind })));
    } while (flags & 0x20);
    return out;
  }

  return { ...readMetrics(tables), numGlyphs, contours: (gid, held = { parts: 0 }) => contours(gid, held, 0) };
}
