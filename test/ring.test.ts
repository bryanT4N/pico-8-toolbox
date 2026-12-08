import * as assert from 'assert';
import { ringBands, ringMargin } from '../src/view/ring';

describe('the selection ring', () => {
  it('gives the bands of the ring in device pixels', () => {
    assert.deepStrictEqual(ringBands(16, 1), { edge: 1, middle: 2, reach: 4 });
    assert.deepStrictEqual(ringBands(8, 1), { edge: 1, middle: 1, reach: 3 });
    assert.deepStrictEqual(ringBands(32, 2), { edge: 2, middle: 4, reach: 8 });
    assert.deepStrictEqual(ringBands(24, 1.5), { edge: 2, middle: 3, reach: 7 });
    assert.deepStrictEqual(ringBands(12, 1.5), { edge: 2, middle: 2, reach: 6 });
    assert.deepStrictEqual([1, 1.5, 2].map(ringMargin), [4, 7, 8]);
  });
});
