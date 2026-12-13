// The glyph stream (m7 Call 4, encode of the prototype rc.js): an adaptive binary range coder whose every step PICO-8
// can repeat on the 32 bits of its numbers. A count is kept for 0 and for 1 in each context, both start at 1; the range
// stays under 2^31 so that PICO-8 compares it as a positive number, and is refilled a byte at a time when it falls under
// 2^23. It starts at 2^24, so the first two bytes are always 0 and are left out, and the decoder starts by reading three
// bytes as any refill.

const ONE = 2048;
// The generated code halves its counts after the same number of glyphs of a class (j%64).
const EVERY = 64;

class Encoder {
  private low = 0;
  private range = 0x1000000;
  private cache = 0;
  cacheSize = 1;
  readonly out: number[] = [];
  private readonly n = new Map<number, number>();

  bit(ctx: number, b: number): void {
    const a = this.n.get(ctx) ?? 1, c = this.n.get(ctx + ONE) ?? 1;
    const bound = Math.floor(this.range / (a + c)) * a;
    if (!b) {
      this.range = bound;
      this.n.set(ctx, a + 1);
    } else {
      this.low += bound;
      this.range -= bound;
      this.n.set(ctx + ONE, c + 1);
    }
    while (this.range < 0x800000) {
      this.range *= 256;
      this.shiftLow();
    }
  }

  private shiftLow(): void {
    if (this.low < 0xff000000 || this.low >= 0x100000000) {
      const carry = this.low >= 0x100000000 ? 1 : 0;
      let temp = this.cache;
      do {
        this.out.push((temp + carry) & 0xff);
        temp = 0xff;
      } while (--this.cacheSize !== 0);
      this.cache = Math.floor(this.low / 0x1000000) & 0xff;
    }
    this.cacheSize++;
    this.low = (this.low % 0x1000000) * 256;
  }

  // A whole number of 1 or more: before each bit after its first a 0, after the last a 1.
  num(v: number): void {
    const l = 31 - Math.clz32(v);
    for (let i = 0; i < l; i++) {
      this.bit(5000 + i, 0);
      this.bit(5100, (v >>> (l - 1 - i)) & 1);
    }
    this.bit(5000 + l, 1);
  }

  halve(): void {
    for (const [k, v] of this.n) this.n.set(k, (v >> 1) + 1);
  }

  finish(): Uint8Array {
    for (let i = 0; i < 5; i++) this.shiftLow();
    if (this.out[0] !== 0 || this.out[1] !== 0) throw new Error('the stream does not start with two zero bytes');
    return Uint8Array.from(this.out.slice(2));
  }
}

// The context of the pixel in column x of a row: WW, W of this row; NWW, NW, N, NE, NEE of the row above, where the
// last column has 1 for NEE; N of the row above that, which reads 1 on the first row; flags is 256 on the last row.
const context = (flags: number, cur: number, up: number, up2: number, x: number, w: number) =>
  flags + ((cur << 2 >>> x) & 3) + ((((up << 2 >>> x) & 31) << 2) | (x === w - 1 ? 64 : 0)) + (((up2 >>> x) & 1) << 7);

// A class of glyphs: their box, w columns by h rows, and the glyphs sorted by key, each row's low bit its left column.
export interface CodedClass { w: number; h: number; glyphs: readonly { key: number; rows: readonly number[] }[] }

// The stream holds the keys and the pixels; the boxes, the counts and the moves go into the code that reads it. marks
// has for each class the bytes by which the stream grew over it; the last class takes the stream's end as well, so that
// the marks add up to the stream.
export function encode(classes: readonly CodedClass[]): { bytes: Uint8Array; marks: number[] } {
  const e = new Encoder(), marks: number[] = [];
  let at = 2;   // the two zero bytes that finish leaves out
  for (const c of classes) {
    let key = 0;
    c.glyphs.forEach((g, j) => {
      e.num(g.key - key);
      key = g.key;
      for (let y = 0; y < c.h; y++) {
        const up = y > 0 ? g.rows[y - 1] : 0, up2 = y > 1 ? g.rows[y - 2] : y === 0 ? 0xffff : 0, cur = g.rows[y];
        const flags = y === c.h - 1 ? 256 : 0;
        for (let x = 0; x < c.w; x++) e.bit(context(flags, cur, up, up2, x, c.w), (cur >>> x) & 1);
      }
      if ((j + 1) % EVERY === 0) e.halve();
    });
    const now = e.out.length + e.cacheSize;
    marks.push(now - at);
    at = now;
  }
  const bytes = e.finish();
  if (marks.length) marks[marks.length - 1] += bytes.length + 2 - at;
  return { bytes, marks };
}
