// The tables of a WOFF 2 file (m7 flow Call 14): one brotli stream holds them all, where glyf with loca, and hmtx, can have
// a form of their own (W3C, WOFF File Format 2.0, 4 and 5). From that form they are built with what the readers here take
// from them, which the boxes and the instructions of glyphs and the side bearings are not.
import { part, tableOf, tagAt, viewOf } from './sfnt';
import type { Tables } from './sfnt';

// A collection is another format.
export function readWoff2(bytes: Uint8Array, brotli: (data: Uint8Array) => Uint8Array): Tables | 'format' | 'unreadable' {
  try {
    return tagAt(viewOf(bytes), 4) === 'ttcf' ? 'format' : tablesOf(bytes, brotli);
  } catch {
    return 'unreadable';
  }
}

// The tags that the directory names by their number; after 63 the tag itself follows.
const TAGS = ('cmap,head,hhea,hmtx,maxp,name,OS/2,post,cvt ,fpgm,glyf,loca,prep,CFF ,VORG,EBDT,EBLC,gasp,hdmx,kern,LTSH,PCLT,VDMX,vhea,vmtx,BASE,'
  + 'GDEF,GPOS,GSUB,EBSC,JSTF,MATH,CBDT,CBLC,COLR,CPAL,SVG ,sbix,acnt,avar,bdat,bloc,bsln,cvar,fdsc,feat,fmtx,fvar,gvar,hsty,just,lcar,mort,'
  + 'morx,opbd,prop,trak,Zapf,Silf,Glat,Gloc,Feat,Sill').split(',');
// The version by which the directory says that a table has a form of its own. Version 3 leaves glyf and loca as they are,
// and version 0 every other table.
const TRANSFORMED: Readonly<Record<string, number>> = { glyf: 0, loca: 0, hmtx: 1 };

// Numbers read one after the other; a read past the end throws.
class Stream {
  constructor(private readonly view: DataView, public at = 0) {}
  uint8(): number {
    return this.view.getUint8(this.at++);
  }
  uint16(): number {
    this.at += 2;
    return this.view.getUint16(this.at - 2);
  }
  // UIntBase128: 7 bits in each byte, whose high bit says that another follows.
  base128(): number {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const byte = this.uint8();
      value = value * 128 + (byte & 127);
      if (byte < 128) return value;
    }
    throw new RangeError('a number of more than 5 bytes');
  }
  // 255UInt16: a byte up to 252, else more bytes as that one says.
  short(): number {
    const code = this.uint8();
    return code === 253 ? this.uint16() : code === 254 ? 506 + this.uint8() : code === 255 ? 253 + this.uint8() : code;
  }
}

// What the directory and the data do not agree on throws.
function tablesOf(bytes: Uint8Array, brotli: (data: Uint8Array) => Uint8Array): Tables {
  const view = viewOf(bytes), directory = new Stream(view, 48);
  const entries = Array.from({ length: view.getUint16(12) }, () => {
    const flags = directory.uint8(), version = flags >> 6;
    let tag = TAGS[flags & 63];
    if (tag === undefined) {
      tag = tagAt(view, directory.at);
      directory.at += 4;
    }
    const transformed = version !== (tag === 'glyf' || tag === 'loca' ? 3 : 0);
    if (transformed && version !== TRANSFORMED[tag]) throw new RangeError('a transform that is not known');
    const length = directory.base128();
    return { tag, transformed, length: transformed ? directory.base128() : length };
  });
  const data = brotli(part(bytes, directory.at, view.getUint32(20)));
  const tables = new Map<string, DataView>(), sources = new Map<string, DataView>();
  let at = 0;
  for (const { tag, transformed, length } of entries) {
    (transformed ? sources : tables).set(tag, viewOf(part(data, at, length)));
    at += length;
  }
  if (at !== data.length) throw new RangeError('data after the last table');

  const glyf = sources.get('glyf'), hmtx = sources.get('hmtx');
  if (glyf) {
    const outlines = outlineTables(glyf);
    tables.set('glyf', outlines.glyf);
    tables.set('loca', outlines.loca);
    // head says which form loca has.
    const head = tableOf(tables, 'head'), long = viewOf(new Uint8Array(head.buffer, head.byteOffset, head.byteLength).slice());
    long.setInt16(50, 1);
    tables.set('head', long);
  }
  if (hmtx) tables.set('hmtx', metricsTable(hmtx, tableOf(tables, 'hhea').getUint16(34)));
  return tables;
}

