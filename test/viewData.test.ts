import * as assert from 'assert';
import * as fs from 'fs';
import { Cart, Unreadable } from '../src/cart/cart';
import { readP8 } from '../src/cart/p8';
import { readP8Png } from '../src/cart/p8png';
import { analyzeCart } from '../src/analysis/usage';
import { blankMemory, cellAddress } from '../src/cart/memory';
import { HIDDEN_COLOURS, STANDARD_PALETTE } from '../src/cart/palette';
import { ALL_MAP, ALL_SPRITES } from '../src/cart/parts';
import { readPalette } from '../src/code/palette';
import type { CodePalette } from '../src/code/palette';
import { DEFAULT_TRANSPARENT, readTransparency } from '../src/code/transparency';
import type { CodeTransparency } from '../src/code/transparency';
import type { CodeTransparencyShown, PaletteData } from '../src/view/protocol';
import { buildViewData, paletteData } from '../src/view/viewData';
import { SPLIT } from './artHelpers';
import { basicCart, cartText, fixture, span } from './helpers';
import { codeWith, GARDEN, lit, pal, palt, tbl } from './paletteHelpers';

// The host words a notice in the language of VS Code; here it names what it is about.
const notice = (u: Unreadable) => `${u.section} ${u.reason}`;
// What a view draws of a palette, without what it draws of the transparent colours, none of which are tried here.
function coloursData(tried: readonly number[] | undefined, code: CodePalette | undefined, writable: boolean) {
  const { current, tried: isTried, canWrite, code: shown } = paletteData(tried, code, writable, undefined, undefined);
  return { current, tried: isTried, canWrite, code: shown };
}
// The palette of a cart with nothing tried whose code was not read, no panel expanded, PICO-8's rule with no entry
// recorded, and Show Transparency off.
const plain = {
  palette: paletteData(undefined, undefined, false, undefined, undefined), expanded: [], matching: 'pico8', mapping: [], showTransparency: false,
  presets: [null, null, null, null],
} as const;

