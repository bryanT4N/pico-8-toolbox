import * as assert from 'assert';
import { ciede2000, DEFAULT_MATCHING, entryOf, filledSquares, fitPixels, isMatching } from '../src/art/fit';
import type { Mapping, Matching, Pixels } from '../src/art/fit';
import { stripColourOf } from '../src/art/strip';
import { PALETTE } from '../src/cart/memory';
import { paletteIndex } from '../src/cart/palette';
import { DEFAULT_TRANSPARENT } from '../src/code/transparency';
import { span } from './helpers';
import { GARDEN, HIDDEN, pixels, rgb, STANDARD } from './imageHelpers';

const METHODS: readonly Matching[] = ['pico8', 'ciede2000'];

// A method with no colour set by hand unless picks, from #rrggbb to an entry, says so.
const by = (matching: Matching, picks: Record<string, number> = {}): Mapping =>
  ({ matching, picks: new Map(Object.entries(picks).map(([hex, entry]) => [parseInt(hex.slice(1), 16), entry])) });

// The red, green and blue of the colour that a palette value shows.
function shown(value: number): [number, number, number] {
  const colour = PALETTE[paletteIndex(value)];
  return [colour >> 16, (colour >> 8) & 255, colour & 255];
}

const withEntries = (palette: readonly number[], entries: Record<number, number>) =>
  palette.map((value, entry) => entries[entry] ?? value);

// The entry of a colour of red, green and blue under a palette by a mapping.
const fitter = (palette: readonly number[], mapping: Mapping | Matching) => (red: number, green: number, blue: number) =>
  entryOf((red << 16) | (green << 8) | blue, palette, typeof mapping === 'string' ? by(mapping) : mapping);

const fits = (palette: readonly number[], hexes: string[], mapping: Mapping | Matching) => {
  const fit = fitter(palette, mapping);
  return hexes.map(hex => fit(...rgb(hex)));
};

// The colour of 24 bits of a colour given as #rrggbb.
const colourOf = (hex: string) => parseInt(hex.slice(1), 16);

// The fit of a block to the standard palette, each opaque pixel through its own colour where strip is not given.
const fitted = (block: Pixels, options: { mapping?: Mapping; strip?: readonly number[]; transparent?: readonly boolean[] } = {}) => {
  const strip = options.strip ?? ownColours(block);
  return fitPixels(block, STANDARD, { mapping: options.mapping ?? by('pico8'), strip, transparent: options.transparent ?? DEFAULT_TRANSPARENT });
};

// The colours of the opaque pixels of a block, a strip of a picture of 32 colours or fewer.
function ownColours({ data }: Pixels): number[] {
  const colours = new Set<number>();
  for (let at = 0; at < data.length; at += 4) if (data[at + 3] >= 128) colours.add((data[at] << 16) | (data[at + 1] << 8) | data[at + 2]);
  return [...colours];
}

// A block of one row, a pixel for each colour given.
const row = (colours: readonly (readonly number[])[]) => pixels(colours.length, 1, x => colours[x]);

// The transparent colours of a cart: these colours alone.
const clear = (...colours: number[]) => span(0, 15).map(colour => colours.includes(colour));

