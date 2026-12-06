import * as assert from 'assert';
import type { Call, CallName, CartCode, Incomplete } from '../src/code/ls';
import { decideShared, sharedFromCode } from '../src/code/sharedFromCode';

const RANGE = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
const call = (name: CallName, values: (number | undefined)[], certain = true): Call =>
  ({ name, file: 'file:///c.p8', range: RANGE, certain, args: values.map(value => (value === undefined ? { range: RANGE } : { range: RANGE, value })) });
const code = (calls: Call[], incomplete: Incomplete[] = []): CartCode => ({ complete: incomplete.length === 0, incomplete, files: [], calls });

describe('the shared memory from the code', () => {
  it('takes sprites from spr, fget or fset of 128 to 255 or sspr of y 64 to 127, and map from map, mget or mset of row 32 to 63, each floored', () => {
    const sides = [call('spr', [128]), call('fget', [255.9]), call('fset', [200, 1]), call('sspr', [0, 64]), call('sspr', [8, 127.5]),
      call('map', [0, 32]), call('mget', [5, 63.9]), call('mset', [0, 40, 1]), call('spr', [127.9]), call('spr', [256]), call('spr', [-0.5]),
      call('sspr', [0, 63.9]), call('sspr', [0, 128]), call('map', [0, 31.9]), call('mget', [0, 64]), call('map', [40]), call('sfx', [200]), call('music', [0, 40])]
      .map(c => sharedFromCode([c]));
    assert.deepEqual(sides, ['sprites', 'sprites', 'sprites', 'sprites', 'sprites', 'map', 'map', 'map', ...Array(10).fill(undefined)]);
  });
  it('takes nothing from mget or mset whose column is off the map, 0 to 127 floored, and the map from one whose column has no value', () => {
    assert.deepEqual([call('mget', [128, 40]), call('mset', [-1, 40, 1]), call('mget', [-0.5, 40]), call('mget', [127.9, 40]), call('mset', [undefined, 40, 1])]
      .map(c => sharedFromCode([c])), [undefined, undefined, undefined, 'map', 'map']);
  });
  it('takes sprites from a call whose sprites reach 128 to 255, or without its rectangle from an sspr of y 64 to 127 or an spr of 128 to 255, and nothing from a call that shows both', () => {
    assert.deepEqual([call('spr', [112, undefined, undefined, 1, 2]), call('sspr', [0, 60, 8, 8]), call('mset', [1, 1, 200]), call('mset', [1, 40, 200]),
      call('sspr', [undefined, 70, 8, 8]), call('spr', [200, undefined, undefined, undefined]), call('spr', [100, undefined, undefined, undefined])]
      .map(c => sharedFromCode([c])), ['sprites', 'sprites', 'sprites', undefined, 'sprites', 'sprites', undefined]);
  });
  it('takes map from a map whose row and height have values and reach row 32, and nothing from a map whose row is off the map', () => {
    assert.deepEqual([call('map', [0, 30, 0, 0, 16, 4]), call('map', [0, 0, 0, 0, 128, 32]), call('map', [0, 0]), call('map', [0, -1, 0, 0, 16, 40]),
      call('map', [0, 64, 0, 0, 16, 4])].map(c => sharedFromCode([c])), ['map', undefined, undefined, undefined, undefined]);
  });
  it('decides from certain calls and arguments with a value only, and decides nothing when the code shows both or neither', () => {
    assert.deepEqual([sharedFromCode([call('spr', [200], false)]), sharedFromCode([call('spr', [undefined])]), sharedFromCode([]),
      sharedFromCode([call('spr', [200]), call('map', [0, 40])]), sharedFromCode([call('spr', [200]), call('spr', [130])])],
    [undefined, undefined, undefined, undefined, 'sprites']);
  });
  it('keeps the last decision for code cut by a syntax error, decides with a missing include, and decides nothing without an answer or for a cart it cannot read', () => {
    const at = { file: 'file:///c.p8', range: RANGE };
    const cut = code([call('spr', [200])], [{ kind: 'syntax-error', ...at, message: 'x' }]);
    assert.deepEqual([decideShared(cut, 'map'), decideShared(cut, undefined),
      decideShared(code([call('spr', [200])], [{ kind: 'missing-include', ...at, name: 'a.lua' }]), 'map'),
      decideShared(undefined, 'map'), decideShared(code([], [{ kind: 'not-read', message: 'x' }]), 'map'), decideShared(code([call('map', [0, 40])]), 'sprites')],
    ['map', undefined, 'sprites', undefined, undefined, 'map']);
  });
});