describe('view data', () => {
  it('sends the memory as base64', () => {
    const cart = basicCart();
    const data = buildViewData({ fileName: 'basic.p8', cart, uses: ALL_SPRITES, mapFollows: true, notice, ...plain });
    assert.deepEqual(new Uint8Array(Buffer.from(data.memory, 'base64')), cart.memory);
    assert.deepEqual(data.analysis, JSON.parse(JSON.stringify(analyzeCart(cart, ALL_SPRITES))));
  });
  it('sends the uses of the parts, under which its analysis counts the cells of the rows that are map', () => {
    // Cell 3, 40 names sprite 9: row 40 is map under SPLIT, and a byte of sprite 160 under all sprites.
    const memory = blankMemory();
    memory[cellAddress(3, 40)] = 9;
    const cart = { ...basicCart(), memory };
    const data = [SPLIT, ALL_SPRITES].map(uses => buildViewData({ fileName: 'basic.p8', cart, uses, mapFollows: true, notice, ...plain }));
    assert.deepStrictEqual(data.map(d => [d.uses, d.analysis.graphics!.mapCells[9]]), [[SPLIT, 1], [ALL_SPRITES, 0]]);
    // The uses of the parts are all that the data says of the shared memory.
    assert.deepEqual(Object.keys(data[0]).filter(key => key.startsWith('shared')), []);
  });
  it('sends the label as indexes, as an image, as none or as unreadable', () => {
    const p8 = buildViewData({ fileName: 'basic.p8', cart: basicCart(), uses: ALL_SPRITES, mapFollows: true, notice, ...plain });
    assert.equal(p8.label.kind, 'indexes');
    assert.deepEqual(new Uint8Array(Buffer.from((p8.label as { data: string }).data, 'base64')), basicCart().label);
    const png = fs.readFileSync(fixture('basic.p8.png'));
    const image = buildViewData({ fileName: 'basic.p8.png', cart: (readP8Png(png) as { cart: Cart }).cart, uses: ALL_MAP, mapFollows: true, png, notice, ...plain });
    assert.deepEqual(image.label, { kind: 'image', dataUri: 'data:image/png;base64,' + png.toString('base64') });
    const none = (readP8(cartText([['__gfx__', []]])) as { cart: Cart }).cart;
    assert.deepEqual(buildViewData({ fileName: 'n.p8', cart: none, uses: ALL_SPRITES, mapFollows: true, notice, ...plain }).label, { kind: 'none' });
    const bad = (readP8(cartText([['__label__', ['w'.repeat(128)]]])) as { cart: Cart }).cart;
    assert.deepEqual(buildViewData({ fileName: 'b.p8', cart: bad, uses: ALL_SPRITES, mapFollows: true, notice, ...plain }).label, { kind: 'unreadable' });
  });
  it('gives each unreadable group its notice text and line', () => {
    // The map's bad row comes before the gfx's, so the notice of the sprites and the map is the map's.
    const text = cartText([
      ['__map__', ['0'.repeat(255)]],
      ['__gfx__', ['0'.repeat(129)]],
      ['__sfx__', ['x'.repeat(168)]],
      ['__label__', ['0'.repeat(128), '0'.repeat(128), 'w'.repeat(128)]],
    ]);
    const cart = (readP8(text) as { cart: Cart }).cart;
    assert.deepEqual(buildViewData({ fileName: 'b.p8', cart, uses: ALL_SPRITES, mapFollows: true, notice, ...plain }).notices, {
      graphics: { text: 'map length', line: 4 },
      sound: { text: 'sfx character', line: 8 },
      label: { text: 'label character', line: 12 },
    });
    assert.deepEqual(buildViewData({ fileName: 'basic.p8', cart: basicCart(), uses: ALL_SPRITES, mapFollows: true, notice, ...plain }).notices, {});
  });
  it('sends the palette, the expanded panels, the mode of Colour Mapping, the entries recorded, Show Transparency and the presets that it is given', () => {
    const palette = paletteData([...HIDDEN_COLOURS], { kind: 'none' }, true, undefined, { kind: 'none' });
    const mapping: [number, number][] = [[0x6cc24a, 11], [0x000000, 1]];
    const presets = [null, [...HIDDEN_COLOURS], null, [...STANDARD_PALETTE]];
    const data = buildViewData({
      fileName: 'basic.p8', cart: basicCart(), uses: ALL_SPRITES, mapFollows: true, notice, palette, expanded: ['palette'], matching: 'custom', mapping,
      showTransparency: true, presets,
    });
    assert.deepStrictEqual([data.palette, data.expanded, data.matching, data.mapping, data.showTransparency, data.presets],
      [palette, ['palette'], 'custom', [[0x6cc24a, 11], [0x000000, 1]], true, [null, [...HIDDEN_COLOURS], null, [...STANDARD_PALETTE]]]);
  });
  it('gives a view the current palette and what the code says of it', () => {
    const standard = [...STANDARD_PALETTE];
    // The palette with these entries changed.
    const changed = (values: readonly number[], changes: Record<number, number>) => values.map((value, colour) => changes[colour] ?? value);
    assert.deepStrictEqual(coloursData(undefined, undefined, true), { current: standard, tried: false, canWrite: false, code: { kind: 'notRead' } });

    // pal({[0]=0,129,2,131,…},1) on line 5, counted from 0, of a.p8, and pal(1,129,1) and pal(11,139,1) on lines 5 and 7.
    const byTable = readPalette(codeWith(pal(5, tbl([0, 0], ...GARDEN.slice(1)), lit(1))));
    const byEntries = readPalette(codeWith(pal(5, lit(1), lit(129), lit(1)), pal(7, lit(11), lit(139), lit(1))));
    const entryValues = changed(standard, { 1: 129, 11: 139 });
    const line6 = { file: 'a.p8', line: 6 };
    assert.deepStrictEqual(coloursData(undefined, byTable, true), {
      current: [...GARDEN], tried: false, canWrite: false, code: { kind: 'set', values: [...GARDEN], places: span(0, 15).map(() => line6) },
    });
    const entries = coloursData(undefined, byEntries, true).code;
    assert.deepStrictEqual(entries.kind === 'set' ? [entries.values, entries.places] : entries.kind,
      [entryValues, span(0, 15).map(colour => (colour === 1 ? line6 : colour === 11 ? { file: 'a.p8', line: 8 } : null))]);

    // Each palette with entry 11 at 138, which its call sets; and the palette of the entry calls with entry 2 at 130 as
    // well, which no call sets.
    const tried = changed(GARDEN, { 11: 138 });
    const entryTried = changed(entryValues, { 11: 138 }), noCall = changed(entryValues, { 2: 130, 11: 138 });
    const shown = (data: ReturnType<typeof coloursData>) => [data.current, data.tried, data.canWrite];
    assert.deepStrictEqual([
      coloursData(tried, byTable, true), coloursData(tried, byTable, false), coloursData(entryTried, byEntries, true), coloursData(noCall, byEntries, true),
    ].map(shown), [[tried, true, true], [tried, true, false], [entryTried, true, true], [noCall, true, false]]);
    assert.deepStrictEqual(shown(coloursData([...GARDEN], byTable, true)), [[...GARDEN], false, false]);

    // What shows without a try under each of the three is the standard palette (m5 palette Call 7).
    const kinds: CodePalette[] = [{ kind: 'none' }, { kind: 'unreadable' }, { kind: 'needsLs' }];
    assert.deepStrictEqual(kinds.map(code => [coloursData(tried, code, true), coloursData(standard, code, true)]), kinds.map(({ kind }) => [
      { current: tried, tried: true, canWrite: false, code: { kind } },
      { current: standard, tried: false, canWrite: false, code: { kind } },
    ]));
    // And so it is where the code is not read, as for a .p8.png, which cannot be written.
    assert.deepStrictEqual([coloursData(tried, undefined, false), coloursData(standard, undefined, false)], [
      { current: tried, tried: true, canWrite: false, code: { kind: 'notRead' } },
      { current: standard, tried: false, canWrite: false, code: { kind: 'notRead' } },
    ]);
  });
  it('gives a view the current transparent colours and where the code sets them', () => {
    const fields = (data: PaletteData) => [data.transparent, data.transparencyTried, data.codeTransparency];
    const standard = [...STANDARD_PALETTE];
    const plainClear = [...DEFAULT_TRANSPARENT];
    // palt(14,true) and palt(0,false) on lines 2 and 4, counted from 0, of a.p8.
    const code = readTransparency(codeWith(palt(2, 14, true), palt(4, 0, false)));
    const set = span(0, 15).map(colour => colour === 0 || colour === 14);
    const clear = set.map((_, colour) => colour === 14);
    const places = span(0, 15).map(colour => (colour === 14 ? { file: 'a.p8', line: 3, transparent: true }
      : colour === 0 ? { file: 'a.p8', line: 5, transparent: false } : null));
    assert.deepStrictEqual(fields(paletteData(undefined, { kind: 'none' }, true, undefined, code)), [clear, false, { kind: 'set', places }]);

    // A try shows; one that equals what shows without it is no try.
    assert.deepStrictEqual(fields(paletteData(undefined, { kind: 'none' }, true, set, code)), [set, true, { kind: 'set', places }]);
    assert.deepStrictEqual(fields(paletteData(undefined, { kind: 'none' }, true, clear, code)), [clear, false, { kind: 'set', places }]);

    // Without a reading that sets them the default shows, and the reading is named as it is, needsLs going with the
    // palette's, as both need the same version (m6 Call 2).
    const readings: [CodePalette | undefined, CodeTransparency | undefined, CodeTransparencyShown][] = [
      [{ kind: 'none' }, { kind: 'none' }, { kind: 'none' }],
      [{ kind: 'none' }, { kind: 'unreadable' }, { kind: 'unreadable' }],
      [{ kind: 'needsLs' }, undefined, { kind: 'needsLs' }],
      [undefined, undefined, { kind: 'notRead' }],
    ];
    assert.deepStrictEqual(readings.map(([palette, transparency]) => fields(paletteData(undefined, palette, true, undefined, transparency))),
      readings.map(([, , shown]) => [plainClear, false, shown]));
    assert.deepStrictEqual(readings.map(([palette, transparency]) => fields(paletteData(standard, palette, true, set, transparency))),
      readings.map(([, , shown]) => [set, true, shown]));
  });
});
