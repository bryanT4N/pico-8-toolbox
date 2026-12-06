import * as assert from 'assert';
import type { Call } from '../src/code/ls';
import { callsUsing, codeSprites, sheetRect, spritesOfCall, unreadSpriteCalls } from '../src/code/spriteCalls';
import { call } from './artHelpers';
import { codeOf } from './helpers';

// Variables of the code, as arguments without a value.
const n = undefined, x = undefined, y = undefined, w = undefined, h = undefined, sx = undefined, v = undefined;

const FILES = ['file:///c/game.p8', 'file:///c/main.lua'];

const MEASURED: [string, Call, number[]][] = [
  ['spr(17,x,y,2,2)', call('spr', 17, x, y, 2, 2), [17, 18, 33, 34]],
  ['spr(15,x,y,2,1)', call('spr', 15, x, y, 2, 1), [15]],
  ['spr(15,x,y,1,2)', call('spr', 15, x, y, 1, 2), [15, 31]],
  ['spr(112,x,y,1,2)', call('spr', 112, x, y, 1, 2), [112, 128]],
  ['spr(240,x,y,1,2)', call('spr', 240, x, y, 1, 2), [240]],
  ['spr(255,x,y,2,2)', call('spr', 255, x, y, 2, 2), [255]],
  ['spr(1,x,y,1.5,1)', call('spr', 1, x, y, 1.5, 1), [1, 2]],
  ['spr(1,x,y,1.125,1)', call('spr', 1, x, y, 1.125, 1), [1, 2]],
  ['spr(1,x,y,0.5,0.5)', call('spr', 1, x, y, 0.5, 0.5), [1]],
  ['spr(1,x,y,2.9,1.2)', call('spr', 1, x, y, 2.9, 1.2), [1, 2, 3, 17, 18, 19]],
  ['spr(1,x,y,0,1)', call('spr', 1, x, y, 0, 1), []],
  ['spr(1,x,y,-1,1)', call('spr', 1, x, y, -1, 1), []],
  ['spr(7)', call('spr', 7), [7]],
  ['spr(7.9,x,y)', call('spr', 7.9, x, y), [7]],
  ['spr(256)', call('spr', 256), []],
  ['spr(-1)', call('spr', -1), []],
  ['spr(3,x,y,2)', call('spr', 3, x, y, 2), [3, 4]],
  ['sspr(16,8,8,8)', call('sspr', 16, 8, 8, 8), [18]],
  ['sspr(17,8,8,8)', call('sspr', 17, 8, 8, 8), [18, 19]],
  ['sspr(16,8,9,8)', call('sspr', 16, 8, 9, 8), [18, 19]],
  ['sspr(16.5,8,8.5,8)', call('sspr', 16.5, 8, 8.5, 8), [18]],
  ['sspr(124,8,8,8)', call('sspr', 124, 8, 8, 8), [31]],
  ['sspr(-4,8,8,8)', call('sspr', -4, 8, 8, 8), [16]],
  ['sspr(120,120,16,16)', call('sspr', 120, 120, 16, 16), [255]],
  ['sspr(16,8,0.9,8)', call('sspr', 16, 8, 0.9, 8), []],
  ['sspr(16,8,-8,8)', call('sspr', 16, 8, -8, 8), []],
  ['fget(5)', call('fget', 5), [5]],
  ['fset(5.5, 1)', call('fset', 5.5, 1), [5]],
  ['fget(300)', call('fget', 300), []],
  ['mset(1,1,1.9)', call('mset', 1, 1, 1.9), [1]],
  ['mset(1,1,-1)', call('mset', 1, 1, -1), [255]],
  ['mset(1,1,300.7)', call('mset', 1, 1, 300.7), [44]],
  ['mset(1,1,256)', call('mset', 1, 1, 256), []],
  ['mset(1,1,0)', call('mset', 1, 1, 0), []],
];

