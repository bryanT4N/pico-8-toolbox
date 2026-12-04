import * as assert from 'assert';
import { isRevealTarget, isVersion, musicSelection } from '../src/view/protocol';

describe('reveal targets', () => {
  it('accepts a sprite 0–255, an sfx 0–63, and a song or a pattern 0–63', () => {
    const good: unknown[] = [
      { tab: 'sprites', sprite: 0 }, { tab: 'sprites', sprite: 255 }, { tab: 'sfx', sfx: 0 }, { tab: 'sfx', sfx: 63 },
      { tab: 'music', selection: { kind: 'pattern', pattern: 0 } }, { tab: 'music', selection: { kind: 'pattern', pattern: 63 } },
      { tab: 'music', selection: { kind: 'song', song: 0 } }, { tab: 'music', selection: { kind: 'song', song: 63 } },
    ];
    assert.deepEqual(good.map(isRevealTarget), good.map(() => true));
  });
  it('rejects a number out of range or not an integer, a missing number, a music target without a song or a pattern, another tab and a value that is not an object', () => {
    const bad: unknown[] = [
      { tab: 'sprites', sprite: 256 }, { tab: 'sprites', sprite: -1 }, { tab: 'sfx', sfx: 64 },
      { tab: 'music', selection: { kind: 'pattern', pattern: 64 } }, { tab: 'music', selection: { kind: 'song', song: -1 } },
      { tab: 'sfx', sfx: 1.5 }, { tab: 'sfx', sfx: '3' }, { tab: 'sfx', sfx: NaN }, { tab: 'music', sfx: 3 }, { tab: 'sfx' },
      { tab: 'music', pattern: 3 }, { tab: 'music', selection: { kind: 'song', pattern: 3 } }, { tab: 'music', selection: { kind: 'chorus', song: 1 } },
      { tab: 'music', selection: null }, { tab: 'music', selection: 'song' },
      { tab: 'map', sprite: 1 }, { tab: 'label' }, { tab: 'toString', toString: 1 }, { sfx: 3 }, null, undefined, 3, 'sfx', [],
    ];
    assert.deepEqual(bad.map(isRevealTarget), bad.map(() => false));
  });
  it('takes the version of a message that writes as a whole number from 0, the version of a cart without a document', () => {
    const good: unknown[] = [0, 1, 42, 2 ** 31];
    const bad: unknown[] = [-1, 1.5, '3', NaN, Infinity, null, undefined, [1], {}];
    assert.deepEqual([good.map(isVersion), bad.map(isVersion)], [good.map(() => true), bad.map(() => false)]);
  });
  it('takes a selection of two songs or more, sorted and without repeats, which is no reveal target', () => {
    assert.deepEqual(musicSelection({ kind: 'songs', songs: [3, 1] }), { kind: 'songs', songs: [1, 3] });
    const bad: unknown[] = [
      { kind: 'songs', songs: [1] }, { kind: 'songs', songs: [] }, { kind: 'songs', songs: [2, 2] }, { kind: 'songs', songs: [1, 64] },
      { kind: 'songs', songs: [1, 1.5] }, { kind: 'songs', songs: '1,3' }, { kind: 'songs', song: 1 },
    ];
    assert.deepEqual(bad.map(musicSelection), bad.map(() => undefined));
    assert.equal(isRevealTarget({ tab: 'music', selection: { kind: 'songs', songs: [1, 3] } }), false);
  });
});
