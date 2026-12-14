// CFF outlines (m7 flow Call 14): the INDEXes and DICTs of the table, for a font of CIDs its font DICTs and FDSelect, and
// Type 2 charstrings (Adobe Technical Notes 5176 and 5177). The units to the em are those of head, which FontMatrix only
// repeats, and a glyph's advance is that of hmtx.
import { hold, readMetrics } from './outlines';
import type { Held, Outlines, Point } from './outlines';
import type { Tables } from './sfnt';

// The outlines of CFF, undefined where the font has none.
export function cffOutlines(tables: Tables): Outlines | 'unreadable' | undefined {
  const cff = tables.get('CFF ');
  if (!cff) return undefined;
  try {
    return readOutlines(tables, cff);
  } catch {
    return 'unreadable';
  }
}

// Bytes of the table, end exclusive.
interface Span { start: number; end: number }

// The table read from a place on.
class Cursor {
  constructor(private readonly cff: DataView, public at: number) {}
  byte(): number {
    return this.cff.getUint8(this.at++);
  }
  int32(): number {
    this.at += 4;
    return this.cff.getInt32(this.at - 4);
  }
  // The whole number whose first byte was b, which DICTs and charstrings write in the same forms.
  whole(b: number): number {
    if (b === 28) {
      this.at += 2;
      return this.cff.getInt16(this.at - 2);
    }
    if (b < 247) return b - 139;
    if (b < 251) return (b - 247) * 256 + this.byte() + 108;
    return (251 - b) * 256 - this.byte() - 108;
  }
}

// The objects of an INDEX, and the place of the byte after it. at throws where there is no such object.
interface Index { count: number; end: number; at(i: number): Span }

function readIndex(cff: DataView, start: number): Index {
  // An INDEX without objects is its count alone.
  const count = cff.getUint16(start), size = count > 0 ? cff.getUint8(start + 2) : 1;
  if (size < 1 || size > 4) throw new RangeError('an INDEX with offsets of another size');
  // The offsets count from the byte before the objects.
  const base = start + 2 + (count + 1) * size;
  const offset = (i: number) => {
    let value = 0;
    for (let k = 0; k < size; k++) value = value * 256 + cff.getUint8(start + 3 + i * size + k);
    return value;
  };
  return {
    count, end: count > 0 ? base + offset(count) : start + 2,
    at: i => {
      if (!Number.isInteger(i) || i < 0 || i >= count) throw new RangeError('no such object in an INDEX');
      const span = { start: base + offset(i), end: base + offset(i + 1) };
      if (span.end < span.start) throw new RangeError('the offsets of an INDEX out of order');
      return span;
    },
  };
}

// A subroutine, whose number is counted from a bias that its INDEX's count gives (5177, 4.7).
function subroutine(subrs: Index | undefined, number: number): Span {
  if (!subrs) throw new RangeError('a font without such subroutines');
  return subrs.at(number + (subrs.count < 1240 ? 107 : subrs.count < 33900 ? 1131 : 32768));
}

// The operators of DICTs that are read. The two bytes of an operator with an escape make one number.
const CHARSET = 15, CHAR_STRINGS = 17, PRIVATE = 18, SUBRS = 19, FD_ARRAY = 12 << 8 | 36, FD_SELECT = 12 << 8 | 37;
type Dict = ReadonlyMap<number, number[]>;

// The operands of each operator of a DICT. Its bytes count as parts, so that damaged ones cannot make it long.
function readDict(cff: DataView, { start, end }: Span, held: Held): Dict {
  hold(held, end - start);
  const dict = new Map<number, number[]>(), from = new Cursor(cff, start);
  let operands: number[] = [];
  while (from.at < end) {
    const b = from.byte();
    if (b < 22) {
      dict.set(b === 12 ? b << 8 | from.byte() : b, operands);
      operands = [];
    } else if (b === 29) operands.push(from.int32());
    else if (b === 30) {
      // A real number, of which none of the operators read here has one, ends with a half byte of f.
      for (let digits = 0; from.at < end && (digits & 15) !== 15;) digits = from.byte();
      operands.push(0);
    } else operands.push(from.whole(b));
  }
  return dict;
}

