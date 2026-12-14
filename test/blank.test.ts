import * as assert from 'assert';
import * as fs from 'fs';
import { blankRuns, fill, place } from '../src/cart/blank';
import type { Run } from '../src/cart/blank';
import { blankMemory, MEMORY_SIZE, MUSIC, SFX, sfxBase } from '../src/cart/memory';
import { fixture, randomOf } from './helpers';

// The memory of a cart with content of its own, its blank parts, and where the streams of some lengths go, each run as its
// address and its length (blankRuns and place of the probe forms.js, whose packed carts PICO-8 ran).
type Pairs = [number, number][];
const EXPECTED: { memory: string; runs: Pairs; placed: { length: number; runs: Pairs }[] } =
  JSON.parse(fs.readFileSync(fixture('text/blank-runs.json'), 'utf8'));
const runsOf = (pairs: Pairs): Run[] => pairs.map(([address, length]) => ({ address, length }));
const memoryOfCart = () => Buffer.from(EXPECTED.memory, 'base64');
const full = () => new Uint8Array(MEMORY_SIZE).fill(1);

describe('the blank parts of a cart', () => {
  it('are the ones expected of a cart with content of its own, the longest first and then by address', () =>
    assert.deepEqual(blankRuns(memoryOfCart()), runsOf(EXPECTED.runs)));

  it('are none in a full memory and in 31 zeros, and one in 32', () => {
    const short = full().fill(0, 100, 131), enough = full().fill(0, 100, 132);
    assert.deepEqual([full(), short, enough].map(blankRuns), [[], [], [{ address: 100, length: 32 }]]);
  });

  it('are the notes of an sfx without one, whatever its speed, its loop and its filters, and none where a note is set', () => {
    const memory = full();
    memory.fill(0, sfxBase(5), sfxBase(5) + 64);
    memory.set([0x1e, 0x20, 0x08, 0x10], sfxBase(5) + 64);
    memory.fill(0, sfxBase(6), sfxBase(7));
    memory[sfxBase(6) + 63] = 1;
    assert.deepEqual(blankRuns(memory), [{ address: sfxBase(5), length: 64 }]);
  });

  it('run through the sheet, the map and the flags as one, and never into the music', () => {
    const notes = Array.from({ length: 64 }, (_, sfx) => ({ address: sfxBase(sfx), length: 64 }));
    for (const memory of [blankMemory(), new Uint8Array(MEMORY_SIZE)]) assert.deepEqual(blankRuns(memory), [{ address: 0, length: MUSIC }, ...notes]);
    assert.ok(blankRuns(memoryOfCart()).every(({ address, length }) => address + length <= MUSIC || address >= SFX));
  });
});

describe('data in the blank parts of a cart', () => {
  for (const { length, runs } of EXPECTED.placed) {
    it(`takes the runs expected for a length of ${length}, the last of them as far as it is needed`, () =>
      assert.deepEqual(place(runsOf(EXPECTED.runs), length), runsOf(runs)));
  }

  it('takes no run for no bytes and none from no runs', () => assert.deepEqual([place(runsOf(EXPECTED.runs), 0), place([], 9)], [[], []]));

  it('lies in the runs in their order in a copy of the memory, whose other bytes stay', () => {
    const memory = memoryOfCart(), random = randomOf(41);
    const bytes = Uint8Array.from({ length: 7000 }, () => random.below(256)), runs = place(blankRuns(memory), bytes.length);
    const filled = fill(memory, runs, bytes);
    assert.ok(runs.length > 1);
    assert.deepEqual(runs.flatMap(({ address, length }) => [...filled.subarray(address, address + length)]), [...bytes]);
    const inRun = (at: number) => runs.some(({ address, length }) => at >= address && at < address + length);
    assert.ok(filled.length === MEMORY_SIZE && filled.every((byte, at) => inRun(at) || byte === memory[at]));
    assert.ok(memory.equals(memoryOfCart()));
  });

  it('leaves what is over of a run as it was, and leaves out the bytes that no run takes', () => {
    const runs = [{ address: 9, length: 2 }, { address: 4, length: 3 }];
    const filled = (count: number) => [...fill(new Uint8Array(12), runs, Uint8Array.from({ length: count }, (_, k) => k + 1))];
    assert.deepEqual(filled(3), [0, 0, 0, 0, 3, 0, 0, 0, 0, 1, 2, 0]);
    assert.deepEqual(filled(7), [0, 0, 0, 0, 3, 4, 5, 0, 0, 1, 2, 0]);
  });
});
