import * as assert from 'assert';
import { mapTile } from '../src/cart/memory';
import { analyzeCart } from '../src/analysis/usage';
import { basicCart, memoryOf, musicRows, sfxRows, sfxLine } from './helpers';

describe('cart analysis', () => {
  it('gives each sfx of basic.p8 its state', () => {
    const sound = analyzeCart(basicCart(), 'undecided').sound!;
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
    const sound = analyzeCart(basicCart(), 'undecided').sound!;
    assert.deepStrictEqual(sound.songs.map(s => [s.first, s.last, s.loopTo]), [[0, 2, 0], [4, 4, null], [60, 63, null]]);
    assert.deepEqual(sound.songSfx, [[4, 8], [4, 10], [4, 10]]);
    assert.deepEqual(sound.songInstruments, [[1, 2], [], []]);
  });
  it('does not count the default 41 42 43 44 pattern as using sfx 1 to 4', () => {
    const sound = analyzeCart(basicCart(), 'undecided').sound!;
    assert.deepEqual([1, 2, 3].map(s => sound.sfx[s].mutedPatterns), [[], [], []]);
  });
  it('counts the muted sfx of a pattern whose channels are all off', () => {
    const m = memoryOf([['__music__', musicRows({ 7: '00 696a4344' })]]);
    const sound = analyzeCart({ format: 'p8', memory: m, label: undefined, hasLabel: false, unreadable: [], layout: undefined }, 'undecided').sound!;
    assert.deepEqual([0x29, 0x2a, 3, 4].map(s => sound.sfx[s].mutedPatterns), [[7], [7], [7], [7]]);
  });
  it('counts a pattern that plays an sfx and also holds it muted as playing it, and ranks music over instrument over empty', () => {
    const m = memoryOf([['__sfx__', sfxRows({ 8: sfxLine('00100000', ['18970']), 9: sfxLine('00100000', ['18b70']) })],
      ['__music__', musicRows({ 0: '00 05454142' })]]);
    const sound = analyzeCart({ ...basicCart(), memory: m }, 'undecided').sound!;
    assert.deepEqual([sound.sfx[5].patterns, sound.sfx[5].mutedPatterns], [[0], []]);
    assert.deepEqual([1, 2, 3, 8].map(s => sound.sfx[s].state), ['music', 'music', 'instrument', 'unused']);
  });
  it('leaves a default pattern inside the range of a song out of the sfx of the song', () => {
    const m = memoryOf([['__music__', musicRows({ 0: '01 00424344', 1: '04 00424344', 3: '00 00424344', 4: '02 00424344' })]]);
    const sound = analyzeCart({ ...basicCart(), memory: m }, 'undecided').sound!;
    assert.deepEqual(sound.songs.map(s => [s.first, s.last]), [[0, 4]]);
    assert.deepEqual(sound.songSfx, [[0, 2, 3, 4]]);
  });
  it('counts map cells over 32 rows, or 64 when the shared region is the map', () => {
    const cart = basicCart();
    const expected = (rows: number, sprite: number) => {
      let n = 0;
      for (let r = 0; r < rows; r++) for (let c = 0; c < 128; c++) if (mapTile(cart.memory, c, r) === sprite) n++;
      return n;
    };
    for (const [shared, rows] of [['sprites', 32], ['undecided', 32], ['map', 64]] as const) {
      const g = analyzeCart(cart, shared).graphics!;
      assert.equal(g.mapRows, rows);
      assert.equal(g.mapCells[5], expected(rows, 5));
      assert.equal(g.mapCells[112], expected(rows, 112));
    }
    assert.ok(analyzeCart(cart, 'map').graphics!.mapCells[112] > analyzeCart(cart, 'sprites').graphics!.mapCells[112]);
  });
  it('leaves out the analysis of a group with an unreadable section', () => {
    const cart = { ...basicCart(), unreadable: [{ section: 'gff' as const, line: 9, reason: 'length' as const }] };
    assert.equal(analyzeCart(cart, 'undecided').graphics, undefined);
    assert.notEqual(analyzeCart(cart, 'undecided').sound, undefined);
    const deaf = { ...basicCart(), unreadable: [{ section: 'sfx' as const, line: 9, reason: 'length' as const }] };
    assert.equal(analyzeCart(deaf, 'undecided').sound, undefined);
  });
});
