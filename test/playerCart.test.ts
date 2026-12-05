import * as assert from 'assert';
import { PLAYER_CART } from '../src/pico8/playerCart';
import type { PlayItem } from '../src/sound/playable';
import { Channels, PlayerCartRun } from './playerCartRun';

const sfx = (...numbers: number[]): PlayItem[] => numbers.map(n => ({ kind: 'sfx', sfx: n }));
const music = (pattern: number): PlayItem[] => [{ kind: 'music', pattern }];
const QUIET: Channels = {};
// sfx n on channel 0 at a note, and a pattern of a song that plays it there.
const on = (n: number, note = 0): Channels => ({ sfx: [n], notes: [note] });
const song = (pattern: number, n: number, note = 0): Channels => ({ ...on(n, note), pattern, music: true });
// The line that the cart prints for the channels under request seq (Call 4).
const frame = (seq: number, { sfx = [], notes = [], pattern = -1 }: Channels) => {
  const four = (values: readonly number[]) => [0, 1, 2, 3].map(i => values[i] ?? -1).join(' ');
  return `frame ${seq} ${four(sfx)} ${four(notes)} ${pattern}`;
};
const SILENCE = ['sfx(-1)', 'music(-1)'];

// A player that has printed ready, with no request yet.
function ready(): PlayerCartRun {
  const run = new PlayerCartRun(PLAYER_CART);
  assert.deepEqual(run.frames(QUIET, QUIET), [[], ['ready']]);
  return run;
}

// A player that plays sfx 20 for request 1, which channel 0 shows.
function playing20(): PlayerCartRun {
  const run = ready();
  run.request(1, sfx(20));
  assert.deepEqual(run.frames(QUIET, on(20)), [[...SILENCE, 'sfx(20)'], [frame(1, on(20))]]);
  return run;
}

describe('the player cart, run in Lua', () => {
  it('makes its reads in frame 1 and plays nothing, prints ready in frame 2 and never again, and there takes the request written before it', () => {
    const run = new PlayerCartRun(PLAYER_CART);
    run.request(1, sfx(20));
    assert.deepEqual(run.frames(QUIET, QUIET), [[], ['ready', ...SILENCE, 'sfx(20)']]);
    const later = run.frames(...Array.from({ length: 100 }, (_, i) => on(20, i % 32)));
    assert.deepEqual(later.flat().filter(done => !done.startsWith('frame 1 20 ')), []);
  });

  it('writes its lines past the 67 bytes of the request at 0x4300, which stay as reloaded', () => {
    // 64 items fill the 67 bytes: the number, the kind, the count and the items.
    const items = Array.from({ length: 64 }, (_, i) => 63 - i);
    const run = new PlayerCartRun(PLAYER_CART);
    run.request(1, sfx(...items));
    assert.deepEqual(run.frames(QUIET, QUIET, on(63)), [[], ['ready', ...SILENCE, 'sfx(63)'], [frame(1, on(63))]]);
    assert.deepEqual(Array.from(run.memory.subarray(0x4300, 0x4300 + 67)), [1, 1, 64, ...items]);
  });

  it('plays a request that comes after ready, and once the sfx has been seen and is gone, silences PICO-8 and says end', () => {
    const run = ready();
    assert.deepEqual(run.frame(QUIET), []);
    run.request(1, sfx(20));
    assert.deepEqual(run.frames(QUIET, QUIET, on(20), on(20), on(20, 1), QUIET, QUIET), [
      [...SILENCE, 'sfx(20)'],
      // The channels show the call a frame or two late (m3 §9.3), and until then the line names no sfx.
      [frame(1, QUIET)],
      [frame(1, on(20))],
      [],
      [frame(1, on(20, 1))],
      [...SILENCE, 'end 1'],
      [],
    ]);
  });

  it('starts a request that replaces a sound once the channels are quiet, so that no line names the sound it replaced', () => {
    for (const stale of [1, 2]) {
      const run = playing20();
      run.request(2, sfx(21));
      const staleFrames = Array.from({ length: stale }, (_, i) => on(20, 1 + i));
      assert.deepEqual(run.frames(...staleFrames, QUIET, on(21)), [SILENCE, ...Array(stale - 1).fill([]), ['sfx(21)'], [frame(2, on(21))]],
        `channels stale for ${stale} frames`);
    }
    // The same sfx again: the sound replaced, still on the channels, is not taken for the new one, which ends only once
    // it has been seen and is gone.
    const run = playing20();
    run.request(2, sfx(20));
    assert.deepEqual(run.frames(on(20, 1), on(20, 2), QUIET, QUIET, on(20), QUIET), [
      SILENCE, [], ['sfx(20)'], [frame(2, QUIET)], [frame(2, on(20))], [...SILENCE, 'end 2']]);
  });

  it('starts the item after 4 frames of waiting where the channels never go quiet', () => {
    const run = playing20();
    run.request(2, sfx(21));
    assert.deepEqual(run.frames(on(20, 1), on(20, 2), on(20, 3), on(20, 4), on(20, 5), on(21)),
      [SILENCE, [], [], [], ['sfx(21)'], [frame(2, on(21))]]);
  });

  it('ends an sfx that the channels never show on the third frame after the call', () => {
    // An sfx with the waveform flag plays one tick (m3 §6.1) and may never be seen.
    const run = ready();
    run.request(1, sfx(3));
    assert.deepEqual(run.frames(QUIET, QUIET, QUIET, QUIET), [[...SILENCE, 'sfx(3)'], [frame(1, QUIET)], [], [...SILENCE, 'end 1']]);
  });

  it('ends a song once music stops, after waiting out a channel that trails it by a frame', () => {
    const run = ready();
    run.request(1, music(20));
    const trailing: Channels = { sfx: [20], notes: [31] };
    assert.deepEqual(run.frames(QUIET, song(20, 20), song(21, 20, 4), trailing, QUIET), [
      [...SILENCE, 'music(20)'], [frame(1, song(20, 20))], [frame(1, song(21, 20, 4))], [], [...SILENCE, 'end 1']]);
  });

  it('plays several items in order, each once the one before has ended', () => {
    const run = ready();
    run.request(1, sfx(8, 9));
    assert.deepEqual(run.frames(QUIET, on(8), QUIET, on(9), QUIET), [
      [...SILENCE, 'sfx(8)'], [frame(1, on(8))], ['sfx(9)'], [frame(1, on(9))], [...SILENCE, 'end 1']]);
  });

  it('stops on a request that plays nothing, and prints nothing while the channels still show the sound', () => {
    const run = playing20();
    run.request(2, []);
    assert.deepEqual(run.frames(on(20, 1), on(20, 2), QUIET, QUIET), [SILENCE, [], [], []]);
  });

  it('takes a request that comes while an item waits, and never plays the item it replaced', () => {
    const run = playing20();
    run.request(2, sfx(21));
    assert.deepEqual(run.frame(on(20, 1)), SILENCE);
    run.request(3, sfx(22));
    assert.deepEqual(run.frames(on(20, 2), QUIET, on(22)), [SILENCE, ['sfx(22)'], [frame(3, on(22))]]);
  });

  it('silences PICO-8 before it says end, so that a view told stopped hears nothing', () => {
    // The channels show sfx 20 only from the fourth frame after the call, later than measured (m3 §9.3), so the end test
    // takes it for an sfx that is never seen and ends the item while it may still sound.
    const run = ready();
    run.request(1, sfx(20));
    assert.deepEqual(run.frames(QUIET, QUIET, QUIET, QUIET), [[...SILENCE, 'sfx(20)'], [frame(1, QUIET)], [], [...SILENCE, 'end 1']]);
  });
});
