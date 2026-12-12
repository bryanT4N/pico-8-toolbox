// The stub goes first, so that the strings below find it in place of the vscode module.
import './vscodeStub';
import * as assert from 'assert';
import { PNG } from 'pngjs';
import { Cart } from '../src/cart/cart';
import { MUSIC, PALETTE, spritePixel } from '../src/cart/memory';
import { HIDDEN_COLOURS, STANDARD_PALETTE } from '../src/cart/palette';
import { ALL_MAP, ALL_SPRITES } from '../src/cart/parts';
import type { PartUses } from '../src/cart/parts';
import { CallKind } from '../src/code/calls';
import { previewFor, previewNote, sfxPng, spritePng } from '../src/hover/preview';
import { webviewStrings } from '../src/view/strings';
import { SPLIT } from './artHelpers';
import { basicCart, designCart, memoryOf, sfxLine, sfxRows } from './helpers';
import { GARDEN } from './paletteHelpers';

const strings = webviewStrings();
const previewOf = (cart: Cart, kind: CallKind, value: number, uses: PartUses = ALL_SPRITES) =>
  previewFor(cart, { kind, value, start: 0, end: 1 }, uses, strings, STANDARD_PALETTE);

describe('hover previews', () => {
  it('draws a sprite 8 times larger', () => {
    const m = basicCart().memory; const image = PNG.sync.read(spritePng(m, 130, STANDARD_PALETTE));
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
  it('draws a sprite in the palette it is given', () => {
    // Sprite 0, whose top row starts with pixels of 11, 3 and 0.
    const m = memoryOf([['__gfx__', ['b30' + '0'.repeat(125)]]]);
    const colours = (palette: readonly number[]) => {
      const image = PNG.sync.read(spritePng(m, 0, palette));
      return [0, 1, 2].map(x => '#' + [...image.data.subarray(x * 32, x * 32 + 3)].map(v => v.toString(16).padStart(2, '0')).join(''));
    };
    assert.deepEqual([colours(GARDEN), colours(STANDARD_PALETTE), colours(HIDDEN_COLOURS)[2]],
      [['#00b543', '#125359', '#000000'], ['#00e436', '#008751', '#000000'], '#291814']);
  });
  // With Show Transparency pressed, the picture of 64 × 64 lies over the chequered ground of the image panel in squares
  // of 8 of its pixels, #a0a0a0 at the top left and #808080 beside it, which a pixel of a transparent value leaves to show
  // (m6 Call 9). A pixel of the sprite covers one square.
  it('draws a transparent colour as the chequered ground of its square, with Show Transparency pressed', () => {
    // Sprite 0, whose top row starts with pixels of 11, 3, 0 and 0, and whose other pixels are 0.
    const m = memoryOf([['__gfx__', ['b30' + '0'.repeat(125)]]]);
    // The colours of each square of the picture, as #rrggbb, where every pixel of the square has one colour.
    const squares = (clear?: readonly boolean[]) => {
      const image = PNG.sync.read(spritePng(m, 0, STANDARD_PALETTE, clear));
      const hex = (x: number, y: number) => {
        const o = (y * 64 + x) * 4;
        return '#' + [...image.data.subarray(o, o + 3)].map(v => v.toString(16).padStart(2, '0')).join('') + (image.data[o + 3] === 255 ? '' : ' translucent');
      };
      return [[0, 0], [1, 0], [2, 0], [3, 0], [0, 1], [7, 7]].map(([sx, sy]) => {
        const seen = new Set<string>();
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) seen.add(hex(sx * 8 + x, sy * 8 + y));
        return [...seen].join(' ');
      });
    };
    const zeroAndThree = STANDARD_PALETTE.map(value => value === 0 || value === 3);
    assert.deepStrictEqual([squares(), squares(zeroAndThree), squares(STANDARD_PALETTE.map(() => false))], [
      ['#00e436', '#008751', '#000000', '#000000', '#000000', '#000000'],
      ['#00e436', '#808080', '#a0a0a0', '#808080', '#808080', '#a0a0a0'],
      ['#00e436', '#008751', '#000000', '#000000', '#000000', '#000000'],
    ]);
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
  it('previews what a call names with the title and facts of its info bar, properties then relations, its links as text and its flags by number', () => {
    const cart = basicCart(), m = cart.memory;
    const facts = (kind: CallKind, value: number) => {
      const preview = previewOf(cart, kind, value);
      return preview.kind === 'item' ? preview.facts : preview;
    };
    assert.deepEqual(previewOf(cart, 'spr', 1),
      { kind: 'item', title: 'Sprite 1', png: spritePng(m, 1, STANDARD_PALETTE), facts: ['x 8, y 0', 'flags 0', 'on the map'], target: { tab: 'sprites', sprite: 1 } });
    assert.deepEqual(facts('spr', 2), ['x 16, y 0', 'flags 0, 2, 7', 'on the map']);
    assert.deepEqual(previewOf(cart, 'spr', 200, ALL_MAP), { kind: 'spriteShared', sprite: 200, use: 'map' });
    assert.deepEqual([127, 128].map(s => previewOf(cart, 'spr', s, ALL_MAP).kind), ['item', 'spriteShared']);
    assert.equal(previewOf(cart, 'spr', 200, ALL_SPRITES).kind, 'item');
    assert.deepEqual(previewOf(cart, 'sfx', 8), {
      kind: 'item',
      title: 'SFX 8',
      png: sfxPng(m, 8),
      facts: ['In music', 'speed 16', 'instruments SFX 1', 'patterns 0–2, channel 0'],
      target: { tab: 'sfx', sfx: 8 },
    });
    assert.deepEqual(previewOf(cart, 'sfx', 0),
      { kind: 'item', title: 'SFX 0', png: undefined, facts: ['Not in music', 'speed 1', 'waveform instrument'], target: { tab: 'sfx', sfx: 0 } });
    assert.deepEqual(previewOf(cart, 'music', 0), {
      kind: 'item',
      title: 'Song at pattern 0',
      png: undefined,
      facts: ['patterns 0–2, then back to 0', 'channel 0 only', 'instruments SFX 1–2', 'SFX 4, 8'],
      target: { tab: 'music', selection: { kind: 'song', song: 0 } },
    });
    assert.deepEqual(previewOf(cart, 'music', 1), {
      kind: 'item',
      title: 'Pattern 1',
      png: undefined,
      // 4 off on channel 3 is its placeholder and names no sfx (design 3.1).
      facts: ['in the song at 0', 'SFX 8', 'muted SFX 4 (channels 1–2)'],
      target: { tab: 'music', selection: { kind: 'pattern', pattern: 1 } },
    });
    assert.deepEqual(previewOf(cart, 'music', 3),
      { kind: 'item', title: 'Pattern 3', png: undefined, facts: ['empty'], target: { tab: 'music', selection: { kind: 'pattern', pattern: 3 } } });
    const deaf = { ...cart, unreadable: [{ section: 'music' as const, line: 400, reason: 'length' as const }] };
    assert.deepEqual(previewOf(deaf, 'sfx', 8), { kind: 'unreadable', section: 'music', line: 400 });
  });
  // Under SPLIT sprite 130 lies in part 0, map, sprite 200 in part 4, sprites, and sprite 250 in part 7, other data.
  it('gives the words of its use and no picture for a sprite of a part that is not sprites', () => {
    const cart = basicCart();
    assert.deepStrictEqual([130, 250].map(sprite => previewOf(cart, 'spr', sprite, SPLIT)),
      [{ kind: 'spriteShared', sprite: 130, use: 'map' }, { kind: 'spriteShared', sprite: 250, use: 'other' }]);
    const sprite200 = previewOf(cart, 'spr', 200, SPLIT);
    assert.deepStrictEqual(sprite200.kind === 'item' ? [sprite200.title, sprite200.png] : sprite200, ['Sprite 200', spritePng(cart.memory, 200, STANDARD_PALETTE)]);
  });
  // The hover asks for no palette where the call gets a note, so the note is the one previewFor gives.
  it('gives the note of a call that names no item, and none for one that does', () => {
    const cart = basicCart(), deaf = { ...cart, unreadable: [{ section: 'gfx' as const, line: 20, reason: 'length' as const }] };
    const note = (of: Cart, kind: CallKind, value: number) => previewNote(of, { kind, value, start: 0, end: 1 }, SPLIT);
    assert.deepStrictEqual([note(cart, 'spr', 130), note(cart, 'spr', 250), note(deaf, 'spr', 200)],
      [previewOf(cart, 'spr', 130, SPLIT), previewOf(cart, 'spr', 250, SPLIT), { kind: 'unreadable', section: 'gfx', line: 20 }]);
    assert.deepStrictEqual([note(cart, 'spr', 200), note(cart, 'sfx', 8), note(deaf, 'music', 0)], [undefined, undefined, undefined]);
  });
  it('previews the song from every pattern that starts it, and a pattern inside a song that does not start it as the pattern', () => {
    // Pattern 20 has a loop start and pattern 24 a loop end; 21 and 22 keep the default 41 42 43 44, so that
    // playback also starts the song at 23.
    const cart = designCart();
    cart.memory.set([0x80 | 8, 9, 10, 0x40 | 11], MUSIC + 20 * 4);
    cart.memory.set([8, 9, 10, 11], MUSIC + 23 * 4);
    cart.memory.set([8, 0x80 | 9, 10, 11], MUSIC + 24 * 4);
    const music = (n: number) => {
      const preview = previewOf(cart, 'music', n);
      return preview.kind === 'item' ? [preview.title, preview.target] : preview;
    };
    const song3 = { tab: 'music', selection: { kind: 'song', song: 3 } };
    assert.deepEqual([20, 23, 24, 21].map(music), [
      ['Song at pattern 20', song3],
      ['Song at pattern 20', song3],
      ['Pattern 24', { tab: 'music', selection: { kind: 'pattern', pattern: 24 } }],
      ['Pattern 21', { tab: 'music', selection: { kind: 'pattern', pattern: 21 } }],
    ]);
  });
});
