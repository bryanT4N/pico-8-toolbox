import * as assert from 'assert';
import { CodedClass, decode, encode } from '../src/text/rangeCoder';
import { randomOf } from './helpers';

const random = randomOf(59);
// The keys of a class start anywhere from those of one byte to those of four.
const STARTS = [0, 0xc2a0, 0xe4b880, 0xf0a0aeb0];

// A class of w by h pixels: its count of glyphs past one or two halvings of the counts or far under, its ink none, all or
// in between.
function classOf(w: number, h: number): CodedClass {
  const count = random.chance(0.2) ? 60 + random.below(100) : 1 + random.below(12), ink = [0, 0.1, 0.5, 1][random.below(4)];
  let key = STARTS[random.below(STARTS.length)];
  const row = () => Array.from({ length: w }, (_, x) => (random.chance(ink) ? 2 ** x : 0)).reduce((bits, bit) => bits + bit, 0);
  return { w, h, glyphs: Array.from({ length: count }, () => ({ key: key += 1 + random.below(random.chance(0.1) ? 40000 : 9), rows: Array.from({ length: h }, row) })) };
}
const randomClasses = () => Array.from({ length: 1 + random.below(6) }, () => classOf(1 + random.below(16), 1 + random.below(16)));
const shapesOf = (classes: readonly CodedClass[]) => classes.map(({ w, h, glyphs }) => ({ w, h, count: glyphs.length }));
const keysOf = (classes: readonly CodedClass[]) => classes.map(({ glyphs }) => glyphs.map(glyph => glyph.key));

describe('the stream of glyphs read back', () => {
  it('gives the keys of every class, whatever the box, the count and the ink of its glyphs', () => {
    const all = [[], ...Array.from({ length: 16 }, (_, k) => Array.from({ length: 16 }, (_, y) => classOf(k + 1, y + 1))), ...Array.from({ length: 200 }, randomClasses)];
    for (const classes of all) assert.deepEqual(decode(encode(classes).bytes, shapesOf(classes)), keysOf(classes));
  });

  it('gives nothing for a stream cut short, for random bytes and for the stream of other classes', () => {
    for (let n = 0; n < 60; n++) {
      const classes = randomClasses(), shapes = shapesOf(classes), { bytes } = encode(classes);
      // The decoder leaves the last byte of some streams unread.
      for (const end of [0, 1, ...Array.from({ length: 10 }, () => random.below(bytes.length - 1)), bytes.length - 2]) {
        assert.equal(decode(bytes.subarray(0, end), shapes), undefined, `${end} of ${bytes.length} bytes`);
      }
      assert.equal(decode(Uint8Array.from(bytes, () => random.below(256)), shapes), undefined);
      assert.equal(decode(encode(randomClasses()).bytes, shapes), undefined);
      assert.equal(decode(bytes, [...shapes, { w: 8, h: 8, count: 1 }]), undefined);
    }
  });

  it('gives nothing for a key of more than the 32 bits of a number of PICO-8', () => {
    assert.equal(decode(new Uint8Array(70000), [{ w: 16, h: 16, count: 32767 }]), undefined);
  });
});
