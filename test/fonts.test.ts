import * as assert from 'assert';
import * as fs from 'fs';
import * as zlib from 'zlib';
import { cffOutlines } from '../src/text/cff';
import { cell, FontRefusal, PixelFont, readFont, Unpack } from '../src/text/font';
import type { Outlines } from '../src/text/outlines';
import { readTables, Tables } from '../src/text/sfnt';
import { glyfOutlines } from '../src/text/truetype';
import { readWoff2 } from '../src/text/woff2';
import { ascii, storedTables, uint16, uint32, woff2File } from './fontHelpers';
import { fixture, randomOf, unpack } from './helpers';

const fileOf = (name: string) => new Uint8Array(fs.readFileSync(fixture(`text/${name}`)));
const read = (bytes: Uint8Array) => readFont(bytes, unpack);

function fontOf(bytes: Uint8Array): PixelFont {
  const font = read(bytes);
  if ('refusal' in font) throw new Error(`refused as ${font.refusal}`);
  return font;
}

function refusalOf(bytes: Uint8Array): FontRefusal | undefined {
  const font = read(bytes);
  return 'refusal' in font ? font.refusal : undefined;
}

// The code points of the glyphs of a BDF fixture.
const codesOf = (name: string) => fs.readFileSync(fixture(`text/${name}`), 'latin1').split('\n')
  .filter(line => line.startsWith('ENCODING ')).map(line => Number(line.slice(9)));

// The cell of each glyph, undefined where the font has no glyph.
const cellsOf = (font: PixelFont, codes: number[]) => codes.map(code => {
  const glyph = font.glyph(code);
  return glyph && cell(font, glyph);
});

interface BdfGlyph { code: number; advance: number; box: [number, number, number, number]; rows: string[] }

// A BDF file of the given header lines and glyphs, the rows of BITMAP in hex.
function bdf(header: string[], glyphs: BdfGlyph[]): Uint8Array {
  const lines = ['STARTFONT 2.1', ...header, `CHARS ${glyphs.length}`];
  for (const g of glyphs) {
    lines.push(`STARTCHAR U+${g.code}`, `ENCODING ${g.code}`, 'SWIDTH 500 0', `DWIDTH ${g.advance} 0`, `BBX ${g.box.join(' ')}`, 'BITMAP', ...g.rows, 'ENDCHAR');
  }
  lines.push('ENDFONT', '');
  return new TextEncoder().encode(lines.join('\n'));
}

const HEADER = ['FONTBOUNDINGBOX 8 8 0 -1', 'STARTPROPERTIES 3', 'PIXEL_SIZE 8', 'FONT_ASCENT 7', 'FONT_DESCENT 1', 'ENDPROPERTIES'];
const A: BdfGlyph = { code: 65, advance: 5, box: [4, 2, 0, 0], rows: ['E0', '80'] };

// The place of a table's record in the directory of a TrueType file, and the table's offset.
function tableOf(bytes: Uint8Array, tag: string): { record: number; offset: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < view.getUint16(4); i++) {
    const record = 12 + i * 16;
    if (String.fromCharCode(...bytes.subarray(record, record + 4)) === tag) return { record, offset: view.getUint32(record + 8) };
  }
  throw new Error(`no table ${tag}`);
}

// A TrueType file of the given tables, or an OpenType one with the flavor OTTO.
function sfnt(tables: Record<string, Uint8Array>, flavor = 0x00010000): Uint8Array {
  const tags = Object.keys(tables).sort();
  let length = 12 + tags.length * 16;
  const offsets = tags.map(tag => {
    const at = length;
    length += Math.ceil(tables[tag].length / 4) * 4;
    return at;
  });
  const bytes = new Uint8Array(length), view = new DataView(bytes.buffer);
  view.setUint32(0, flavor);
  view.setUint16(4, tags.length);
  tags.forEach((tag, i) => {
    const record = 12 + i * 16;
    bytes.set([...tag].map(c => c.charCodeAt(0)), record);
    view.setUint32(record + 8, offsets[i]);
    view.setUint32(record + 12, tables[tag].length);
    bytes.set(tables[tag], offsets[i]);
  });
  return bytes;
}

// The tables of a font at 1,000 units to the em whatever its outlines are: so many glyphs, each of that advance, and a
// cmap that maps the characters from A on to as many glyphs from 1 on as mapped says.
function commonTables(glyphs: number, advance: number, mapped: number): Record<string, Uint8Array> {
  const table = (length: number): [Uint8Array, DataView] => {
    const bytes = new Uint8Array(length);
    return [bytes, new DataView(bytes.buffer)];
  };
  const [head, headView] = table(54), [hhea, hheaView] = table(36), [maxp, maxpView] = table(6), [hmtx, hmtxView] = table(4);
  headView.setUint16(18, 1000);
  headView.setInt16(50, 1);
  hheaView.setInt16(4, 800);
  hheaView.setInt16(6, -200);
  hheaView.setUint16(34, 1);
  maxpView.setUint32(0, 0x00005000);
  maxpView.setUint16(4, glyphs);
  hmtxView.setUint16(0, advance);
  // One subtable of format 12 with one group.
  const [cmap, cmapView] = table(40);
  cmapView.setUint16(2, 1);
  cmapView.setUint16(4, 3);
  cmapView.setUint16(6, 10);
  cmapView.setUint32(8, 12);
  cmapView.setUint16(12, 12);
  cmapView.setUint32(16, 28);
  cmapView.setUint32(24, 1);
  cmapView.setUint32(28, 65);
  cmapView.setUint32(32, 64 + mapped);
  cmapView.setUint32(36, 1);
  return { head, hhea, maxp, hmtx, cmap };
}

// A TrueType font at 1,000 units to the em whose glyph g + 1 is one contour of the points glyphs[g] ([x0, y0, x1, y1, ...]),
// those of the numbers off[g] off the curve and the others on it. Its cmap maps no character, or with off A to glyph 1, B to
// glyph 2 and so on.
function outlineFile(glyphs: number[][], off?: number[][]): Uint8Array {
  const glyf = new Uint8Array(glyphs.reduce((sum, points) => sum + 14 + points.length * 2.5, 0)), glyfView = new DataView(glyf.buffer);
  const loca = new Uint8Array((glyphs.length + 2) * 4), locaView = new DataView(loca.buffer);
  let p = 0;
  glyphs.forEach((points, g) => {
    locaView.setUint32((g + 1) * 4, p);
    const n = points.length / 2;
    glyfView.setInt16(p, 1);
    glyfView.setUint16(p + 10, n - 1);
    p += 14;
    glyf.fill(1, p, p + n);
    for (const k of off?.[g] ?? []) glyf[p + k] = 0;
    p += n;
    for (const axis of [0, 1]) {
      for (let k = 0; k < n; k++, p += 2) glyfView.setInt16(p, points[k * 2 + axis] - (k ? points[k * 2 - 2 + axis] : 0));
    }
  });
  locaView.setUint32((glyphs.length + 1) * 4, p);
  return sfnt({ ...commonTables(glyphs.length + 1, off ? 1000 : 500, off ? glyphs.length : 0), loca, glyf });
}

// n points on the grid of 10 px at 1,000 units to the em, many of them off the grids of 6 to 9 px.
const onGrid = (n: number) => Array.from({ length: n * 2 }, (_, k) => (k % 2 ? (k * 7) % 13 : (k * 3) % 11) * 100);

// sample-12.bitmap.ttf with its EBLC rebuilt at the end of the file to hold the given strikes, each a copy of its one
// strike of 12 px with another ppem, ascent and bit depth.
function strikeFile(strikes: { ppem: number; ascent: number; depth: number }[]): Uint8Array {
  const font = fileOf('sample-12.bitmap.ttf'), { record, offset } = tableOf(font, 'EBLC');
  const length = new DataView(font.buffer).getUint32(record + 12), more = (strikes.length - 1) * 48;
  assert.equal(new DataView(font.buffer).getUint32(offset + 4), 1);
  const eblc = new Uint8Array(length + more), view = new DataView(eblc.buffer);
  eblc.set(font.subarray(offset, offset + 8));
  view.setUint32(4, strikes.length);
  strikes.forEach((strike, i) => {
    const at = 8 + i * 48;
    eblc.set(font.subarray(offset + 8, offset + 56), at);
    view.setUint32(at, view.getUint32(at) + more);
    view.setInt8(at + 16, strike.ascent);
    eblc[at + 44] = eblc[at + 45] = strike.ppem;
    eblc[at + 46] = strike.depth;
  });
  eblc.set(font.subarray(offset + 56, offset + length), 8 + strikes.length * 48);
  return withTable(font, record, eblc);
}

// A TrueType file with another table in the place of the one at that record, which stands at the end of the file.
function withTable(font: Uint8Array, record: number, table: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(font.length + table.length);
  bytes.set(font);
  bytes.set(table, font.length);
  new DataView(bytes.buffer).setUint32(record + 8, font.length);
  new DataView(bytes.buffer).setUint32(record + 12, table.length);
  return bytes;
}

const hexBytes = (text: string) => (text.match(/../g) ?? []).map(pair => parseInt(pair, 16));

// The operators of Type 2 charstrings (Technical Note 5177, Appendix A).
const OPERATORS: Record<string, number[]> = {
  hstem: [1], vstem: [3], vmoveto: [4], rlineto: [5], hlineto: [6], vlineto: [7], rrcurveto: [8], callsubr: [10], return: [11], endchar: [14],
  hstemhm: [18], hintmask: [19], cntrmask: [20], rmoveto: [21], hmoveto: [22], vstemhm: [23], rcurveline: [24], rlinecurve: [25],
  vvcurveto: [26], hhcurveto: [27], callgsubr: [29], vhcurveto: [30], hvcurveto: [31], dotsection: [12, 0], hflex: [12, 34], flex: [12, 35],
  hflex1: [12, 36], flex1: [12, 37],
};

// The bytes of a charstring written in words: the names of its operators, its numbers, and bytes as they are in hex
// after a #, as those of a mask.
const charstring = (text: string): number[] => text.split(' ').flatMap(word =>
  OPERATORS[word] ?? (word.startsWith('#') ? hexBytes(word.slice(1)) : [28, ...uint16(Number(word))]));

// An INDEX of a CFF table, with offsets of 4 bytes or more.
function index(objects: number[][], size = 4): number[] {
  if (objects.length === 0) return [0, 0];
  let end = 1;
  const offsets = [end, ...objects.map(object => end += object.length)];
  return [...uint16(objects.length), size, ...offsets.flatMap(v => [...new Array(size - 4).fill(0), ...uint32(v)]), ...objects.flat()];
}

// An entry of a DICT, each number of it in 5 bytes.
const entry = (operator: number[], ...operands: number[]) => [...operands.flatMap(v => [29, ...uint32(v)]), ...operator];

// glyphs: the charstrings, that of .notdef first; locals: the local subroutines of each font DICT; select: FDSelect,
// which makes it a font of CIDs; offsetSize: the bytes of an offset in the INDEX of the global subroutines; top, own: what
// the Top DICT and each Private DICT start with.
interface CffFont {
  glyphs: number[][]; globals?: number[][]; locals?: number[][][]; select?: number[]; charset?: number[]; offsetSize?: number; top?: number[]; own?: number[];
}

