import * as assert from 'assert';
import { Cart } from '../src/cart/cart';
import { MEMORY_SIZE, MUSIC, SFX } from '../src/cart/memory';
import { readP8 } from '../src/cart/p8';
import { musicRow, sfxRow } from '../src/cart/write';
import { PLAYER_CART } from '../src/pico8/playerCart';
import { LineSplitter, nextSeq, parseLine, REQUEST_FILE, requestCart } from '../src/pico8/playerProtocol';
import type { PlayItem } from '../src/sound/playable';
import { designCart } from './helpers';

const memory = designCart().memory;
const sfx = (n: number): PlayItem => ({ kind: 'sfx', sfx: n });

function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("the player's requests and lines", () => {
  it('writes a request as a cart with the number, the kind and the items at the start of __gfx__, and every sound row', () => {
    const text = requestCart(7, [sfx(3), sfx(20)], memory);
    const lines = text.split('\n');
    assert.deepEqual(lines.slice(0, 3), ['pico-8 cartridge // http://www.pico-8.com', 'version 43', '__gfx__']);
    // The bytes 7, 1, 2, 3 and 20, each low nibble first.
    assert.equal(lines[3], '7010203041' + '0'.repeat(118));
    assert.equal(lines[4], '0'.repeat(128));
    assert.equal(lines[5], '__sfx__');
    assert.deepEqual(lines.slice(6, 70), Array.from({ length: 64 }, (_, s) => sfxRow(memory, s)));
    assert.equal(lines[70], '__music__');
    assert.deepEqual(lines.slice(71, 135), Array.from({ length: 64 }, (_, p) => musicRow(memory, p)));
    assert.deepEqual(lines.slice(135), ['']);
    assert.ok(!text.includes('\r'));
  });

  it('reads back through readP8 to the sound it was given, whatever its bytes', () => {
    const random = mulberry32(5);
    const fillings = Array.from({ length: 20 }, () => {
      const m = new Uint8Array(MEMORY_SIZE);
      for (let a = MUSIC; a < MEMORY_SIZE; a++) m[a] = Math.floor(random() * 256);
      return m;
    });
    // Sfx 0 as PICO-8 reads a blank row of it, and every other byte 0 (m3 §7).
    const blankSfx0 = new Uint8Array(MEMORY_SIZE);
    blankSfx0[SFX + 65] = 1;
    fillings.push(blankSfx0);
    fillings.forEach((m, i) => {
      const read = readP8(requestCart(1, [{ kind: 'music', pattern: 63 }], m));
      assert.equal(read.kind, 'cart', `filling ${i}`);
      const back = (read as { cart: Cart }).cart;
      assert.deepEqual(back.unreadable, [], `filling ${i}`);
      const differs = m.subarray(MUSIC).findIndex((b, k) => back.memory[MUSIC + k] !== b);
      assert.equal(differs, -1, `filling ${i} differs at 0x${(MUSIC + differs).toString(16)}`);
      assert.deepEqual(Array.from(back.memory.subarray(0, 4)), [1, 2, 1, 63], `filling ${i}`);
    });
  });

  it('writes a request that plays nothing as kind 0, and refuses what a request cannot hold', () => {
    assert.ok(requestCart(255, [], memory).split('\n')[3].startsWith('ff0000'));
    // 64 items end at byte 66, on the second row: sfx 61, 62 and 63.
    const full = requestCart(1, Array.from({ length: 64 }, (_, i) => sfx(i)), memory).split('\n');
    assert.equal(full[4], 'd3e3f3' + '0'.repeat(122));
    for (const seq of [0, 256, 1.5]) assert.throws(() => requestCart(seq, [sfx(3)], memory), RangeError, `number ${seq}`);
    assert.throws(() => requestCart(1, Array.from({ length: 65 }, (_, i) => sfx(i % 64)), memory), RangeError);
    assert.throws(() => requestCart(1, [sfx(3), { kind: 'music', pattern: 0 }], memory), RangeError);
    for (const item of [sfx(64), { kind: 'music', pattern: -1 } as const])
      assert.throws(() => requestCart(1, [item], memory), RangeError, JSON.stringify(item));
  });

  it('gives the next sequence number, 1 after 255', () => {
    assert.deepEqual([0, 1, 254, 255].map(nextSeq), [1, 2, 255, 1]);
  });

  it('reads the lines that the player prints', () => {
    assert.deepEqual(parseLine('INFO: ready'), { kind: 'ready' });
    assert.deepEqual(parseLine('INFO: frame 7 9 -1 -1 3 12 -1 -1 0 4'),
      { kind: 'frame', seq: 7, channels: [{ sfx: 9, note: 12 }, { sfx: 3, note: 0 }], pattern: 4 });
    assert.deepEqual(parseLine('INFO: frame 7 -1 -1 -1 -1 -1 -1 -1 -1 -1'), { kind: 'frame', seq: 7, channels: [], pattern: null });
    assert.deepEqual(parseLine('INFO: end 7'), { kind: 'end', seq: 7 });
  });

  it("takes no other line for one of the player's", () => {
    for (const line of [
      'RUNNING: player.p8',
      'frame 7 9 -1 -1 3 12 -1 -1 0 4',
      'INFO: frame 7 9',
      'INFO: frame 7 9 -1 -1 3 12 -1 -1 0 x',
      'INFO: frame 0 9 -1 -1 3 12 -1 -1 0 4',
      'INFO: frame 7 64 -1 -1 3 12 -1 -1 0 4',
      'INFO: frame 7 9 -1 -1 3 32 -1 -1 0 4',
      'INFO: frame 7 9 -1 -1 3 12 -1 -1 0 64',
      'INFO: end',
      'INFO: end 256',
      'INFO: ready 1',
      ' INFO: ready',
    ]) assert.equal(parseLine(line), undefined, line);
  });

  it('splits output into lines across chunks, with either line end', () => {
    const splitter = new LineSplitter();
    assert.deepEqual(splitter.push('INFO: re'), []);
    assert.deepEqual(splitter.push('ady\r\nINFO: end 3\nINF'), ['INFO: ready', 'INFO: end 3']);
    assert.deepEqual(splitter.push('O: end 4\n'), ['INFO: end 4']);
  });

  it('gives the player as a cart in lower-case ASCII that reads the request beside it', () => {
    assert.deepEqual(PLAYER_CART.split('\n').slice(0, 3), ['pico-8 cartridge // http://www.pico-8.com', 'version 43', '__lua__']);
    assert.match(PLAYER_CART, /^[\n\x20-\x7e]*$/);
    assert.doesNotMatch(PLAYER_CART, /[A-Z]/);
    assert.ok(PLAYER_CART.includes(`"${REQUEST_FILE}"`));
    assert.equal(readP8(PLAYER_CART).kind, 'cart');
  });

  it('starts an item only once the channels are quiet, and ends the frame that starts it', () => {
    // The channels show a call a frame or two late (m3 §9.3): a frame line printed meanwhile named the sound just
    // stopped as the new request's, and the end test of an sfx counted that sound as seen.
    const lines = PLAYER_CART.split('\n');
    const update = lines.slice(lines.indexOf('function _update()'));
    const at = (line: string) => {
      const index = update.indexOf(line);
      assert.ok(index >= 0, line);
      return index;
    };
    // Nothing but start() plays, and the update calls it once, after the wait and before the end test can run again
    // or a frame line is printed.
    assert.deepEqual(update.join('\n').match(/\b(?:sfx|music)\([^)]*\)/g), ['sfx(-1)', 'music(-1)']);
    assert.deepEqual(update.filter(line => line.includes('start()')), ['  due=false start() return']);
    // A new request and each end test only mark the next item as due.
    assert.match(update[at(' if peek(0x4300)~=seq then') + 4], /\bat=1 due=true held=0\b/);
    assert.equal(update.filter(line => line.includes('at+=1 due=true held=0 end')).length, 2);
    // The wait: until every channel reads -1 and no music plays, at most 4 frames.
    const wait = at(' if due then');
    assert.equal(update[wait + 1], '  local quiet=stat(46)<0 and stat(47)<0 and stat(48)<0 and stat(49)<0 and not stat(57)');
    assert.equal(update[wait + 2], '  if not quiet and held<4 then held+=1 return end');
    assert.equal(update[wait + 3], '  due=false start() return');
    assert.ok(at(' if not due then') < wait && wait < at(' local s=seq'));
  });
});
