import * as assert from 'assert';
import { PNG } from 'pngjs';
import { PALETTE, spritePixel } from '../src/cart/memory';
import { CallKind } from '../src/code/calls';
import { previewFor, sfxPng, spritePng } from '../src/hover/preview';
import { basicCart, memoryOf, sfxLine, sfxRows } from './helpers';

describe('hover previews', () => {
  it('draws a sprite 8 times larger', () => {
    const m = basicCart().memory; const image = PNG.sync.read(spritePng(m, 130));
    assert.deepEqual([image.width, image.height], [64, 64]);
    assert.deepEqual([spritePixel(m, 130, 0, 0), spritePixel(m, 130, 7, 7), spritePixel(m, 130, 3, 5)], [0, 6, 4]);
    for (const [x, y] of [[0, 0], [7, 7], [3, 5]]) {
      const c = PALETTE[spritePixel(m, 130, x, y)];
      for (const [dx, dy] of [[0, 0], [7, 7]]) {
        const o = ((y * 8 + dy) * 64 + x * 8 + dx) * 4;
        assert.deepEqual([...image.data.subarray(o, o + 4)], [c >> 16, (c >> 8) & 255, c & 255, 255]);
      }
    }
  });
  it('draws the pitch and volume of each note in the colours of the sfx cards of the cart view', () => {
    const m = memoryOf([['__sfx__', sfxRows({ 5: sfxLine('00100000', ['3f070', '00000', '0a930', '20550']) })]]);
    const image = PNG.sync.read(sfxPng(m, 5)); const px = (x: number, y: number) => {
      const o = (y * 128 + x) * 4; return (image.data[o] << 16) | (image.data[o + 1] << 8) | image.data[o + 2]; };
    assert.deepEqual([image.width, image.height], [128, 72]);
    assert.equal(px(0, 0), PALETTE[8]); assert.equal(px(3, 65), PALETTE[6]); assert.equal(px(0, 64), PALETTE[0]);
    assert.equal(px(4, 63), PALETTE[0]);
    assert.equal(px(8, 53), PALETTE[7]); assert.equal(px(8, 69), PALETTE[6]); assert.equal(px(8, 68), PALETTE[0]);
    assert.equal(px(12, 31), PALETTE[13]); assert.equal(px(15, 67), PALETTE[6]); assert.equal(px(15, 66), PALETTE[0]);
  });
  it('previews what a call names', () => {
    const cart = basicCart(); const call = (kind: CallKind, value: number) => ({ kind, value, start: 0, end: 1 });
    assert.equal(previewFor(cart, call('spr', 1), 'undecided').kind, 'sprite');
    assert.equal((previewFor(cart, call('spr', 2), 'undecided') as { flags: number }).flags, 0x85);
    assert.deepEqual(previewFor(cart, call('spr', 200), 'map'), { kind: 'spriteShared', sprite: 200 });
    assert.deepEqual([127, 128].map(s => previewFor(cart, call('spr', s), 'map').kind), ['sprite', 'spriteShared']);
    assert.equal(previewFor(cart, call('spr', 200), 'sprites').kind, 'sprite');
    const wave = previewFor(cart, call('sfx', 0), 'undecided') as { png: unknown; waveform: boolean; speed: number };
    assert.deepEqual([wave.png, wave.waveform, wave.speed], [undefined, true, 1]);
    assert.deepEqual(previewFor(cart, call('music', 1), 'undecided'),
      { kind: 'music', pattern: 1, off: false, song: { first: 0, last: 2, starts: [0], loops: true } });
    assert.deepEqual(previewFor(cart, call('music', 3), 'undecided'), { kind: 'music', pattern: 3, off: true, song: undefined });
    const deaf = { ...cart, unreadable: [{ section: 'music' as const, line: 400, reason: 'length' as const }] };
    assert.deepEqual(previewFor(deaf, call('sfx', 8), 'undecided'), { kind: 'unreadable', section: 'music', line: 400 });
  });
});