function cffTable({ glyphs, globals = [], locals = [[]], select, charset, offsetSize, top: first = [], own: ahead = [] }: CffFont): Uint8Array {
  // The tables that the DICTs name by their offset come last; what comes before them is as long whatever the offsets are.
  const build = (start: number): [number[], number[]] => {
    const rest: number[] = [];
    const put = (bytes: number[]) => {
      const at = start + rest.length;
      for (const b of bytes) rest.push(b);
      return at;
    };
    const charstrings = entry([17], put(index(glyphs)));
    const privates = locals.map(subrs => {
      const own = [...ahead, ...(subrs.length > 0 ? entry([19], ahead.length + 6) : [])];
      return entry([18], own.length, put([...own, ...index(subrs)]));
    });
    const top = select === undefined ? [...first, ...charstrings, ...privates[0]]
      : [...entry([12, 30], 0, 0, 0), ...first, ...charstrings, ...entry([12, 36], put(index(privates))), ...entry([12, 37], put(select))];
    if (charset) top.push(...entry([15], put(charset)));
    return [[1, 0, 4, 4, ...index([ascii('Test')]), ...index([top]), ...index([]), ...index(globals, offsetSize)], rest];
  };
  return Uint8Array.from(build(build(0)[0].length).flat());
}

// An OpenType font of CFF outlines at 1,000 units to the em whose glyph 1 is A, glyph 2 B and so on.
const cffFile = (font: CffFont, advance = 1000) =>
  sfnt({ ...commonTables(font.glyphs.length, advance, font.glyphs.length - 1), 'CFF ': cffTable(font) }, 0x4f54544f);

function outlinesOf(outlines: Outlines | 'unreadable' | undefined): Outlines {
  if (typeof outlines !== 'object') throw new Error('no outlines');
  return outlines;
}

// The contours of a glyph, each point as [x, y, kind].
const pointsOf = (outlines: Outlines, gid = 1) => outlines.contours(gid).map(contour => contour.map(q => [q.x, q.y, q.kind]));
const cffPoints = (text: string, font: Omit<CffFont, 'glyphs'> = {}) =>
  pointsOf(outlinesOf(cffOutlines(readTables(cffFile({ ...font, glyphs: [charstring('endchar'), charstring(text)] }), unpack.inflate) as Tables)));

// A WOFF 1 file of the tables of a TrueType or an OpenType file, each deflated.
function woffOf(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset), count = view.getUint16(4);
  const records = Array.from({ length: count }, (_, i) => 12 + i * 16).map(record => {
    const offset = view.getUint32(record + 8), length = view.getUint32(record + 12);
    return { tag: bytes.subarray(record, record + 4), length, stored: zlib.deflateSync(bytes.subarray(offset, offset + length)) };
  });
  let at = 44 + count * 20;
  const directory = records.flatMap(({ tag, length, stored }) => {
    const deflated = stored.length < length;
    const record = [...tag, ...uint32(at), ...uint32(deflated ? stored.length : length), ...uint32(length), 0, 0, 0, 0];
    at += deflated ? stored.length : length;
    return record;
  });
  const data = records.flatMap(({ length, stored }) => [...(stored.length < length ? stored : zlib.inflateSync(stored))]);
  return Uint8Array.from([...ascii('wOFF'), ...bytes.subarray(0, 4), ...uint32(at), ...uint16(count), ...new Array(30).fill(0), ...directory, ...data]);
}

// The streams of a transformed glyf table (WOFF 2, 5.1): the count of contours of each glyph, -1 for a composite one, the
// rest as bytes.
interface Streams { contours: number[]; points?: number[]; flags?: number[]; glyphs?: number[]; composites?: number[]; instructions?: number[] }

function transformedGlyf({ contours, points = [], flags = [], glyphs = [], composites = [], instructions = [] }: Streams): Uint8Array {
  // A composite glyph has its box in the stream of boxes, and its bit set in the bitmap before it.
  const bitmap = new Array<number>(4 * Math.ceil(contours.length / 32)).fill(0);
  contours.forEach((n, gid) => { if (n < 0) bitmap[gid >> 3] |= 0x80 >> (gid & 7); });
  const boxes = [...bitmap, ...new Array(8 * contours.filter(n => n < 0).length).fill(0)];
  const streams = [contours.flatMap(uint16), points, flags, glyphs, composites, boxes, instructions];
  return Uint8Array.from([0, 0, 0, 0, ...uint16(contours.length), 0, 0, ...streams.flatMap(stream => uint32(stream.length)), ...streams.flat()]);
}

// A WOFF 2 file of these outlines whose glyph 1 is A, glyph 2 B and so on, at 1,000 units to the em and with the short
// form of loca, as the header of the transformed glyf also says.
function transformedFile(streams: Streams): Uint8Array {
  const { head, ...tables } = commonTables(streams.contours.length, 1000, streams.contours.length - 1);
  new DataView(head.buffer).setInt16(50, 0);
  return woff2File([...Object.entries({ head, ...tables }).map(([tag, data]) => ({ tag, data })),
    { tag: 'glyf', data: transformedGlyf(streams), transformed: true }, { tag: 'loca', data: new Uint8Array(0), transformed: true }]);
}

// The kinds of tables of a PCF file.
const PROPERTIES = 1, ACCELERATORS = 2, METRICS = 4, BITMAPS = 8, ENCODINGS = 32, BDF_ACCELERATORS = 256;

// The offset of a table of a PCF file, and the place of its entry in the table of contents.
function pcfTable(bytes: Uint8Array, kind: number): { entry: number; offset: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  for (let i = 0; i < view.getUint32(4, true); i++) {
    const entry = 8 + i * 16;
    if (view.getUint32(entry, true) === kind) return { entry, offset: view.getUint32(entry + 12, true) };
  }
  throw new Error(`no table ${kind}`);
}

// How a PCF file is written: the bytes that a row is filled up to, the bytes of a unit, whether the low byte of a number
// and the low bit of a byte come first, and whether the numbers of a glyph have a byte each.
interface PcfForm { pad: number; unit: number; lowByte: boolean; lowBit: boolean; compressed: boolean }
// rows: the box as a picture, a # for ink; x, y: its lower left corner from the origin.
interface PcfGlyph { code: number; advance: number; x: number; y: number; rows: string[] }

// A PCF file of 10 rows over the baseline and 2 under it, whose encodings span the rows and columns of its codes and no
// more.
function pcfFile(glyphs: PcfGlyph[], { pad, unit, lowByte, lowBit, compressed }: PcfForm): Uint8Array {
  const short = (v: number) => (lowByte ? uint16(v).reverse() : uint16(v)), int = (v: number) => (lowByte ? uint32(v).reverse() : uint32(v));
  const format = (more: number) => [(lowByte ? 0 : 4) | (lowBit ? 0 : 8) | Math.log2(unit) << 4 | Math.log2(pad), more, 0, 0];
  const bitmaps = glyphs.map(({ rows }) => {
    const bytes = rows.flatMap(row => {
      const line = new Array<number>(Math.ceil(row.length / 8 / pad) * pad).fill(0);
      [...row].forEach((pixel, c) => { if (pixel === '#') line[c >> 3] |= lowBit ? 1 << (c & 7) : 0x80 >> (c & 7); });
      return line;
    });
    // Where bytes and bits go different ways, each unit is turned round.
    return lowByte === lowBit ? bytes : Array.from({ length: bytes.length / unit }, (_, k) => bytes.slice(k * unit, (k + 1) * unit).reverse()).flat();
  });
  const numbers = glyphs.map(({ advance, x, y, rows }) => [x, x + rows[0].length, advance, y + rows.length, 0 - y]);
  const columns = glyphs.map(({ code }) => code & 255), lines = glyphs.map(({ code }) => code >> 8);
  const [left, right, top, bottom] = [Math.min(...columns), Math.max(...columns), Math.min(...lines), Math.max(...lines)];
  const codes = Array.from({ length: bottom - top + 1 }, (_, r) => Array.from({ length: right - left + 1 }, (__, c) => (top + r) << 8 | (left + c))).flat();
  let length = 0;
  const offsets = bitmaps.map(bytes => (length += bytes.length) - bytes.length);
  const tables: [number, number[]][] = [
    [ACCELERATORS, [...format(0), ...new Array(8).fill(0), ...int(10), ...int(2), ...new Array(80).fill(0)]],
    [METRICS, compressed ? [...format(1), ...short(glyphs.length), ...numbers.flat().map(v => v + 0x80)]
      : [...format(0), ...int(glyphs.length), ...numbers.flatMap(five => [...five, 0]).flatMap(short)]],
    [BITMAPS, [...format(0), ...int(glyphs.length), ...offsets.flatMap(int), ...new Array(4).fill(length).flatMap(int), ...bitmaps.flat()]],
    [ENCODINGS, [...format(0), ...[left, right, top, bottom, 0].flatMap(short), ...codes.flatMap(code => short(glyphs.findIndex(g => g.code === code)))]],
  ];
  // The table of contents always has the low byte first, and each table starts at a whole word.
  const low = (v: number) => uint32(v).reverse(), filled = tables.map(([, bytes]) => [...bytes, ...new Array(-bytes.length & 3).fill(0)]);
  let at = 8 + tables.length * 16;
  const contents = tables.flatMap(([kind, bytes], i) => [...low(kind), ...bytes.slice(0, 4), ...low(bytes.length), ...low((at += filled[i].length) - filled[i].length)]);
  return Uint8Array.from([1, ...ascii('fcp'), ...low(tables.length), ...contents, ...filled.flat()]);
}

// A PCF file with another table in the place of its own of that kind, which stands at the end of the file.
function withPcfTable(bytes: Uint8Array, kind: number, table: ArrayLike<number>): Uint8Array {
  const changed = new Uint8Array(bytes.length + table.length), view = new DataView(changed.buffer), { entry } = pcfTable(bytes, kind);
  changed.set(bytes);
  changed.set(table, bytes.length);
  view.setUint32(entry + 8, table.length, true);
  view.setUint32(entry + 12, bytes.length, true);
  return changed;
}

// The picture of a character in its cell, a # for ink.
function picture(font: PixelFont, character: string): string[] {
  const { width, rows } = cell(font, font.glyph(character.codePointAt(0)!)!);
  return rows.map(row => Array.from({ length: width }, (_, x) => (row >>> x & 1 ? '#' : '.')).join(''));
}

