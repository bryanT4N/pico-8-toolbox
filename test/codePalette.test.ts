import * as assert from 'assert';
import type { CodeEdit } from '../src/code/codeEdit';
import type { Call, Incomplete, LsRange } from '../src/code/ls';
import { currentPalette, decidePalette, entryCall, givenPalette, palCall, paletteEdits, readPalette } from '../src/code/palette';
import type { CodePalette, PalettePlace } from '../src/code/palette';
import { codeOf, range, span } from './helpers';
import { A, atRangeOf, codeWith, expr, GARDEN, inFile, lit, more, pal, spl, tbl, unsure } from './paletteHelpers';
import type { ArgOf } from './paletteHelpers';

// The standard palette with these entries changed.
const S = (changes: Record<number, number>) => span(0, 15).map(colour => changes[colour] ?? colour);

const NONE: CodePalette = { kind: 'none' };
const UNREADABLE: CodePalette = { kind: 'unreadable' };
const NEEDS_LS: CodePalette = { kind: 'needsLs' };

const read = (...calls: Call[]) => readPalette(codeWith(...calls));

// The reading where it is set, which fails the test where it is not.
const setOf = (reading: CodePalette) => (reading.kind === 'set' ? reading : assert.fail(`read as ${reading.kind}`));
// The values of a set reading, or the kind of another.
const valuesOf = (reading: CodePalette) => (reading.kind === 'set' ? reading.values : reading.kind);

// A place in A, or in another file.
const at = (where: LsRange, file = A): PalettePlace => ({ file, range: where });
// Sixteen places, with these colours at these places and the others at none.
const placesWith = (given: Record<number, PalettePlace>) => span(0, 15).map(colour => given[colour]);

// A variable of the code, an argument that is not literal.
const x = expr, t = expr, a = expr, b = expr;

