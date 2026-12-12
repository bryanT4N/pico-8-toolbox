import * as assert from 'assert';
import type { Pixels } from '../src/art/fit';
import { chain, isStripOf, reduceFrom, stripColourOf, stripOf } from '../src/art/strip';
import type { Points } from '../src/art/strip';
import { pixels } from './imageHelpers';

const hex = (colour: number) => '#' + colour.toString(16).padStart(6, '0');
const value = (written: string) => parseInt(written.slice(1), 16);
const channels = (colour: number) => [colour >> 16, (colour >> 8) & 255, colour & 255];

// A picture of one row: count pixels of each colour, in the order given, at the alpha 255 unless given.
function row(colours: readonly (readonly [number, number, number?])[]): Pixels {
  const run = colours.flatMap(([colour, count, alpha = 255]) => Array<number[]>(count).fill([...channels(colour), alpha]));
  return pixels(run.length, 1, x => run[x]);
}

// The points of the reduction for colours, each [colour, its pixels], as stripOf makes them for a picture of 32,768
// colours or fewer.
const pointsOf = (colours: readonly (readonly [number, number])[]): Points => ({
  pixels: Float64Array.from(colours, ([, count]) => count),
  sums: Float64Array.from(colours.flatMap(([colour, count]) => channels(colour).map(channel => channel * count))),
});

