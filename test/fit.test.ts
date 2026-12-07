import * as assert from 'assert';
import { filledSquares, fitPixels, fitter } from '../src/art/fit';
import type { Pixels } from '../src/art/fit';
import { PALETTE } from '../src/cart/memory';
import { paletteIndex } from '../src/cart/palette';
import { span } from './helpers';
import { GARDEN, HIDDEN, pixels, rgb, STANDARD } from './imageHelpers';

// The red, green and blue of the colour that a palette value shows.
function shown(value: number): [number, number, number] {
  const colour = PALETTE[paletteIndex(value)];
  return [colour >> 16, (colour >> 8) & 255, colour & 255];
}

const withEntries = (palette: readonly number[], entries: Record<number, number>) =>
  palette.map((value, entry) => entries[entry] ?? value);

const fits = (palette: readonly number[], hexes: string[]) => {
  const fit = fitter(palette);
  return hexes.map(hex => fit(...rgb(hex)));
};

// A block of one row, a pixel for each colour given.
const row = (colours: readonly (readonly number[])[]) => pixels(colours.length, 1, x => colours[x]);

// What fitPixels counts of a block.
function counts(block: Pixels, palette: readonly number[]) {
  const { colours, replaced, transparent, opaque } = fitPixels(block, palette);
  return { colours, replaced, transparent, opaque };
}

describe('the fit of a picture to a palette', () => {
  it('gives each of the 32 colours its own entry under a palette that holds it', () => {
    const standard = fitter(STANDARD), hidden = fitter(HIDDEN);
    assert.deepEqual(STANDARD.map(value => standard(...shown(value))), span(0, 15));
    assert.deepEqual(HIDDEN.map(value => hidden(...shown(value))), span(0, 15));
  });

  it('fits a colour that the palette lacks to the nearest in OKLab', () => {
    // The entries that fit-check.out.txt gives, worked out from the formulas of the fit (m5 image probe).
    const story = ['#3a9d4a', '#6cc24a', '#7a4a2a', '#a86a3c', '#8a8f99', '#b8bcc4', '#d8343a', '#e88a2c', '#2f5fa8', '#9a5cc0'];
    assert.deepEqual(fits(GARDEN, story), [11, 11, 5, 4, 13, 6, 8, 9, 3, 13]);
    assert.deepEqual(fits(STANDARD, ['#3a9d4a', '#2f5fa8']), [3, 13]);
    assert.deepEqual(fits(withEntries(GARDEN, { 8: 136 }), ['#d8343a']), [8]);
    const standard = fitter(STANDARD), hidden = fitter(HIDDEN);
    assert.deepEqual(HIDDEN.map(value => standard(...shown(value))), [1, 1, 1, 5, 2, 1, 13, 10, 4, 9, 11, 11, 13, 2, 14, 9]);
    assert.deepEqual(STANDARD.map(value => hidden(...shown(value))), [0, 1, 13, 11, 8, 13, 15, 7, 14, 15, 7, 10, 6, 6, 14, 15]);
  });

  it('is not the nearest by red, green and blue', () => {
    // The entry whose sum of the squared differences of red, green and blue is least, as PICO-8's import fits
    // (m5 design 5.5).
    const nearestByRgb = (hex: string) => {
      const [red, green, blue] = rgb(hex);
      const sums = GARDEN.map(value => {
        const [r, g, b] = shown(value);
        return (red - r) ** 2 + (green - g) ** 2 + (blue - b) ** 2;
      });
      return sums.indexOf(Math.min(...sums));
    };
    assert.deepEqual(['#6cc24a', '#d8343a'].map(nearestByRgb), [5, 4]);
    assert.deepEqual(fits(GARDEN, ['#6cc24a', '#d8343a']), [11, 8]);
  });

  it('takes the lowest entry of those that show one colour', () => {
    assert.deepEqual(fits(withEntries(STANDARD, { 5: 3 }), ['#008751']), [3]);
    const sevens = fitter(Array(16).fill(7));
    const colours = [...STANDARD, ...HIDDEN].map(shown);
    assert.deepEqual([...colours, rgb('#3a9d4a')].map(colour => sevens(...colour)), Array(33).fill(0));
  });

  it('makes a pixel of an alpha under 128 colour 0', () => {
    const fitted = fitPixels(row([127, 128, 0, 255].map(alpha => [...rgb('#ff004d'), alpha])), STANDARD);
    assert.deepEqual(
      { ...fitted, values: [...fitted.values] },
      { width: 4, height: 1, values: [0, 8, 0, 8], colours: 1, replaced: 0, transparent: true, opaque: true },
    );
  });

  it('counts the colours of the opaque pixels and those that the palette lacks', () => {
    const five = row(['#000000', '#fff1e8', '#3a9d4a', '#6cc24a', '#d8343a'].map(rgb));
    assert.deepEqual(counts(five, GARDEN), { colours: 5, replaced: 3, transparent: false, opaque: true });
    const none = row([[...rgb('#3a9d4a'), 0], [...rgb('#ff004d'), 127]]);
    assert.deepEqual(counts(none, GARDEN), { colours: 0, replaced: 0, transparent: true, opaque: false });
    const green = pixels(8, 8, () => rgb('#3a9d4a'));
    assert.deepEqual(counts(green, GARDEN), { colours: 1, replaced: 1, transparent: false, opaque: true });
    // A pixel at the alpha 200 is one of the colours of its red, green and blue.
    assert.deepEqual(counts(row([[...rgb('#3a9d4a'), 200], rgb('#3a9d4a')]), GARDEN), { colours: 1, replaced: 1, transparent: false, opaque: true });
    assert.deepEqual(counts(row([[...rgb('#ff004d'), 200]]), STANDARD), { colours: 1, replaced: 0, transparent: false, opaque: true });
    assert.deepEqual(counts(row(GARDEN.map(shown)), GARDEN), { colours: 16, replaced: 0, transparent: false, opaque: true });
  });

  it('tells the squares that are not empty', () => {
    // One pixel at the inner corner of the top right square and one at that of the bottom left, the rest transparent.
    const red = rgb('#ff004d');
    const two = pixels(16, 16, (x, y) => ((x === 8 && y === 7) || (x === 7 && y === 8) ? red : [0, 0, 0, 0]));
    assert.deepEqual(filledSquares(fitPixels(two, STANDARD)), [1, 2]);
    assert.deepEqual(filledSquares(fitPixels(pixels(16, 16, () => [0, 0, 0]), STANDARD)), []);
  });
});
