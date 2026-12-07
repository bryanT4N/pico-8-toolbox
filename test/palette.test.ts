import * as assert from 'assert';
import { colourHex, HIDDEN_COLOURS, isPaletteValue, paletteFrom, paletteIndex, samePalette, shownColour, STANDARD_PALETTE } from '../src/cart/palette';
import { span } from './helpers';
import { GARDEN } from './paletteHelpers';

// The colours that PICO-8 0.2.7 exported for the values 0–15 and 128–143 (m5 findings §1).
const EXPORTED = [
  '000000 1d2b53 7e2553 008751 ab5236 5f574f c2c3c7 fff1e8 ff004d ffa300 ffec27 00e436 29adff 83769c ff77a8 ffccaa',
  '291814 111d35 422136 125359 742f29 49333b a28879 f3ef7d be1250 ff6c24 a8e72e 00b543 065ab5 754665 ff6e59 ff9d81',
];

describe('the colours of a palette', () => {
  it('knows the 32 colours', () => {
    assert.deepEqual([STANDARD_PALETTE, HIDDEN_COLOURS], [span(0, 15), span(128, 143)]);
    assert.deepEqual([0, 15, 128, 143].map(value => isPaletteValue(value)), [true, true, true, true]);
    assert.deepEqual([16, 127, 144, -1, 1.5, '1'].map(value => isPaletteValue(value)), Array(6).fill(false));
    assert.deepEqual([0, 15, 128, 143].map(paletteIndex), [0, 15, 16, 31]);
    const hexes = EXPORTED.join(' ').split(' ').map(rgb => '#' + rgb);
    assert.deepEqual([...span(0, 15), ...span(128, 143)].map(colourHex), hexes);
    assert.equal(colourHex(139), '#00b543');
  });

  it('reads a byte as the colour it shows', () => {
    // The bytes poked at 0x5f10 and the colour that PICO-8 0.2.7 exported for each (m5 findings §1).
    const bytes = [0x10, 0x1f, 0x20, 0x40, 0x70, 0x7f, 0x80, 0x8f, 0x90, 0xa3, 0xc5, 0xf0, 0xff, 0x0c, 0x8c, 0x1c];
    const shows = [0, 15, 0, 0, 0, 15, 128, 143, 128, 131, 133, 128, 143, 12, 140, 12];
    assert.deepEqual(bytes.map(byte => shownColour(byte)), shows);
  });

  it('takes only sixteen colours as a palette', () => {
    assert.deepEqual(paletteFrom(GARDEN), GARDEN);
    const withSixteen = GARDEN.map((value, entry) => (entry === 3 ? 16 : value));
    for (const stored of [GARDEN.slice(0, 15), [...GARDEN, 0], withSixteen, 'map', undefined]) {
      assert.equal(paletteFrom(stored), undefined, JSON.stringify(stored));
    }
    assert.ok(samePalette([...GARDEN], GARDEN.slice()));
    assert.ok(!samePalette(GARDEN, GARDEN.map((value, entry) => (entry === 11 ? 138 : value))));
  });
});
