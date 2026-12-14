// What TrueType and CFF outlines share (m7 Call 3, m7 flow Call 14): the numbers of head, hhea and hmtx, the size of the
// font by the pixel grid that its points lie on, and its glyphs, rastered at that size by sampling the centre of each
// pixel with the non-zero winding rule.
import type { Glyph, PixelFont } from './font';
import { tableOf } from './sfnt';
import type { Tables } from './sfnt';
import type { Cmap } from './truetype';

// A point of a contour in font units, y up: on the curve, or a control point of it. Quadratic ones are TrueType's, where
// a point on the curve midway between two of them can be left out; cubic ones are CFF's and come in pairs.
export interface Point { x: number; y: number; kind: 'on' | 'quadratic' | 'cubic' }

// The parts that one glyph may hold, those of its components and subroutines included: points, contours and components in
// TrueType, where maxp counts up to 65,535 of each, and the bytes of charstrings in CFF, which are 65,535 long at most. A
// glyph of more is damaged data.
const GLYPH_PARTS = 3 * 0xffff;
// The parts that are read of all glyphs together, for the sample of the grid and again for the glyphs that are asked for, so
// that a damaged font cannot make either long; a pixel font of 60,000 glyphs holds about 5 million.
const FONT_PARTS = 1 << 24;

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
  // The parts of the glyphs drawn so far. readFont asks for each once, so that no glyph counts twice.
  let drawn = 0;
  return {
    size, ascent, descent,
    // Only the glyph's cell is rastered: cell cuts the ink outside it, and a damaged outline far outside cannot make the
    // rastering long.
    glyph: codePoint => {
      const gid = cmap(codePoint), held = { parts: 0 };
      if (gid <= 0 || gid >= outlines.numGlyphs || drawn > FONT_PARTS) return undefined;
      try {
        const advance = pixels(outlines.advance(gid) * scale);
        return glyphOf(advance, rasterise(outlines.contours(gid, held), scale, { right: Math.min(advance, 32), bottom: 0 - descent, top: ascent }));
      } catch {
        return undefined;
      } finally {
        drawn += held.parts;
      }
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
  for (let gid = 0; gid < outlines.numGlyphs && parts <= FONT_PARTS; gid++) {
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

// Gives the lines of a closed contour in pixels, y up, each from the end of the one before. An implied on-curve point lies
// midway between two quadratic control points; each curve is cut into 8 lines, plenty at the sizes of pixel fonts.
function follow(contour: Point[], scale: number, line: (x0: number, y0: number, x1: number, y1: number) => void): void {
  const points = contour.map((q): Point => ({ x: q.x * scale, y: q.y * scale, kind: q.kind }));
  let first = points.findIndex(q => q.kind === 'on');
  if (first < 0) {
    const last = points[points.length - 1];
    points.unshift({ x: (points[0].x + last.x) / 2, y: (points[0].y + last.y) / 2, kind: 'on' });
    first = 0;
  }
  const sequence = [...points.slice(first), ...points.slice(0, first), points[first]];
  let { x, y } = sequence[0];
  const lineTo = (toX: number, toY: number) => {
    line(x, y, toX, toY);
    x = toX;
    y = toY;
  };
  const curveTo = (c: Point, toX: number, toY: number) => {
    const x0 = x, y0 = y;
    for (let t = 1; t <= 8; t++) {
      const u = t / 8, v = 1 - u;
      lineTo(v * v * x0 + 2 * v * u * c.x + u * u * toX, v * v * y0 + 2 * v * u * c.y + u * u * toY);
    }
  };
  const cubicTo = (c: Point, d: Point, to: Point) => {
    const x0 = x, y0 = y;
    for (let t = 1; t <= 8; t++) {
      const u = t / 8, v = 1 - u, w0 = v * v * v, w1 = 3 * v * v * u, w2 = 3 * v * u * u, w3 = u * u * u;
      lineTo(w0 * x0 + w1 * c.x + w2 * d.x + w3 * to.x, w0 * y0 + w1 * c.y + w2 * d.y + w3 * to.y);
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
      else lineTo(q.x, q.y);
      control = undefined;
    } else if (control) {
      curveTo(control, (control.x + q.x) / 2, (control.y + q.y) / 2);
      control = q;
    } else control = q;
  }
}

// Columns from 0 to right and rows from bottom to top, rows counted up from the baseline (the row just above it is 0).
interface Window { right: number; bottom: number; top: number }

// The ink pixels [column, row] of the contours within the window: those whose centre lies inside by the non-zero winding
// rule.
function rasterise(contours: Point[][], scale: number, { right, bottom, top }: Window): [number, number][] {
  // How much the winding changes at each pixel of each row, from the one on its left.
  const turns = Array.from({ length: top - bottom }, () => new Array<number>(right).fill(0));
  // A line upwards crosses the rows whose centre lies between its ends, the lower one included. The winding changes at the
  // first pixel whose centre lies right of it.
  const cross = (x0: number, y0: number, x1: number, y1: number, turn: number) => {
    for (let row = Math.max(Math.floor(y0 - 0.5), bottom); row < top && row + 0.5 < y1; row++) {
      // The difference above is rounded, so only the centre itself tells whether the line starts under it.
      if (row + 0.5 < y0) continue;
      const column = Math.max(Math.floor(x0 + (row + 0.5 - y0) * (x1 - x0) / (y1 - y0) - 0.5) + 1, 0);
      if (column < right) turns[row - bottom][column] += turn;
    }
  };
  for (const contour of contours) {
    if (contour.length < 2) continue;
    follow(contour, scale, (x0, y0, x1, y1) => {
      if (y0 < y1) cross(x0, y0, x1, y1, 1);
      else cross(x1, y1, x0, y0, -1);
    });
  }
  const ink: [number, number][] = [];
  turns.forEach((row, j) => {
    let wind = 0;
    row.forEach((turn, i) => {
      wind += turn;
      if (wind !== 0) ink.push([i, bottom + j]);
    });
  });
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
