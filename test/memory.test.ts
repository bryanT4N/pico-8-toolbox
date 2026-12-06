import * as assert from 'assert';
import { blankMemory, spritePixel, spriteFlags, mapTile, PALETTE, FIRST_SHARED_SPRITE, SHARED, MAP, spriteRowAddress, cellAddress } from '../src/cart/memory';
import { hex } from './helpers';

describe('memory', () => {
  it('starts from the memory PICO-8 reads from a cart without data', () => {
    const m = blankMemory();
    assert.equal(m.length, 0x4300);
    assert.ok(m.subarray(0, 0x3100).every(b => b === 0));
    assert.equal(hex(m.subarray(0x3100, 0x3104)), '41424344');
    assert.equal(hex(m.subarray(0x31fc, 0x3200)), '41424344');
    assert.equal(hex(m.subarray(0x3240, 0x3244)), '00010000');
    assert.equal(hex(m.subarray(0x3284, 0x3288)), '00100000');
    assert.equal(hex(m.subarray(0x42fc, 0x4300)), '00100000');
    assert.ok(m.subarray(0x3200, 0x3240).every(b => b === 0));
  });
  it('reads the left pixel of a pair from the low nibble', () => {
    const m = blankMemory(); m[0] = 0x21;
    assert.equal(spritePixel(m, 0, 0, 0), 1);
    assert.equal(spritePixel(m, 0, 1, 0), 2);
  });
  it('finds sprite 17 one sprite row down and one sprite to the right', () => {
    const m = blankMemory(); m[512 + 4] = 0x0c; m[512 + 7 * 64 + 4 + 3] = 0x50;
    assert.equal(spritePixel(m, 17, 0, 0), 12);
    assert.equal(spritePixel(m, 17, 7, 7), 5);
  });
  it('reads map rows 32 to 63 from the shared region', () => {
    const m = blankMemory(); m[0x2000 + 31 * 128 + 127] = 9; m[0x1000 + 5] = 7; m[0x3000 + 200] = 0x85;
    assert.equal(mapTile(m, 127, 31), 9);
    assert.equal(mapTile(m, 5, 32), 7);
    assert.equal(spriteFlags(m, 200), 0x85);
  });
  it('gives the address of a pixel row of a sprite, 64 bytes a pixel row and 4 bytes a sprite across, and of a map cell of rows 0 to 63', () => {
    assert.deepEqual([spriteRowAddress(0, 0), spriteRowAddress(17, 0), spriteRowAddress(202, 7), spriteRowAddress(255, 7)], [0x0000, 0x0204, 0x19e8, 0x1ffc]);
    assert.deepEqual([cellAddress(5, 3), cellAddress(127, 31), cellAddress(0, 32), cellAddress(0, 40), cellAddress(127, 63)], [0x2185, 0x2fff, 0x1000, 0x1400, 0x1fff]);
  });
  it('places the sprites from the first shared sprite on, and only those, in the memory of map rows 32 to 63', () => {
    const m = blankMemory(); m.fill(0x11, SHARED, MAP);
    const shared = Array.from({ length: 256 }, (_, s) => [0, 7].every(p => spritePixel(m, s, p, p) === 1));
    assert.deepEqual(shared, Array.from({ length: 256 }, (_, s) => s >= FIRST_SHARED_SPRITE));
    assert.equal(FIRST_SHARED_SPRITE, 128);
  });
  it('holds the 32 colours of PICO-8 0.2.7', () => {
    assert.deepEqual(PALETTE.slice(0, 16), [0x000000, 0x1d2b53, 0x7e2553, 0x008751, 0xab5236, 0x5f574f, 0xc2c3c7,
      0xfff1e8, 0xff004d, 0xffa300, 0xffec27, 0x00e436, 0x29adff, 0x83769c, 0xff77a8, 0xffccaa]);
    assert.deepEqual(PALETTE.slice(16), [0x291814, 0x111d35, 0x422136, 0x125359, 0x742f29, 0x49333b, 0xa28879,
      0xf3ef7d, 0xbe1250, 0xff6c24, 0xa8e72e, 0x00b543, 0x065ab5, 0x754665, 0xff6e59, 0xff9d81]);
  });
});
