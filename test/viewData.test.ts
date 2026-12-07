import * as assert from 'assert';
import * as fs from 'fs';
import { Cart, Unreadable } from '../src/cart/cart';
import { readP8 } from '../src/cart/p8';
import { readP8Png } from '../src/cart/p8png';
import { analyzeCart } from '../src/analysis/usage';
import { blankMemory, cellAddress } from '../src/cart/memory';
import { ALL_MAP, ALL_SPRITES } from '../src/cart/parts';
import { buildViewData } from '../src/view/viewData';
import { SPLIT } from './artHelpers';
import { basicCart, cartText, fixture } from './helpers';

// The host words a notice in the language of VS Code; here it names what it is about.
const notice = (u: Unreadable) => `${u.section} ${u.reason}`;

describe('view data', () => {
  it('sends the memory as base64', () => {
    const cart = basicCart();
    const data = buildViewData({ fileName: 'basic.p8', cart, parts: ALL_SPRITES, mapFollows: true, notice });
    assert.deepEqual(new Uint8Array(Buffer.from(data.memory, 'base64')), cart.memory);
    assert.deepEqual(data.analysis, JSON.parse(JSON.stringify(analyzeCart(cart, ALL_SPRITES))));
  });
  it('sends the uses of the parts, under which its analysis counts the cells of the rows that are map', () => {
    // Cell 3, 40 names sprite 9: row 40 is map under SPLIT, and a byte of sprite 160 under all sprites.
    const memory = blankMemory();
    memory[cellAddress(3, 40)] = 9;
    const cart = { ...basicCart(), memory };
    const data = [SPLIT, ALL_SPRITES].map(parts => buildViewData({ fileName: 'basic.p8', cart, parts, mapFollows: true, notice }));
    assert.deepStrictEqual(data.map(d => [d.parts, d.analysis.graphics!.mapCells[9]]), [[SPLIT, 1], [ALL_SPRITES, 0]]);
    // The uses of the parts are all that the data says of the shared memory.
    assert.deepEqual(Object.keys(data[0]).filter(key => key.startsWith('shared')), []);
  });
  it('sends the label as indexes, as an image, as none or as unreadable', () => {
    const p8 = buildViewData({ fileName: 'basic.p8', cart: basicCart(), parts: ALL_SPRITES, mapFollows: true, notice });
    assert.equal(p8.label.kind, 'indexes');
    assert.deepEqual(new Uint8Array(Buffer.from((p8.label as { data: string }).data, 'base64')), basicCart().label);
    const png = fs.readFileSync(fixture('basic.p8.png'));
    const image = buildViewData({ fileName: 'basic.p8.png', cart: (readP8Png(png) as { cart: Cart }).cart, parts: ALL_MAP, mapFollows: true, png, notice });
    assert.deepEqual(image.label, { kind: 'image', dataUri: 'data:image/png;base64,' + png.toString('base64') });
    assert.equal(image.analysis.graphics!.mapRows, 64);
    const none = (readP8(cartText([['__gfx__', []]])) as { cart: Cart }).cart;
    assert.deepEqual(buildViewData({ fileName: 'n.p8', cart: none, parts: ALL_SPRITES, mapFollows: true, notice }).label, { kind: 'none' });
    const bad = (readP8(cartText([['__label__', ['w'.repeat(128)]]])) as { cart: Cart }).cart;
    assert.deepEqual(buildViewData({ fileName: 'b.p8', cart: bad, parts: ALL_SPRITES, mapFollows: true, notice }).label, { kind: 'unreadable' });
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
    assert.deepEqual(buildViewData({ fileName: 'b.p8', cart, parts: ALL_SPRITES, mapFollows: true, notice }).notices, {
      graphics: { text: 'map length', line: 4 },
      sound: { text: 'sfx character', line: 8 },
      label: { text: 'label character', line: 12 },
    });
    assert.deepEqual(buildViewData({ fileName: 'basic.p8', cart: basicCart(), parts: ALL_SPRITES, mapFollows: true, notice }).notices, {});
  });
});
