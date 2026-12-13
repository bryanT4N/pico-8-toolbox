// TrueType outlines on a pixel grid (m7 Call 3): cmap formats 4 and 12, loca, glyf with composite glyphs, hhea and
// hmtx. A glyph is rastered at the grid's size by sampling the centre of each pixel with the non-zero winding rule.
import type { Glyph, PixelFont } from './font';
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

interface Point { x: number; y: number; on: boolean }
type Polygon = [number, number][];

// The parts that one glyph may hold, its components' parts included: maxp counts up to 65,535 points, contours and
// components; a glyph of more is damaged data.
const GLYPH_PARTS = 3 * 0xffff;
// The grid's sample stops after this many parts, so that damaged glyphs cannot make it long; a pixel font of 65,535
// glyphs holds far fewer.
const SAMPLE_PARTS = 1 << 24;

interface Outlines {
  unitsPerEm: number;
  numGlyphs: number;
  ascender: number;
  descender: number;
  // The parts read are added to held, also where the glyph turns out damaged.
  contours(gid: number, held?: { parts: number }): Point[][];
  advance(gid: number): number;
}

// The font of the outlines at the size of their grid; 'noGrid' where there are no outlines or they lie on no grid.
export function outlineFont(tables: Tables, cmap: Cmap): PixelFont | 'noGrid' | 'unreadable' {
  const glyf = tables.get('glyf');
  if (!glyf) return 'noGrid';
  let outlines: Outlines;
  try {
    outlines = readOutlines(tables, glyf);
  } catch {
    return 'unreadable';
  }
  const size = gridSize(outlines);
  if (size === undefined) return 'noGrid';
  const scale = size / outlines.unitsPerEm;
  const ascent = pixels(outlines.ascender * scale), descent = pixels(-outlines.descender * scale);
  // Only the glyph's cell is rastered: cell cuts the ink outside it, and a damaged outline far outside cannot make the
  // rastering long.
  const raster = (codePoint: number): Glyph | undefined => {
    const gid = cmap(codePoint);
    if (gid <= 0 || gid >= outlines.numGlyphs) return undefined;
    try {
      const advance = pixels(outlines.advance(gid) * scale);
      const ink = rasterise(flatten(outlines.contours(gid), scale), { right: Math.min(advance, 32), bottom: 0 - descent, top: ascent });
      return glyphOf(advance, ink);
    } catch {
      return undefined;
    }
  };
  const glyphs = new Map<number, Glyph | undefined>();
  return {
    size, ascent, descent,
    glyph: codePoint => {
      if (!glyphs.has(codePoint)) glyphs.set(codePoint, raster(codePoint));
      return glyphs.get(codePoint);
    },
  };
}

// Math.round gives -0 for a small negative number, which a strict comparison tells from 0.
function pixels(value: number): number {
  const rounded = Math.round(value);
  return rounded === 0 ? 0 : rounded;
}

function readOutlines(tables: Tables, glyf: DataView): Outlines {
  const table = (tag: string) => {
    const found = tables.get(tag);
    if (!found) throw new RangeError(`no ${tag} table`);
    return found;
  };
  const head = table('head'), maxp = table('maxp'), hhea = table('hhea'), hmtx = table('hmtx'), loca = table('loca');
  const unitsPerEm = head.getUint16(18), longOffsets = head.getInt16(50) !== 0, numGlyphs = maxp.getUint16(4);
  const ascender = hhea.getInt16(4), descender = hhea.getInt16(6), metrics = hhea.getUint16(34);
  if (unitsPerEm === 0) throw new RangeError('no units per em');
  const offset = (gid: number) => (longOffsets ? loca.getUint32(gid * 4) : loca.getUint16(gid * 2) * 2);

  // The contours of a glyph in font units; a glyph whose data runs out of its table, or that holds more than a glyph
  // can, throws.
  function contours(gid: number, held: { parts: number }, depth: number): Point[][] {
    const hold = (parts: number) => {
      held.parts += parts;
      if (held.parts > GLYPH_PARTS) throw new RangeError('more parts than a glyph holds');
    };
    if (gid >= numGlyphs) throw new RangeError('a component past the last glyph');
    const start = offset(gid), end = offset(gid + 1);
    if (end <= start) return [];
    const n = glyf.getInt16(start);
    let p = start + 10;
    if (n >= 0) {
      hold(n);
      const ends: number[] = [];
      for (let i = 0; i < n; i++, p += 2) ends.push(glyf.getUint16(p));
      const count = n ? ends[n - 1] + 1 : 0;
      hold(count);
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
        if (e >= count) throw new RangeError('contour ends out of order');
        const contour: Point[] = [];
        for (let i = s; i <= e; i++) contour.push({ x: xs[i], y: ys[i], on: (flags[i] & 1) === 1 });
        out.push(contour);
        s = e + 1;
      }
      return out;
    }
    if (depth > 8) return [];
    const out: Point[][] = [];
    let flags: number;
    do {
      hold(1);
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
      for (const c of contours(child, held, depth + 1)) out.push(c.map(q => ({ x: q.x * xx + q.y * yx + dx, y: q.x * xy + q.y * yy + dy, on: q.on })));
    } while (flags & 0x20);
    return out;
  }

  return {
    unitsPerEm, numGlyphs, ascender, descender,
    contours: (gid, held = { parts: 0 }) => contours(gid, held, 0),
    advance: gid => hmtx.getUint16(Math.min(gid, metrics - 1) * 4),
  };
}

