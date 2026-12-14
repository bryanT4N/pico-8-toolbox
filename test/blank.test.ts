import * as assert from 'assert';
import * as fs from 'fs';
import { fill, roomIn } from '../src/cart/blank';
import { blankMemory, FLAGS, MEMORY_SIZE, MUSIC, SFX, sfxBase } from '../src/cart/memory';
import { blankRuns, place } from '../src/cart/runs';
import type { Run } from '../src/cart/runs';
import { readP8, sectionLines } from '../src/cart/p8';
import { applyReplaces, writeGraphics, writeSound } from '../src/cart/write';
import { firstDiff, fixture, randomOf, sfxLine } from './helpers';

// The memory of a cart with content of its own, its blank parts, and where the streams of some lengths go, each run as its
// address and its length (blankRuns and place of the probe forms.js, whose packed carts PICO-8 ran).
type Pairs = [number, number][];
const EXPECTED: { memory: string; runs: Pairs; placed: { length: number; runs: Pairs }[] } =
  JSON.parse(fs.readFileSync(fixture('text/blank-runs.json'), 'utf8'));
const runsOf = (pairs: Pairs): Run[] => pairs.map(([address, length]) => ({ address, length }));
const memoryOfCart = () => Buffer.from(EXPECTED.memory, 'base64');
const full = () => new Uint8Array(MEMORY_SIZE).fill(1);

