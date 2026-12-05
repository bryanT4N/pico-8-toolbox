import * as assert from 'assert';
import { memoryOf, musicRows, sfxLine, sfxRows } from './helpers';
import { analyzeSound } from '../src/analysis/usage';
import { playable, sameTarget } from '../src/sound/playable';

// Songs from musicRows: patterns 0–1 form one song (loops back to 0), pattern 4 is a second song; pattern 6 has
// every channel off even though channel 3 names sfx 9 as a muted reference.
const memory = memoryOf([
  ['__sfx__', sfxRows({ 3: sfxLine('00100000', ['18350']), 9: sfxLine('00100000', ['18350']), 12: sfxLine('00100000', ['18350']) })],
  ['__music__', musicRows({ 0: '01 09424344', 1: '02 09034344', 4: '00 03424344', 6: '00 41424349' })],
]);
const sound = analyzeSound(memory);

describe('what Play plays', () => {
  it('plays the selected sfx that hold sound, in ascending order', () => {
    assert.deepEqual(
      playable(memory, sound, { tab: 'sfx', sfx: [3, 9, 20] }),
      { kind: 'items', items: [{ kind: 'sfx', sfx: 3 }, { kind: 'sfx', sfx: 9 }] },
    );
    // Sfx 12 has sound but appears in no pattern, so its state is 'unused' rather than 'music': it still plays.
    assert.deepEqual(
      playable(memory, sound, { tab: 'sfx', sfx: [12] }),
      { kind: 'items', items: [{ kind: 'sfx', sfx: 12 }] },
    );
  });

  it('has nothing to play where every selected sfx is empty, and names them', () => {
    assert.deepEqual(
      playable(memory, sound, { tab: 'sfx', sfx: [20] }),
      { kind: 'nothing', why: 'emptySfx', sfx: [20] },
    );
    assert.deepEqual(
      playable(memory, sound, { tab: 'sfx', sfx: [20, 21] }),
      { kind: 'nothing', why: 'emptySfx', sfx: [20, 21] },
    );
  });

  it('plays a song from its first pattern, as the call of its info bar does, and several songs in order', () => {
    assert.deepEqual(
      playable(memory, sound, { tab: 'music', selection: { kind: 'song', song: 1 } }),
      { kind: 'items', items: [{ kind: 'music', pattern: 4 }] },
    );
    assert.deepEqual(
      playable(memory, sound, { tab: 'music', selection: { kind: 'songs', songs: [0, 1] } }),
      { kind: 'items', items: [{ kind: 'music', pattern: 0 }, { kind: 'music', pattern: 4 }] },
    );
  });

  it('plays a pattern as music(n) does, inside a song too', () => {
    assert.deepEqual(
      playable(memory, sound, { tab: 'music', selection: { kind: 'pattern', pattern: 1 } }),
      { kind: 'items', items: [{ kind: 'music', pattern: 1 }] },
    );
  });

  it('has nothing to play for a pattern whose four channels are off, whatever sfx they name', () => {
    // Pattern 6 has all channels off even though channel 3 carries sfx 9 as a muted reference (m3 §3).
    assert.deepEqual(
      playable(memory, sound, { tab: 'music', selection: { kind: 'pattern', pattern: 6 } }),
      { kind: 'nothing', why: 'allOff', pattern: 6 },
    );
    // Pattern 20 is not in the cart.
    assert.deepEqual(
      playable(memory, sound, { tab: 'music', selection: { kind: 'pattern', pattern: 20 } }),
      { kind: 'nothing', why: 'allOff', pattern: 20 },
    );
  });

  it('has nothing to play for a song that the cart does not have', () => {
    assert.deepEqual(
      playable(memory, sound, { tab: 'music', selection: { kind: 'song', song: 5 } }),
      { kind: 'nothing', why: 'none' },
    );
    assert.deepEqual(
      playable(memory, sound, { tab: 'music', selection: { kind: 'songs', songs: [0, 9] } }),
      { kind: 'items', items: [{ kind: 'music', pattern: 0 }] },
    );
  });

  it('tells whether two selections are the same', () => {
    assert.equal(sameTarget({ tab: 'sfx', sfx: [3, 9] }, { tab: 'sfx', sfx: [3, 9] }), true);
    assert.equal(
      sameTarget(
        { tab: 'music', selection: { kind: 'song', song: 0 } },
        { tab: 'music', selection: { kind: 'song', song: 0 } },
      ),
      true,
    );
    assert.equal(sameTarget({ tab: 'sfx', sfx: [3] }, { tab: 'sfx', sfx: [3, 9] }), false);
    assert.equal(
      sameTarget(
        { tab: 'music', selection: { kind: 'song', song: 0 } },
        { tab: 'music', selection: { kind: 'pattern', pattern: 0 } },
      ),
      false,
    );
    assert.equal(sameTarget({ tab: 'sfx', sfx: [3] }, undefined), false);
    assert.equal(sameTarget(undefined, { tab: 'music', selection: { kind: 'song', song: 0 } }), false);
    assert.equal(sameTarget(undefined, undefined), false);
  });
});
