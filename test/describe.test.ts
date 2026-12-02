// The stub goes first, so that the strings below find it in place of the vscode module.
import './vscodeStub';
import * as assert from 'assert';
import { Cart, SharedRegion } from '../src/cart/cart';
import { FLAGS, MAP, MUSIC, SFX, SFX_SIZE } from '../src/cart/memory';
import { analyzeCart } from '../src/analysis/usage';
import { describeCells, DescribeInput, describeMusic, describeSfx, describeSprites, InfoPart, InfoTarget, ranges } from '../src/view/describe';
import { webviewStrings } from '../src/view/strings';
import { designCart } from './helpers';

const strings = webviewStrings();

function inputOf(cart: Cart, shared: SharedRegion = 'undecided'): DescribeInput {
  return { memory: cart.memory, analysis: analyzeCart(cart, shared), shared, strings };
}

const design = inputOf(designCart());
const text = (value: string): InfoPart => ({ kind: 'text', text: value });
const link = (value: string, target: InfoTarget): InfoPart => ({ kind: 'link', text: value, target });
const one = (x: number, y: number) => ({ x, y, w: 1, h: 1 });

describe('the info line', () => {
  it('describes one sprite with its place, flags, map cells and spr call', () => {
    assert.deepStrictEqual(describeSprites(one(3, 0), design), {
      kind: 'item',
      title: 'Sprite 3',
      parts: [text('x 24, y 0'), { kind: 'flags', text: 'flags', flags: [2] }, link('2 map cells', { tab: 'map', highlight: 3 })],
      code: 'spr(3, x, y)',
    });
    assert.deepStrictEqual(describeSprites(one(2, 1), design), {
      kind: 'item',
      title: 'Sprite 18',
      parts: [text('x 16, y 8'), { kind: 'flags', text: 'flags', flags: [0] }, link('1 map cell', { tab: 'map', highlight: 18 })],
      code: 'spr(18, x, y)',
    });
  });

  it('describes a block with its size, its pixel rectangle and an spr call with width and height', () => {
    assert.deepStrictEqual(describeSprites({ x: 0, y: 2, w: 2, h: 2 }, design), {
      kind: 'item',
      title: 'Sprites 32 to 49',
      parts: [text('2 × 2'), text('x 0, y 16, 16 × 16 px')],
      code: 'spr(32, x, y, 2, 2)',
    });
    assert.deepStrictEqual(describeSprites({ x: 3, y: 1, w: 2, h: 3 }, design), {
      kind: 'item',
      title: 'Sprites 19 to 52',
      parts: [text('2 × 3'), text('x 24, y 8, 16 × 24 px')],
      code: 'spr(19, x, y, 2, 3)',
    });
  });

  it('says that map() leaves sprite 0 empty, and that a sprite with no pixels and no flags is empty', () => {
    assert.deepStrictEqual(describeSprites(one(0, 0), design), {
      kind: 'item', title: 'Sprite 0', parts: [text('x 0, y 0'), text('map() leaves cells with sprite 0 empty')], code: 'spr(0, x, y)',
    });
    assert.deepStrictEqual(describeSprites(one(5, 0), design), {
      kind: 'item', title: 'Sprite 5', parts: [text('x 40, y 0'), text('empty')], code: 'spr(5, x, y)',
    });
    assert.deepStrictEqual(describeSprites(one(0, 2), design), {
      kind: 'item', title: 'Sprite 32', parts: [text('x 0, y 16'), text('no flags'), text('not on the map')], code: 'spr(32, x, y)',
    });
    assert.deepStrictEqual(describeCells(one(0, 0), null, design), {
      kind: 'item', title: 'Cell 0, 0', parts: [text('sprite 0, drawn as empty')], code: 'mget(0, 0)',
    });
    const cart = designCart();
    cart.memory[FLAGS] = 1;
    cart.memory[MAP + 5] = 5;
    const input = inputOf(cart);
    assert.deepStrictEqual(describeSprites(one(0, 0), input), {
      kind: 'item',
      title: 'Sprite 0',
      parts: [text('x 0, y 0'), text('map() leaves cells with sprite 0 empty'), { kind: 'flags', text: 'flags', flags: [0] }],
      code: 'spr(0, x, y)',
    });
    assert.deepStrictEqual(describeSprites(one(5, 0), input), {
      kind: 'item', title: 'Sprite 5', parts: [text('x 40, y 0'), text('empty'), link('1 map cell', { tab: 'map', highlight: 5 })], code: 'spr(5, x, y)',
    });
  });

  it('names the map rows that share memory with sprite 145 while the shared region is not set', () => {
    const sprite145 = one(1, 9);
    assert.deepStrictEqual(describeSprites(sprite145, design), {
      kind: 'item', title: 'Sprite 145', parts: [text('x 8, y 72'), text('empty'), text('same memory as map rows 36–39')], code: 'spr(145, x, y)',
    });
    assert.deepStrictEqual(describeSprites(sprite145, inputOf(designCart(), 'sprites')), {
      kind: 'item', title: 'Sprite 145', parts: [text('x 8, y 72'), text('empty')], code: 'spr(145, x, y)',
    });
  });

  it('describes a cell with a link to its sprite, the cells that use it and the highlight toggle', () => {
    const parts = [link('sprite 3', { tab: 'sprites', sprite: 3 }), { kind: 'flags', text: 'flags', flags: [2] }, text('2 cells use it')];
    assert.deepStrictEqual(describeCells(one(10, 8), null, design), {
      kind: 'item', title: 'Cell 10, 8', parts: [...parts, { kind: 'highlight', text: 'Highlight them', on: false }], code: 'mget(10, 8)',
    });
    assert.deepStrictEqual(describeCells(one(10, 8), 3, design), {
      kind: 'item', title: 'Cell 10, 8', parts: [...parts, { kind: 'highlight', text: 'Clear highlight', on: true }], code: 'mget(10, 8)',
    });
    assert.deepStrictEqual(describeCells(one(0, 20), null, design), {
      kind: 'item',
      title: 'Cell 0, 20',
      parts: [link('sprite 18', { tab: 'sprites', sprite: 18 }), { kind: 'flags', text: 'flags', flags: [0] }, text('1 cell uses it')],
      code: 'mget(0, 20)',
    });
  });

  it('names the sprite of a cell without a link when it is 128 or more and the shared region is the map, and links it otherwise', () => {
    const cart = designCart();
    cart.memory[FLAGS + 128] = 2;
    cart.memory.set([128, 128, 127], MAP + 2 * 128 + 3);
    const rest = [{ kind: 'flags', text: 'flags', flags: [1] }, text('2 cells use it'), { kind: 'highlight', text: 'Highlight them', on: false }];
    assert.deepStrictEqual(describeCells(one(3, 2), null, inputOf(cart, 'map')), {
      kind: 'item', title: 'Cell 3, 2', parts: [text('sprite 128'), ...rest], code: 'mget(3, 2)',
    });
    for (const shared of ['undecided', 'sprites'] as const) {
      assert.deepStrictEqual(describeCells(one(3, 2), null, inputOf(cart, shared)), {
        kind: 'item', title: 'Cell 3, 2', parts: [link('sprite 128', { tab: 'sprites', sprite: 128 }), ...rest], code: 'mget(3, 2)',
      });
    }
    assert.deepStrictEqual(describeCells(one(5, 2), null, inputOf(cart, 'map')), {
      kind: 'item',
      title: 'Cell 5, 2',
      parts: [link('sprite 127', { tab: 'sprites', sprite: 127 }), text('no flags'), text('1 cell uses it')],
      code: 'mget(5, 2)',
    });
  });

  it('describes an area with its size and a map call', () => {
    assert.deepStrictEqual(describeCells({ x: 16, y: 4, w: 12, h: 6 }, null, design), {
      kind: 'item', title: 'Cells 16, 4 to 27, 9', parts: [text('12 × 6'), text('96 × 48 px')], code: 'map(16, 4, x, y, 12, 6)',
    });
  });

  it('describes an sfx in music with its patterns, its channel, its instrument and its speed', () => {
    assert.deepStrictEqual(describeSfx(9, design), {
      kind: 'item',
      title: 'SFX 9',
      parts: [
        { kind: 'state', state: 'music', text: 'In music' },
        link('patterns 0–3, channel 1', { tab: 'music', selection: { kind: 'pattern', pattern: 0 } }),
        link('plays SFX 6 as its instrument', { tab: 'sfx', sfx: 6 }),
        text('speed 16'),
      ],
      code: 'sfx(9)',
    });
  });

  it('lists the patterns that hold an sfx on a muted channel', () => {
    assert.deepStrictEqual(describeSfx(11, design), {
      kind: 'item',
      title: 'SFX 11',
      parts: [
        { kind: 'state', state: 'music', text: 'In music' },
        link('patterns 2–3, 10–11, channel 3', { tab: 'music', selection: { kind: 'pattern', pattern: 2 } }),
        text('muted in patterns 0–1, 8–9'),
        text('speed 16'),
      ],
      code: 'sfx(11)',
    });
    assert.deepStrictEqual(describeSfx(14, design), {
      kind: 'item',
      title: 'SFX 14',
      parts: [
        { kind: 'state', state: 'music', text: 'In music' },
        link('pattern 4, channel 0', { tab: 'music', selection: { kind: 'pattern', pattern: 4 } }),
        text('muted in pattern 4'),
        text('speed 12'),
      ],
      code: 'sfx(14)',
    });
  });

  it('links an instrument to the sfx that plays it', () => {
    assert.deepStrictEqual(describeSfx(6, design), {
      kind: 'item',
      title: 'SFX 6',
      parts: [{ kind: 'state', state: 'instrument', text: 'Instrument' }, link('instrument of SFX 9', { tab: 'sfx', sfx: 9 }), text('speed 2')],
      code: 'sfx(6)',
    });
  });

  it('gives the loop or the length of an sfx and says when it is a waveform instrument, and gives no speed for an empty sfx', () => {
    const cart = designCart();
    const header = (sfx: number) => SFX + sfx * SFX_SIZE + 64;
    cart.memory.set([4, 8], header(0) + 2);
    cart.memory.set([12, 0], header(8) + 2);
    cart.memory[header(6) + 2] = 0x80;
    const input = inputOf(cart);
    assert.deepStrictEqual(describeSfx(0, input), {
      kind: 'item', title: 'SFX 0', parts: [{ kind: 'state', state: 'unused', text: 'Not in music' }, text('speed 6'), text('loop 4–8')], code: 'sfx(0)',
    });
    assert.deepStrictEqual(describeSfx(8, input), {
      kind: 'item',
      title: 'SFX 8',
      parts: [
        { kind: 'state', state: 'music', text: 'In music' },
        link('patterns 0–3, channel 0', { tab: 'music', selection: { kind: 'pattern', pattern: 0 } }),
        text('speed 16'),
        text('length 12'),
      ],
      code: 'sfx(8)',
    });
    assert.deepStrictEqual(describeSfx(6, input), {
      kind: 'item',
      title: 'SFX 6',
      parts: [
        { kind: 'state', state: 'instrument', text: 'Instrument' },
        link('instrument of SFX 9', { tab: 'sfx', sfx: 9 }),
        text('speed 2'),
        text('waveform instrument'),
      ],
      code: 'sfx(6)',
    });
    assert.deepStrictEqual(describeSfx(20, input), {
      kind: 'item', title: 'SFX 20', parts: [{ kind: 'state', state: 'empty', text: 'Empty' }], code: 'sfx(20)',
    });
  });

  it('describes a looping song, a song that stops, and their channels', () => {
    assert.deepStrictEqual(describeMusic({ kind: 'song', song: 2 }, design), {
      kind: 'item',
      title: 'Song at pattern 8',
      parts: [
        text('patterns 8–11, then back to 8'),
        text('channels 0–3'),
        text('channel 3 muted in patterns 8–9'),
        link('SFX 10, 11, 12, 13', { tab: 'sfx', sfx: 10 }),
      ],
      code: 'music(8)',
    });
    assert.deepStrictEqual(describeMusic({ kind: 'song', song: 1 }, design), {
      kind: 'item',
      title: 'Song at pattern 4',
      parts: [text('pattern 4, then stops'), text('channel 0 only'), link('SFX 14', { tab: 'sfx', sfx: 14 })],
      code: 'music(4)',
    });
    assert.deepStrictEqual(describeMusic({ kind: 'song', song: 0 }, design), {
      kind: 'item',
      title: 'Song at pattern 0',
      parts: [
        text('patterns 0–3, then back to 0'),
        text('channels 0–3'),
        text('channel 3 muted in patterns 0–1'),
        link('SFX 8, 9, 10, 11', { tab: 'sfx', sfx: 8 }),
        link('instrument SFX 6', { tab: 'sfx', sfx: 6 }),
      ],
      code: 'music(0)',
    });
  });

  it('says that a song goes back to its loop start when the loop starts after the first pattern', () => {
    const cart = designCart();
    cart.memory[MUSIC] &= 0x7f;
    cart.memory[MUSIC + 4] |= 0x80;
    const info = describeMusic({ kind: 'song', song: 0 }, inputOf(cart));
    assert.deepStrictEqual(info.kind === 'item' && info.parts[0], text('patterns 0–3, then back to 1'));
  });

  it('leaves the default patterns inside a song out of the muted channels of the song', () => {
    const cart = designCart();
    // Pattern 20 has a loop start and pattern 24 a loop end; 21 and 22 keep the default 41 42 43 44.
    cart.memory.set([0x80 | 8, 9, 10, 0x40 | 11], MUSIC + 20 * 4);
    cart.memory.set([8, 9, 10, 11], MUSIC + 23 * 4);
    cart.memory.set([8, 0x80 | 9, 10, 11], MUSIC + 24 * 4);
    const input = inputOf(cart);
    assert.deepStrictEqual(input.analysis.sound!.songs[3], { first: 20, last: 24, starts: [20, 23], loopTo: null });
    assert.deepStrictEqual(describeMusic({ kind: 'song', song: 3 }, input), {
      kind: 'item',
      title: 'Song at pattern 20',
      parts: [
        text('patterns 20–24, then stops'),
        text('channels 0–3'),
        text('channel 3 muted in pattern 20'),
        link('SFX 8, 9, 10, 11', { tab: 'sfx', sfx: 8 }),
        link('instrument SFX 6', { tab: 'sfx', sfx: 6 }),
      ],
      code: 'music(20)',
    });
  });

  it('describes a pattern in a song, and an empty pattern without code', () => {
    assert.deepStrictEqual(describeMusic({ kind: 'pattern', pattern: 9 }, design), {
      kind: 'item',
      title: 'Pattern 9',
      parts: [
        link('in the song at 8', { tab: 'music', selection: { kind: 'song', song: 2 } }),
        text('SFX 12, 13, 10'),
        text('channel 3 muted (SFX 11)'),
      ],
      code: 'music(9)',
    });
    assert.deepStrictEqual(describeMusic({ kind: 'pattern', pattern: 4 }, design), {
      kind: 'item',
      title: 'Pattern 4',
      parts: [
        link('in the song at 4', { tab: 'music', selection: { kind: 'song', song: 1 } }),
        text('SFX 14'),
        text('channel 1 muted (SFX 14)'),
        text('channel 2 muted (SFX 14)'),
        text('channel 3 muted (SFX 14)'),
        text('stop'),
      ],
      code: 'music(4)',
    });
    const last = (pattern: number) => {
      const info = describeMusic({ kind: 'pattern', pattern }, design);
      return info.kind === 'item' ? info.parts[info.parts.length - 1] : info;
    };
    assert.deepStrictEqual([last(8), last(11)], [text('loop start'), text('loop end')]);
    assert.deepStrictEqual(describeMusic({ kind: 'pattern', pattern: 30 }, design), { kind: 'item', title: 'Pattern 30', parts: [text('empty')] });
  });

  it('lists only the muted channels of a pattern that has every channel off and is not empty', () => {
    const cart = designCart();
    cart.memory.set([0x69, 0x6a, 0x43, 0x44], MUSIC + 20 * 4);
    assert.deepStrictEqual(describeMusic({ kind: 'pattern', pattern: 20 }, inputOf(cart)), {
      kind: 'item',
      title: 'Pattern 20',
      parts: [text('channel 0 muted (SFX 41)'), text('channel 1 muted (SFX 42)'), text('channel 2 muted (SFX 3)'), text('channel 3 muted (SFX 4)')],
      code: 'music(20)',
    });
  });

  it('gives a hint for each tab when nothing is selected', () => {
    const hints = [strings.hintSprites, strings.hintMap, strings.hintSfx, strings.hintMusic].map(hint => ({ kind: 'hint', text: hint }));
    assert.deepStrictEqual(
      [describeSprites(undefined, design), describeCells(undefined, null, design), describeSfx(undefined, design), describeMusic(undefined, design)],
      hints);
    const unreadable: DescribeInput = { ...design, analysis: { graphics: undefined, sound: undefined } };
    assert.deepStrictEqual(
      [describeSprites(one(3, 0), unreadable), describeCells(one(10, 8), null, unreadable), describeSfx(9, unreadable),
        describeMusic({ kind: 'song', song: 0 }, unreadable)],
      hints);
  });

  it('joins ranges', () => {
    assert.equal(ranges([9, 0, 1, 2, 3, 8, 11], ', '), '0–3, 8–9, 11');
    assert.equal(ranges([5, 5, 7, 6], ', '), '5–7');
    assert.equal(ranges([], ', '), '');
  });
});