describe('the blank parts of a cart', () => {
  it('are the ones expected of a cart with content of its own, but for the flags, the longest first and then by address', () => {
    // The runs of the probe went on into the flags, which take no data any more (m7 room).
    const expected = runsOf(EXPECTED.runs)
      .map(({ address, length }) => ({ address, length: address < FLAGS ? Math.min(length, FLAGS - address) : length }))
      .filter(({ address, length }) => (address < FLAGS || address >= SFX) && length >= 32)
      .sort((a, b) => b.length - a.length || a.address - b.address);
    assert.notDeepEqual(expected, runsOf(EXPECTED.runs));
    assert.deepEqual(blankRuns(memoryOfCart()), expected);
  });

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

  it('run through the sheet and the map as one, and never into the flags or the music', () => {
    const notes = Array.from({ length: 64 }, (_, sfx) => ({ address: sfxBase(sfx), length: 64 }));
    for (const memory of [blankMemory(), new Uint8Array(MEMORY_SIZE)]) assert.deepEqual(blankRuns(memory), [{ address: 0, length: FLAGS }, ...notes]);
    assert.ok(blankRuns(memoryOfCart()).every(({ address, length }) => address + length <= FLAGS || address >= SFX));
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

describe('the room that a cart has for data', () => {
  type Sections = [string, string[]][];
  // A cart of this version, or of none, with these sections.
  const cartOf = (version: number | undefined, sections: Sections) => ['pico-8 cartridge // http://www.pico-8.com', version === undefined ? '' : `version ${version}`,
    ...sections.flatMap(([header, rows]) => [header, ...rows]), ''].join('\n');
  const inFile = (name: string) => fs.readFileSync(fixture(name), 'utf8');
  const CODE: [string, string[]] = ['__lua__', ['-- lark', 'x=1']];
  const DRAWN: Sections = [CODE, ['__gfx__', ['0'.repeat(128), '12'.repeat(64)]], ['__label__', Array(128).fill('1'.repeat(128))], ['__gff__', ['01'.padEnd(256, '0')]]];
  // Sound with a silent note that slides, in sfx 1, where PICO-8 takes the slide off in a cart of version 10 or older, and
  // the same with an instrument, whose note bit 15 keeps PICO-8 from it.
  const slides: [string, string[]] = ['__sfx__', [sfxLine('00100000', ['18050']), sfxLine('00100000', ['18001'])]];
  const instrument: [string, string[]] = ['__sfx__', [...slides[1], sfxLine('00100000', ['18850'])]];
  const ALL = 'all its blank parts', GRAPHICS = 'the blank parts of its sheet and map', NOTES = 'its blank notes';
  const CARTS: [string, string, string][] = [
    ['basic.p8', inFile('basic.p8'), ALL], ['sparse.p8', inFile('sparse.p8'), ALL], ['a cart of code alone', cartOf(43, [CODE]), ALL],
    ['a cart in CR LF', cartOf(43, [...DRAWN, slides]).replace(/\n/g, '\r\n'), ALL], ['a cart of version 11', cartOf(11, [...DRAWN, slides]), ALL],
    ['an old cart with an instrument', cartOf(8, [...DRAWN, instrument]), ALL], ['an old cart without one', cartOf(8, [...DRAWN, slides]), GRAPHICS],
    ['an old cart without sound', cartOf(10, DRAWN), GRAPHICS], ['a cart without a version', cartOf(undefined, [...DRAWN, slides]), GRAPHICS],
  ];
  const partOf = (runs: readonly Run[], part: string) => runs.filter(run => part === ALL || (run.address < MUSIC) === (part === GRAPHICS));

  for (const [name, text, part] of CARTS) {
    it(`of ${name} is in ${part}, and any bytes can be written there without a change of anything else`, () => {
      const read = readP8(text), random = randomOf(73);
      if (read.kind !== 'cart') throw new Error('not a cart');
      const { memory, runs } = roomIn(text, false)!;
      assert.equal(firstDiff(memory, read.cart.memory), undefined);
      assert.deepEqual(runs, partOf(blankRuns(memory), part));
      // Random bytes, bytes that fill every pixel and every note, and silent notes that slide.
      for (const byteAt of [() => random.below(256), () => 0xff, (k: number) => (k % 2 === 0 ? 0 : 0x10)]) {
        const filled = fill(memory, runs, Uint8Array.from({ length: MEMORY_SIZE }, (_, k) => byteAt(k))), drawn = memory.slice();
        drawn.set(filled.subarray(0, MUSIC));
        const inGraphics = applyReplaces(text, writeGraphics(text, drawn)), sound = writeSound(inGraphics, filled);
        if (sound.kind === 'refused') throw new Error('the sound was refused');
        const written = applyReplaces(inGraphics, sound.edits), after = readP8(written);
        if (after.kind !== 'cart') throw new Error('not a cart any more');
        assert.equal(firstDiff(after.cart.memory, filled), undefined);
        assert.deepEqual([after.cart.unreadable, after.cart.label], [[], read.cart.label]);
        assert.deepEqual(sectionLines(written, after.cart.layout!, 'lua'), sectionLines(text, read.cart.layout!, 'lua'));
      }
    });
  }

  it('is not in the notes of an old cart from which PICO-8 would take data, as the writer says', () => {
    for (const [, text, part] of CARTS) {
      const { memory } = roomIn(text, false)!, notes = blankRuns(memory).filter(run => run.address >= SFX);
      const { kind } = writeSound(text, fill(memory, notes, Uint8Array.from({ length: MEMORY_SIZE }, (_, k) => (k % 2 === 0 ? 0 : 0x10))));
      assert.equal(kind, part === ALL ? 'edits' : 'refused');
    }
  });

  it('is without the sheet, the map and the flags where one of them cannot be read, and without the sfx where the sound cannot', () => {
    const broken = (header: string) => cartOf(43, [CODE, [header, ['0123']]]), runsOfCart = (text: string) => roomIn(text, false)!.runs;
    const all = blankRuns(blankMemory());
    for (const header of ['__gfx__', '__gff__', '__map__']) assert.deepEqual(runsOfCart(broken(header)), partOf(all, NOTES), header);
    for (const header of ['__sfx__', '__music__']) assert.deepEqual(runsOfCart(broken(header)), partOf(all, GRAPHICS), header);
    assert.deepEqual(runsOfCart(broken('__label__')), all);
    assert.deepEqual(runsOfCart(cartOf(43, [['__map__', ['0123']], ['__music__', ['0123']]])), []);
  });

  it('is without the sfx where a cart without them ends in a lone CR after a row of the sheet, the flags or the map', () => {
    // The line break that a new __sfx__ would need there makes a row of the last line, which cannot be read before.
    for (const [header, row] of [['__gfx__', '12'.repeat(64)], ['__gff__', '01'.repeat(128)], ['__map__', '0a'.repeat(128)]]) {
      const { memory, runs } = roomIn(cartOf(43, [CODE, [header, [row]]]).slice(0, -1) + '\r', false)!;
      assert.deepEqual(runs, [], header);
      assert.equal(firstDiff(memory, blankMemory()), undefined);
    }
  });

  it('is none in a cart whose code names cstore, with which a game keeps its saves there, and the memory is given all the same', () => {
    for (const [name, text] of CARTS) {
      const { memory, runs } = roomIn(text, true)!;
      assert.deepEqual(runs, [], name);
      assert.equal(firstDiff(memory, roomIn(text, false)!.memory), undefined, name);
    }
  });

  it('is undefined for a text that is no cart', () => {
    for (const text of ['', 'x=1\n', '<<<<<<< HEAD\n']) assert.deepEqual([roomIn(text, false), roomIn(text, true)], [undefined, undefined]);
  });
});