// The font DICT of each glyph of a font of CIDs: format 0 gives it glyph by glyph, format 3 by runs of glyphs.
function readSelect(cff: DataView, start: number): (gid: number) => number {
  const format = cff.getUint8(start);
  if (format === 0) return gid => cff.getUint8(start + 1 + gid);
  if (format !== 3) throw new RangeError('another format of FDSelect');
  const runs = cff.getUint16(start + 1);
  return gid => {
    // The last run that starts at the glyph or before it.
    let lo = 0, hi = runs - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (cff.getUint16(start + 3 + mid * 3) <= gid) lo = mid;
      else hi = mid - 1;
    }
    return cff.getUint8(start + 5 + lo * 3);
  };
}

// The codes of StandardEncoding that have a character, in runs. Their characters are the strings from 1 on that every
// CFF font knows, in this order (5176, Appendices A and B).
const STANDARD: readonly (readonly [number, number])[] = [[32, 126], [161, 175], [177, 180], [182, 189], [191, 191], [193, 200], [202, 203],
  [205, 208], [225, 225], [227, 227], [232, 235], [241, 241], [245, 245], [248, 251]];

function standardString(code: number): number {
  let string = 1;
  for (const [first, last] of STANDARD) {
    if (code >= first && code <= last) return string + code - first;
    string += last - first + 1;
  }
  throw new RangeError('no character of StandardEncoding');
}

// The operators of Type 2 charstrings by their byte, and those after the escape 12 by the next one (5177, Appendix A).
// Those of arithmetic, storage and conditions are not read: a glyph with one is left out, as a damaged one is.
const OPERATORS = {
  1: 'hstem', 3: 'vstem', 4: 'vmoveto', 5: 'rlineto', 6: 'hlineto', 7: 'vlineto', 8: 'rrcurveto', 10: 'callsubr', 11: 'return', 14: 'endchar',
  18: 'hstemhm', 19: 'hintmask', 20: 'cntrmask', 21: 'rmoveto', 22: 'hmoveto', 23: 'vstemhm', 24: 'rcurveline', 25: 'rlinecurve',
  26: 'vvcurveto', 27: 'hhcurveto', 29: 'callgsubr', 30: 'vhcurveto', 31: 'hvcurveto',
} as const;
const ESCAPED = { 0: 'dotsection', 34: 'hflex', 35: 'flex', 36: 'hflex1', 37: 'flex1' } as const;
type Operators = Readonly<Record<number, typeof OPERATORS[keyof typeof OPERATORS] | typeof ESCAPED[keyof typeof ESCAPED] | undefined>>;

// What the charstrings of a font are run with: its subroutines, the local ones by glyph, and the glyph of a code of
// StandardEncoding.
interface Font {
  cff: DataView;
  charstrings: Index;
  globals: Index;
  locals(gid: number): Index | undefined;
  standardGlyph(code: number, held: Held): number;
}

function readOutlines(tables: Tables, cff: DataView): Outlines {
  if (cff.getUint8(0) !== 1) throw new RangeError('another version of CFF');
  const names = readIndex(cff, cff.getUint8(2)), tops = readIndex(cff, names.end), strings = readIndex(cff, tops.end);
  const globals = readIndex(cff, strings.end), inDicts = { parts: 0 };
  const top = readDict(cff, tops.at(0), inDicts);
  const offsetOf = (operator: number): number => {
    const offset = top.get(operator)?.[0];
    if (offset === undefined) throw new RangeError('an offset missing in the Top DICT');
    return offset;
  };
  const charstrings = readIndex(cff, offsetOf(CHAR_STRINGS));

  // The local subroutines of a DICT, counted from the start of its Private DICT.
  const localsOf = (dict: Dict): Index | undefined => {
    const [size, start] = dict.get(PRIVATE) ?? [0, 0];
    const subrs = readDict(cff, { start, end: start + size }, inDicts).get(SUBRS)?.[0];
    return subrs === undefined ? undefined : readIndex(cff, start + subrs);
  };
  // FDSelect names a font DICT in one byte.
  const fonts = top.has(FD_ARRAY) ? readIndex(cff, offsetOf(FD_ARRAY)) : undefined;
  const dicts = fonts ? Array.from({ length: Math.min(fonts.count, 256) }, (_, i) => readDict(cff, fonts.at(i), inDicts)) : [top];
  const locals = dicts.map(localsOf), select = top.has(FD_SELECT) ? readSelect(cff, offsetOf(FD_SELECT)) : () => 0;

  // Found by its name in the charset. ISOAdobe, which is 0, has the glyphs in the order of the strings; 1 and 2 stand for
  // two sets without letters.
  const standardGlyph = (code: number, held: Held): number => {
    const string = standardString(code), charset = top.get(CHARSET)?.[0] ?? 0;
    if (charset === 0) return string;
    const format = charset > 2 ? cff.getUint8(charset) : 3;
    for (let gid = 1, at = charset + 1; format < 3 && gid < charstrings.count; at += 2 + format) {
      hold(held, 1);
      const first = cff.getUint16(at), more = format === 0 ? 0 : format === 1 ? cff.getUint8(at + 2) : cff.getUint16(at + 2);
      if (string >= first && string <= first + more) return gid + string - first;
      gid += more + 1;
    }
    throw new RangeError('no glyph of that name');
  };

  const font: Font = { cff, charstrings, globals, locals: gid => locals[select(gid)], standardGlyph };
  return { ...readMetrics(tables), numGlyphs: charstrings.count, contours: (gid, held = { parts: 0 }) => contours(font, gid, held) };
}

