import * as assert from 'assert';
import type { Pixels } from '../src/art/fit';
import { blockOf, detectScale, imageHeader, mostScale, sourcePicture } from '../src/art/picture';
import { bmpHeader, gifHeader, pixels, pngHeader } from './imageHelpers';

const ascii = (text: string) => new TextEncoder().encode(text);

// Blocks of k × k pixels, each of a colour of its own.
const blocks = (width: number, height: number, k: number) =>
  pixels(width, height, (x, y) => [Math.floor(x / k) * 16, Math.floor(y / k) * 16, 7]);

const plain = (width: number, height: number) => pixels(width, height, () => [41, 173, 255]);

const asPlain = ({ width, height, data }: Pixels) => ({ width, height, data: [...data] });

describe('the picture of an image file', () => {
  it('knows a PNG, a GIF and a BMP by their first bytes, with their sizes', () => {
    assert.deepEqual(imageHeader(pngHeader(256, 192)), { type: 'image/png', width: 256, height: 192 });
    const gif87 = gifHeader(8, 6);
    gif87.set(ascii('GIF87a'));
    assert.deepEqual([gifHeader(8, 6), gif87].map(imageHeader), Array(2).fill({ type: 'image/gif', width: 8, height: 6 }));
    // A BMP whose rows run from the top has a negative height. A BITMAPCOREHEADER of 12 bytes has sides of 16 bits.
    const core = new Uint8Array(26);
    const view = new DataView(core.buffer);
    core.set(ascii('BM'));
    view.setUint32(14, 12, true);
    view.setUint16(18, 8, true);
    view.setUint16(20, 6, true);
    assert.deepEqual([bmpHeader(8, 6), bmpHeader(8, -6), core].map(imageHeader), Array(3).fill({ type: 'image/bmp', width: 8, height: 6 }));
    // Every other size of header that the platform's decoder takes has the sides of BITMAPINFOHEADER; a size between them
    // is no BMP.
    const withHeader = (size: number) => {
      const bytes = bmpHeader(8, 6, 160);
      new DataView(bytes.buffer).setUint32(14, size, true);
      return imageHeader(bytes);
    };
    const sizes = [16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 42, 46, 108, 124];
    assert.deepEqual(sizes.map(withHeader), Array(sizes.length).fill({ type: 'image/bmp', width: 8, height: 6 }));
    assert.deepEqual([14, 18, 41, 66, 68, 100, 128].map(withHeader), Array(7).fill(undefined));
    assert.deepEqual(imageHeader(pngHeader(2 ** 31, 8)), { type: 'image/png', width: 2147483648, height: 8 });
    // The bytes of a file that a view of a larger buffer holds, as Node gives them.
    const shared = new Uint8Array(40);
    shared.set(gifHeader(8, 6), 5);
    assert.deepEqual(imageHeader(shared.subarray(5)), { type: 'image/gif', width: 8, height: 6 });

    const jpeg = new Uint8Array(64);
    jpeg.set([0xff, 0xd8, 0xff, 0xe0]);
    const notIhdr = pngHeader(8, 8);
    notIhdr.set(ascii('IDAT'), 12);
    // A text that begins with BM, whose bytes at 14 give no size that a header of a BMP has.
    const bmText = ascii('BMP image of the garden'.padEnd(54));
    const unknown = [jpeg, new Uint8Array(0), pngHeader(8, 8, 8), notIhdr, bmpHeader(8, 6, 20), ascii('PNG, GIF and BMP images.\n'), bmText];
    assert.deepEqual(unknown.map(imageHeader), Array(unknown.length).fill(undefined));
    assert.deepEqual([pngHeader(0, 8), gifHeader(8, 0), bmpHeader(-8, 6)].map(imageHeader), Array(3).fill(undefined));
    // A file cut one byte short of the sides gives undefined and does not throw.
    const cut = [pngHeader(8, 8, 23), gifHeader(8, 6, 9), bmpHeader(8, 6, 17), bmpHeader(8, 6, 25), core.slice(0, 21)];
    assert.deepEqual(cut.map(imageHeader), Array(cut.length).fill(undefined));
  });

  it('finds the scale an image was enlarged by', () => {
    assert.equal(detectScale(blocks(32, 16, 8)), 8);
    const changed = blocks(32, 16, 8);
    changed.data[(5 * 32 + 13) * 4] ^= 1;
    assert.equal(detectScale(changed), 1);
    assert.equal(detectScale(blocks(30, 16, 2)), 2);
    assert.deepEqual([plain(48, 48), plain(50, 50), plain(7, 5)].map(detectScale), [16, 10, 1]);
    const otherAlpha = pixels(16, 16, (x, y) => [41, 173, 255, x === 9 && y === 3 ? 254 : 255]);
    assert.deepEqual([plain(16, 16), otherAlpha].map(detectScale), [16, 1]);
  });

  it('takes the middle pixel of each block', () => {
    const colourAt = (x: number, y: number) => [x * 20, y * 20, 100, 200 + x + y];
    const image = pixels(9, 9, colourAt);
    const at = (places: [number, number][]) => places.flatMap(([x, y]) => colourAt(x, y));
    assert.deepEqual(asPlain(sourcePicture(image, 4)), { width: 2, height: 2, data: at([[2, 2], [6, 2], [2, 6], [6, 6]]) });
    assert.deepEqual(asPlain(sourcePicture(image, 1)), asPlain(image));
    assert.deepEqual(asPlain(blockOf(image, 1, 2, 3, 2)), { width: 3, height: 2, data: at([[1, 2], [2, 2], [3, 2], [1, 3], [2, 3], [3, 3]]) });
  });

  // The stepper of the scale ends where the source picture would lose its last pixel one way (m5 image Call 4).
  it('gives the most that an image can be scaled by', () => {
    const sizes: [number, number][] = [[256, 192], [16, 16], [12, 5], [1, 40], [40, 1]];
    assert.deepEqual(sizes.map(([width, height]) => mostScale({ width, height })), [16, 16, 5, 1, 1]);
    for (const [width, height] of sizes) {
      const most = mostScale({ width, height }), source = sourcePicture(plain(width, height), most);
      assert.ok(source.width >= 1 && source.height >= 1, `${width} × ${height} at 1/${most} gives a source of ${source.width} × ${source.height}`);
    }
  });
});