// The smallest size from 6 to 32 at which at least 99% of the coordinates of the points of all glyphs lie within
// 0.02 px of a whole pixel (m7 Call 3).
function gridSize(outlines: Outlines): number | undefined {
  // For each size, how many coordinates lie on its grid; counted as they are read, so that no coordinate is kept.
  const on = new Array<number>(27).fill(0);
  let all = 0, parts = 0;
  const count = (v: number) => {
    for (let size = 6; size <= 32; size++) {
      const q = v * size / outlines.unitsPerEm;
      if (Math.abs(q - Math.round(q)) <= 0.02) on[size - 6]++;
    }
    all++;
  };
  for (let gid = 0; gid < outlines.numGlyphs && parts <= SAMPLE_PARTS; gid++) {
    const held = { parts: 0 };
    let contours: Point[][] = [];
    try {
      contours = outlines.contours(gid, held);
    } catch {
      // A damaged glyph is left out of the sample; the parts it read still count.
    }
    parts += held.parts;
    for (const contour of contours) {
      for (const q of contour) {
        count(q.x);
        count(q.y);
      }
    }
  }
  if (all === 0) return undefined;
  const size = on.findIndex(n => n >= all * 0.99);
  return size < 0 ? undefined : size + 6;
}

// Contours of quadratic B-splines to closed polygons in pixels, y up. An implied on-curve point lies midway between two
// off-curve points; each curve is cut into 8 lines, plenty at the sizes of pixel fonts.
function flatten(contours: Point[][], scale: number): Polygon[] {
  const polygons: Polygon[] = [];
  for (const contour of contours) {
    if (contour.length < 2) continue;
    const points = contour.map(q => ({ x: q.x * scale, y: q.y * scale, on: q.on }));
    let first = points.findIndex(q => q.on);
    if (first < 0) {
      const last = points[points.length - 1];
      points.unshift({ x: (points[0].x + last.x) / 2, y: (points[0].y + last.y) / 2, on: true });
      first = 0;
    }
    const sequence = [...points.slice(first), ...points.slice(0, first), points[first]];
    const polygon: Polygon = [[sequence[0].x, sequence[0].y]];
    const curveTo = (c: Point, x: number, y: number) => {
      const [x0, y0] = polygon[polygon.length - 1];
      for (let t = 1; t <= 8; t++) {
        const u = t / 8, v = 1 - u;
        polygon.push([v * v * x0 + 2 * v * u * c.x + u * u * x, v * v * y0 + 2 * v * u * c.y + u * u * y]);
      }
    };
    let control: Point | undefined;
    for (let i = 1; i < sequence.length; i++) {
      const q = sequence[i];
      if (q.on) {
        if (control) curveTo(control, q.x, q.y);
        else polygon.push([q.x, q.y]);
        control = undefined;
      } else if (control) {
        curveTo(control, (control.x + q.x) / 2, (control.y + q.y) / 2);
        control = q;
      } else control = q;
    }
    polygons.push(polygon);
  }
  return polygons;
}

// Columns from 0 to right and rows from bottom to top, rows counted up from the baseline (the row just above it is 0).
interface Window { right: number; bottom: number; top: number }

// The ink pixels [column, row] of the polygons within the window: those whose centre lies inside by the non-zero
// winding rule.
function rasterise(polygons: Polygon[], window: Window): [number, number][] {
  const edges: [number, number, number, number, number][] = [];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const polygon of polygons) {
    for (let i = 1; i < polygon.length; i++) {
      const [ax, ay] = polygon[i - 1], [bx, by] = polygon[i];
      x0 = Math.min(x0, ax);
      x1 = Math.max(x1, ax);
      y0 = Math.min(y0, ay);
      y1 = Math.max(y1, ay);
      if (ay !== by) edges.push(ay < by ? [ax, ay, bx, by, 1] : [bx, by, ax, ay, -1]);
    }
  }
  const ink: [number, number][] = [];
  if (edges.length === 0) return ink;
  const left = Math.max(Math.floor(x0), 0), right = Math.min(Math.ceil(x1), window.right);
  for (let j = Math.max(Math.floor(y0), window.bottom); j < Math.min(Math.ceil(y1), window.top); j++) {
    const yc = j + 0.5, hits: [number, number][] = [];
    for (const [ax, ay, bx, by, d] of edges) if (ay <= yc && yc < by) hits.push([ax + (yc - ay) * (bx - ax) / (by - ay), d]);
    if (hits.length === 0) continue;
    hits.sort((a, b) => a[0] - b[0]);
    let wind = 0, k = 0;
    for (let i = left; i < right; i++) {
      const xc = i + 0.5;
      while (k < hits.length && hits[k][0] < xc) wind += hits[k++][1];
      if (wind !== 0) ink.push([i, j]);
    }
  }
  return ink;
}

function glyphOf(advance: number, ink: [number, number][]): Glyph {
  if (ink.length === 0) return { advance, w: 0, h: 0, x: 0, y: 0, rows: [] };
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [c, r] of ink) {
    x0 = Math.min(x0, c);
    x1 = Math.max(x1, c);
    y0 = Math.min(y0, r);
    y1 = Math.max(y1, r);
  }
  const rows = new Array<number>(y1 - y0 + 1).fill(0);
  for (const [c, r] of ink) rows[y1 - r] |= 1 << (c - x0);
  return { advance, w: x1 - x0 + 1, h: y1 - y0 + 1, x: x0, y: y0, rows: rows.map(bits => bits >>> 0) };
}