// The contours of a glyph in font units. The bytes of its charstring and of each subroutine that it calls count as parts.
function contours({ cff, charstrings, globals, locals, standardGlyph }: Font, gid: number, held: Held): Point[][] {
  const out: Point[][] = [], stack: number[] = [], subrs = locals(gid);
  let contour: Point[] | undefined, x = 0, y = 0, stems = 0;

  const move = (dx: number, dy: number) => {
    x += dx;
    y += dy;
    contour = undefined;
  };
  // A point of the path, given by the way from the one before it.
  const to = (dx: number, dy: number, kind: Point['kind'] = 'on') => {
    if (!contour) out.push(contour = [{ x, y, kind: 'on' }]);
    x += dx;
    y += dy;
    contour.push({ x, y, kind });
  };
  // Some fonts write straight edges as curves, with control points anywhere on them. Such a curve is a line, or its
  // control points would hide the pixel grid.
  const curve = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
    const dx = ax + bx + cx, dy = ay + by + cy;
    if ((dx !== 0 || dy !== 0) && ax * dy === ay * dx && cx * dy === cy * dx) {
      to(dx, dy);
      return;
    }
    to(ax, ay, 'cubic');
    to(bx, by, 'cubic');
    to(cx, cy);
  };
  const curveAt = (i: number) => curve(stack[i], stack[i + 1], stack[i + 2], stack[i + 3], stack[i + 4], stack[i + 5]);
  // The operands of an operator that takes a fixed count of them. They are the last ones, since the width of the glyph
  // can stand before those of the first operator.
  const last = (count: number): number[] => {
    if (stack.length < count) throw new RangeError('an operator without its operands');
    return stack.slice(-count);
  };

  const draw = (charstring: number, fromX: number, fromY: number, depth: number) => {
    stack.length = 0;
    stems = 0;
    x = fromX;
    y = fromY;
    contour = undefined;
    run(charstrings.at(charstring), depth);
  };

  // Runs a charstring or a subroutine; true where endchar has ended the glyph. Subroutines nest 10 deep at most (5177,
  // Appendix B).
  const run = ({ start, end }: Span, depth: number): boolean => {
    if (depth > 10) throw new RangeError('subroutines nested too deep');
    hold(held, end - start);
    const from = new Cursor(cff, start);
    while (from.at < end) {
      const b = from.byte(), n = stack.length;
      if (b === 28 || b > 31) {
        stack.push(b === 255 ? from.int32() / 65536 : from.whole(b));
        continue;
      }
      const operator = b === 12 ? (ESCAPED as Operators)[from.byte()] : (OPERATORS as Operators)[b];
      switch (operator) {
        case 'hstem': case 'vstem': case 'hstemhm': case 'vstemhm':
          stems += n >> 1;
          break;
        case 'hintmask': case 'cntrmask':
          // Numbers left before a mask are vertical stems without their operator; the mask has a bit for each stem.
          stems += n >> 1;
          from.at += (stems + 7) >> 3;
          break;
        case 'rmoveto': {
          const [dx, dy] = last(2);
          move(dx, dy);
          break;
        }
        case 'hmoveto':
          move(last(1)[0], 0);
          break;
        case 'vmoveto':
          move(0, last(1)[0]);
          break;
        case 'rlineto':
          for (let i = 0; i + 2 <= n; i += 2) to(stack[i], stack[i + 1]);
          break;
        case 'hlineto': case 'vlineto':
          for (let i = 0; i < n; i++) {
            if ((i % 2 === 0) === (operator === 'hlineto')) to(stack[i], 0);
            else to(0, stack[i]);
          }
          break;
        case 'rrcurveto':
          for (let i = 0; i + 6 <= n; i += 6) curveAt(i);
          break;
        case 'rcurveline': {
          let i = 0;
          for (; i + 8 <= n; i += 6) curveAt(i);
          if (i + 2 <= n) to(stack[i], stack[i + 1]);
          break;
        }
        case 'rlinecurve': {
          let i = 0;
          for (; i + 8 <= n; i += 2) to(stack[i], stack[i + 1]);
          if (i + 6 <= n) curveAt(i);
          break;
        }
        case 'hhcurveto': case 'vvcurveto': {
          // Curves that start and end along one axis; with an odd count the first number is the way off it at the start.
          let off = n % 2 ? stack[0] : 0;
          for (let i = n % 2; i + 4 <= n; i += 4, off = 0) {
            if (operator === 'hhcurveto') curve(stack[i], off, stack[i + 1], stack[i + 2], stack[i + 3], 0);
            else curve(off, stack[i], stack[i + 1], stack[i + 2], 0, stack[i + 3]);
          }
          break;
        }
        case 'hvcurveto': case 'vhcurveto':
          // Curves that start along one axis and end along the other by turns; a fifth number at the last one is the way
          // off it at the end.
          for (let i = 0, across = operator === 'hvcurveto'; i + 4 <= n; i += 4, across = !across) {
            const off = n - i === 5 ? stack[i + 4] : 0;
            if (across) curve(stack[i], 0, stack[i + 1], stack[i + 2], off, stack[i + 3]);
            else curve(0, stack[i], stack[i + 1], stack[i + 2], stack[i + 3], off);
          }
          break;
        case 'flex':
          // The last of its 13 numbers says from what size on the curves show, and is passed over.
          last(13);
          curveAt(0);
          curveAt(6);
          break;
        case 'hflex': {
          const [ax, bx, by, cx, dx, ex, fx] = last(7);
          curve(ax, 0, bx, by, cx, 0);
          curve(dx, 0, ex, -by, fx, 0);
          break;
        }
        case 'hflex1': {
          const [ax, ay, bx, by, cx, dx, ex, ey, fx] = last(9);
          curve(ax, ay, bx, by, cx, 0);
          curve(dx, 0, ex, ey, fx, -(ay + by + ey));
          break;
        }
        case 'flex1': {
          // The last number goes along the longer side of the whole; across it the end lies level with the start.
          const [ax, ay, bx, by, cx, cy, dx, dy, ex, ey, f] = last(11);
          const wide = ax + bx + cx + dx + ex, high = ay + by + cy + dy + ey;
          curve(ax, ay, bx, by, cx, cy);
          if (Math.abs(wide) > Math.abs(high)) curve(dx, dy, ex, ey, f, -high);
          else curve(dx, dy, ex, ey, -wide, f);
          break;
        }
        case 'dotsection':
          break;
        case 'callsubr': case 'callgsubr': {
          const [number] = last(1);
          stack.pop();
          if (run(subroutine(operator === 'callsubr' ? subrs : globals, number), depth + 1)) return true;
          // What numbers are left are for the operators that follow.
          continue;
        }
        case 'return':
          return false;
        case 'endchar':
          // With four numbers, an older way to write an accented letter: two glyphs by their codes in StandardEncoding,
          // the second moved (5177, Appendix C).
          if (n >= 4) {
            const [dx, dy, base, accent] = last(4);
            draw(standardGlyph(base, held), 0, 0, depth + 1);
            draw(standardGlyph(accent, held), dx, dy, depth + 1);
          }
          return true;
        default:
          throw new RangeError('an operator that is not read');
      }
      stack.length = 0;
    }
    return false;
  };

  draw(gid, 0, 0, 0);
  return out;
}
