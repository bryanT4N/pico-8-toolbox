// The glyph stream (m7 Call 4, encode and decode of the prototype rc.js): an adaptive binary range coder whose every step
// PICO-8 can repeat on the 32 bits of its numbers. A count is kept for 0 and for 1 in each context, both start at 1; the
// range stays under 2^31 so that PICO-8 compares it as a positive number, and is refilled a byte at a time when it falls
// under 2^23. It starts at 2^24, so the first two bytes are always 0 and are left out, and the decoder starts by reading
// three bytes as any refill.

const REFILL = 0x800000;
// The generated code halves its counts after the same number of glyphs of a class (j%64).
const EVERY = 64;
// The contexts have the numbers that they have in the generated code: the pixels' from 0 to 511, then one for each place in
// the length of a number and one for its digits.
const LENGTH = 5000, DIGITS = 5100;

// What the encoder and the decoder have to do alike, as the generated code does it.
class Coder {
  protected readonly zeros = new Uint32Array(DIGITS + 1).fill(1);
  protected readonly ones = new Uint32Array(DIGITS + 1).fill(1);

  // The part of a range that a 0 takes in a context. The range is under 2^31, so | 0 only drops the fraction.
  protected zeroPart(range: number, ctx: number): number {
    return ((range / (this.zeros[ctx] + this.ones[ctx])) | 0) * this.zeros[ctx];
  }

  halve(): void {
    for (const counts of [this.zeros, this.ones]) for (let k = 0; k < counts.length; k++) counts[k] = (counts[k] >> 1) + 1;
  }
}

class Encoder extends Coder {
  private low = 0;
  private range = 0x1000000;
  private cache = 0;
  cacheSize = 1;
  readonly out: number[] = [];

  bit(ctx: number, b: number): void {
    const bound = this.zeroPart(this.range, ctx);
    if (!b) {
      this.range = bound;
      this.zeros[ctx]++;
    } else {
      this.low += bound;
      this.range -= bound;
      this.ones[ctx]++;
    }
    while (this.range < REFILL) {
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
      this.bit(LENGTH + i, 0);
      this.bit(DIGITS, (v >>> (l - 1 - i)) & 1);
    }
    this.bit(LENGTH + l, 1);
  }

  finish(): Uint8Array {
    for (let i = 0; i < 5; i++) this.shiftLow();
    if (this.out[0] !== 0 || this.out[1] !== 0) throw new Error('the stream does not start with two zero bytes');
    return Uint8Array.from(this.out.slice(2));
  }
}

class Decoder extends Coder {
  private range = 1;
  // How far the stream lies past the start of the range.
  past = 0;
  // The bytes read, which go on as 0 after the stream's end.
  read = 0;

  constructor(private readonly bytes: Uint8Array) {
    super();
  }

  bit(ctx: number): number {
    while (this.range < REFILL) {
      this.range *= 256;
      this.past = this.past * 256 + (this.read < this.bytes.length ? this.bytes[this.read] : 0);
      this.read++;
    }
    const bound = this.zeroPart(this.range, ctx);
    if (this.past < bound) {
      this.range = bound;
      this.zeros[ctx]++;
      return 0;
    }
    this.past -= bound;
    this.range -= bound;
    this.ones[ctx]++;
    return 1;
  }

  num(): number {
    let v = 1;
    for (let i = 0; i < 32 && this.bit(LENGTH + i) === 0; i++) v = v * 2 + this.bit(DIGITS);
    return v;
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

// The keys of each class of a stream, whose classes have these boxes, of 16 by 16 at most, and counts of glyphs. Undefined
// where the bytes show that they are no stream of such classes: the decoder reads past their end or a key of more than the
// 32 bits of a number of PICO-8, or does not end at the very start of its range, where it ends for every stream of encode.
export function decode(bytes: Uint8Array, classes: readonly { w: number; h: number; count: number }[]): number[][] | undefined {
  const d = new Decoder(bytes), all: number[][] = [];
  for (const { w, h, count } of classes) {
    const keys: number[] = [];
    let key = 0;
    for (let j = 0; j < count; j++) {
      key += d.num();
      let up = 0, up2 = 0xffff;
      for (let y = 0; y < h; y++) {
        const flags = y === h - 1 ? 256 : 0;
        let cur = 0;
        for (let x = 0; x < w; x++) cur |= d.bit(context(flags, cur, up, up2, x, w)) << x;
        up2 = up;
        up = cur;
      }
      if (d.read > bytes.length || key > 0xffffffff) return undefined;
      keys.push(key);
      if ((j + 1) % EVERY === 0) d.halve();
    }
    all.push(keys);
  }
  return d.past === 0 ? all : undefined;
}