// The 34 pairs of colours in CIELAB of the table of Sharma, Wu and Dalal (2005), each with its CIEDE2000 difference to
// four decimals.
const SHARMA: readonly [number, number, number, number, number, number, number][] = [
  [50.0000, 2.6772, -79.7751, 50.0000, 0.0000, -82.7485, 2.0425],
  [50.0000, 3.1571, -77.2803, 50.0000, 0.0000, -82.7485, 2.8615],
  [50.0000, 2.8361, -74.0200, 50.0000, 0.0000, -82.7485, 3.4412],
  [50.0000, -1.3802, -84.2814, 50.0000, 0.0000, -82.7485, 1.0000],
  [50.0000, -1.1848, -84.8006, 50.0000, 0.0000, -82.7485, 1.0000],
  [50.0000, -0.9009, -85.5211, 50.0000, 0.0000, -82.7485, 1.0000],
  [50.0000, 0.0000, 0.0000, 50.0000, -1.0000, 2.0000, 2.3669],
  [50.0000, -1.0000, 2.0000, 50.0000, 0.0000, 0.0000, 2.3669],
  [50.0000, 2.4900, -0.0010, 50.0000, -2.4900, 0.0009, 7.1792],
  [50.0000, 2.4900, -0.0010, 50.0000, -2.4900, 0.0010, 7.1792],
  [50.0000, 2.4900, -0.0010, 50.0000, -2.4900, 0.0011, 7.2195],
  [50.0000, 2.4900, -0.0010, 50.0000, -2.4900, 0.0012, 7.2195],
  [50.0000, -0.0010, 2.4900, 50.0000, 0.0009, -2.4900, 4.8045],
  [50.0000, -0.0010, 2.4900, 50.0000, 0.0010, -2.4900, 4.8045],
  [50.0000, -0.0010, 2.4900, 50.0000, 0.0011, -2.4900, 4.7461],
  [50.0000, 2.5000, 0.0000, 50.0000, 0.0000, -2.5000, 4.3065],
  [50.0000, 2.5000, 0.0000, 73.0000, 25.0000, -18.0000, 27.1492],
  [50.0000, 2.5000, 0.0000, 61.0000, -5.0000, 29.0000, 22.8977],
  [50.0000, 2.5000, 0.0000, 56.0000, -27.0000, -3.0000, 31.9030],
  [50.0000, 2.5000, 0.0000, 58.0000, 24.0000, 15.0000, 19.4535],
  [50.0000, 2.5000, 0.0000, 50.0000, 3.1736, 0.5854, 1.0000],
  [50.0000, 2.5000, 0.0000, 50.0000, 3.2972, 0.0000, 1.0000],
  [50.0000, 2.5000, 0.0000, 50.0000, 1.8634, 0.5757, 1.0000],
  [50.0000, 2.5000, 0.0000, 50.0000, 3.2592, 0.3350, 1.0000],
  [60.2574, -34.0099, 36.2677, 60.4626, -34.1751, 39.4387, 1.2644],
  [63.0109, -31.0961, -5.8663, 62.8187, -29.7946, -4.0864, 1.2630],
  [61.2901, 3.7196, -5.3901, 61.4292, 2.2480, -4.9620, 1.8731],
  [35.0831, -44.1164, 3.7933, 35.0232, -40.0716, 1.5901, 1.8645],
  [22.7233, 20.0904, -46.6940, 23.0331, 14.9730, -42.5619, 2.0373],
  [36.4612, 47.8580, 18.3852, 36.2715, 50.5065, 21.2231, 1.4146],
  [90.8027, -2.0831, 1.4410, 91.1528, -1.6435, 0.0447, 1.4441],
  [90.9257, -0.5406, -0.9208, 88.6381, -0.8985, -0.7239, 1.5381],
  [6.7747, -0.2908, -2.4247, 5.8714, -0.0985, -2.2286, 0.6377],
  [2.0776, 0.0795, -1.1350, 0.9033, -0.0636, -0.5514, 0.9082],
];

