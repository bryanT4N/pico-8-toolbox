import * as assert from 'assert';
import { artTarget, isRevealTarget, isVersion, musicSelection, partList, sheetPanelList } from '../src/view/protocol';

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
      { tab: 'map', sprite: 1 }, { tab: 'label' }, { tab: 'text' }, { tab: 'text', font: 1 }, { tab: 'toString', toString: 1 }, { sfx: 3 }, null, undefined, 3, 'sfx', [],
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
  it('takes an art target whose rectangle lies inside the sheet or the map', () => {
    const good = [{ tab: 'sprites', rect: { x: 14, y: 15, w: 2, h: 1 } }, { tab: 'map', rect: { x: 127, y: 63, w: 1, h: 1 } }];
    for (const target of good) {
      const taken = artTarget({ ...target, rect: { ...target.rect, z: 1 }, extra: true });
      assert.deepStrictEqual(taken, target);
      assert.notStrictEqual(taken!.rect, target.rect);
    }
    const rect = (x: unknown, y: unknown, w: unknown, h: unknown) => ({ x, y, w, h });
    const bad: unknown[] = [
      { tab: 'sprites', rect: rect(15, 0, 2, 1) }, { tab: 'sprites', rect: rect(0, 15, 1, 2) }, { tab: 'sprites', rect: rect(16, 0, 1, 1) },
      { tab: 'map', rect: rect(127, 0, 2, 1) }, { tab: 'map', rect: rect(0, 63, 1, 2) }, { tab: 'map', rect: rect(0, 64, 1, 1) },
      { tab: 'map', rect: rect(0, 0, 0, 1) }, { tab: 'map', rect: rect(0, 0, 1, 0) }, { tab: 'map', rect: rect(-1, 0, 1, 1) },
      { tab: 'map', rect: rect(1.5, 0, 1, 1) }, { tab: 'map', rect: rect(0, 0, 1.5, 1) }, { tab: 'map', rect: rect(0, 0, '2', 1) },
      { tab: 'map', rect: rect(0, 0, NaN, 1) }, { tab: 'map', rect: rect(0, 0, 1, undefined) }, { tab: 'map', rect: { x: 0, y: 0, w: 1 } },
      { tab: 'sfx', rect: rect(0, 0, 1, 1) }, { tab: 'label', rect: rect(0, 0, 1, 1) }, { tab: 'map' }, { tab: 'map', rect: null },
      { rect: rect(0, 0, 1, 1) }, null, undefined, 3, 'map', [],
    ];
    assert.deepEqual(bad.map(artTarget), bad.map(() => undefined));
  });
  it('reads the parts of a message', () => {
    assert.deepStrictEqual(partList([0, 7]), [0, 7]);
    const bad: unknown[] = [[], [8], [1, 1], [0.5], 'x'];
    assert.deepEqual(bad.map(partList), bad.map(() => undefined));
  });
  it('reads the panels of a message', () => {
    assert.deepStrictEqual([['palette'], ['palette', 'palette', 'x']].map(sheetPanelList), [['palette'], ['palette']]);
    assert.deepStrictEqual(['palette', [7], undefined].map(sheetPanelList), [[], [], []]);
  });
  it('keeps each panel at its first place, in the order given', () => {
    assert.deepStrictEqual([['image', 'palette', 'image'], ['palette', 'x', 'image', 'palette'], ['image']].map(sheetPanelList),
      [['image', 'palette'], ['palette', 'image'], ['image']]);
  });
});
