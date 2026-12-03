import * as assert from 'assert';
import * as fs from 'fs';
import { PNG } from 'pngjs';
import { Cart } from '../src/cart/cart';
import { blankMemory, PALETTE } from '../src/cart/memory';
import { readP8 } from '../src/cart/p8';
import { LABEL_X, LABEL_Y, PNG_HEIGHT, PNG_WIDTH, readP8Png } from '../src/cart/p8png';
import { basicCart, fixture, hex } from './helpers';

const png = () => new Uint8Array(fs.readFileSync(fixture('basic.p8.png')));

describe('.p8.png reader', () => {
  it('reads the memory of basic.p8 from the image PICO-8 exported', () => {
    const read = readP8Png(png()); assert.equal(read.kind, 'cart');
    assert.deepEqual((read as { cart: Cart }).cart.memory, basicCart().memory);
    assert.equal((read as { cart: Cart }).cart.format, 'p8png');
  });
  it('finds the label at 16, 24 in all 32 colours of the palette', () => {
    const image = PNG.sync.read(Buffer.from(png())); const label = basicCart().label!;
    const stripes = (y: number, dx: number) => Array.from({ length: 32 }, (_, k) => [4 * k + dx, y]);
    const points = [[0, 0], [127, 127], ...stripes(9, 0), ...stripes(100, 3)];
    assert.equal(new Set(points.map(([x, y]) => label[y * 128 + x])).size, 32);
    for (const [x, y] of points) {
      const o = ((LABEL_Y + y) * PNG_WIDTH + LABEL_X + x) * 4; const c = PALETTE[label[y * 128 + x]];
      assert.deepEqual([image.data[o] & 0xfc, image.data[o + 1] & 0xfc, image.data[o + 2] & 0xfc],
        [(c >> 16) & 0xfc, (c >> 8) & 0xfc, c & 0xfc], `${x}, ${y}`);
    }
  });
  it('reads the .p8 files that PICO-8 wrote, with left-out sections and short gfx', () => {
    const read = (name: string) => (readP8(fs.readFileSync(fixture(name), 'latin1')) as { cart: Cart }).cart;
    const basic = read('basic.pico8.p8');
    assert.deepEqual(basic.unreadable, []);
    assert.deepEqual(basic.memory, basicCart().memory);
    assert.deepEqual(basic.label, basicCart().label);
    const sparse = read('sparse.pico8.p8');
    assert.deepEqual(sparse.unreadable, []);
    assert.deepEqual(sparse.memory, read('sparse.p8').memory);
    assert.deepEqual(sparse.label, read('sparse.p8').label);
    const sections = sparse.layout!.sections;
    assert.deepEqual(sections.filter(s => s.name === 'gff' || s.name === 'map'), []);
    assert.equal(sections.find(s => s.name === 'gfx')!.rows.length, 3);
  });
  it('takes the slide off silent notes when the image is version 10 or older, as PICO-8 does', () => {
    const image = (version: number) => {
      const memory = blankMemory();
      memory.set([0xd6, 0x10, 0xd6, 0x1e, 0x00, 0x10], 0x3200);
      const bytes = [...memory.entries(), [0x8000, version]];
      const out = new PNG({ width: PNG_WIDTH, height: PNG_HEIGHT });
      for (const [i, b] of bytes) out.data.set([b >> 4 & 3, b >> 2 & 3, b & 3, b >> 6 & 3], 4 * i);
      return new Uint8Array(PNG.sync.write(out));
    };
    const notes = (version: number) => hex((readP8Png(image(version)) as { cart: Cart }).cart.memory.subarray(0x3200, 0x3206));
    assert.equal(notes(11), 'd610d61e0010');
    assert.equal(notes(10), 'd600d61e0000');
  });
  it('rejects a PNG of another size and bytes that are not a PNG', () => {
    const other = new PNG({ width: 128, height: 128 });
    assert.deepEqual(readP8Png(new Uint8Array(PNG.sync.write(other))), { kind: 'wrongSize', width: 128, height: 128 });
    assert.deepEqual(readP8Png(png().subarray(0, 100)), { kind: 'notPng' });
    assert.deepEqual(readP8Png(new TextEncoder().encode('pico-8 cartridge')), { kind: 'notPng' });
  });
});