// The CIELAB of a colour in sRGB under the white point D65, written out here apart from the module.
function cielab(colour: number): [number, number, number] {
  const linear = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const f = (t: number) => (t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29);
  const [r, g, b] = channels(colour).map(linear);
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = f(0.2126729 * r + 0.7151522 * g + 0.0721750 * b);
  const z = f((0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const deltaE76 = (p: readonly number[], q: readonly number[]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

// Whether colours are in the order of the strip (m6 design 3.3): the first of least L*, and each next the nearest in
// ΔE76 to the one before it of those not yet placed. A tie of real colours does not occur, so this checks no tie.
function chained(colours: readonly number[]): boolean {
  const lab = colours.map(cielab);
  if (lab.some(([l]) => l < lab[0][0])) return false;
  return lab.every((last, i) => i === lab.length - 1 || lab.slice(i + 2).every(other => deltaE76(last, lab[i + 1]) <= deltaE76(last, other)));
}

describe('the strip of a picture', () => {
  // Black, a dark grey, a dark blue, a light grey and a red, in the order of a chain from black, which is not the order
  // of L*: the dark blue is darker than the dark grey, and the red darker than the light grey.
  it('gives the colours of a picture of 32 colours or fewer, the darkest first and then each the nearest to the last', () => {
    const five = ['#ff004d', '#c2c3c7', '#1d2b53', '#404040', '#000000'].map(value);
    const strip = stripOf(row([[five[0], 3], [five[1], 1], [five[2], 7], [five[3], 2], [five[4], 1]]));
    assert.deepStrictEqual(strip.map(hex), ['#000000', '#404040', '#1d2b53', '#c2c3c7', '#ff004d']);
    assert.ok(chained(strip));
    const byLightness = [...five].sort((a, b) => cielab(a)[0] - cielab(b)[0]);
    assert.notDeepStrictEqual(strip, byLightness);
  });

  it('counts the opaque pixels alone, those of an alpha of 128 or more', () => {
    const red = value('#ff004d'), green = value('#00e436'), blue = value('#29adff');
    assert.deepStrictEqual(stripOf(row([[red, 2, 128], [green, 3, 127], [blue, 1, 0]])), [red]);
    assert.deepStrictEqual(stripOf(row([[green, 3, 127], [blue, 1, 0]])), []);
  });

  // No two colours of 24 bits have the same L*, as all 16,777,216 of them were checked, and ties of ΔE76 among them are
  // as rare, so the ties are given here as points of CIELAB.
  it('takes the lower colour where two points tie in L* or in ΔE76', () => {
    const point = (colour: number, l: number, a: number, b: number) => ({ colour, l, a, b });
    // Two points of the least L*, 5.
    const pair = [point(0x000200, 5, 0, 0), point(0x000100, 5, 1, 0)];
    assert.deepStrictEqual([chain(pair), chain([...pair].reverse())], [[0x000100, 0x000200], [0x000100, 0x000200]]);
    // Two points at a ΔE76 of 5 from the first.
    const three = [point(0x000300, 3, 4, 0), point(0x000000, 0, 0, 0), point(0x000200, 3, -4, 0)];
    assert.deepStrictEqual([chain(three), chain([...three].reverse())], [[0x000000, 0x000200, 0x000300], [0x000000, 0x000200, 0x000300]]);
  });

  // The start of k-means++ leaves no centre without a colour and no two centres alike on the pictures of these tests, so
  // the rounds are given a start here (m6 Call 11). #ffffff is far from both colours, which the centre at black takes.
  it('drops a centre that no colour is nearest to', () => {
    assert.deepStrictEqual(reduceFrom(pointsOf([[0x000000, 1], [0x0a0a0a, 1]]), [[0, 0, 0], [255, 255, 255]]).map(hex), ['#050505']);
  });

  // #010000 and #000100 are as near to both centres and go to the first, whose mean, 0.5, 0.5, 0, rounds to #010100, the
  // second centre (m6 Call 11).
  it('merges centres that round to the same colour', () => {
    assert.deepStrictEqual(reduceFrom(pointsOf([[0x010000, 1], [0x000100, 1], [0x010100, 1]]), [[0, 0, 0], [1, 1, 0]]).map(hex), ['#010100']);
  });

  // 300 colours of a gradient, red across and green down, each of 1 to 4 pixels, and transparent pixels of other colours
  // that do not count.
  it('reduces a picture of more than 32 colours to 32, the same each time, each the rounded mean of its nearest colours', () => {
    const colours = Array.from({ length: 300 }, (_, i) => ((i % 20) * 13 << 16) | (Math.floor(i / 20) * 17 << 8) | 128);
    const counted: [number, number, number?][] = colours.map((colour, i) => [colour, (i * 7) % 4 + 1]);
    const picture = row([...counted, [value('#ff00ff'), 5, 0], [value('#00ffff'), 5, 100]]);
    const strip = stripOf(picture);
    assert.equal(strip.length, 32);
    assert.equal(new Set(strip).size, 32);
    // The same picture again, and with its pixels in the opposite order, which has the same colours and counts.
    const reversed = { ...picture, data: Uint8Array.from({ length: picture.data.length }, (_, i) => picture.data[picture.data.length - 4 * Math.floor(i / 4) - 4 + i % 4]) };
    assert.deepStrictEqual([stripOf(picture), stripOf(reversed)], [strip, strip]);
    // Each strip colour is the mean of the colours whose strip colour it is, weighted by their pixels, rounded.
    const means = strip.map(centre => {
      const nearest = counted.filter(([colour]) => stripColourOf(strip, colour) === centre);
      const pixelCount = nearest.reduce((sum, [, count]) => sum + count, 0);
      const mean = [0, 1, 2].map(c => Math.round(nearest.reduce((sum, [colour, count]) => sum + channels(colour)[c] * count, 0) / pixelCount));
      return (mean[0] << 16) | (mean[1] << 8) | mean[2];
    });
    assert.deepStrictEqual(means.map(hex), strip.map(hex));
    assert.ok(chained(strip));
  });

  // 256 × 256 pixels, each of another colour, red across, green down and blue mixed from both: 65,536 colours, more than
  // 32,768, so the colours whose red, green and blue agree in their top 5 bits take part as one group, at the mean of its
  // pixels (m6 design 3.3, Ruling 3).
  it('reduces a picture of more than 32,768 colours by groups of colours, each strip colour the rounded mean of the pixels of the groups nearest to it', () => {
    const colourAt = (x: number, y: number) => (x << 16) | (y << 8) | ((x * 3 + y * 5) & 255);
    const picture = pixels(256, 256, (x, y) => [...channels(colourAt(x, y)), 255]);
    const strip = stripOf(picture);
    assert.ok(strip.length <= 32 && new Set(strip).size === strip.length);
    const reversed = { ...picture, data: Uint8Array.from({ length: picture.data.length }, (_, i) => picture.data[picture.data.length - 4 * Math.floor(i / 4) - 4 + i % 4]) };
    assert.deepStrictEqual([stripOf(picture), stripOf(reversed)], [strip, strip]);
    // Each group's pixels and the sums of their red, green and blue, written out here apart from the module.
    const groups = new Map<number, { count: number; sums: number[] }>();
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const rgb = channels(colourAt(x, y)), key = ((rgb[0] >> 3) << 10) | ((rgb[1] >> 3) << 5) | (rgb[2] >> 3);
        const group = groups.get(key) ?? { count: 0, sums: [0, 0, 0] };
        group.count++;
        rgb.forEach((value, c) => (group.sums[c] += value));
        groups.set(key, group);
      }
    }
    const ofStrip = strip.map(() => ({ count: 0, sums: [0, 0, 0] }));
    for (const { count, sums } of groups.values()) {
      const distances = strip.map(colour => channels(colour).reduce((sum, value, c) => sum + (sums[c] / count - value) ** 2, 0));
      const near = ofStrip[distances.indexOf(Math.min(...distances))];
      near.count += count;
      sums.forEach((sum, c) => (near.sums[c] += sum));
    }
    const means = ofStrip.map(({ count, sums }) => sums.reduce((colour, sum) => colour * 256 + Math.round(sum / count), 0));
    assert.deepStrictEqual(means.map(hex), strip.map(hex));
    assert.ok(chained(strip));
  });

  it('gives a colour the nearest strip colour by red, green and blue, the earlier on a tie', () => {
    const strip = [0x000000, 0x0000ff];
    assert.deepStrictEqual([0x00007f, 0x000080, 0x0000ff, 0x000000].map(colour => hex(stripColourOf(strip, colour))), ['#000000', '#0000ff', '#0000ff', '#000000']);
    // #000008 is 64 from both #000010 and #000000.
    assert.deepStrictEqual([hex(stripColourOf([0x000010, 0x000000], 0x000008)), hex(stripColourOf([0x000000, 0x000010], 0x000008))], ['#000010', '#000000']);
    // A colour of a picture of 32 colours or fewer is its own strip colour.
    const picture = row(['#3a9d4a', '#6cc24a', '#d8343a', '#ffec27', '#fff1e8'].map(written => [value(written), 1]));
    const own = stripOf(picture);
    assert.deepStrictEqual(own.map(colour => stripColourOf(own, colour)), own);
  });

  // A view sends a strip with a block of its picture (m6 Call 11).
  it('takes as a block\'s strip 1 to 32 distinct colours of 24 bits, or none for a block of no opaque pixel', () => {
    const opaque = row([[0xff004d, 1]]).data, clear = row([[0xff004d, 1, 127]]).data;
    const thirtyTwo = Array.from({ length: 32 }, (_, i) => i * 1000);
    const taken = [[0], [0xffffff], thirtyTwo].map(strip => isStripOf(strip, opaque));
    const refused = [[], [...thirtyTwo, 32000], [1, 1], [-1], [0x1000000], [1.5], ['1'], null, {}].map(strip => isStripOf(strip, opaque));
    assert.deepStrictEqual([taken, refused, isStripOf([], clear), isStripOf([5], clear)], [[true, true, true], Array(9).fill(false), true, true]);
  });
});
