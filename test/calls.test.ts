import * as assert from 'assert';
import { callAt } from '../src/code/calls';

describe('callAt', () => {
  const at = (line: string, needle: string) => callAt(line, line.indexOf(needle));
  it('finds a literal first argument under the cursor', () => {
    assert.deepEqual(at('spr(37, x, y)', '37'), { kind: 'spr', value: 37, start: 4, end: 6 });
    assert.deepEqual(at('  sfx( 0x0c )', '0x0c'), { kind: 'sfx', value: 12, start: 7, end: 11 });
    assert.deepEqual(at('music(0b11)', '0b11'), { kind: 'music', value: 3, start: 6, end: 10 });
    assert.equal(callAt('spr(37,x)', 6), undefined);
  });
  it('ignores other functions, expressions and numbers out of range', () => {
    for (const [line, needle] of [['obj.sfx(3)', '3'], ['self:sfx(3)', '3'], ['mysfx(3)', '3'], ['sfx(3+i)', '3'],
      ['sfx(1.5)', '1'], ['sfx(-1)', '1'], ['sfx(64)', '64'], ['spr(256)', '256'], ['SPR(1)', '1']])
      assert.equal(at(line, needle), undefined, line);
    assert.deepEqual(at('spr(255)', '255'), { kind: 'spr', value: 255, start: 4, end: 7 });
  });
  it('reads hex and binary numbers written with upper-case letters', () => {
    assert.deepEqual(at('sfx(0X0C)', '0X0C'), { kind: 'sfx', value: 12, start: 4, end: 8 });
    assert.deepEqual(at('music(0B11)', '0B11'), { kind: 'music', value: 3, start: 6, end: 10 });
  });
  it('finds the call whose number is under the cursor when a line has several', () => {
    const line = 'spr(1,x) sfx(2) spr(3)';
    assert.deepEqual(callAt(line, 4), { kind: 'spr', value: 1, start: 4, end: 5 });
    assert.deepEqual(callAt(line, 13), { kind: 'sfx', value: 2, start: 13, end: 14 });
    assert.deepEqual(callAt(line, 20), { kind: 'spr', value: 3, start: 20, end: 21 });
    assert.equal(callAt(line, 9), undefined);
  });
});
