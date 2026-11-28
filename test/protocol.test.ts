import * as assert from 'assert';
import { isRevealTarget, isViewExportFormat } from '../src/view/protocol';

describe('reveal targets', () => {
  it('accepts a sprite 0–255, an sfx 0–63 and a pattern 0–63', () => {
    const good: unknown[] = [
      { tab: 'sprites', sprite: 0 }, { tab: 'sprites', sprite: 255 }, { tab: 'sfx', sfx: 0 }, { tab: 'sfx', sfx: 63 },
      { tab: 'music', pattern: 0 }, { tab: 'music', pattern: 63 },
    ];
    assert.deepEqual(good.map(isRevealTarget), good.map(() => true));
  });
  it('rejects a number out of range or not an integer, a missing number, another tab and a value that is not an object', () => {
    const bad: unknown[] = [
      { tab: 'sprites', sprite: 256 }, { tab: 'sprites', sprite: -1 }, { tab: 'sfx', sfx: 64 }, { tab: 'music', pattern: 64 },
      { tab: 'sfx', sfx: 1.5 }, { tab: 'sfx', sfx: '3' }, { tab: 'sfx', sfx: NaN }, { tab: 'music', sfx: 3 }, { tab: 'sfx' },
      { tab: 'map', sprite: 1 }, { tab: 'label' }, { tab: 'toString', toString: 1 }, { sfx: 3 }, null, undefined, 3, 'sfx', [],
    ];
    assert.deepEqual(bad.map(isRevealTarget), bad.map(() => false));
  });
});

describe('export formats from the view', () => {
  it('accepts the four formats of the Export menu and nothing else', () => {
    const values: unknown[] = ['html', 'bin', 'p8png', 'sheet', 'p8', 'toString', 'HTML', '', undefined, null, 3, {}];
    assert.deepEqual(values.map(isViewExportFormat), [true, true, true, true, false, false, false, false, false, false, false, false]);
  });
});