describe('the palette that the pal calls set', () => {
  it('reads the three forms that set the display palette', () => {
    const entry = pal(3, lit(1), lit(129), lit(1));
    const one = setOf(read(entry));
    assert.deepEqual([one.values, one.places, one.first], [S({ 1: 129 }), placesWith({ 1: at(entry.args[1].range) }), at(entry.range)]);

    assert.deepEqual(valuesOf(read(pal(3, tbl([0, 128], 129, 130), lit(1)))), S({ 0: 128, 1: 129, 2: 130 }));
    const fifteen = [129, 132, 131, 4, 5, 6, 7, 3, 137, 9, 11, 133, 13, 128, 10];
    assert.deepEqual(valuesOf(read(pal(3, spl(...fifteen), lit(1)))), [0, ...fifteen]);

    // The 16th positional item is colour 0 (m5 findings §2).
    const sixteen = pal(3, tbl(...span(1, 15), 140), lit(1));
    const zero = setOf(read(sixteen));
    assert.deepEqual([zero.values, zero.places[0]], [S({ 0: 140 }), at(sixteen.args[0].table![15].range)]);

    // split"129,130,": PICO-8-LS gives the empty last item the value 0, and it counts (m5 findings §5).
    assert.deepEqual(valuesOf(read(pal(3, spl(129, 130, 0), lit(1)))), S({ 1: 129, 2: 130, 3: 0 }));

    // An argument after p changes nothing, a spreading one included (m5 findings §4).
    const afterP: [string, Call][] = [['pal(1,129,1,f())', pal(3, lit(1), lit(129), lit(1), more())], ['pal({129},1,f())', pal(3, tbl(129), lit(1), more())]];
    for (const [text, call] of afterP) assert.deepEqual(valuesOf(read(call)), S({ 1: 129 }), text);

    // first is the first call that sets the display palette, not the first pal call, and firstIndex its index among the
    // calls of the answer, those of other names among them.
    const third = pal(5, lit(1), lit(129), lit(1));
    const late = setOf(read(pal(3), { ...pal(4, lit(14), lit(1)), name: 'palt' }, pal(4, lit(1), lit(7)), third));
    assert.deepEqual([late.values, late.first, late.firstIndex], [S({ 1: 129 }), at(third.range), 3]);
  });

  it('cuts colours and values as PICO-8 does', () => {
    const cases: [string, Call, number[]][] = [
      ['pal(17,7,1)', pal(3, lit(17), lit(7), lit(1)), S({ 1: 7 })],
      ['pal(6.9,8,1)', pal(3, lit(6.9), lit(8), lit(1)), S({ 6: 8 })],
      ['pal(-1,129,1)', pal(3, lit(-1), lit(129), lit(1)), S({ 15: 129 })],
      ['pal(5,131.9,1)', pal(3, lit(5), lit(131.9), lit(1)), S({ 5: 131 })],
      ['pal(2,-3,1)', pal(3, lit(2), lit(-3), lit(1)), S({ 2: 141 })],
      ['pal(3,16,1)', pal(3, lit(3), lit(16), lit(1)), S({ 3: 0 })],
      ['pal(4,255,1)', pal(3, lit(4), lit(255), lit(1)), S({ 4: 143 })],
      ['pal(1,385,1)', pal(3, lit(1), lit(385), lit(1)), S({ 1: 129 })],
      ['pal({[20]=129},1)', pal(3, tbl([20, 129]), lit(1)), S({ 4: 129 })],
      ['pal({[1.5]=129},1)', pal(3, tbl([1.5, 129]), lit(1)), S({ 1: 129 })],
      ['pal({[-1]=129},1)', pal(3, tbl([-1, 129]), lit(1)), S({ 15: 129 })],
      ['pal({[16]=129},1)', pal(3, tbl([16, 129]), lit(1)), S({ 0: 129 })],
      ['pal(-0.5,7,1)', pal(3, lit(-0.5), lit(7), lit(1)), S({ 15: 7 })],
      ['pal(1,-0.5,1)', pal(3, lit(1), lit(-0.5), lit(1)), S({ 1: 143 })],
      ['pal(1,-126.5,1)', pal(3, lit(1), lit(-126.5), lit(1)), S({ 1: 129 })],
      ['pal({[-0.5]=129},1)', pal(3, tbl([-0.5, 129]), lit(1)), S({ 15: 129 })],
      ['pal(split"-0.5",1)', pal(3, spl(-0.5), lit(1)), S({ 1: 143 })],
    ];
    assert.deepEqual(cases.map(([text, call]) => [text, valuesOf(read(call))]), cases.map(([text, , values]) => [text, values]));
  });

  it('sets the display palette only where p, cut, is 1', () => {
    // pal(1,129,p) and pal({129},p).
    const forms = (...p: ArgOf[]) => [pal(3, lit(1), lit(129), ...p), pal(3, tbl(129), ...p)].map(call => valuesOf(read(call)));
    for (const p of [1, 1.5, 1.999]) assert.deepEqual(forms(lit(p)), [S({ 1: 129 }), S({ 1: 129 })], String(p));
    assert.deepEqual(forms(), ['none', 'none'], 'p absent');
    // 17, 257 and -255 name no palette: p is taken whole, not as a byte or by its low bits (m5 findings §5).
    for (const p of [0, 0.5, 0.999, -0.5, 2, 3, 255, -1, 17, 257, -255]) assert.deepEqual(forms(lit(p)), ['none', 'none'], String(p));
  });

  it('reads a positional item beside [k] of its colour only where they agree', () => {
    const disagreeing: [string, ArgOf][] = [
      ['{[0]=128,[1]=129,130}', tbl([0, 128], [1, 129], 130)], ['{[17]=129,130}', tbl([17, 129], 130)], ['{[1.5]=129,130}', tbl([1.5, 129], 130)],
    ];
    for (const [text, table] of disagreeing) assert.equal(read(pal(3, table, lit(1))).kind, 'unreadable', text);
    const agreeing: [string, ArgOf][] = [['{[1]=130,130}', tbl([1, 130], 130)], ['{[17]=130,130}', tbl([17, 130], 130)]];
    for (const [text, table] of agreeing) {
      const call = pal(3, table, lit(1));
      const reading = setOf(read(call));
      assert.deepEqual([reading.values, reading.places[1]], [S({ 1: 130 }), at(call.args[0].table![0].range)], text);
    }
  });

  it('does not consider the calls that set no display palette', () => {
    const neither: [string, Call][] = [
      ['pal()', pal(3)], ['pal(1)', pal(4, lit(1))], ['pal(0)', pal(5, lit(0))], ['pal(2)', pal(6, lit(2))],
      ['pal({129,130})', pal(7, tbl(129, 130))], ['pal(1,129)', pal(8, lit(1), lit(129))], ['pal(1,129,2)', pal(9, lit(1), lit(129), lit(2))],
      ['pal(t)', pal(10, t())], ['pal(t,0)', pal(11, t(), lit(0))], ['pal(t,0,0)', pal(12, t(), lit(0), lit(0))],
      ['pal(1,129), not certain', unsure(pal(13, lit(1), lit(129)))],
      // Only the calls named pal are read.
      ['spr(1,129,1)', { ...pal(14, lit(1), lit(129), lit(1)), name: 'spr' }],
    ];
    for (const [text, call] of neither) assert.equal(read(call).kind, 'none', text);
    assert.equal(read(...neither.map(([, call]) => call)).kind, 'none', 'together');
  });

  it('is unreadable where a call may set the display palette', () => {
    const may: [string, Call][] = [
      ['pal(1,129,x)', pal(3, lit(1), lit(129), x())], ['pal({129},x)', pal(3, tbl(129), x())],
      ['pal(t,1)', pal(3, t(), lit(1))], ['pal(t,x)', pal(3, t(), x())], ['pal(a,b,0)', pal(3, a(), b(), lit(0))],
      ['pal(a,5,1)', pal(3, a(), lit(5), lit(1))], ['pal(a,0,x)', pal(3, a(), lit(0), x())],
      ['pal(1,129,f())', pal(3, lit(1), lit(129), more())], ['pal(1,f())', pal(3, lit(1), more())], ['pal(f())', pal(3, more())],
      ['pal(1,129,1), not certain', unsure(pal(3, lit(1), lit(129), lit(1)))], ['pal({129},x), not certain', unsure(pal(3, tbl(129), x()))],
    ];
    const readable = pal(9, lit(2), lit(130), lit(1));
    assert.equal(read(readable).kind, 'set');
    for (const [text, call] of may) {
      assert.deepEqual([read(call), read(call, readable), read(readable, call)], [UNREADABLE, UNREADABLE, UNREADABLE], text);
    }
    // Two readings of one open call, at one range: the first alone would read none.
    const open = pal(5, lit(1), lit(129));
    const other = atRangeOf(open, pal(5, lit(1), lit(129), x()));
    assert.deepEqual([read(open), read(open, other), read(other, open)], [NONE, UNREADABLE, UNREADABLE]);
  });

  it('is unreadable where a colour or a value is not a literal number', () => {
    const calls: [string, Call][] = [
      ['pal(1,x,1)', pal(3, lit(1), x(), lit(1))],
      ['pal(1,{129},1)', pal(3, lit(1), tbl(129), lit(1))],
      ['pal({129,[2]=x},1)', pal(3, tbl(129, [2, undefined]), lit(1))],
      ['pal({nil,131},1)', pal(3, tbl(undefined, 131), lit(1))],
      ['pal({name=5},1)', pal(3, tbl(['name', 5]), lit(1))],
      ['pal(split"129,…",1)', pal(3, spl(129, undefined), lit(1))],
    ];
    for (const [text, call] of calls) assert.deepEqual(read(call), UNREADABLE, text);
  });

  it('reads one colour set in several places only where they agree', () => {
    const on3 = pal(3, lit(1), lit(129), lit(1)), on9 = pal(9, lit(1), lit(129), lit(1));
    const twice = setOf(read(on3, on9));
    assert.deepEqual([twice.values, twice.places[1], twice.first], [S({ 1: 129 }), at(on3.args[1].range), at(on3.range)]);
    // 145 shows 129 (m5 findings §1).
    assert.deepEqual(valuesOf(read(on3, pal(9, lit(1), lit(145), lit(1)))), S({ 1: 129 }));
    assert.equal(read(on3, pal(9, lit(1), lit(130), lit(1))).kind, 'unreadable');
    assert.equal(read(pal(3, tbl([1, 129], [17, 130]), lit(1))).kind, 'unreadable', '{[1]=129,[17]=130}');
    assert.equal(read(pal(3, tbl([3, 1], [3, 2]), lit(1))).kind, 'unreadable', '{[3]=1,[3]=2}');
    assert.deepEqual(valuesOf(read(pal(3, tbl([1, 129], [17, 129]), lit(1)))), S({ 1: 129 }), '{[1]=129,[17]=129}');
    assert.deepEqual(valuesOf(read(pal(3, tbl([0, 0], 129, 2), lit(1)), on9)), S({ 1: 129 }), 'a table and pal(1,129,1)');
  });

  it('says where a write would rewrite each colour', () => {
    const targetOf = (...calls: Call[]) => setOf(read(...calls)).target;
    // The place of each item of a table or of a split, in A, in order.
    const itemsOf = (call: Call) => (call.args[0].table ?? call.args[0].split!.items).map(item => at(item.range));
    // Each colour that one place sets has that place: an item of a table, an item of a split, or c1 of an entry call.
    const table = () => pal(3, tbl([0, 0], 129, 2, 131), lit(1));
    const [zero, one, two, three] = itemsOf(table());
    assert.deepEqual(targetOf(table()), placesWith({ 0: zero, 1: one, 2: two, 3: three }), 'a table');
    const split = pal(3, spl(129, 2, 131), lit(1));
    const inSplit = itemsOf(split);
    assert.deepEqual(targetOf(split), placesWith({ 1: inSplit[0], 2: inSplit[1], 3: inSplit[2] }), 'a split');
    const lib = 'file:///carts/lib.lua';
    const first = pal(3, lit(1), lit(129), lit(1)), eleven = inFile(lib, pal(4, lit(11), lit(139), lit(1)));
    const entries = placesWith({ 1: at(first.args[1].range), 11: at(eleven.args[1].range, lib) });
    assert.deepEqual(targetOf(first, eleven), entries, 'two entry calls');

    // Forms mix, and a colour that two places set has none, in one table or in two calls.
    const five = pal(9, lit(5), lit(133), lit(1));
    assert.deepEqual(targetOf(table(), five), placesWith({ 0: zero, 1: one, 2: two, 3: three, 5: at(five.args[1].range) }), 'a table and pal(5,133,1)');
    assert.deepEqual(targetOf(table(), pal(9, lit(1), lit(129), lit(1))), placesWith({ 0: zero, 2: two, 3: three }), 'a table and pal(1,129,1)');
    assert.deepEqual(targetOf(table(), pal(9, tbl(129), lit(1))), placesWith({ 0: zero, 2: two, 3: three }), 'two tables');
    const again = setOf(read(first, eleven, pal(9, lit(1), lit(129), lit(1))));
    const withoutOne = placesWith({ 11: at(eleven.args[1].range, lib) });
    assert.deepEqual([again.target, again.places[1]], [withoutOne, at(first.args[1].range)], 'a second pal(1,129,1)');
    const agreeing = pal(3, tbl([1, 130], 130), lit(1));
    assert.deepEqual(targetOf(agreeing), placesWith({}), '{[1]=130,130}');
    // A colour's place is found by its colour as cut (m5 findings §2).
    const seventeen = pal(5, lit(17), lit(129), lit(1));
    assert.deepEqual(targetOf(seventeen), placesWith({ 1: at(seventeen.args[1].range) }), 'pal(17,129,1)');
    assert.deepEqual(targetOf(seventeen, first), placesWith({}), 'pal(17,129,1) and pal(1,129,1)');

    // Two readings of one open call at one range are two setting calls.
    assert.deepEqual(targetOf(table(), atRangeOf(table(), table())), placesWith({}), 'two readings of a table call');
    const openEntry = setOf(read(first, atRangeOf(first, pal(3, lit(1), lit(129), lit(1))), eleven));
    assert.deepEqual([openEntry.values, openEntry.target], [S({ 1: 129, 11: 139 }), withoutOne], 'two readings of pal(1,129,1)');

    // PICO-8-LS gives every item of a split the range of the whole string where the string's text is not its value, as
    // with an escape: such an item is no literal of its own, nor is the item of a split of one, which cannot tell, nor an
    // item of a split whose separator is a digit, which a number written into the item could hold.
    const escaped = pal(3, spl(129, 2), lit(1));
    for (const item of escaped.args[0].split!.items) item.range = escaped.args[0].range;
    const byDigit = pal(3, spl(129, 2), lit(1));
    byDigit.args[0].split!.separator = '5';
    const splits: [string, Call][] = [['items at one range', escaped], ['one item', pal(3, spl(129), lit(1))], ['the separator 5', byDigit]];
    for (const [text, call] of splits) assert.deepEqual([targetOf(call), valuesOf(read(call))], [placesWith({}), S({ 1: 129 })], text);

    const missing: Incomplete = { kind: 'missing-include', file: A, range: range(1, 0, 16), name: 'b.lua' };
    const notWhole = setOf(readPalette(codeOf([A], [table()], [missing])));
    assert.deepEqual([notWhole.values, notWhole.target], [S({ 1: 129, 3: 131 }), undefined], 'a missing include');
  });

  it('decides by the answer and the last reading', () => {
    const table = pal(3, tbl([0, 0], 129), lit(1));
    const whole = codeWith(table);
    const written = setOf(readPalette(whole));
    assert.notEqual(written.target, undefined);
    const unwritable: CodePalette = { kind: 'set', values: written.values, places: written.places, first: written.first, firstIndex: 0 };

    const notRead: Incomplete = { kind: 'not-read', message: 'the cart has no code' };
    assert.deepEqual([decidePalette(undefined, written), decidePalette(codeOf([A], [], [notRead]), written)], [UNREADABLE, UNREADABLE]);
    for (const last of [undefined, NONE, UNREADABLE, NEEDS_LS]) assert.deepEqual(decidePalette(whole, last), written, JSON.stringify(last));

    // The calls before a syntax error, which would read otherwise.
    const before = [pal(2, lit(1), lit(130), lit(1))];
    const syntaxError: Incomplete = { kind: 'syntax-error', file: A, range: range(5, 0, 1), message: 'unexpected symbol' };
    const cut = codeOf([A], before, [syntaxError]);
    assert.deepEqual(decidePalette(cut, written), unwritable);
    assert.deepEqual(decidePalette(cut, unwritable), unwritable);
    assert.deepEqual([decidePalette(cut, NONE), decidePalette(cut, UNREADABLE)], [NONE, UNREADABLE]);
    assert.deepEqual([decidePalette(cut, undefined), decidePalette(cut, NEEDS_LS)], [UNREADABLE, UNREADABLE]);

    const missing: Incomplete = { kind: 'missing-include', file: A, range: range(1, 0, 16), name: 'b.lua' };
    const withoutTarget = { kind: 'set', values: S({ 1: 130 }), places: placesWith({ 1: at(before[0].args[1].range) }), first: at(before[0].range), firstIndex: 0 };
    assert.deepEqual(decidePalette(codeOf([A], before, [missing]), written), withoutTarget);
    assert.deepEqual(decidePalette(codeOf([A], before, [missing, syntaxError]), written), unwritable);
    assert.deepEqual(decidePalette(codeOf([A], before, [syntaxError, missing]), NONE), NONE);
  });

  it('gives the edits of a write', () => {
    // GARDEN with entry 3 back at 3 and entry 11 at 138: the number of each in its place, by colour, and nothing else.
    const tried = GARDEN.map((value, entry) => (entry === 3 ? 3 : entry === 11 ? 138 : value));
    const table = pal(3, tbl([0, 0], ...GARDEN.slice(1)), lit(1));
    const garden = readPalette(codeWith(table));
    assert.deepEqual(valuesOf(garden), GARDEN);
    const items = table.args[0].table!;
    const inTable = paletteEdits(garden, tried);
    assert.deepEqual(inTable, [{ file: A, range: items[3].range, text: '3' }, { file: A, range: items[11].range, text: '138' }], 'a table');
    // split"129,2,…,15,0": item n sets colour n, and the sixteenth colour 0.
    const split = pal(3, spl(...GARDEN.slice(1), 0), lit(1));
    const parts = split.args[0].split!.items;
    const inSplit = paletteEdits(readPalette(codeWith(split)), tried);
    assert.deepEqual(inSplit, [{ file: A, range: parts[2].range, text: '3' }, { file: A, range: parts[10].range, text: '138' }], 'a split');

    // A sparse table sets only the colours of its items, and a try that changes another colour gets no edit.
    const sparse = pal(5, tbl([1, 129], [11, 139]), lit(1));
    const fromSparse = readPalette(codeWith(sparse));
    const inSparse = paletteEdits(fromSparse, S({ 1: 129, 11: 138 }));
    assert.deepEqual(inSparse, [{ file: A, range: sparse.args[0].table![1].range, text: '138' }], 'a sparse table');
    assert.equal(paletteEdits(fromSparse, S({ 1: 129, 3: 131, 11: 138 })), undefined, 'colour 3, which no item sets');

    const lib = 'file:///carts/lib.lua';
    const one = pal(3, lit(1), lit(129), lit(1)), eleven = inFile(lib, pal(4, lit(11), lit(139), lit(1)));
    const entries = read(one, eleven);
    const renumbered = paletteEdits(entries, S({ 1: 130, 11: 139 }));
    assert.deepEqual(renumbered, [{ file: A, range: one.args[1].range, text: '130' }]);
    const both = paletteEdits(entries, S({ 1: 130, 11: 138 }));
    assert.deepEqual(both, [{ file: A, range: one.args[1].range, text: '130' }, { file: lib, range: eleven.args[1].range, text: '138' }]);
    assert.equal(paletteEdits(entries, S({ 1: 130, 5: 133, 11: 139 })), undefined, 'colour 5, which no call sets');
    // A colour that two places set has no place, even where both forms would take the number.
    assert.equal(paletteEdits(read(sparse, one), S({ 1: 130, 11: 139 })), undefined, 'colour 1, set by the table and by pal(1,129,1)');

    assert.deepEqual([paletteEdits(garden, GARDEN), paletteEdits(entries, S({ 1: 129, 11: 139 }))], [[], []]);
    const missing: Incomplete = { kind: 'missing-include', file: A, range: range(1, 0, 16), name: 'b.lua' };
    const notWhole = readPalette(codeOf([A], [table], [missing]));
    for (const reading of [notWhole, NONE, UNREADABLE, NEEDS_LS]) assert.equal(paletteEdits(reading, tried), undefined, JSON.stringify(reading));

    const edits: CodeEdit[] = [...inTable!, ...inSplit!, ...inSparse!, ...renumbered!, ...both!];
    assert.ok(edits.every(edit => !/[\r\n]/.test(edit.text)));
  });

  it('writes the call of a palette, and gives the current one', () => {
    assert.equal(palCall(GARDEN), 'pal({[0]=0,129,2,131,4,5,6,7,8,9,10,139,12,13,14,15},1)');
    assert.equal(entryCall(11, 139), 'pal(11,139,1)');
    const garden = read(pal(3, tbl([0, 0], ...GARDEN.slice(1)), lit(1)));
    assert.deepEqual(givenPalette(garden), GARDEN);
    for (const reading of [NONE, UNREADABLE, NEEDS_LS, undefined]) assert.deepEqual(givenPalette(reading), span(0, 15), JSON.stringify(reading));
    // The palette tried, else what shows without a try (m5 palette Call 1).
    const tried = S({ 11: 138 });
    assert.deepEqual([currentPalette(tried, garden), currentPalette(tried, undefined)], [tried, tried]);
    assert.deepEqual([currentPalette(undefined, garden), currentPalette(undefined, UNREADABLE), currentPalette(undefined, undefined)], [GARDEN, span(0, 15), span(0, 15)]);
  });
});
