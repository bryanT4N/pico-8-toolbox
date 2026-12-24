import * as assert from 'assert';
import { memoryOf, musicRows, sfxLine, sfxRows } from './helpers';
import { analyzeSound } from '../src/analysis/usage';
import { holdsSfx, mappingRuns, sfxMoveAllowed, sfxMoves, songColours, songMoveAllowed } from '../src/sound/moves';

const pairs = (moves: Map<number, number>) => [...moves].sort((a, b) => a[0] - b[0]);

describe('sfx moves', () => {
  it('swaps two runs apart, shifts a run that overlaps where it lands, and gathers scattered sfx', () => {
    assert.deepEqual(pairs(sfxMoves([4, 5], 9)), [[4, 9], [5, 10], [9, 4], [10, 5]]);
    assert.deepEqual(pairs(sfxMoves([4, 5, 6], 5)), [[4, 5], [5, 6], [6, 7], [7, 4]]);
    assert.deepEqual(pairs(sfxMoves([3, 9], 20)), [[3, 20], [9, 21], [20, 3], [21, 9]]);
  });

  it('does not let an sfx used as an instrument leave 0–7, dragged or pushed aside, nor any sfx go past 63', () => {
    // Sfx 9 plays sfx 3 as an instrument (waveform digit b: instrument 3).
    const m = memoryOf([['__sfx__', sfxRows({ 3: sfxLine('00100000', ['18350']), 9: sfxLine('00100000', ['18b50']) })]]);
    const sound = analyzeSound(m);
    assert.equal(sfxMoveAllowed(sound, [3], 20), false, 'dragged');
    assert.equal(sfxMoveAllowed(sound, [20], 3), false, 'pushed aside');
    assert.equal(sfxMoveAllowed(sound, [3], 5), true, 'inside 0–7');
    assert.equal(sfxMoveAllowed(sound, [4], 20), true, 'not an instrument');
    assert.equal(sfxMoveAllowed(sound, [10], 63), true, 'onto 63');
    assert.equal(sfxMoveAllowed(sound, [10, 11], 63), false, 'past 63');
  });

  it('moves something where one of the sfx is not empty', () => {
    const sound = analyzeSound(memoryOf([['__sfx__', sfxRows({ 3: sfxLine('00100000', ['18350']) })]]));
    assert.deepEqual([[3], [2, 3, 4], [2], [4, 5], []].map(sfx => holdsSfx(sound, sfx)), [true, true, false, false, false]);
  });

  it('names a mapping as runs of sources and targets in a row', () => {
    assert.deepEqual(mappingRuns([[0, 16], [1, 17], [2, 18], [9, 21]]), [
      { from: [0, 2], to: [16, 18] },
      { from: [9, 9], to: [21, 21] },
    ]);
  });
});

describe('song moves', () => {
  it('lets a song land where its patterns are free and nothing before plays on into it, also right before a song', () => {
    // Song 0–1 ends because pattern 2 is off; the song at 20 stops; pattern 30 plays on into nothing.
    const m = memoryOf([['__music__', musicRows({ 0: '00 08424344', 1: '00 09424344', 20: '04 0a424344', 30: '00 0b424344' })]]);
    const sound = analyzeSound(m);
    assert.equal(songMoveAllowed(m, sound, 0, 18), true, 'right before the song at 20, which the stop flag keeps apart');
    assert.equal(songMoveAllowed(m, sound, 0, 21), true, 'right after the song at 20, which stops');
    assert.equal(songMoveAllowed(m, sound, 0, 31), false, 'right after pattern 30, which plays on');
    assert.equal(songMoveAllowed(m, sound, 0, 19), false, 'onto the song at 20');
    assert.equal(songMoveAllowed(m, sound, 0, 1), true, 'onto its own patterns');
    assert.equal(songMoveAllowed(m, sound, 0, 63), false, 'past 63');
  });
});

describe('song colours', () => {
  const songs = (...firsts: number[]) => firsts.map(first => ({ first, last: first, starts: [first], loopTo: null }));

  it('colours a song by its first pattern, and a neighbour with the same colour by the next', () => {
    assert.deepEqual(songColours(songs(0, 6, 7, 20)), [0, 1, 2, 3]);
    assert.deepEqual(songColours(songs(3, 10)), [3, 4]);
    assert.deepEqual(songColours(songs(10)), [4], 'the song at 10 keeps its colour once the song at 3 is deleted');
    assert.deepEqual(songColours(songs(5, 11)), [5, 0], 'the next colour after 5 is 0');
  });

  it('changes, after a song is deleted, only the songs that took the next colour along the chain after it', () => {
    assert.deepEqual(songColours(songs(0, 6, 12, 18)), [0, 1, 0, 1]);
    assert.deepEqual(songColours(songs(6, 12, 18)), [0, 1, 0], 'the songs at 6, 12 and 18 each change once the song at 0 is deleted');
  });
});