describe('the sprites that calls use', () => {
  it('finds the sprites that each call of m4 §1–3 uses', () => {
    assert.deepEqual(MEASURED.map(([text, c]) => [text, spritesOfCall(c)]), MEASURED.map(([text, , sprites]) => [text, sprites]));
  });

  it('counts a call whose needed argument has no value as not checked, and knows of it only the sprite of a spr', () => {
    const unknown = [call('spr', n), { ...call('sspr', sx, 8, 8, 8), certain: false }, call('fget', n), call('mset', 1, 1, v)];
    const ownSprite = [call('spr', 1, x, y, w, 1), call('spr', 1, x, y, 1, h)];
    const offSheet = call('spr', 300, x, y, w);
    const others = [call('map', 0, 0, 0, 0, 16, 16), call('map', x, y), call('mget', 1, 1), call('mget', x, y), call('sfx', 3), call('sfx', n),
      call('music', 0), call('music', n)];
    assert.deepEqual([...unknown, ...others].map(c => spritesOfCall(c)), Array(unknown.length + others.length).fill(undefined));
    assert.deepEqual([...ownSprite, offSheet].map(c => spritesOfCall(c)), [[1], [1], []]);
    const code = codeOf(FILES, [call('spr', 7), ...unknown, call('fget', 5), ...ownSprite, offSheet, ...others]);
    assert.deepEqual(unreadSpriteCalls(code).map(c => code.calls.indexOf(c)), [1, 2, 3, 4, 6, 7]);
  });

  it('collects the sprites of every call, certain or not', () => {
    const code = codeOf(FILES, [call('spr', 17, x, y, 2, 2), { ...call('fget', 9), certain: false }, call('spr', n), call('mset', 1, 1, 300.7),
      call('spr', 1, x, y, w, 1), call('map', 0, 0, 0, 0, 16, 16), call('sfx', 3)]);
    assert.deepEqual([...codeSprites(code)].sort((a, b) => a - b), [1, 9, 17, 18, 33, 34, 44]);
    assert.equal(codeSprites(undefined).size, 0);
  });

  it('gives the calls whose sprites hold one of a set, certain or not', () => {
    const code = codeOf(FILES, [call('spr', 17, x, y, 2, 2), { ...call('fget', 9), certain: false }, call('spr', n), call('mset', 1, 1, 300.7),
      call('sfx', 34), call('spr', 1, x, y, w, 1)]);
    const using = (sprites: number[]) => callsUsing(code, new Set(sprites)).map(c => code.calls.indexOf(c));
    assert.deepEqual([using([34, 44, 100]), using([9]), using([1]), using([19, 100]), using([])], [[0, 3], [1], [5], [], []]);
    assert.deepEqual(callsUsing(undefined, new Set([9])), []);
  });

  it('gives the rectangle that a spr or an sspr draws from', () => {
    const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
    const RECTS: [string, Call, ReturnType<typeof sheetRect>][] = [
      ['spr(17,x,y,2,2)', call('spr', 17, x, y, 2, 2), rect(8, 8, 16, 16)],
      ['spr(15,x,y,2,1)', call('spr', 15, x, y, 2, 1), rect(120, 0, 16, 8)],
      ['spr(1,x,y,1.5,1)', call('spr', 1, x, y, 1.5, 1), rect(8, 0, 12, 8)],
      ['spr(7)', call('spr', 7), rect(56, 0, 8, 8)],
      ['sspr(16.5,8,8.5,8)', call('sspr', 16.5, 8, 8.5, 8), rect(16, 8, 8, 8)],
      ['sspr(-4,8,8,8)', call('sspr', -4, 8, 8, 8), rect(-4, 8, 8, 8)],
      ['spr(n)', call('spr', n), undefined],
      ['spr(3,x,y,w)', call('spr', 3, x, y, w), undefined],
      ['spr(256)', call('spr', 256), undefined],
      ['sspr(sx,8,8,8)', call('sspr', sx, 8, 8, 8), undefined],
      ['fget(5)', call('fget', 5), undefined],
    ];
    assert.deepEqual(RECTS.map(([text, c]) => [text, sheetRect(c)]), RECTS.map(([text, , expected]) => [text, expected]));
  });
});
