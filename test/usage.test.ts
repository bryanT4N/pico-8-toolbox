import * as assert from 'assert';
import { blankMemory, cellAddress, mapTile } from '../src/cart/memory';
import { analyzeCart } from '../src/analysis/usage';
import { ALL_MAP, ALL_SPRITES } from '../src/cart/parts';
import { SPLIT } from './artHelpers';
import { basicCart, memoryOf, musicRows, sfxRows, sfxLine } from './helpers';

describe('cart analysis', () => {
  it('gives each sfx of basic.p8 its state', () => {
    const sound = analyzeCart(basicCart(), ALL_SPRITES).sound!;
    const states = Object.fromEntries([0, 1, 2, 3, 4, 8, 9, 10, 20].map(s => [s, sound.sfx[s].state]));
    assert.deepEqual(states, { 0: 'unused', 1: 'instrument', 2: 'instrument', 3: 'unused', 4: 'music', 8: 'music',
      9: 'unused', 10: 'music', 20: 'empty' });
    assert.deepEqual(sound.sfx[8].patterns, [0, 1, 2]);
    assert.deepEqual(sound.sfx[4].mutedPatterns, [0, 1, 2, 4, 60, 61, 62, 63]);
    assert.deepEqual(sound.sfx[4].patterns, []);
    assert.deepEqual(sound.sfx[1].usedAsInstrumentBy, [8]);
    assert.deepEqual(sound.sfx[1].instruments, [2]);
  });
  it('lists the sfx and instruments of each song of basic.p8', () => {
    const sound = analyzeCart(basicCart(), ALL_SPRITES).sound!;
    assert.deepStrictEqual(sound.songs.map(s => [s.first, s.last, s.loopTo]), [[0, 2, 0], [4, 4, null], [60, 63, null]]);
    assert.deepEqual(sound.songSfx, [[4, 8], [4, 10], [4, 10]]);
    assert.deepEqual(sound.songInstruments, [[1, 2], [], []]);
  });
  it('does not count the default 41 42 43 44 pattern as using sfx 1 to 4', () => {
    const sound = analyzeCart(basicCart(), ALL_SPRITES).sound!;
    assert.deepEqual([1, 2, 3].map(s => sound.sfx[s].mutedPatterns), [[], [], []]);
  });
  it('treats channel i off with sfx i+1 as a placeholder in any pattern, and every other off channel as a muted reference', () => {
    // pattern 0: ch0 on sfx 8; ch1 off sfx 2 (i+1=2) placeholder; ch2 off sfx 3 (i+1=3) placeholder; ch3 off sfx 4 (i+1=4) placeholder
    // pattern 1: ch0 off sfx 10 (i+1=1, 10≠1) muted; ch1 on sfx 11; ch2 off sfx 3 placeholder; ch3 off sfx 4 placeholder
    // pattern 2: ch0 off sfx 1 (i+1=1) placeholder; ch1–3 off sfx 1 (i+1=2,3,4, 1≠2,3,4) muted
    const m = memoryOf([['__music__', musicRows({ 0: '00 08424344', 1: '00 4a0b4344', 2: '00 41414141' })]]);
    const sound = analyzeCart({ format: 'p8', memory: m, label: undefined, hasLabel: false, unreadable: [], layout: undefined }, ALL_SPRITES).sound!;
    assert.deepEqual([2, 3, 4].map(s => [sound.sfx[s].patterns, sound.sfx[s].mutedPatterns]), [[[], []], [[], []], [[], []]]);
    assert.deepEqual(sound.sfx[8].patterns, [0]);
    assert.deepEqual(sound.sfx[10].mutedPatterns, [1]);
    assert.deepEqual(sound.sfx[11].patterns, [1]);
    assert.deepEqual(sound.sfx[1].mutedPatterns, [2]);
    assert.deepEqual(sound.songSfx, [[8, 10, 11]]);
  });
  it('counts the muted sfx of a pattern whose channels are all off', () => {
    const m = memoryOf([['__music__', musicRows({ 7: '00 696a4344' })]]);
    const sound = analyzeCart({ format: 'p8', memory: m, label: undefined, hasLabel: false, unreadable: [], layout: undefined }, ALL_SPRITES).sound!;
    // channels 2 and 3 (sfx 3 and 4) are placeholders in pattern 7 (i+1 rule, design 3.1)
    assert.deepEqual([0x29, 0x2a, 3, 4].map(s => sound.sfx[s].mutedPatterns), [[7], [7], [], []]);
  });
  it('counts a pattern that plays an sfx and also holds it muted as playing it, and ranks music over instrument over empty', () => {
    const m = memoryOf([['__sfx__', sfxRows({ 8: sfxLine('00100000', ['18970']), 9: sfxLine('00100000', ['18b70']) })],
      ['__music__', musicRows({ 0: '00 05454142' })]]);
    const sound = analyzeCart({ ...basicCart(), memory: m }, ALL_SPRITES).sound!;
    assert.deepEqual([sound.sfx[5].patterns, sound.sfx[5].mutedPatterns], [[0], []]);
    assert.deepEqual([1, 2, 3, 8].map(s => sound.sfx[s].state), ['music', 'music', 'instrument', 'unused']);
  });
  it('leaves a default pattern inside the range of a song out of the sfx of the song', () => {
    const m = memoryOf([['__music__', musicRows({ 0: '01 00424344', 1: '04 00424344', 3: '00 00424344', 4: '02 00424344' })]]);
    const sound = analyzeCart({ ...basicCart(), memory: m }, ALL_SPRITES).sound!;
    assert.deepEqual(sound.songs.map(s => [s.first, s.last]), [[0, 4]]);
    // channels 1–3 (sfx 2, 3, 4) are placeholders in every non-default pattern (i+1 rule, design 3.1)
    assert.deepEqual(sound.songSfx, [[0]]);
  });
  it('counts the cells of the rows that are map', () => {
    const cart = basicCart();
    const expected = (rows: number, sprite: number) => {
      let n = 0;
      for (let r = 0; r < rows; r++) for (let c = 0; c < 128; c++) if (mapTile(cart.memory, c, r) === sprite) n++;
      return n;
    };
    for (const [uses, rows] of [[ALL_SPRITES, 32], [ALL_MAP, 64]] as const) {
      const g = analyzeCart(cart, uses).graphics!;
      assert.equal(g.mapCells[5], expected(rows, 5));
      assert.equal(g.mapCells[112], expected(rows, 112));
    }
    assert.ok(analyzeCart(cart, ALL_MAP).graphics!.mapCells[112] > analyzeCart(cart, ALL_SPRITES).graphics!.mapCells[112]);
    // Under SPLIT row 40 is map, and row 50 holds the bytes of sprites 192–207.
    const memory = blankMemory();
    memory[cellAddress(3, 40)] = 9;
    memory[cellAddress(3, 50)] = 9;
    assert.equal(analyzeCart({ ...basicCart(), memory }, SPLIT).graphics!.mapCells[9], 1);
    // The Map tab shows all 64 rows under every use, so the analysis does not say how many it shows (m5 Call 22).
    for (const uses of [ALL_MAP, SPLIT, ALL_SPRITES]) assert.deepEqual(Object.keys(analyzeCart(cart, uses).graphics!), ['mapCells']);
  });
  it('leaves out the analysis of a group with an unreadable section', () => {
    const cart = { ...basicCart(), unreadable: [{ section: 'gff' as const, line: 9, reason: 'length' as const }] };
    assert.equal(analyzeCart(cart, ALL_SPRITES).graphics, undefined);
    assert.notEqual(analyzeCart(cart, ALL_SPRITES).sound, undefined);
    const deaf = { ...basicCart(), unreadable: [{ section: 'sfx' as const, line: 9, reason: 'length' as const }] };
    assert.equal(analyzeCart(deaf, ALL_SPRITES).sound, undefined);
  });
});