// glyf and loca from the transformed glyf (5.1 and 5.2). The coordinates are all written in 16 bits, so that glyf can be
// longer than it was and loca needs its long form, whatever form it had.
function outlineTables(source: DataView): { glyf: DataView; loca: DataView } {
  const bytes = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  // The counts of the contours of each glyph, of the points of each contour, a flag for each point, the coordinates of the
  // points, and the components of composite glyphs; then the boxes and the instructions.
  const lengths = [0, 1, 2, 3, 4].map(i => source.getUint32(8 + i * 4));
  let start = 36;
  const [contours, points, flags, glyphs, composites] = lengths.map(length => {
    const stream = new Stream(viewOf(part(bytes, start, length)));
    start += length;
    return stream;
  });

  const numGlyphs = source.getUint16(4);
  // The most that can come of these streams: 12 bytes for each glyph, 2 for each contour, which has a byte at least for
  // its count, 5 for each point, which has a byte at least both for its flag and its coordinates, and the components.
  const glyf = viewOf(new Uint8Array(numGlyphs * 12 + lengths[1] * 2 + Math.min(lengths[2], lengths[3]) * 5 + lengths[4]));
  const loca = viewOf(new Uint8Array((numGlyphs + 1) * 4));
  let p = 0;
  const put = (value: number) => {
    glyf.setUint16(p, value);
    p += 2;
  };

  const simple = (n: number) => {
    let count = 0;
    for (let i = 0; i < n; i++) {
      count += points.short();
      put(count - 1);
    }
    if (count > 0x10000) throw new RangeError('more points than a glyph can number');
    put(0);
    const xs = p + count, ys = xs + count * 2;
    const signed = (sign: number, value: number) => (sign & 1 ? value : -value);
    for (let i = 0; i < count; i++) {
      const flag = flags.uint8(), form = flag & 127;
      let dx = 0, dy = 0;
      if (form < 10) dy = signed(form, (form >> 1) * 256 + glyphs.uint8());
      else if (form < 20) dx = signed(form, ((form - 10) >> 1) * 256 + glyphs.uint8());
      else if (form < 84) {
        const both = glyphs.uint8();
        dx = signed(form, 1 + ((form - 20) >> 4) * 16 + (both >> 4));
        dy = signed(form >> 1, 1 + ((form - 20) >> 2 & 3) * 16 + (both & 15));
      } else if (form < 120) {
        dx = signed(form, 1 + Math.floor((form - 84) / 12) * 256 + glyphs.uint8());
        dy = signed(form >> 1, 1 + ((form - 84) % 12 >> 2) * 256 + glyphs.uint8());
      } else if (form < 124) {
        const high = glyphs.uint8(), middle = glyphs.uint8();
        dx = signed(form, high << 4 | middle >> 4);
        dy = signed(form >> 1, (middle & 15) << 8 | glyphs.uint8());
      } else {
        dx = signed(form, glyphs.uint16());
        dy = signed(form >> 1, glyphs.uint16());
      }
      glyf.setUint8(p + i, flag & 128 ? 0 : 1);
      glyf.setInt16(xs + i * 2, dx);
      glyf.setInt16(ys + i * 2, dy);
    }
    p = ys + count * 2;
    // The length of the instructions stands among the coordinates.
    glyphs.short();
  };

  const composite = () => {
    let flag: number, instructions = false;
    do {
      flag = composites.uint16();
      put(flag);
      // The glyph, the two numbers that place it, in bytes or in words, and a scale of one number, two or four.
      const words = 1 + (flag & 1 ? 2 : 1) + (flag & 8 ? 1 : flag & 0x40 ? 2 : flag & 0x80 ? 4 : 0);
      for (let i = 0; i < words; i++) put(composites.uint16());
      instructions ||= (flag & 0x100) !== 0;
    } while (flag & 0x20);
    if (instructions) glyphs.short();
  };

  for (let gid = 0; gid < numGlyphs; gid++) {
    const n = contours.uint16();
    if (n > 0) {
      // The box after the count of the contours stays 0.
      put(n);
      p += 8;
      if (n < 0x8000) simple(n);
      else composite();
    }
    loca.setUint32((gid + 1) * 4, p);
  }
  return { glyf: new DataView(glyf.buffer, 0, p), loca };
}

// hmtx from its transformed form (5.4): a byte of flags and the advances, then what side bearings the outlines do not
// tell. These stay 0 here.
function metricsTable(source: DataView, count: number): DataView {
  const hmtx = viewOf(new Uint8Array(count * 4));
  for (let i = 0; i < count; i++) hmtx.setUint16(i * 4, source.getUint16(1 + i * 2));
  return hmtx;
}
