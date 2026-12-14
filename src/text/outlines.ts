// What TrueType and CFF outlines share (m7 Call 3, m7 flow Call 14): the numbers of head, hhea and hmtx, the size of the
// font by the pixel grid that its points lie on, and its glyphs, rastered at that size by sampling the centre of each
// pixel with the non-zero winding rule.
import type { Glyph, PixelFont } from './font';
import { tableOf } from './sfnt';
import type { Tables } from './sfnt';
import type { Cmap } from './truetype';

// A point of a contour in font units, y up: on the curve, or a control point of it. Quadratic ones are TrueType's, where
// a point on the curve that lies midway between two of them is left out; cubic ones are CFF's and come in pairs.
export interface Point { x: number; y: number; kind: 'on' | 'quadratic' | 'cubic' }
type Polygon = [number, number][];

// The parts that one glyph may hold, those of its components and subroutines included: points, contours and components in
// TrueType, where maxp counts up to 65,535 of each, and the bytes of charstrings in CFF, which are 65,535 long at most. A
// glyph of more is damaged data.
const GLYPH_PARTS = 3 * 0xffff;
// The grid's sample stops after this many parts, so that damaged glyphs cannot make it long; a pixel font of 60,000
// glyphs holds about 5 million.
const SAMPLE_PARTS = 1 << 24;

// The parts of one glyph that have been read.
export interface Held { parts: number }

// Counts parts before they are read. More than a glyph can hold, or what is no count at all, throws and is not counted,
// since it is not read.
export function hold(held: Held, parts: number): void {
  if (!(parts >= 0 && held.parts + parts <= GLYPH_PARTS)) throw new RangeError('more parts than a glyph holds');
  held.parts += parts;
}

export interface Metrics {
  unitsPerEm: number;
  ascender: number;
  descender: number;
  advance(gid: number): number;
}

export interface Outlines extends Metrics {
  numGlyphs: number;
  // Throws where the glyph is damaged. The parts read are added to held, also then.
  contours(gid: number, held?: Held): Point[][];
}

// Throws where a table is missing or damaged.
export function readMetrics(tables: Tables): Metrics {
  const head = tableOf(tables, 'head'), hhea = tableOf(tables, 'hhea'), hmtx = tableOf(tables, 'hmtx');
  const unitsPerEm = head.getUint16(18), metrics = hhea.getUint16(34);
  if (unitsPerEm === 0) throw new RangeError('no units per em');
  return {
    unitsPerEm, ascender: hhea.getInt16(4), descender: hhea.getInt16(6),
    advance: gid => hmtx.getUint16(Math.min(gid, metrics - 1) * 4),
  };
}

// The font of the outlines at the size of their grid, undefined where they lie on no grid.
export function outlineFont(outlines: Outlines, cmap: Cmap): PixelFont | undefined {
  const size = gridSize(outlines);
  if (size === undefined) return undefined;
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

// The smallest size from 6 to 32 at which at least 99% of the coordinates of the points of all glyphs lie within
// 0.02 px of a whole pixel (m7 Call 3).
function gridSize(outlines: Outlines): number | undefined {
  // For each size, how many coordinates lie on its grid.
  const on = new Array<number>(27).fill(0);
  let all = 0, parts = 0;
  const count = (v: number, times: number) => {
    for (let size = 6; size <= 32; size++) {
      const q = v * size / outlines.unitsPerEm;
      if (Math.abs(q - Math.round(q)) <= 0.02) on[size - 6] += times;
    }
    all += times;
  };
  // The outlines of a pixel font have a few coordinates millions of times, so how often each whole number of 16 bits occurs
  // is counted first, and each is held against the sizes once.
  const often = new Uint32Array(0x10000);
  const see = (v: number) => {
    const at = v + 0x8000;
    if (Number.isInteger(at) && at >= 0 && at < often.length) often[at]++;
    else count(v, 1);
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
        see(q.x);
        see(q.y);
      }
    }
  }
  often.forEach((times, at) => {
    if (times > 0) count(at - 0x8000, times);
  });
  if (all === 0) return undefined;
  const size = on.findIndex(n => n >= all * 0.99);
  return size < 0 ? undefined : size + 6;
}

// Contours to closed polygons in pixels, y up. An implied on-curve point lies midway between two quadratic control
// points; each curve is cut into 8 lines, plenty at the sizes of pixel fonts.
function flatten(contours: Point[][], scale: number): Polygon[] {
  const polygons: Polygon[] = [];
  for (const contour of contours) {
    if (contour.length < 2) continue;
    const points = contour.map((q): Point => ({ x: q.x * scale, y: q.y * scale, kind: q.kind }));
    let first = points.findIndex(q => q.kind === 'on');
    if (first < 0) {
      const last = points[points.length - 1];
      points.unshift({ x: (points[0].x + last.x) / 2, y: (points[0].y + last.y) / 2, kind: 'on' });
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
    const cubicTo = (c: Point, d: Point, { x, y }: Point) => {
      const [x0, y0] = polygon[polygon.length - 1];
      for (let t = 1; t <= 8; t++) {
        const u = t / 8, v = 1 - u, of = (p0: number, p1: number, p2: number, p3: number) =>
          v * v * v * p0 + 3 * v * v * u * p1 + 3 * v * u * u * p2 + u * u * u * p3;
        polygon.push([of(x0, c.x, d.x, x), of(y0, c.y, d.y, y)]);
      }
    };
    let control: Point | undefined;
    for (let i = 1; i < sequence.length; i++) {
      const q = sequence[i];
      if (q.kind === 'cubic') {
        cubicTo(q, sequence[i + 1], sequence[i + 2]);
        i += 2;
      } else if (q.kind === 'on') {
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
