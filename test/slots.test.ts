import * as assert from 'assert';
import { blankMemory, MUSIC, SFX, SFX_SIZE } from '../src/cart/memory';
import { codeOf, memoryOf, musicRows } from './helpers';
import { slotOfValue, codeSlots, freeSfx, freePatterns } from '../src/sound/slots';
import { analyzeCart } from '../src/analysis/usage';
import { ALL_SPRITES } from '../src/cart/parts';
import type { Call } from '../src/code/ls';

function makeCall(name: 'sfx' | 'music' | 'spr', value?: number): Call {
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
  return { name, file: 'f', range, certain: true, args: value !== undefined ? [{ range, value }] : [{ range }] };
}

describe('code slots and free slots', () => {
  it('gives the slot that a literal reaches, after PICO-8 floors it', () => {
    assert.deepEqual([-1, -2, -2.5, -3, -5, 0, 12.9, 63, 64, 70].map(v => slotOfValue('sfx', v)),
      [undefined, undefined, 0, 0, 0, 0, 12, 63, 63, 63]);
    assert.deepEqual([-1, -0.5, -1.5, -2, 0, 70].map(v => slotOfValue('music', v)),
      [undefined, undefined, 0, 0, 0, 63]);
  });

  it('collects the slots of sfx and music literals, certain or not, and none for an argument without a value', () => {
    const noArgCall: Call = { name: 'sfx', file: 'f',
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } }, certain: true, args: [] };
    const code = codeOf(['f'], [
      makeCall('sfx', 12),
      { ...makeCall('sfx', -5), certain: false },
      noArgCall,
      makeCall('music', 70),
      makeCall('spr', 3),
    ]);
    const slots = codeSlots(code);
    assert.deepEqual([...slots.sfx].sort((a, b) => a - b), [0, 12]);
    assert.deepEqual([...slots.patterns], [63]);
    const empty = codeSlots(undefined);
    assert.equal(empty.sfx.size, 0);
    assert.equal(empty.patterns.size, 0);
  });

  it('counts as free an empty sfx that nothing refers to, and not one that a muted reference or a literal reaches', () => {
    // sfx 20: empty, reached by sfx(20) literal
    // sfx 21: empty, muted in pattern 0 (channel 0 off, sfx=21, i+1=1, 21≠1 → muted ref; channel byte 0x40|21=0x55)
    // sfx 22: empty, nothing refers to it
    const m = memoryOf([['__music__', musicRows({ 0: '00 55424344' })]]);
    const sound = analyzeCart({ format: 'p8', memory: m, label: undefined, hasLabel: false, unreadable: [], layout: undefined }, ALL_SPRITES).sound!;
    const slots = codeSlots(codeOf(['f'], [makeCall('sfx', 20)]));
    assert.deepEqual([20, 21, 22].map(s => freeSfx(sound, slots)[s]), [false, false, true]);
  });

  it('counts as free a default pattern outside every song that no music literal reaches', () => {
    // Song spans 0–2 (pattern 0 loopStart ON, pattern 2 loopEnd ON → both visits include 0 and 2 by range).
    // Pattern 1 is not in musicRows so memoryOf fills it with 41 42 43 44 (the default); inside the song range → not free.
    // Pattern 10: '01 41424344' → ch0 bit-7 set → not isDefaultPattern → not free.
    // Pattern 11: '00 4142434c' → ch3=0x4c≠0x44 → not isDefaultPattern, muted ref to sfx 12 → not free.
    // Pattern 12 is not in musicRows so memoryOf fills it with 41 42 43 44 (the default); reached by music(12) → not free.
    // Pattern 13: default, outside songs, no literal → free.
    const m = memoryOf([['__music__', musicRows({ 0: '01 08424344', 2: '02 08424344', 10: '01 41424344', 11: '00 4142434c' })]]);
    const sound = analyzeCart({ format: 'p8', memory: m, label: undefined, hasLabel: false, unreadable: [], layout: undefined }, ALL_SPRITES).sound!;
    const slots = codeSlots(codeOf(['f'], [makeCall('music', 12)]));
    const free = freePatterns(m, sound, slots);
    assert.equal(free[1], false);
    assert.equal(free[10], false);
    assert.equal(free[11], false);
    assert.equal(free[12], false);
    assert.equal(free[13], true);
  });
});
