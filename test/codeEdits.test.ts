import * as assert from 'assert';
import { codeOf } from './helpers';
import { callsTo, renumberCalls, unnumberedCalls } from '../src/sound/codeEdits';
import type { Call, CallName, LsRange } from '../src/code/ls';

const FILE = 'file:///c%3A/game/main.lua';

const range = (line: number, start: number, end: number): LsRange =>
  ({ start: { line, character: start }, end: { line, character: end } });

// Each call sits on a line of its own, with argument 0 at characters 4–8, so that an edit shows whose range it took.
function call(name: CallName, line: number, value?: number, certain = true): Call {
  const arg = value === undefined ? { range: range(line, 4, 8) } : { range: range(line, 4, 8), value };
  return { name, file: FILE, range: range(line, 0, 9), certain, args: [arg] };
}

const minusFive = call('sfx', 0, -5);
const seventy = call('sfx', 1, 70);
const uncertain = call('sfx', 2, 0, false);
const hexTwelve = call('music', 3, 0x0c);
const stopAll = call('sfx', 4, -1);
const unmoved = call('sfx', 5, 3);
const variable = call('sfx', 6);
const sprite = call('spr', 7);
const code = codeOf([FILE], [minusFive, seventy, uncertain, hexTwelve, stopAll, unmoved, variable, sprite]);

describe('numbers in code', () => {
  it('rewrites the literal of each sfx or music call, certain or not, whose slot moved, as a decimal integer', () => {
    const edits = renumberCalls(code, new Map([[0, 5], [63, 10]]), new Map([[12, 20]]));
    assert.deepEqual(edits.map(edit => [edit.call, edit.text, edit.from, edit.to]), [
      [minusFive, '5', 0, 5],
      [seventy, '10', 63, 10],
      [uncertain, '5', 0, 5],
      [hexTwelve, '20', 12, 20],
    ]);
    for (const edit of edits) {
      assert.deepEqual(edit.range, edit.call.args[0].range);
      assert.equal(edit.file, FILE);
    }
    assert.deepEqual(unnumberedCalls(code), [variable]);
  });

  it('finds the calls that reach given slots', () => {
    assert.deepEqual(callsTo(code, 'sfx', new Set([0])), [minusFive, uncertain]);
    assert.deepEqual(callsTo(code, 'music', new Set([12])), [hexTwelve]);
  });
});