describe('pixel fonts', () => {
  const codes = codesOf('sample-12.bdf');
  const bdf12 = fontOf(fileOf('sample-12.bdf'));
  // That the font of a file has the size, ascent, descent and glyphs of sample-12.bdf, those of its characters that the
  // format can hold.
  const isSample = (font: PixelFont, name: string, held = codes) => {
    assert.deepEqual([font.size, font.ascent, font.descent], [12, 10, 2], name);
    assert.deepEqual(cellsOf(font, held), cellsOf(bdf12, held), name);
  };

  it('reads the size, ascent, descent and every glyph of BDF fonts, the size from ascent and descent where PIXEL_SIZE is missing', () => {
    const metrics = (name: string) => {
      const font = fontOf(fileOf(`${name}.bdf`));
      return [font.size, font.ascent, font.descent];
    };
    assert.deepEqual(['sample-12', 'sample-10', 'sample-8', 'sample-16', 'sample-7', 'sample-6x8', 'sample-8-nosize'].map(metrics),
      [[12, 10, 2], [10, 8, 2], [8, 7, 1], [16, 14, 2], [7, 6, 1], [8, 7, 1], [8, 7, 1]]);
    assert.equal(codes.length, 287);
    assert.ok(codes.every(code => bdf12.glyph(code) !== undefined));
  });

  it('reads the rows of BITMAP with the leftmost pixel in the high bit, and keeps a glyph that advances by 0 or by 20', () => {
    const font = fontOf(bdf(HEADER, [A, { code: 48, advance: 0, box: [2, 2, 0, 0], rows: ['C0', 'C0'] },
      { code: 49, advance: 20, box: [24, 1, 0, 0], rows: ['C00018'] }]));
    assert.deepEqual(cell(font, font.glyph(65)!), { width: 5, rows: [0, 0, 0, 0, 0, 0b0111, 0b0001, 0] });
    assert.deepEqual(cell(font, font.glyph(48)!), { width: 0, rows: [0, 0, 0, 0, 0, 0, 0, 0] });
    assert.deepEqual(cell(font, font.glyph(49)!), { width: 20, rows: [0, 0, 0, 0, 0, 0, 1 << 19 | 0b11, 0] });
  });

  it('cuts the ink outside a glyph\'s cell on every side', () => {
    const font = fontOf(bdf(['FONTBOUNDINGBOX 5 6 -1 -2', 'FONT_ASCENT 3', 'FONT_DESCENT 1'],
      [{ code: 65, advance: 3, box: [5, 6, -1, -2], rows: ['F8', '80', '08', '40', '10', 'F8'] }]));
    assert.deepEqual(cell(font, font.glyph(65)!), { width: 3, rows: [0, 0, 0b001, 0b100] });
  });

  it('takes the ascent and descent of a BDF from its bounding box where they are missing, and refuses a BDF without them', () => {
    const metrics = (header: string[]) => {
      const font = fontOf(bdf(header, [A]));
      return [font.size, font.ascent, font.descent];
    };
    assert.deepEqual(metrics(['FONTBOUNDINGBOX 9 11 0 -3']), [11, 8, 3]);
    assert.deepEqual(metrics(['FONTBOUNDINGBOX 9 11 0 -3', 'FONT_ASCENT 7']), [10, 7, 3]);
    assert.deepEqual(metrics(['FONTBOUNDINGBOX 9 11 0 -3', 'PIXEL_SIZE 12', 'FONT_DESCENT 2']), [12, 8, 2]);
    assert.equal(refusalOf(bdf(['FONT_ASCENT 7'], [A])), 'unreadable');
  });

  it('refuses a font of a size under 1, of a negative ascent or descent, or of a line without a row', () => {
    assert.deepEqual([['PIXEL_SIZE 0', 'FONT_ASCENT 7', 'FONT_DESCENT 1'], ['FONT_ASCENT 7', 'FONT_DESCENT -1'],
      ['FONT_ASCENT -1', 'FONT_DESCENT 3'], ['PIXEL_SIZE 8', 'FONT_ASCENT 0', 'FONT_DESCENT 0']].map(header => refusalOf(bdf(header, [A]))),
    ['unreadable', 'unreadable', 'unreadable', 'unreadable']);
    assert.equal(refusalOf(bdf(['FONT_ASCENT 1', 'FONT_DESCENT 0'], [A])), undefined);
  });

  it('leaves out a BDF glyph of a negative encoding, and refuses a BDF without a glyph', () => {
    const font = fontOf(bdf(HEADER, [{ ...A, code: -1, rows: ['FF', 'FF'] }, { ...A, code: 66 }]));
    assert.equal(font.glyph(-1), undefined);
    assert.deepEqual(cell(font, font.glyph(66)!).rows, [0, 0, 0, 0, 0, 0b0111, 0b0001, 0]);
    assert.equal(refusalOf(bdf(HEADER, [{ ...A, code: -1 }])), 'unreadable');
  });

  it('reads a BDF with CRLF line ends as with LF', () => {
    const text = fs.readFileSync(fixture('text/sample-12.bdf'), 'latin1');
    assert.ok(!text.includes('\r'));
    const font = fontOf(new TextEncoder().encode(text.replace(/\n/g, '\r\n')));
    assert.deepEqual([font.size, font.ascent, font.descent], [12, 10, 2]);
    assert.deepEqual(cellsOf(font, codes), cellsOf(bdf12, codes));
  });

  it('reads a BDF of 60,000 glyphs whole', function () {
    this.timeout(10000);
    const hex = (k: number, r: number) => (((k * 12 + r) % 4096) << 4).toString(16).toUpperCase().padStart(4, '0');
    const glyphs = Array.from({ length: 60000 }, (_, k): BdfGlyph =>
      ({ code: 0x20000 + k, advance: 12, box: [12, 12, 0, -2], rows: Array.from({ length: 12 }, (_, r) => hex(k, r)) }));
    const font = fontOf(bdf(['FONTBOUNDINGBOX 12 12 0 -2', 'PIXEL_SIZE 12', 'FONT_ASCENT 10', 'FONT_DESCENT 2'], glyphs));
    assert.ok(glyphs.every(g => font.glyph(g.code) !== undefined));
    const bits = (v: number) => Array.from({ length: 12 }, (_, c) => (v & (0x8000 >> c) ? 1 << c : 0)).reduce((a, b) => a | b);
    assert.deepEqual(font.glyph(0x20000 + 59999)!.rows, glyphs[59999].rows.map(row => bits(parseInt(row, 16))));
  });

  it('reads a TrueType font on a pixel grid, its WOFF and its embedded strike as the BDF that they were made from', () => {
    assert.ok(cellsOf(bdf12, codes).some(c => c!.rows.some(row => row !== 0)));
    for (const name of ['sample-12.ttf', 'sample-12.woff', 'sample-12.bitmap.ttf']) isSample(fontOf(fileOf(name)), name);
  });

  it('reads an OTF, alone, in a WOFF and in a WOFF 2, as the BDF that it was made from', () => {
    isSample(fontOf(fileOf('sample-12.otf')), 'OTF');
    isSample(fontOf(woffOf(fileOf('sample-12.otf'))), 'OTF in a WOFF');
    isSample(fontOf(fileOf('sample-12.otf.woff2')), 'OTF in a WOFF 2');
  });

  it('reads composite glyphs, one of them of a composite, in a TrueType font and in a WOFF 2 with hmtx as it is and transformed', () => {
    const [a, b] = cellsOf(bdf12, [65, 66]).map(c => c!.rows);
    for (const name of ['sample-12.composite.ttf', 'sample-12.woff2', 'sample-12.hmtx.woff2']) {
      const font = fontOf(fileOf(name));
      isSample(font, name);
      // U+FF21 is A moved 3 pixels to the right, and U+FF22 that one moved 3 to the left with B 6 to the right and 1 up.
      assert.deepEqual(cellsOf(font, [0xff21, 0xff22]), [
        { width: 12, rows: a.map(row => row << 3) },
        { width: 12, rows: a.map((row, r) => row | (b[r + 1] ?? 0) << 6) },
      ], name);
    }
  });

  it('reads PCF, in gzip and without, and no character over U+FFFF, which PCF cannot hold', () => {
    const held = codes.filter(code => code <= 0xffff), over = codes.filter(code => code > 0xffff);
    assert.equal(over.length, 1);
    for (const name of ['sample-12.pcf.gz', 'sample-12.low.pcf.gz', 'sample-12.mixed.pcf.gz']) {
      for (const bytes of [fileOf(name), new Uint8Array(zlib.gunzipSync(fileOf(name)))]) {
        const font = fontOf(bytes);
        isSample(font, name, held);
        assert.deepEqual(cellsOf(font, over), [undefined], name);
      }
    }
  });

  it('reads a BDF in gzip', () => isSample(fontOf(new Uint8Array(zlib.gzipSync(fileOf('sample-12.bdf')))), 'BDF in gzip'));

  it('gives a glyph without ink its advance and an empty box, and nothing for a character the font lacks', () => {
    assert.ok(!codes.includes(0xe000));
    for (const name of ['sample-12.ttf', 'sample-12.bitmap.ttf']) {
      const font = fontOf(fileOf(name));
      assert.deepEqual(font.glyph(32), { advance: 6, w: 0, h: 0, x: 0, y: 0, rows: [] }, name);
      assert.equal(font.glyph(0xe000), undefined, name);
    }
  });

  it('refuses a font whose line is over 16 rows', () => assert.equal(refusalOf(fileOf('sample-20.bdf')), 'tooTall'));

  it('refuses outlines that lie off every pixel grid in a font without a strike', () =>
    assert.equal(refusalOf(fileOf('sample-12.offgrid.ttf')), 'notPixel'));

  it('cuts the curves of a TrueType outline into lines, and finds the points on the curve that are left out', () => {
    // The points of a round shape on the curve stand in the middle of the sides of a square whose corners draw them out;
    // they lie midway between the corners, so the corners alone say the same.
    const round = [500, 0, 900, 0, 900, 400, 900, 800, 500, 800, 100, 800, 100, 400, 100, 0], corners = [900, 0, 900, 800, 100, 800, 100, 0];
    // On the curve at one point alone, which is not the first of the contour.
    const drop = [900, 800, 500, 800, 100, 800, 100, 0, 900, 0];
    const font = fontOf(outlineFile([round, corners, drop], [[1, 3, 5, 7], [0, 1, 2, 3], [0, 2, 3, 4]]));
    const disc = [
      '...####...',
      '..######..',
      '.########.',
      '.########.',
      '.########.',
      '.########.',
      '..######..',
      '...####...',
      '..........',
      '..........',
    ];
    assert.deepEqual(['A', 'B', 'C'].map(character => picture(font, character)), [disc, disc, disc]);
  });

  it('counts a line for the rows whose centre it crosses, and no other, where it ends in the middle of a pixel or close to it', () => {
    // The curve of the first passes the centre of the row under the baseline at the end of one of its lines, which comes out
    // a hair over that centre: were the row counted for this line too, and not only for the next, its ink would run on to the
    // right. The second has a corner at the centre of the third row, where one line ends and the next starts. The glyph after
    // them has points enough for their odd ones.
    const near = [200, 400, 300, -292, 400, -16, 400, 600, 200, 600], corner = [200, 0, 600, 0, 600, 600, 200, 600, 300, 250];
    const font = fontOf(outlineFile([near, corner, onGrid(200)], [[1], [], []])), blank = '..........';
    assert.deepEqual(picture(font, 'A'), [blank, blank, ...new Array(5).fill('..##......'), '...#......', '...#......', blank]);
    assert.deepEqual(picture(font, 'B'), [blank, blank, '..####....', '..####....', ...new Array(3).fill('...###....'), '..####....', blank, blank]);
  });

  it('gives a glyph without an advance no ink, also where its outline lies left of the origin', () => {
    const font = fontOf(cffFile({ glyphs: ['endchar', '-300 0 rmoveto 200 hlineto 300 vlineto -200 hlineto endchar'].map(charstring) }, 0));
    assert.deepEqual(font.glyph(65), { advance: 0, w: 0, h: 0, x: 0, y: 0, rows: [] });
  });

  it('cuts the ink of an outline outside the glyph\'s cell on every side', () => {
    const square = (left: number, bottom: number, right: number, top: number) => [left, bottom, right, bottom, right, top, left, top];
    const font = fontOf(outlineFile([square(-300, -500, 500, 300), square(400, 500, 1300, 1100), square(-300, -500, 1300, 1100)], []));
    assert.deepEqual(picture(font, 'A'), [...new Array(5).fill('..........'), ...new Array(5).fill('#####.....')]);
    assert.deepEqual(picture(font, 'B'), [...new Array(3).fill('....######'), ...new Array(7).fill('..........')]);
    assert.deepEqual(picture(font, 'C'), new Array(10).fill('##########'));
  });

  it('finds the grid from all glyphs, also where more than 1% of the coordinates of the first 200 lie off it', () => {
    // 200 glyphs with one coordinate in 50 off the grid, then 400 wholly on it: 0.67% off in all.
    const glyphs = Array.from({ length: 600 }, (_, g) => {
      const points = onGrid(25);
      if (g < 200) points[0] += 37;
      return points;
    });
    assert.equal(fontOf(outlineFile(glyphs)).size, 10);
  });

  it('finds the grid of a font of 65,535 glyphs and 2.6 million points, reading every glyph', function () {
    this.timeout(10000);
    // 4 coordinates in each of the first 13,000 glyphs lie off the grid: these 52,000, at 80 coordinates a glyph, are
    // at most 1% only once 65,000 glyphs of 41 parts are read, so a bound of work under 2.66 million parts refuses the
    // font.
    const on = onGrid(40), off = onGrid(40);
    for (let k = 0; k < 4; k++) off[k * 2] += 37;
    assert.equal(fontOf(outlineFile(Array.from({ length: 65534 }, (_, g) => (g < 13000 ? off : on)))).size, 10);
  });

  it('takes the strike of 1 bit of the smallest ppem', () => {
    const metrics = (font: PixelFont) => [font.size, font.ascent, font.descent];
    const smallest = fontOf(strikeFile([{ ppem: 16, ascent: 13, depth: 1 }, { ppem: 12, ascent: 10, depth: 1 }]));
    assert.deepEqual(metrics(smallest), [12, 10, 2]);
    assert.deepEqual(cellsOf(smallest, codes), cellsOf(bdf12, codes));
    assert.deepEqual(metrics(fontOf(strikeFile([{ ppem: 16, ascent: 13, depth: 1 }, { ppem: 12, ascent: 10, depth: 2 }]))), [16, 13, 2]);
    assert.equal(refusalOf(strikeFile([{ ppem: 12, ascent: 10, depth: 2 }])), 'notPixel');
  });

  it('ends the search for a glyph in a strike that counts more index tables, or more glyphs in one, than a font has glyphs', () => {
    const font = fileOf('sample-12.bitmap.ttf'), { record, offset } = tableOf(font, 'EBLC'), many = 4000000;
    for (const format of [undefined, 4, 5]) {
      // The index tables start after the strike: many that hold the last glyph id alone, or one for all ids that lists that
      // one many times.
      const eblc = new Uint8Array(56 + 32 + many * 8).fill(0xff), view = new DataView(eblc.buffer);
      eblc.set(font.subarray(offset, offset + 56));
      view.setUint32(8, 56);
      view.setUint32(16, format === undefined ? many : 1);
      if (format !== undefined) {
        view.setUint16(56, 0);
        view.setUint32(60, 8);
        view.setUint16(64, format);
        view.setUint32(format === 4 ? 72 : 84, many);
      }
      assert.deepEqual(cellsOf(fontOf(withTable(font, record, eblc)), codes), codes.map(() => undefined), `format ${format}`);
    }
  });

  it('refuses a collection, also in a WOFF 2, and outlines of CFF2 as a format, and a file that only starts as a font as unreadable', () => {
    const collection = fileOf('sample-12.woff2'), cff2 = fileOf('sample-12.otf');
    collection.set(ascii('ttcf'), 4);
    cff2.set(ascii('CFF2'), tableOf(cff2, 'CFF ').record);
    assert.deepEqual([fileOf('start-collection.ttc'), collection, cff2].map(refusalOf), ['format', 'format', 'format']);
    const nothing = new Uint8Array(0), gzip = (bytes: Uint8Array) => new Uint8Array(zlib.gzipSync(bytes));
    assert.deepEqual([
      ...['start-cff.otf', 'start-woff2.woff2', 'start-pcf.pcf', 'start-nothing.ttf'].map(fileOf), nothing, gzip(nothing), gzip(gzip(fileOf('sample-12.bdf'))),
    ].map(refusalOf), new Array(7).fill('unreadable'));
  });

  it('refuses a font file cut short, or with a table past its end', () => {
    for (const name of ['sample-12.ttf', 'sample-12.woff', 'sample-12.bitmap.ttf']) {
      const whole = fileOf(name);
      for (let k = 0; k < 20; k++) {
        const length = Math.floor(k * (whole.length - 4) / 19);
        assert.equal(refusalOf(whole.slice(0, length)), 'unreadable', `${name} cut at ${length}`);
      }
    }
    const moved = fileOf('sample-12.ttf');
    new DataView(moved.buffer).setUint32(tableOf(moved, 'glyf').record + 8, moved.length + 16);
    assert.equal(refusalOf(moved), 'unreadable');
  });

  // The forms of sample-12 that make_more.py wrote.
  const FORMS = ['sample-12.otf', 'sample-12.composite.ttf', 'sample-12.woff2', 'sample-12.hmtx.woff2', 'sample-12.otf.woff2',
    'sample-12.pcf.gz', 'sample-12.low.pcf.gz', 'sample-12.mixed.pcf.gz'];

  it('refuses an OTF, a WOFF 2 and a PCF cut short', () => {
    const random = randomOf(1);
    const files = FORMS.flatMap(name => [[name, fileOf(name)], ...(name.endsWith('.gz') ? [[`${name} unpacked`, unpack.gunzip(fileOf(name))]] : [])]);
    for (const [name, whole] of files as [string, Uint8Array][]) {
      for (let k = 0; k < 40; k++) {
        const length = random.below(whole.length - 4);
        assert.equal(refusalOf(whole.slice(0, length)), 'unreadable', `${name} cut at ${length}`);
      }
    }
  });

  it('reads each glyph once and keeps it, in every format', () => {
    for (const name of ['sample-12.bdf', 'sample-12.ttf', 'sample-12.woff', 'sample-12.bitmap.ttf', ...FORMS]) {
      const font = fontOf(fileOf(name)), glyph = font.glyph(65);
      assert.ok(glyph, name);
      assert.ok(font.glyph(65) === glyph, name);
    }
  });

  it('draws no further glyph of a damaged font once those drawn hold more parts than a font does, and goes on giving those', () => {
    // 200 glyphs of nearly as many bytes as a glyph can hold, each a square after hints that do nothing.
    const hints = new Array(1300).fill([...new Array(48).fill(139), 1]).flat(), square = '0 0 rmoveto 300 vlineto 300 hlineto -300 vlineto endchar';
    const font = fontOf(cffFile({ glyphs: [charstring('endchar'), ...new Array(200).fill(charstring(`-107 callgsubr -107 callgsubr -107 callgsubr ${square}`))], globals: [hints] }));
    const first = font.glyph(65);
    // The same glyph again, as each change of a text asks for it, takes nothing from the others.
    for (let k = 0; k < 1000; k++) assert.ok(font.glyph(65) === first);
    const given = Array.from({ length: 200 }, (_, i) => font.glyph(65 + i) !== undefined), count = given.indexOf(false);
    assert.ok(count > 80 && count < 100, `${count}`);
    assert.ok(!given.includes(true, count));
    assert.ok(font.glyph(65) === first && font.glyph(65 + count - 1) !== undefined);
  });

  it('refuses a file that unpacks to more than the host lets it', () => {
    const within = (maxOutputLength: number): Unpack => ({
      inflate: data => zlib.inflateSync(data, { maxOutputLength }),
      brotli: data => zlib.brotliDecompressSync(data, { maxOutputLength }),
      gunzip: data => zlib.gunzipSync(data, { maxOutputLength }),
    });
    for (const name of ['sample-12.woff', 'sample-12.woff2', 'sample-12.pcf.gz']) {
      assert.ok('size' in readFont(fileOf(name), within(1 << 20)), name);
      assert.deepEqual(readFont(fileOf(name), within(1 << 15)), { refusal: 'unreadable' }, name);
    }
  });

  it('refuses a WOFF whose table does not inflate', () => {
    const bytes = fileOf('sample-12.woff'), view = new DataView(bytes.buffer);
    const records = Array.from({ length: view.getUint16(12) }, (_, i) => 44 + i * 20);
    const glyf = view.getUint32(records.find(r => String.fromCharCode(...bytes.subarray(r, r + 4)) === 'glyf')! + 4);
    bytes.fill(0, glyf, glyf + 2);
    assert.equal(refusalOf(bytes), 'unreadable');
  });

  it('leaves out a glyph whose outline runs out of its table and reads the others', () => {
    const bytes = fileOf('sample-12.ttf'), view = new DataView(bytes.buffer);
    const loca = tableOf(bytes, 'loca').offset, glyf = tableOf(bytes, 'glyf').offset;
    const start = (gid: number) => view.getUint16(loca + gid * 2) * 2;
    let gid = 1;
    while (start(gid + 1) === start(gid)) gid++;
    view.setInt16(glyf + start(gid), 0x7fff);
    const cells = cellsOf(fontOf(bytes), codes), bdfCells = cellsOf(bdf12, codes);
    assert.equal(cells.filter(c => c === undefined).length, 1);
    assert.deepEqual(cells.filter(c => c !== undefined), bdfCells.filter((_, i) => cells[i] !== undefined));
  });

  it('leaves out a glyph whose contours end out of order, whose points would be read again for each of them', () => {
    const bytes = fileOf('sample-12.ttf'), view = new DataView(bytes.buffer);
    const loca = tableOf(bytes, 'loca').offset, glyf = tableOf(bytes, 'glyf').offset;
    const glyph = (gid: number) => glyf + view.getUint16(loca + gid * 2) * 2;
    let gid = 1;
    while (glyph(gid + 1) === glyph(gid) || view.getInt16(glyph(gid)) < 3) gid++;
    // The first two contours, of four points each, end in each other's place.
    assert.deepEqual([view.getUint16(glyph(gid) + 10), view.getUint16(glyph(gid) + 12)], [3, 7]);
    view.setUint16(glyph(gid) + 10, 7);
    view.setUint16(glyph(gid) + 12, 3);
    const cells = cellsOf(fontOf(bytes), codes), bdfCells = cellsOf(bdf12, codes);
    assert.equal(cells.filter(c => c === undefined).length, 1);
    assert.deepEqual(cells.filter(c => c !== undefined), bdfCells.filter((_, i) => cells[i] !== undefined));
  });

  it('stops the sample for the grid in a damaged font whose glyphs are long chains of empty components', () => {
    // 65,535 glyphs: each even one a composite of 10,000 components of glyph 1, each odd one empty.
    const font = fileOf('sample-12.ttf'), components = 10000;
    const glyf = new Uint8Array(10 + components * 6), glyfView = new DataView(glyf.buffer);
    glyfView.setInt16(0, -1);
    for (let i = 0; i < components; i++) glyfView.setUint32(10 + i * 6, (i < components - 1 ? 0x22 : 0x02) << 16 | 1);
    const loca = new Uint8Array(65536 * 2), locaView = new DataView(loca.buffer);
    for (let gid = 0; gid < 65536; gid++) locaView.setUint16(gid * 2, gid % 2 ? glyf.length / 2 : 0);
    const bytes = new Uint8Array(font.length + loca.length + glyf.length), view = new DataView(bytes.buffer);
    bytes.set(font);
    bytes.set(loca, font.length);
    bytes.set(glyf, font.length + loca.length);
    view.setUint32(tableOf(bytes, 'loca').record + 8, font.length);
    view.setUint32(tableOf(bytes, 'loca').record + 12, loca.length);
    view.setUint32(tableOf(bytes, 'glyf').record + 8, font.length + loca.length);
    view.setUint32(tableOf(bytes, 'glyf').record + 12, glyf.length);
    view.setUint16(tableOf(bytes, 'maxp').offset + 4, 65535);
    assert.equal(refusalOf(bytes), 'notPixel');
  });

  it('gives a refusal or glyphs for a font file with damaged bytes, never an exception', () => {
    for (const name of ['sample-12.ttf', 'sample-12.woff', 'sample-12.bitmap.ttf']) {
      const whole = fileOf(name);
      for (let k = 0; k < 30; k++) {
        const bytes = whole.slice(), at = Math.floor(k * whole.length / 30);
        bytes.fill(0xff, at, at + 4);
        const font = read(bytes);
        if ('refusal' in font) continue;
        for (const code of codes) {
          const glyph = font.glyph(code);
          if (glyph) assert.equal(cell(font, glyph).rows.length, font.ascent + font.descent);
        }
      }
    }
  });

  it('gives a refusal or glyphs for an OTF, a WOFF 2 and a PCF with one byte changed, in the file or in what it unpacks to', function () {
    this.timeout(20000);
    const random = randomOf(2);
    const changed = (bytes: Uint8Array) => {
      const copy = Uint8Array.from(bytes);
      copy[random.below(copy.length)] ^= 1 + random.below(255);
      return copy;
    };
    const within: Unpack = { ...unpack, brotli: data => changed(unpack.brotli(data)), gunzip: data => changed(unpack.gunzip(data)) };
    let read = 0;
    for (const name of FORMS) {
      const whole = fileOf(name);
      for (let k = 0; k < 200; k++) {
        for (const font of [readFont(changed(whole), unpack), ...(/\.(woff2|gz)$/.test(name) ? [readFont(whole, within)] : [])]) {
          if ('refusal' in font) continue;
          read++;
          for (const code of codes) {
            const glyph = font.glyph(code);
            if (glyph) assert.equal(cell(font, glyph).rows.length, font.ascent + font.descent);
          }
        }
      }
    }
    // Most changes leave a font that reads, so that its glyphs are what is tried.
    assert.ok(read > 1500, `${read}`);
  });

  describe('CFF outlines', () => {
    it('reads every operator of a path as the lines and curves that it stands for', () => {
      assert.deepEqual(cffPoints('10 20 rmoveto 1 2 3 4 rlineto 5 6 7 8 9 10 rrcurveto 100 200 rmoveto -5 -6 rlineto endchar'), [
        [[10, 20, 'on'], [11, 22, 'on'], [14, 26, 'on'], [19, 32, 'cubic'], [26, 40, 'cubic'], [35, 50, 'on']],
        [[135, 250, 'on'], [130, 244, 'on']],
      ]);
      // Each operator beside the same path with every operand of it written out (Technical Note 5177, 4.1).
      const paths: [string, string][] = [
        ['10 hmoveto 1 hlineto', '10 0 rmoveto 1 0 rlineto'],
        ['10 vmoveto 1 hlineto', '0 10 rmoveto 1 0 rlineto'],
        ['1 2 3 hlineto', '1 0 0 2 3 0 rlineto'],
        ['1 2 3 4 hlineto', '1 0 0 2 3 0 0 4 rlineto'],
        ['1 2 3 vlineto', '0 1 2 0 0 3 rlineto'],
        ['1 2 3 4 vlineto', '0 1 2 0 0 3 4 0 rlineto'],
        ['1 2 3 4 5 6 7 8 9 10 11 12 rrcurveto', '1 2 3 4 5 6 rrcurveto 7 8 9 10 11 12 rrcurveto'],
        ['1 2 3 4 5 6 7 8 9 10 11 12 13 14 rcurveline', '1 2 3 4 5 6 rrcurveto 7 8 9 10 11 12 rrcurveto 13 14 rlineto'],
        ['1 2 3 4 5 6 7 8 9 10 rlinecurve', '1 2 rlineto 3 4 rlineto 5 6 7 8 9 10 rrcurveto'],
        ['1 2 3 4 5 6 7 8 hhcurveto', '1 0 2 3 4 0 rrcurveto 5 0 6 7 8 0 rrcurveto'],
        ['9 1 2 3 4 5 6 7 8 hhcurveto', '1 9 2 3 4 0 rrcurveto 5 0 6 7 8 0 rrcurveto'],
        ['1 2 3 4 5 6 7 8 vvcurveto', '0 1 2 3 0 4 rrcurveto 0 5 6 7 0 8 rrcurveto'],
        ['9 1 2 3 4 5 6 7 8 vvcurveto', '9 1 2 3 0 4 rrcurveto 0 5 6 7 0 8 rrcurveto'],
        ['1 2 3 4 hvcurveto', '1 0 2 3 0 4 rrcurveto'],
        ['1 2 3 4 5 hvcurveto', '1 0 2 3 5 4 rrcurveto'],
        ['1 2 3 4 5 6 7 8 hvcurveto', '1 0 2 3 0 4 rrcurveto 0 5 6 7 8 0 rrcurveto'],
        ['1 2 3 4 5 6 7 8 9 hvcurveto', '1 0 2 3 0 4 rrcurveto 0 5 6 7 8 9 rrcurveto'],
        ['1 2 3 4 5 6 7 8 9 10 11 12 13 hvcurveto', '1 0 2 3 0 4 rrcurveto 0 5 6 7 8 0 rrcurveto 9 0 10 11 13 12 rrcurveto'],
        ['1 2 3 4 vhcurveto', '0 1 2 3 4 0 rrcurveto'],
        ['1 2 3 4 5 vhcurveto', '0 1 2 3 4 5 rrcurveto'],
        ['1 2 3 4 5 6 7 8 vhcurveto', '0 1 2 3 4 0 rrcurveto 5 0 6 7 0 8 rrcurveto'],
        ['1 2 3 4 5 6 7 8 9 vhcurveto', '0 1 2 3 4 0 rrcurveto 5 0 6 7 9 8 rrcurveto'],
        ['1 2 3 4 5 6 7 8 9 10 11 12 50 flex', '1 2 3 4 5 6 rrcurveto 7 8 9 10 11 12 rrcurveto'],
        ['1 2 3 4 5 6 7 hflex', '1 0 2 3 4 0 rrcurveto 5 0 6 -3 7 0 rrcurveto'],
        ['1 2 3 4 5 6 7 8 9 hflex1', '1 2 3 4 5 0 rrcurveto 6 0 7 8 9 -14 rrcurveto'],
        // The last operand is the way along the longer side of the flex, whose other side ends where it started.
        ['10 2 30 4 50 6 70 8 90 1 5 flex1', '10 2 30 4 50 6 rrcurveto 70 8 90 1 5 -21 rrcurveto'],
        ['1 20 3 40 5 60 7 80 9 10 5 flex1', '1 20 3 40 5 60 rrcurveto 7 80 9 10 -25 5 rrcurveto'],
      ];
      for (const [path, written] of paths) {
        assert.deepEqual(cffPoints(`7 8 rmoveto ${path} endchar`), cffPoints(`7 8 rmoveto ${written} endchar`), path);
      }
    });

    it('takes a curve that does not bend for a line, and round dots on a pixel grid for no pixel font', () => {
      assert.deepEqual(cffPoints('0 0 rmoveto 0 30 0 40 0 30 rrcurveto 10 20 20 40 30 60 rrcurveto 0 10 10 0 0 10 rrcurveto endchar'),
        [[[0, 0, 'on'], [0, 100, 'on'], [60, 220, 'on'], [60, 230, 'cubic'], [70, 230, 'cubic'], [70, 240, 'on']]]);
      const dot = '100 50 rmoveto 28 -22 22 -28 vhcurveto -28 -22 -22 -28 hvcurveto -28 22 -22 28 vhcurveto 28 22 22 28 hvcurveto endchar';
      assert.equal(refusalOf(cffFile({ glyphs: ['endchar', dot].map(charstring) })), 'notPixel');
    });

    it('reads a number in each of its forms', () => {
      const numbers: [string, number][] = [['20', -107], ['8b', 0], ['f6', 107], ['f700', 108], ['faff', 1131], ['fb00', -108], ['feff', -1131],
        ['1c8000', -32768], ['1c7fff', 32767], ['ff00018000', 1.5], ['fffffe4000', -1.75]];
      assert.deepEqual(numbers.map(([bytes]) => cffPoints(`#${bytes} hmoveto 1 hlineto endchar`)[0][0]), numbers.map(([, value]) => [value, 0, 'on']));
    });

    it('passes over a width and over hints, with a mask as long as the stems before it ask for, those it implies included', () => {
      const path = '30 hlineto endchar', plain = cffPoints(`10 20 rmoveto ${path}`);
      for (const start of [
        '5 10 20 rmoveto', '1 2 hstem 3 4 vstem 10 20 rmoveto', '5 1 2 hstem 10 20 rmoveto', '5 1 2 3 4 vstem 10 20 rmoveto',
        // A mask byte of 0e would be endchar, read as an operator.
        '1 2 3 4 hstemhm 1 2 hintmask #0e 10 20 rmoveto', '5 1 2 hstemhm 1 2 cntrmask #0e hintmask #0e 10 20 rmoveto',
        '1 2 hstemhm 1 2 vstemhm hintmask #0e 10 20 rmoveto hintmask #0e', '5 1 2 hintmask #0e 10 20 rmoveto',
        '1 2 1 2 1 2 1 2 1 2 1 2 1 2 1 2 hstemhm hintmask #0e 10 20 rmoveto', '1 2 1 2 1 2 1 2 1 2 1 2 1 2 1 2 hstemhm 1 2 hintmask #0e0e 10 20 rmoveto',
        'dotsection 10 20 rmoveto',
      ]) assert.deepEqual(cffPoints(`${start} ${path}`), plain, start);
      assert.deepEqual(['5 10 hmoveto', '5 10 vmoveto'].map(start => cffPoints(`${start} ${path}`)), ['10 hmoveto', '10 vmoveto'].map(start => cffPoints(`${start} ${path}`)));
      assert.deepEqual(['endchar', '5 endchar'].map(text => cffPoints(text)), [[], []]);
    });

    it('finds a subroutine by its number and the count of them, and ends a glyph with endchar in one', () => {
      const drawn = cffPoints('10 20 rmoveto 30 hlineto endchar');
      for (const [count, bias] of [[1, 107], [1239, 107], [1240, 1131], [33899, 1131], [33900, 32768]]) {
        for (const at of [0, count - 1]) {
          const globals = new Array<number[]>(count).fill(charstring('return'));
          globals[at] = charstring('30 hlineto return');
          assert.deepEqual(cffPoints(`10 20 rmoveto ${at - bias} callgsubr endchar`, { globals }), drawn, `${at} of ${count}`);
        }
      }
      // A local subroutine takes the numbers left before its call, calls a global one and ends the glyph.
      assert.deepEqual(cffPoints('10 20 rmoveto 30 -107 callsubr 5 hlineto endchar',
        { locals: [[charstring('hlineto -107 callgsubr')]], globals: [charstring('endchar')] }), drawn);
    });

    it('passes over the real numbers of DICTs, which end in a half byte of f or in a whole one', () => {
      // An ItalicAngle of -2.25 before the offset of the charstrings, and an ExpansionFactor of 0.6 and a StdHW of 12 before that
      // of the subroutines (Technical Note 5176, 4). Read as another number, the last byte of 12 takes the operator after it.
      const top = [30, 0xe2, 0xa2, 0x5f, 12, 2], own = [30, 0x0a, 0x6f, 12, 18, 30, 0x12, 0xff, 10];
      const locals = [[charstring('30 hlineto endchar')]];
      assert.deepEqual(cffPoints('10 20 rmoveto -107 callsubr', { locals, top, own }), [[[10, 20, 'on'], [40, 20, 'on']]]);
    });

    it('refuses DICTs that hold more bytes together than a glyph can, since all font DICTs can name the same bytes', () => {
      const font = (dicts: number) => cffFile({ glyphs: ['endchar', '0 0 rmoveto 100 hlineto 100 vlineto endchar'].map(charstring),
        locals: new Array(dicts).fill([]), select: [0, 0, 0], own: [...new Array(999).fill(139), 9] });
      assert.deepEqual([100, 256].map(dicts => refusalOf(font(dicts))), [undefined, 'unreadable']);
    });

    it('takes the local subroutines of a font of CIDs from the font DICT that FDSelect names for the glyph', () => {
      const locals = [10, 20, 30].map(width => [charstring(`${width} hlineto return`)]);
      const glyphs = [charstring('endchar'), ...new Array<number[]>(5).fill(charstring('0 hmoveto -107 callsubr endchar'))];
      for (const select of [[0, 0, 1, 1, 2, 0, 1], [3, ...uint16(4), ...uint16(0), 1, ...uint16(3), 2, ...uint16(4), 0, ...uint16(5), 1, ...uint16(6)]]) {
        const outlines = outlinesOf(cffOutlines(readTables(cffFile({ glyphs, locals, select }), unpack.inflate) as Tables));
        assert.equal(outlines.numGlyphs, 6);
        assert.deepEqual([1, 2, 3, 4, 5].map(gid => pointsOf(outlines, gid)[0][1][0]), [20, 20, 30, 10, 20], `format ${select[0]}`);
      }
    });

    it('draws an accented letter that endchar makes of two glyphs, found by their codes in StandardEncoding', () => {
      const base = '1 hmoveto 2 hlineto endchar', accent = '3 vmoveto 4 vlineto endchar';
      const drawn = [[[1, 0, 'on'], [3, 0, 'on']], [[50, 63, 'on'], [50, 67, 'on']]];
      const points = (glyphs: number[][], gid: number, charset?: number[]) =>
        pointsOf(outlinesOf(cffOutlines(readTables(cffFile({ glyphs, charset }), unpack.inflate) as Tables)), gid);
      // a and acute are the codes 97 and 194, and the strings 66 and 125. Without a charset a glyph's name is the string
      // of its own number.
      const many = new Array<number[]>(130).fill(charstring('endchar'));
      many[66] = charstring(base);
      many[125] = charstring(accent);
      many[129] = charstring('50 60 97 194 endchar');
      assert.deepEqual(points(many, 129), drawn);
      const few = [charstring('endchar'), charstring(accent), charstring(base), charstring('7 50 60 97 194 endchar')];
      for (const charset of [[0, ...uint16(125), ...uint16(66), ...uint16(400)], [1, ...uint16(125), 0, ...uint16(66), 0, ...uint16(400), 0],
        [2, ...uint16(125), ...uint16(0), ...uint16(66), ...uint16(0), ...uint16(400), ...uint16(0)]]) {
        assert.deepEqual(points(few, 3, charset), drawn, `format ${charset[0]}`);
      }
      // Each step through the charset is a part of the glyph, or a font of nothing but such letters would be long to read.
      const others = 1000, held = { parts: 0 };
      const font = cffFile({ glyphs: [...new Array(others + 1).fill(few[0]), ...few.slice(1)],
        charset: [0, ...Array.from({ length: others }, (_, i) => uint16(500 + i)).flat(), ...uint16(125), ...uint16(66), ...uint16(400)] });
      outlinesOf(cffOutlines(readTables(font, unpack.inflate) as Tables)).contours(others + 3, held);
      assert.ok(held.parts > 2 * others, `${held.parts}`);
    });

    it('cuts curves into lines, fills what contours wind around in one way, and takes the advance from hmtx', () => {
      const box = '0 0 rmoveto 500 vlineto 500 hlineto -500 vlineto -400 100 rmoveto';
      const font = fontOf(cffFile({ glyphs: ['endchar',
        '200 0 rmoveto 0 300 rlineto 0 400 300 0 500 -300 rrcurveto -100 -600 -400 0 100 200 rrcurveto endchar',
        `77 ${box} 200 vlineto 200 hlineto -200 vlineto endchar`, `${box} 200 hlineto 200 vlineto -200 hlineto endchar`].map(charstring) }));
      assert.deepEqual([font.size, font.ascent, font.descent], [10, 8, 2]);
      assert.deepEqual(picture(font, 'A'), [
        '..........',
        '..........',
        '...####...',
        '..#######.',
        '..########',
        '..########',
        '..#######.',
        '..#######.',
        '......##..',
        '..........',
      ]);
      const square = [...new Array(3).fill('..........'), ...new Array(5).fill('#####.....'), ...new Array(2).fill('..........')];
      assert.deepEqual(picture(font, 'B'), square);
      assert.deepEqual(picture(font, 'C'), square.map((row, r) => (r === 5 || r === 6 ? '#..##.....' : row)));
    });

    it('leaves out a glyph whose subroutine calls itself, or whose subroutines call one another without end, and reads the others', () => {
      const square = '0 0 rmoveto 300 vlineto 300 hlineto -300 vlineto endchar';
      // Each of ten subroutines calls the next a hundred times.
      const chain = Array.from({ length: 10 }, (_, k) => charstring(k < 9 ? new Array(100).fill(`${k + 1 - 107} callgsubr`).join(' ') : '1 hlineto'));
      const font = fontOf(cffFile({ glyphs: ['endchar', '0 0 rmoveto -107 callsubr endchar', '0 0 rmoveto -107 callgsubr endchar', square].map(charstring),
        locals: [[charstring('100 hlineto -107 callsubr return')]], globals: chain }));
      assert.deepEqual(cellsOf(font, [65, 66]), [undefined, undefined]);
      assert.equal(picture(font, 'C')[6], '###.......');
    });

    it('refuses offsets of more than 4 bytes, which CFF does not have and which would make each call of a subroutine long', () => {
      const font = { glyphs: ['endchar', '0 0 rmoveto -107 callgsubr'].map(charstring), globals: [charstring('100 hlineto 100 vlineto endchar')] };
      assert.deepEqual([4, 5, 255].map(offsetSize => refusalOf(cffFile({ ...font, offsetSize }))), [undefined, 'unreadable', 'unreadable']);
    });

    it('stops the sample for the grid in a damaged font whose every glyph calls subroutines without end', () => {
      const chain = Array.from({ length: 10 }, (_, k) => charstring(k < 9 ? new Array(100).fill(`${k + 1 - 107} callgsubr`).join(' ') : '1 hlineto'));
      assert.equal(refusalOf(cffFile({ glyphs: new Array(65535).fill(charstring('-107 callgsubr')), globals: chain })), 'notPixel');
    });
  });

  describe('WOFF 2', () => {
    const outlines = (streams: Streams) => outlinesOf(glyfOutlines(readWoff2(transformedFile(streams), unpack.brotli) as Tables));

    it('reads tables that are not transformed, each named in full', () => {
      isSample(fontOf(woff2File(storedTables(fileOf('sample-12.ttf')))), 'TTF');
      isSample(fontOf(woff2File(storedTables(fileOf('sample-12.bitmap.ttf')))), 'strike');
    });

    it('refuses a transform that it does not know, and tables that end before the data does', () => {
      const tables = storedTables(fileOf('sample-12.ttf'));
      assert.equal(refusalOf(woff2File(tables.map(table => (table.tag === 'post' ? { ...table, transformed: true } : table)))), 'unreadable');
      assert.equal(refusalOf(woff2File(tables, 1)), 'unreadable');
    });

    it('reads the points of a transformed glyph in each form that their flags name, on the curve and off it', () => {
      // The first and the last flag of each form and some between, the bytes of the coordinates, and the way to the point
      // from the one before (WOFF 2, 5.2).
      const steps: [number, string, number, number][] = [
        [0, '05', 0, -5], [1, '05', 0, 5], [8, '07', 0, -1031], [9, '07', 0, 1031], [10, '05', -5, 0], [19, '07', 1031, 0],
        [20, '00', -1, -1], [21, '23', 3, -4], [26, '23', -3, 20], [52, '10', -34, -1], [83, 'ff', 64, 64],
        [84, '0000', -1, -1], [95, '0102', 2, 515], [98, '0304', -260, 5], [119, 'ffff', 768, 768],
        [120, '123456', -0x123, -0x456], [121, '123456', 0x123, -0x456], [126, '01020304', -0x102, 0x304], [127, '01020304', 0x102, 0x304],
      ];
      let x = 0, y = 0;
      const points = steps.map(([, , dx, dy], i) => [x += dx, y += dy, i % 3 === 1 ? 'quadratic' : 'on']);
      assert.deepEqual(pointsOf(outlines({
        contours: [0, 1], points: [steps.length], flags: steps.map(([flag], i) => (i % 3 === 1 ? 0x80 | flag : flag)),
        glyphs: [...steps.flatMap(([, bytes]) => hexBytes(bytes)), 0],
      })), [points]);
    });

    it('reads contours of any number of points, and passes over the instructions of a glyph and of a composite one', () => {
      // 300, 600 and 1,000 points in the three forms of a number over 252; then a square with two instructions, the square
      // moved by 300 and 100 with 600, and a line.
      const counts = [300, 600, 1000], square = [[11, 100], [1, 100], [10, 100], [0, 100]];
      const read = outlines({
        contours: [0, 3, 1, -1, 1], points: [255, 47, 254, 94, 253, 3, 232, 4, 2],
        flags: [...new Array(1900).fill(0).map((_, i) => 10 + i % 2), ...square.map(([flag]) => flag), 11, 1],
        glyphs: [...new Array(1900).fill(100), 0, ...square.map(([, by]) => by), 2, 254, 94, 7, 9, 0],
        composites: [...uint16(0x103), ...uint16(2), ...uint16(300), ...uint16(100)], instructions: new Array(602).fill(0),
      });
      assert.deepEqual(read.contours(1).map(contour => contour.length), counts);
      const corners = [[100, 0], [100, 100], [0, 100], [0, 0]];
      assert.deepEqual(pointsOf(read, 2), [corners.map(([x, y]) => [x, y, 'on'])]);
      assert.deepEqual(pointsOf(read, 3), [corners.map(([x, y]) => [x + 300, y + 100, 'on'])]);
      assert.deepEqual(pointsOf(read, 4), [[[7, 0, 'on'], [7, 9, 'on']]]);
    });

    it('reads the components of a composite glyph, placed by bytes or by words and scaled in each way or not', () => {
      const part = (flags: number, ...words: number[]) => [flags, 1, ...words].flatMap(uint16), more = 0x20, inWords = 1, offsets = 2;
      const composites = [
        // Moved by 10 and -20.
        ...part(offsets | more, 10 << 8 | 0xec),
        // Half as large, and moved by 300 and -100.
        ...part(offsets | inWords | 8 | more, 300, -100, 0x2000),
        // One and a half times as wide and upside down, and moved by 5 and 6.
        ...part(offsets | 0x40 | more, 5 << 8 | 6, 0x6000, 0xc000),
        // Turned a quarter to the left, and moved by -50 and 70.
        ...part(offsets | inWords | 0x80 | more, -50, 70, 0, 0x4000, 0xc000, 0),
        // The glyph itself.
        ...part(offsets, 0),
      ];
      const glyph = [[100, 0], [100, 200], [300, 200]];
      const read = outlines({ contours: [0, 1, -1], points: [3], flags: [11, 1, 11], glyphs: [100, 200, 200, 0], composites });
      assert.deepEqual(pointsOf(read, 1), [glyph.map(([x, y]) => [x, y, 'on'])]);
      assert.deepEqual(pointsOf(read, 2).map(contour => contour.map(([x, y]) => [x, y])), [
        [[110, -20], [110, 180], [310, 180]],
        [[350, -100], [350, 0], [450, 0]],
        [[155, 6], [155, -194], [455, -194]],
        [[-50, 170], [-250, 170], [-250, 370]],
        glyph,
      ]);
    });

    it('finds the glyphs of outlines of which more than 128 KB are built for a font with the short form of loca', () => {
      const square = [[11, 200], [1, 200], [10, 200], [0, 200]], many = 30000;
      const font = fontOf(transformedFile({
        contours: [0, 1, 1], points: [253, ...uint16(many), 4], flags: [...new Array(many).fill(0).map((_, i) => 11 - i % 2), ...square.map(([flag]) => flag)],
        glyphs: [...new Array(many).fill(100), 0, ...square.map(([, by]) => by), 0],
      }));
      assert.deepEqual(picture(font, 'B').slice(5, 9), ['..........', '##........', '##........', '..........']);
    });
  });

  describe('PCF', () => {
    // sample-12.pcf.gz unpacked; its numbers have their high byte first.
    const sample = () => new Uint8Array(zlib.gunzipSync(fileOf('sample-12.pcf.gz')));
    const held = codes.filter(code => code <= 0xffff);
    const metrics = (font: PixelFont) => [font.size, font.ascent, font.descent];

    it('takes ascent and descent from the BDF accelerators, else from the others, and the size from PIXEL_SIZE, else from both', () => {
      const bytes = sample(), view = new DataView(bytes.buffer);
      view.setInt32(pcfTable(bytes, ACCELERATORS).offset + 12, 9);
      view.setInt32(pcfTable(bytes, ACCELERATORS).offset + 16, 4);
      const { offset } = pcfTable(bytes, PROPERTIES);
      // The third of its properties, whose name follows those of the first two, FONT_ASCENT and FONT_DESCENT.
      const size = offset + 8 + 2 * 9, name = Buffer.from(bytes).indexOf('PIXEL_SIZE');
      assert.equal(view.getInt32(size + 5), 12);
      view.setInt32(size + 5, 11);
      assert.deepEqual(metrics(fontOf(bytes)), [11, 10, 2]);
      bytes.set(ascii('p'), name);
      assert.deepEqual(metrics(fontOf(bytes)), [12, 10, 2]);
      // Without the BDF accelerators, and then without properties.
      view.setUint32(pcfTable(bytes, BDF_ACCELERATORS).entry, 512, true);
      assert.deepEqual(metrics(fontOf(bytes)), [13, 9, 4]);
      view.setUint32(pcfTable(bytes, PROPERTIES).entry, 1024, true);
      assert.deepEqual(metrics(fontOf(bytes)), [13, 9, 4]);
    });

    it('reads rows of any pad, bytes and bits in each order and unit, metrics of both kinds, and encodings of part of the codes', () => {
      // Boxes of 20, 9 and 40 columns, the last of which lose those past the 32nd. A row of some takes several pads, and one
      // pad more or less puts each row elsewhere.
      const wide = ['#..................#', '.#...#........#..#..', '########............', '............########'];
      const narrow = ['#.......#', '.#.....#.', '..#...#..', '#########'], broad = wide.map(row => row + row);
      const glyphs: PcfGlyph[] = [
        { code: 0x2121, advance: 20, x: 0, y: 0, rows: wide }, { code: 0x217e, advance: 10, x: 1, y: -2, rows: narrow },
        { code: 0x2221, advance: 21, x: -1, y: 3, rows: [...wide].reverse() }, { code: 0x7e21, advance: 40, x: 2, y: 6, rows: broad },
        { code: 0x7e7e, advance: 9, x: 0, y: 1, rows: [...narrow].reverse() },
      ];
      const bits = (row: string) => [...row.slice(0, 32)].reduce((sum, pixel, c) => sum + (pixel === '#' ? 2 ** c : 0), 0);
      const held = glyphs.map(({ advance, x, y, rows }) => ({ advance, w: Math.min(rows[0].length, 32), h: 4, x, y, rows: rows.map(bits) }));
      const both = [false, true];
      for (const pad of [1, 2, 4, 8]) for (const unit of [1, 2, 4]) for (const lowByte of both) for (const lowBit of both) for (const compressed of both) {
        const form = { pad, unit, lowByte, lowBit, compressed }, font = fontOf(pcfFile(glyphs, form));
        assert.deepEqual(glyphs.map(({ code }) => font.glyph(code)), held, JSON.stringify(form));
        // The codes around those that the encodings span.
        for (const code of [0x2120, 0x2220, 0x7e20, 0x217f, 0x227f, 0x7e7f, 0x2021, 0x207e, 0x7f21, 0x7f7e, 0x21, 0x7e]) {
          assert.equal(font.glyph(code), undefined, `${JSON.stringify(form)} ${code.toString(16)}`);
        }
      }
    });

    it('reads of a glyph only the rows that the line shows', () => {
      // Each row has the number of itself in its pixels. The line has 10 rows over the baseline and 2 under it.
      const rowsOf = (count: number) => Array.from({ length: count }, (_, r) => Array.from({ length: 8 }, (__, c) => (r >> c & 1 ? '#' : '.')).join(''));
      const form = { pad: 1, unit: 1, lowByte: true, lowBit: true, compressed: false };
      const font = fontOf(pcfFile([{ code: 65, advance: 8, x: 0, y: -100, rows: rowsOf(130) }, { code: 66, advance: 8, x: 0, y: 12, rows: rowsOf(5) },
        { code: 67, advance: 8, x: 0, y: -9, rows: rowsOf(5) }], form));
      assert.deepEqual(font.glyph(65), { advance: 8, w: 8, h: 12, x: 0, y: -2, rows: [20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31] });
      for (const code of [66, 67]) {
        assert.deepEqual(font.glyph(code)!.rows, []);
        assert.deepEqual(cell(font, font.glyph(code)!), { width: 8, rows: new Array(12).fill(0) });
      }
    });

    it('reads a file that ends before its last table should, as bdftopcf gives accelerators of 48 bytes 100 of them', () => {
      const bytes = sample(), view = new DataView(bytes.buffer), { entry, offset } = pcfTable(bytes, BDF_ACCELERATORS);
      assert.deepEqual([view.getUint32(entry + 8, true), offset + 48], [48, bytes.length]);
      view.setUint32(entry + 8, 100, true);
      isSample(fontOf(bytes), 'PCF', held);
    });

    it('refuses a font without a table that it needs, and leaves out a glyph whose bitmap lies past its table', () => {
      for (const kind of [METRICS, BITMAPS, ENCODINGS]) {
        const bytes = sample();
        new DataView(bytes.buffer).setUint32(pcfTable(bytes, kind).entry, 512, true);
        assert.equal(refusalOf(bytes), 'unreadable', `${kind}`);
      }
      const bytes = sample(), view = new DataView(bytes.buffer);
      // The glyphs stand in the order of their codes.
      const at = [...held].sort((a, b) => a - b).indexOf(65);
      view.setUint32(pcfTable(bytes, BITMAPS).offset + 8 + at * 4, 0x7fffffff);
      const font = fontOf(bytes);
      assert.equal(font.glyph(65), undefined);
      isSample(font, 'the others', held.filter(code => code !== 65));
    });
  });

  describe('the character set of a BDF or PCF', () => {
    type Properties = Record<string, string>;
    // A font of these properties with a glyph for each code, as a BDF, where the FONT name is a line of its own, and as a PCF
    // with the glyphs of sample-12.pcf from the first on.
    const bdfOf = ({ FONT, ...properties }: Properties, held: number[]): Uint8Array => bdf([...(FONT ? [`FONT ${FONT}`] : []), 'FONTBOUNDINGBOX 8 8 0 -1',
      `STARTPROPERTIES ${Object.keys(properties).length + 2}`, 'FONT_ASCENT 7', 'FONT_DESCENT 1',
      ...Object.entries(properties).map(([name, value]) => `${name} "${value}"`), 'ENDPROPERTIES'], held.map((code, i) => ({ ...A, code, advance: i + 1 })));
    const pcfOf = (properties: Properties, held: number[]): Uint8Array => {
      const strings: number[] = [], put = (text: string) => strings.push(...ascii(text), 0) - text.length - 1;
      const entries = Object.entries(properties).flatMap(([name, value]) => [...uint32(put(name)), 1, ...uint32(put(value))]);
      const count = Object.keys(properties).length;
      const table = [4, 0, 0, 0, ...uint32(count), ...entries, ...new Array(-count & 3).fill(0), ...uint32(strings.length), ...strings];
      // Every code of two bytes, most of them without a glyph.
      const encodings = new Uint8Array(14 + 0x10000 * 2).fill(255);
      encodings.set([4, 0, 0, 0, ...uint16(0), ...uint16(255), ...uint16(0), ...uint16(255), 0, 0]);
      held.forEach((code, i) => encodings.set(uint16(i), 14 + code * 2));
      return withPcfTable(withPcfTable(new Uint8Array(zlib.gunzipSync(fileOf('sample-12.pcf.gz'))), PROPERTIES, table), ENCODINGS, encodings);
    };
    const forms: [string, typeof bdfOf][] = [['BDF', bdfOf], ['PCF', pcfOf]];
    // The two ways in which a font names its set, as in GB2312.1980-0.
    const named = (set: string): Properties[] => [
      { CHARSET_REGISTRY: set.slice(0, set.lastIndexOf('-')), CHARSET_ENCODING: set.slice(set.lastIndexOf('-') + 1) },
      { FONT: `-Test-Test-Medium-R-Normal--8-80-75-75-C-80-${set}` },
    ];
    // That each code of the font gives its glyph, the one that a font without a set has at the code, as each of the characters
    // beside it, and not as the code itself.
    const gives = (properties: Properties, pairs: [number, string][]) => {
      for (const [form, make] of forms) {
        const held = pairs.map(([code]) => code), plain = fontOf(make({}, held)), font = fontOf(make(properties, held));
        const given = new Set(pairs.flatMap(([, characters]) => [...characters].map(character => character.codePointAt(0)!)));
        for (const [code, characters] of pairs) {
          const message = `${form} ${JSON.stringify(properties)} ${code.toString(16)}`;
          assert.ok(plain.glyph(code), message);
          for (const character of characters) assert.deepEqual(font.glyph(character.codePointAt(0)!), plain.glyph(code), `${message} ${character}`);
          if (!given.has(code)) assert.equal(font.glyph(code), undefined, message);
        }
      }
    };

    it('gives each code as the character of the set that the properties name, in any case, or else the end of the FONT name', () => {
      // \u0430 is the Cyrillic a, \uff71 a katakana of half the width.
      const sets: [string, [number, string][]][] = [
        ['GB2312.1980-0', [[0x4463, '你'], [0x2121, '\u3000'], [65, 'A']]],
        ['gb2312.1980-1', [[0xc4e3, '你']]],
        ['GBK-0', [[0xc4e3, '你'], [0x8140, '丂'], [65, 'A']]],
        ['GB18030.2000-0', [[0xc4e3, '你'], [0x8140, '丂']]],
        ['Big5.ETen-0', [[0xa741, '你'], [0xa440, '一']]],
        ['BIG5-0', [[0xa741, '你']]],
        ['BIG5HKSCS-0', [[0xa741, '你']]],
        ['JISX0208.1983-0', [[0x2422, 'あ'], [0x3021, '亜']]],
        ['jisx0208.1990-0', [[0xa4a2, 'あ']]],
        ['JISX0201.1976-0', [[0xb1, '\uff71'], [65, 'A']]],
        ['KSC5601.1987-0', [[0x3021, '가']]],
        ['ksc5601.1987-1', [[0xb0a1, '가']]],
        ['ISO8859-2', [[0xa0, '\u00a0'], [0xb1, 'ą'], [65, 'A']]],
        ['iso8859-5', [[0xd0, '\u0430']]],
        ['KOI8-R', [[0xc1, '\u0430'], [0xa4, '\u2553'], [65, 'A']]],
        ['koi8-u', [[0xc1, '\u0430'], [0xa4, '\u0454'], [0xae, '╝'], [0xbe, '╬']]],
        ['TIS620.2533-0', [[0xa1, 'ก'], [65, 'A']]],
        ['microsoft-cp1250', [[0xb9, 'ą']]],
        ['Microsoft-CP1251', [[0xe0, '\u0430']]],
        ['microsoft-cp1252', [[0x80, '€']]],
        ['microsoft-cp1253', [[0xe1, 'α']]],
        ['microsoft-cp1254', [[0xf0, 'ğ']]],
        ['microsoft-cp1255', [[0xe0, 'א']]],
        ['microsoft-cp1256', [[0xc7, 'ا']]],
        ['microsoft-cp1257', [[0xe0, 'ą']]],
        ['microsoft-cp1258', [[0xfd, 'ư']]],
      ];
      for (const [set, pairs] of sets) for (const properties of named(set)) gives(properties, pairs);
      // The properties go before the name.
      gives({ ...named('ISO8859-5')[1], ...named('ISO8859-2')[0] }, [[0xb1, 'ą']]);
    });

    it('takes the codes for Unicode in a font of ISO 10646 or ISO 8859-1, of a set that it does not know, or of none', () => {
      const same: [number, string][] = [[0x4463, '\u4463'], [0xb1, '\u00b1'], [0x85, '\u0085'], [65, 'A']];
      // The last one is the name of something that every object has.
      for (const set of ['ISO10646-1', 'iso10646-1', 'ISO8859-1', 'FontSpecific-0', 'Adobe-FontSpecific', 'constructor-0']) {
        for (const properties of named(set)) gives(properties, same);
      }
      // A name names a set only where it has the 14 fields of a full one, each after a hyphen, in 255 characters.
      const names = ['Sample', 'Song-GBK-12', '-Song-GBK-12', 'Test-Test-Medium-R-Normal--8-80-75-75-C-80-GBK-0',
        '-Test-Medium-R-Normal--8-80-75-75-C-80-GBK-0', `-Test-${'Test'.repeat(60)}-Medium-R-Normal--8-80-75-75-C-80-GBK-0`];
      const none: Properties[] = [{}, { FAMILY_NAME: 'Big5' }, ...names.map(FONT => ({ FONT }))];
      for (const properties of none) gives(properties, same);
    });

    it('takes the set from a name whose family has a hyphen in itself, as that of sample-12.bdf', () => {
      gives({ FONT: '-Test-My-Song-Medium-R-Normal--8-80-75-75-C-80-GB2312.1980-0' }, [[0x4463, '你']]);
    });

    it('gives the glyph of a code that stands for two characters of Unicode to both', () => {
      // At these codes the tables of Unicode and of Windows have a different one each; at 0x213D of JIS X 0208 those of two
      // editions do.
      const twice: [string, [number, string][]][] = [
        ['JISX0208.1983-0', [[0x2141, '〜～'], [0x2142, '‖∥'], [0x215d, '−－'], [0x2171, '¢￠'], [0x2172, '£￡'], [0x224c, '¬￢'], [0x213d, '—―'], [0x2422, 'あ']]],
        ['JISX0201.1976-0', [[0x5c, '\\¥'], [0x7e, '~‾'], [65, 'A']]],
        ['GB2312.1980-0', [[0x2124, '·・'], [0x212a, '—―'], [0x4463, '你']]],
        ['GBK-0', [[0xa1a4, '·・'], [0xa1aa, '—―']]],
        ['GB18030.2000-0', [[0xa1a4, '·・'], [0xa1aa, '—―']]],
        ['BIG5-0', [[0xa145, '‧•'], [0xa14e, '﹑､'], [0xa1c2, '¯‾'], [0xa1e3, '～∼'], [0xa1f2, '⊕♁'], [0xa1f3, '⊙☉'], [0xa241, '∕／'], [0xa242, '﹨＼'],
          [0xa244, '￥¥'], [0xa246, '￠¢'], [0xa247, '￡£'], [0xa741, '你']]],
        ['BIG5HKSCS-0', [[0xa246, '￠¢']]],
      ];
      for (const [set, pairs] of twice) for (const properties of named(set)) gives(properties, pairs);
    });

    it('keeps the glyph that a font has of its own for the one of two such characters', () => {
      for (const properties of named('GBK-0')) gives(properties, [[0xa1aa, '—'], [0xa844, '―']]);
      for (const properties of named('BIG5-0')) gives(properties, [[0xa1fe, '／'], [0xa241, '∕'], [0xa240, '＼'], [0xa242, '﹨']]);
    });

    it('leaves out a code that the set does not hold, and reads the others', () => {
      for (const [, make] of forms) {
        const font = fontOf(make(named('JISX0208.1983-0')[0], [0x2422, 0x2921, 0xb1]));
        assert.ok(font.glyph(0x3042));
        assert.deepEqual([0x2422, 0x2921, 0xa9a1, 0xb1, 0xff71, 0xfffd].map(code => font.glyph(code)), new Array(6).fill(undefined));
      }
      // What follows stands at these codes on the pages of Windows, whose decoders serve for these sets.
      for (const set of ['ISO8859-9', 'ISO8859-11', 'TIS620.2533-0']) {
        for (const [form, make] of forms) {
          const font = fontOf(make(named(set)[0], [65, 0x80, 0x85, 0x93, 0x9f])), given = [...'A€…“Ÿ\u0080\u0085\u0093\u009f'];
          assert.deepEqual(given.filter(character => font.glyph(character.codePointAt(0)!) !== undefined), ['A'], `${form} ${set}`);
        }
      }
      // A code of two bytes in a set of one: with their high bits its bytes are „ and °.
      for (const [form, make] of forms) {
        const font = fontOf(make(named('microsoft-cp1251')[0], [65, 0x0430])), given = [...'A„°\u0430'];
        assert.deepEqual(given.filter(character => font.glyph(character.codePointAt(0)!) !== undefined), ['A'], form);
      }
      // A BDF can hold a code of more than two bytes; the last two of this one are those of U+3042.
      const font = fontOf(bdfOf(named('JISX0208.1983-0')[0], [0x2421, 0x12422]));
      assert.deepEqual([0x3041, 0x3042, 0x12422].map(code => font.glyph(code) !== undefined), [true, false, false]);
    });

    it('refuses a font of a set that the runtime has no decoder for, as none has for Johab, JIS X 0212, JIS X 0213 and CNS 11643', () => {
      for (const set of ['KSC5601.1992-3', 'JISX0212.1990-0', 'JISX0213.2000-1', 'jisx0213.2004-1', 'CNS11643.1992-2']) {
        for (const [form, make] of forms) {
          for (const properties of named(set)) assert.equal(refusalOf(make(properties, [0x8861, 65])), 'format', `${form} ${set}`);
        }
      }
    });
  });
});
