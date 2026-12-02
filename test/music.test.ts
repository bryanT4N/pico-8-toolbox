import * as assert from 'assert';
import { patternAt, channelOn, channelSfx, allChannelsOff, isDefaultPattern, nextPattern, detectSongs, songOf, songIndexOf, Song }
  from '../src/analysis/music';
import { memoryOf, musicRows } from './helpers';

const songs = (rows: Record<number, string>) => detectSongs(memoryOf([['__music__', musicRows(rows)]]));
const song = (first: number, last: number, starts: number[], loopTo: number | null): Song => ({ first, last, starts, loopTo });

describe('music', () => {
  it('decodes flags and channels', () => {
    const m = memoryOf([['__music__', musicRows({ 0: '07 01424344' })]]);
    assert.deepEqual(patternAt(m, 0), { channels: [0x01, 0x42, 0x43, 0x44], loopStart: true, loopEnd: true, stop: true });
  });
  it('tells the default pattern from other patterns with every channel off', () => {
    const m = memoryOf([['__music__', musicRows({ 1: '00 696a4344', 2: '01 41424344', 3: '00 41424304' })]]);
    assert.deepEqual([0, 1, 2, 3, 4].map(p => isDefaultPattern(m, p)), [true, false, false, false, true]);
    assert.deepEqual([0, 1, 2, 3, 4].map(p => allChannelsOff(m, p)), [true, true, true, false, true]);
    assert.deepEqual([0x41, 0x7f, 0x01, 0x3f].map(channelOn), [false, false, true, true]);
  });
  it('reads the sfx number of a channel whether the channel is on or off', () => {
    assert.deepEqual([0x08, 0x48, 0x44, 0x7f, 0x3f, 0x00].map(channelSfx), [8, 8, 4, 63, 63, 0]);
  });
  it('steps through playback as PICO-8 does', () => {
    const m = memoryOf([['__music__', musicRows({ 0: '00 00424344', 1: '01 00424344', 2: '00 00424344', 3: '02 00424344',
      4: '04 00424344', 6: '02 00424344', 62: '00 00424344', 63: '00 00424344' })]]);
    assert.equal(nextPattern(m, 1), 2);
    assert.equal(nextPattern(m, 3), 1);
    assert.equal(nextPattern(m, 4), undefined);
    assert.equal(nextPattern(m, 2), 3);
    assert.equal(nextPattern(m, 62), 63);
    assert.equal(nextPattern(m, 63), undefined);
    assert.equal(nextPattern(m, 6), 1);
    const toOff = memoryOf([['__music__', musicRows({ 5: '00 00424344', 6: '02 00424344' })]]);
    assert.equal(nextPattern(toOff, 6), undefined);
    assert.equal(nextPattern(toOff, 5), 6);
  });
  it('stops at a pattern with both a stop and a loop end', () => {
    const rows = { 0: '01 00424344', 1: '06 00424344' };
    assert.equal(nextPattern(memoryOf([['__music__', musicRows(rows)]]), 1), undefined);
    assert.deepStrictEqual(songs(rows), [song(0, 1, [0], null)]);
  });
  it('loops back to the nearest loop start, and keeps the intro before it in the song', () => {
    const rows = { 0: '00 00424344', 1: '01 00424344', 2: '00 00424344', 3: '01 00424344', 4: '02 00424344' };
    assert.equal(nextPattern(memoryOf([['__music__', musicRows(rows)]]), 4), 3);
    assert.deepStrictEqual(songs(rows), [song(0, 4, [0], 3)]);
  });
  it('finds no song in default music', () => assert.deepStrictEqual(songs({}), []));
  it('finds a looping song, a stopping song and a song that runs to pattern 63', () => {
    assert.deepStrictEqual(songs({ 0: '01 08444444', 1: '00 08444444', 2: '02 08444444', 4: '04 0a444444',
      60: '00 0a444444', 61: '00 0a444444', 62: '00 0a444444', 63: '00 0a444444' }),
      [song(0, 2, [0], 0), song(4, 4, [4], null), song(60, 63, [60], null)]);
  });
  it('joins a song whose loop goes back past its start with the song there', () => {
    assert.deepStrictEqual(songs({ 0: '01 00424344', 1: '04 00424344', 3: '00 00424344', 4: '02 00424344' }),
      [song(0, 4, [0, 3], null)]);
  });
  it('takes a loop end with no loop start back to pattern 0, and stops there when pattern 0 has no channel on', () => {
    assert.deepStrictEqual(songs({ 5: '00 00424344', 6: '02 00424344' }), [song(5, 6, [5], null)]);
    assert.deepStrictEqual(songs({ 0: '00 00424344', 1: '02 00424344' }), [song(0, 1, [0], 0)]);
  });
  it('starts a song after a stop, after a loop end and after a pattern with every channel off', () => {
    assert.deepStrictEqual(songs({ 0: '04 00424344', 1: '03 00424344', 2: '00 00424344', 3: '00 696a4344', 4: '00 00424344' }),
      [song(0, 0, [0], null), song(1, 1, [1], 1), song(2, 2, [2], null), song(4, 4, [4], null)]);
  });
  it('finds the song of a pattern, and its index among the songs', () => {
    const list = [song(0, 2, [0], 0), song(4, 4, [4], null)];
    assert.equal(songOf(list, 1), list[0]); assert.equal(songOf(list, 3), undefined);
    assert.deepEqual([0, 2, 3, 4, 5].map(p => songIndexOf(list, p)), [0, 0, -1, 1, -1]);
  });
});