// The CIELAB of a colour in sRGB under the white point D65, written out here apart from the module.
function cielab([red, green, blue]: readonly number[]): [number, number, number] {
  const linear = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const f = (t: number) => (t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29);
  const r = linear(red), g = linear(green), b = linear(blue);
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = f(0.2126729 * r + 0.7151522 * g + 0.0721750 * b);
  const z = f((0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

// The entry of a colour under a palette by the rule of each method (import fixes brief 1), written out here apart from
// the module but for ciede2000, which the pairs of Sharma, Wu and Dalal check: the least sum of the squared differences
// of red, green and blue, or the least CIEDE2000 difference in CIELAB; the lowest of the entries equally near.
function byFormulas(palette: readonly number[], matching: Matching): (colour: readonly number[]) => number {
  const entries = palette.map(shown);
  const distance = matching === 'pico8'
    ? (colour: readonly number[], entry: readonly number[]) => colour.reduce((sum, channel, i) => sum + (channel - entry[i]) ** 2, 0)
    : (colour: readonly number[], entry: readonly number[]) => ciede2000(...cielab(colour), ...cielab(entry));
  return colour => {
    const distances = entries.map(entry => distance(colour, entry));
    return distances.indexOf(Math.min(...distances));
  };
}

// Whether a block fitted holds transparent and opaque pixels.
function holds(block: Pixels) {
  const { transparent, opaque } = fitted(block);
  return { transparent, opaque };
}

describe('the fit of a picture to a palette', () => {
  it('measures the CIEDE2000 difference of the 34 pairs of Sharma, Wu and Dalal to four decimals', () => {
    const measured = SHARMA.map(([l1, a1, b1, l2, a2, b2]) => ciede2000(l1, a1, b1, l2, a2, b2).toFixed(4));
    assert.deepStrictEqual(measured, SHARMA.map(pair => pair[6].toFixed(4)));
  });

  it('compares with the CIELAB that references give of red, green, blue and white', () => {
    const fourDecimals = (hex: string) => cielab(rgb(hex)).map(value => Number(value.toFixed(4)));
    assert.deepEqual(['#ff0000', '#00ff00', '#0000ff', '#ffffff'].map(fourDecimals),
      [[53.2408, 80.0925, 67.2032], [87.7347, -86.1827, 83.1793], [32.2970, 79.1875, -107.8602], [100, 0, 0]]);
  });

  it('gives each of the 32 colours its own entry under a palette that holds it, by either method', () => {
    for (const matching of METHODS) {
      const standard = fitter(STANDARD, matching), hidden = fitter(HIDDEN, matching);
      assert.deepEqual(STANDARD.map(value => standard(...shown(value))), span(0, 15), matching);
      assert.deepEqual(HIDDEN.map(value => hidden(...shown(value))), span(0, 15), matching);
    }
  });

  it('fits by the least sum of the squared differences of red, green and blue, as PICO-8\'s own import does', () => {
    const story = ['#3a9d4a', '#6cc24a', '#7a4a2a', '#a86a3c', '#8a8f99', '#b8bcc4', '#d8343a', '#e88a2c', '#2f5fa8', '#9a5cc0'];
    assert.deepEqual(fits(GARDEN, story, 'pico8'), story.map(hex => byFormulas(GARDEN, 'pico8')(rgb(hex))));
    // A light green and a red that the garden's palette lacks go to its grey and its brown.
    assert.deepEqual(fits(GARDEN, ['#6cc24a', '#d8343a'], 'pico8'), [5, 4]);
    const standard = fitter(STANDARD, 'pico8'), hidden = fitter(HIDDEN, 'pico8');
    assert.deepEqual(HIDDEN.map(value => standard(...shown(value))), HIDDEN.map(value => byFormulas(STANDARD, 'pico8')(shown(value))));
    assert.deepEqual(STANDARD.map(value => hidden(...shown(value))), STANDARD.map(value => byFormulas(HIDDEN, 'pico8')(shown(value))));
  });

  it('fits by the least CIEDE2000 difference where that is chosen', () => {
    const story = ['#3a9d4a', '#6cc24a', '#7a4a2a', '#a86a3c', '#8a8f99', '#b8bcc4', '#d8343a', '#e88a2c', '#2f5fa8', '#9a5cc0'];
    assert.deepEqual(fits(GARDEN, story, 'ciede2000'), story.map(hex => byFormulas(GARDEN, 'ciede2000')(rgb(hex))));
    // The light green and the red go to the garden's green and red.
    assert.deepEqual(fits(GARDEN, ['#6cc24a', '#d8343a'], 'ciede2000'), [11, 8]);
    const standard = fitter(STANDARD, 'ciede2000'), hidden = fitter(HIDDEN, 'ciede2000');
    assert.deepEqual(HIDDEN.map(value => standard(...shown(value))), HIDDEN.map(value => byFormulas(STANDARD, 'ciede2000')(shown(value))));
    assert.deepEqual(STANDARD.map(value => hidden(...shown(value))), STANDARD.map(value => byFormulas(HIDDEN, 'ciede2000')(shown(value))));
  });

  // A near-black of pixel art, as an outline of #0b1016, takes colour 0 under both methods, so that a black outline
  // stays black (import fixes brief 1).
  it('fits #0b1016 to entry 0 of the standard palette by either method', () => {
    assert.deepEqual(METHODS.map(matching => fits(STANDARD, ['#0b1016'], matching)), [[0], [0]]);
  });

  it('takes the lowest of the entries equally near by red, green and blue', () => {
    // #024ac5 is 14686 from #1d2b53, colour 1, and from #29adff, colour 12, and farther from the others.
    const [tie, one, twelve] = ['#024ac5', '#1d2b53', '#29adff'].map(rgb);
    const sum = (colour: readonly number[]) => tie.reduce((total, channel, i) => total + (channel - colour[i]) ** 2, 0);
    assert.deepEqual([sum(one), sum(twelve)], [14686, 14686]);
    assert.deepEqual(fits(STANDARD, ['#024ac5'], 'pico8'), [1]);
    assert.deepEqual(fits(withEntries(STANDARD, { 1: 12, 12: 1 }), ['#024ac5'], 'pico8'), [1]);
  });

  // A colour set by hand takes its entry whichever method is chosen and under every palette, and each other colour the
  // entry of the method under the palette in force (m6 brief 9). Without the picks the light green takes the garden's
  // grey by PICO-8's rule and its green by CIEDE2000, and the red its brown and its red.
  it('gives a colour set by hand its entry over either method, and each other colour the method\'s', () => {
    const hexes = ['#6cc24a', '#d8343a', '#000000'], picks = { '#6cc24a': 13, '#000000': 7 };
    assert.deepEqual(METHODS.map(matching => fits(GARDEN, hexes, by(matching))), [[5, 4, 0], [11, 8, 0]]);
    assert.deepEqual(METHODS.map(matching => fits(GARDEN, hexes, by(matching, picks))), [[13, 4, 7], [13, 8, 7]]);
    // Under the hidden half of the palette the red takes other entries still, and the two picks stay.
    const red = METHODS.map(matching => byFormulas(HIDDEN, matching)(rgb('#d8343a')));
    assert.deepEqual(METHODS.map(matching => fits(HIDDEN, hexes, by(matching, picks))), red.map(entry => [13, entry, 7]));
  });

  // A method that no one chose is CIEDE2000, and a word that names neither method is none (m6 brief 9).
  it('has two methods, of which CIEDE2000 is the default', () => {
    assert.equal(DEFAULT_MATCHING, 'ciede2000');
    assert.deepEqual(['ciede2000', 'pico8', 'custom', 'CIEDE2000', undefined, 1].map(isMatching), [true, true, false, false, false, false]);
  });

  // Each opaque pixel takes the entry of its strip colour, the nearest of the strip by red, green and blue, and so the
  // entry set by hand for that colour, not for its own (m6 Calls 11 and 12).
  it('fits each opaque pixel through the nearest colour of the strip', () => {
    const strip = ['#ff004d', '#29adff'].map(colourOf);
    const block = row(['#ff1050', '#20a0f0', '#ff004d', '#29adff'].map(rgb));
    assert.deepEqual([...fitted(block, { strip }).values], [8, 12, 8, 12]);
    assert.deepEqual([...fitted(block, { strip, mapping: by('pico8', { '#ff004d': 3, '#ff1050': 5 }) }).values], [3, 12, 3, 12]);
    // Under the garden's palette the light green takes the grey, 5, by itself, and the green, 11, through a strip whose
    // nearest colour to it is #3a9d4a.
    const green = row([rgb('#6cc24a')]);
    const garden = (strip: readonly number[]) => [...fitPixels(green, GARDEN, { mapping: by('pico8'), strip, transparent: DEFAULT_TRANSPARENT }).values];
    assert.deepEqual([garden([colourOf('#6cc24a')]), garden([colourOf('#3a9d4a'), colourOf('#d8343a')])], [[5], [11]]);
  });

  it('takes the lowest entry of those that show one colour, by either method', () => {
    for (const matching of METHODS) {
      assert.deepEqual(fits(withEntries(STANDARD, { 5: 3 }), ['#008751'], matching), [3], matching);
      const sevens = fitter(Array(16).fill(7), matching);
      const colours = [...STANDARD, ...HIDDEN].map(shown);
      assert.deepEqual([...colours, rgb('#3a9d4a')].map(colour => sevens(...colour)), Array(33).fill(0), matching);
    }
  });

  // A pixel of an alpha under 128 takes the lowest transparent colour of the cart, colour 0 by default, and 0 where no
  // colour is transparent (m6 Call 10).
  it('makes a pixel of an alpha under 128 the lowest transparent colour, else colour 0, by either method', () => {
    const alphas = row([127, 128, 0, 255].map(alpha => [...rgb('#ff004d'), alpha]));
    for (const matching of METHODS) {
      const fit = fitted(alphas, { mapping: by(matching) });
      assert.deepEqual(
        { ...fit, values: [...fit.values], clear: [...fit.clear] },
        { width: 4, height: 1, values: [0, 8, 0, 8], clear: [1, 0, 1, 0], transparent: true, opaque: true },
        matching,
      );
      const values = (transparent: boolean[]) => [...fitted(alphas, { mapping: by(matching), transparent }).values];
      assert.deepEqual([values(clear(14)), values(clear(3, 14)), values(clear())], [[14, 8, 14, 8], [3, 8, 3, 8], [0, 8, 0, 8]], matching);
    }
  });

  it('tells whether a block holds opaque pixels and transparent pixels', () => {
    assert.deepEqual(holds(row(['#000000', '#fff1e8'].map(rgb))), { transparent: false, opaque: true });
    assert.deepEqual(holds(row([[...rgb('#3a9d4a'), 0], [...rgb('#ff004d'), 127]])), { transparent: true, opaque: false });
    // A pixel at the alpha 200 is opaque.
    assert.deepEqual(holds(row([[...rgb('#3a9d4a'), 200], [0, 0, 0, 0]])), { transparent: true, opaque: true });
  });

  // Each method fits a picture larger than any block of a selection, of which each colour is once, and a block of 16 ×
  // 16 pixels cut from it, through a strip of 32 colours: by red, green and blue the 262144 colours whose channels are
  // multiples of 4, and by CIEDE2000, which takes longer, the 32768 whose channels are multiples of 8.
  it('fits a picture of many colours as it fits the strip colour of each alone', () => {
    const strip = span(0, 31).map(i => ((i * 97) % 256 << 16) | ((i * 53) % 256 << 8) | ((i * 151) % 256));
    for (const [matching, step] of [['pico8', 4], ['ciede2000', 8]] as const) {
      const levels = 256 / step, width = levels * levels, height = levels, options = { mapping: by(matching), strip, transparent: DEFAULT_TRANSPARENT };
      const colourAt = (x: number, y: number) => [y * step, Math.floor(x / levels) * step, (x % levels) * step];
      const picture = fitPixels(pixels(width, height, colourAt), GARDEN, options);
      const entry = byFormulas(GARDEN, matching);
      const throughStrip = ([red, green, blue]: number[]) => {
        const colour = stripColourOf(strip, (red << 16) | (green << 8) | blue);
        return entry([colour >> 16, (colour >> 8) & 255, colour & 255]);
      };
      const wrong = picture.values.findIndex((value, i) => value !== throughStrip(colourAt(i % width, Math.floor(i / width))));
      assert.equal(wrong, -1, `${matching}: the pixel ${wrong} has another entry`);
      const block = fitPixels(pixels(16, 16, (x, y) => colourAt(200 + x, 10 + y)), GARDEN, options);
      const there = Array.from({ length: 256 }, (_, i) => picture.values[(10 + Math.floor(i / 16)) * width + 200 + i % 16]);
      assert.deepEqual([...block.values], there, matching);
    }
  });

  it('tells the squares that are not empty', () => {
    const squares = (block: Pixels, transparent: readonly boolean[]) => filledSquares(fitted(block, { transparent }));
    // One pixel at the inner corner of the top right square and one at that of the bottom left, the rest transparent.
    const red = rgb('#ff004d');
    const two = pixels(16, 16, (x, y) => ((x === 8 && y === 7) || (x === 7 && y === 8) ? red : [0, 0, 0, 0]));
    assert.deepEqual(squares(two, DEFAULT_TRANSPARENT), [1, 2]);
    assert.deepEqual(squares(pixels(16, 16, () => [0, 0, 0]), DEFAULT_TRANSPARENT), []);
  });

  // A square counts as a sprite where it holds an opaque pixel and a value other than 0, whatever colour its transparent
  // pixels take (m6 design 2.7, m6 Call 10). Four squares in a row: only transparent pixels; opaque black, colour 0; a
  // black outline round transparent pixels; and red, colour 8.
  it('counts a square that holds an opaque pixel and a value other than 0', () => {
    const outline = (x: number, y: number) => x === 0 || x === 7 || y === 0 || y === 7;
    const four = pixels(32, 8, (x, y) => [[0, 0, 0, 0], rgb('#000000'), outline(x % 8, y) ? rgb('#000000') : [0, 0, 0, 0], rgb('#ff004d')][x >> 3]);
    const squares = (transparent: readonly boolean[]) => filledSquares(fitted(four, { transparent }));
    // With 14 alone transparent the first square is all 14 and still empty; the outline's square holds 0 and 14.
    assert.deepEqual([squares(clear(14)), squares(DEFAULT_TRANSPARENT), squares(clear())], [[2, 3], [3], [3]]);
  });
});
