import * as assert from 'assert';
import * as fs from 'fs';
import * as zlib from 'zlib';
import { cell, FontRefusal, PixelFont, readFont } from '../src/text/font';
import { fixture } from './helpers';

const fileOf = (name: string) => new Uint8Array(fs.readFileSync(fixture(`text/${name}`)));
const read = (bytes: Uint8Array) => readFont(bytes, zlib.inflateSync);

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

// A TrueType file of the given tables.
function sfnt(tables: Record<string, Uint8Array>): Uint8Array {
  const tags = Object.keys(tables).sort();
  let length = 12 + tags.length * 16;
  const offsets = tags.map(tag => {
    const at = length;
    length += Math.ceil(tables[tag].length / 4) * 4;
    return at;
  });
  const bytes = new Uint8Array(length), view = new DataView(bytes.buffer);
  view.setUint32(0, 0x00010000);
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

// A TrueType font at 1,000 units to the em whose glyph g + 1 is one contour of the on-curve points glyphs[g]
// ([x0, y0, x1, y1, ...]), and whose cmap maps no character.
function outlineFile(glyphs: number[][]): Uint8Array {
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
  maxpView.setUint16(4, glyphs.length + 1);
  hmtxView.setUint16(0, 500);
  const [glyf, glyfView] = table(glyphs.reduce((sum, points) => sum + 14 + points.length * 2.5, 0));
  const [loca, locaView] = table((glyphs.length + 2) * 4);
  let p = 0;
  glyphs.forEach((points, g) => {
    locaView.setUint32((g + 1) * 4, p);
    const n = points.length / 2;
    glyfView.setInt16(p, 1);
    glyfView.setUint16(p + 10, n - 1);
    p += 14;
    glyf.fill(1, p, p + n);
    p += n;
    for (const axis of [0, 1]) {
      for (let k = 0; k < n; k++, p += 2) glyfView.setInt16(p, points[k * 2 + axis] - (k ? points[k * 2 - 2 + axis] : 0));
    }
  });
  locaView.setUint32((glyphs.length + 1) * 4, p);
  // One subtable of format 4 with only the segment that ends the table.
  const [cmap, cmapView] = table(36);
  cmapView.setUint16(2, 1);
  cmapView.setUint16(4, 3);
  cmapView.setUint16(6, 1);
  cmapView.setUint32(8, 12);
  cmapView.setUint16(12, 4);
  cmapView.setUint16(14, 24);
  cmapView.setUint16(18, 2);
  cmapView.setUint16(26, 0xffff);
  cmapView.setUint16(30, 0xffff);
  cmapView.setInt16(32, 1);
  return sfnt({ head, hhea, maxp, hmtx, loca, glyf, cmap });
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
  const bytes = new Uint8Array(font.length + eblc.length);
  bytes.set(font);
  bytes.set(eblc, font.length);
  new DataView(bytes.buffer).setUint32(record + 8, font.length);
  new DataView(bytes.buffer).setUint32(record + 12, eblc.length);
  return bytes;
}

describe('pixel fonts', () => {
  const codes = codesOf('sample-12.bdf');
  const bdf12 = fontOf(fileOf('sample-12.bdf'));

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
    const bdfCells = cellsOf(bdf12, codes);
    assert.ok(bdfCells.some(c => c!.rows.some(row => row !== 0)));
    for (const name of ['sample-12.ttf', 'sample-12.woff', 'sample-12.bitmap.ttf']) {
      const font = fontOf(fileOf(name));
      assert.deepEqual([font.size, font.ascent, font.descent], [12, 10, 2], name);
      assert.deepEqual(cellsOf(font, codes), bdfCells, name);
    }
  });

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

  it('tells the formats that it does not read by the first bytes of the file', () => {
    assert.deepEqual(['start-cff.otf', 'start-woff2.woff2', 'start-collection.ttc', 'start-pcf.pcf', 'start-nothing.ttf'].map(name => refusalOf(fileOf(name))),
      ['format', 'format', 'format', 'format', 'unreadable']);
    const cffInWoff = fileOf('sample-12.woff');
    cffInWoff.set([0x4f, 0x54, 0x54, 0x4f], 4);
    assert.equal(refusalOf(cffInWoff), 'format');
    assert.equal(refusalOf(new Uint8Array(0)), 'unreadable');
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
});
