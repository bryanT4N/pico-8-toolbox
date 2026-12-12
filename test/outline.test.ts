import * as assert from 'assert';
import { BOTTOM, LEFT, outlineOf, RIGHT, TOP } from '../src/art/outline';
import type { Pixels } from '../src/art/fit';
import { stripColourOf, stripOf } from '../src/art/strip';
import { FORTY, pixels, rgb } from './imageHelpers';

const RED = rgb('#ff004d'), BLUE = rgb('#29adff');
const STRIP = [0xff004d, 0x29adff];
// A picture drawn in rows of letters: r red, b blue, and a dot a transparent pixel, whose colour is red all the same.
const drawn = (...rows: string[]) =>
  pixels(rows[0].length, rows.length, (x, y) => ({ r: RED, b: BLUE })[rows[y][x]] ?? [...RED, 0]);

// The sides of each pixel as letters, t, r, b and l, or - for a pixel without any, in rows.
const sides = (picture: Pixels, strip: readonly number[], at: number) => {
  const outline = outlineOf(picture, strip, at);
  const word = (bits: number) => [[TOP, 't'], [RIGHT, 'r'], [BOTTOM, 'b'], [LEFT, 'l']].flatMap(([side, letter]) => ((bits & Number(side)) !== 0 ? [letter] : [])).join('') || '-';
  return Array.from({ length: picture.height }, (_, y) => Array.from({ length: picture.width }, (_, x) => word(outline[y * picture.width + x])).join(' '));
};

// The pixels of a picture that take a colour of its strip, outlined where the pixel beside them does not (m6 brief 9).
describe('the outline of the pixels of a strip colour', () => {
  it('follows the edge of the picture and goes round a hole', () => {
    assert.deepEqual(sides(drawn('rrrr', 'rbrr', 'rrrr'), STRIP, 0), ['tl tb t tr', 'rl - l r', 'bl tb b rb']);
    assert.deepEqual(sides(drawn('rrrr', 'rbrr', 'rrrr'), STRIP, 1), ['- - - -', '- trbl - -', '- - - -']);
  });

  it('closes round each of two pixels that meet at a corner alone', () => {
    assert.deepEqual(sides(drawn('rb', 'br'), STRIP, 0), ['trbl -', '- trbl']);
  });

  it('leaves out a transparent pixel, whose colour says nothing', () => {
    assert.deepEqual(sides(drawn('r.r', 'rrr'), STRIP, 0), ['trl - trl', 'bl tb rb']);
    // A pixel of an alpha of 128 is opaque, as in the fit, and one of 127 is not.
    assert.deepEqual(sides(pixels(2, 1, x => [...RED, 127 + x]), STRIP, 0), ['- trbl']);
  });

  it('takes each colour to the nearest of the strip, as the fit does', () => {
    // #ff1050 is nearer to the red and #20a0f0 to the blue.
    const near = pixels(4, 1, x => [RED, rgb('#ff1050'), rgb('#20a0f0'), BLUE][x]);
    assert.deepEqual([sides(near, STRIP, 0), sides(near, STRIP, 1)], [['tbl trb - -'], ['- - tbl trb']]);
  });

  // Of the 40 colours of FORTY, eight pairs share a strip colour, so that a segment of them holds two colours.
  it('holds every colour that the strip of a picture of more than 32 colours merges', () => {
    const { width, height, data } = FORTY, strip = stripOf(FORTY);
    const own = Array.from({ length: width * height }, (_, i) => (data[4 * i] << 16) | (data[4 * i + 1] << 8) | data[4 * i + 2]);
    const through = own.map(colour => stripColourOf(strip, colour));
    let merged = 0;
    strip.forEach((colour, at) => {
      const there = (x: number, y: number) => x >= 0 && x < width && y >= 0 && y < height && through[y * width + x] === colour;
      const expected = through.map((_, i) => {
        const x = i % width, y = Math.floor(i / width);
        if (!there(x, y)) return 0;
        return (there(x, y - 1) ? 0 : TOP) | (there(x + 1, y) ? 0 : RIGHT) | (there(x, y + 1) ? 0 : BOTTOM) | (there(x - 1, y) ? 0 : LEFT);
      });
      if (new Set(own.filter((_, i) => through[i] === colour)).size > 1) merged++;
      assert.deepEqual([...outlineOf(FORTY, strip, at)], expected, `the strip colour ${at}`);
    });
    assert.equal(merged, 8);
  });
});
