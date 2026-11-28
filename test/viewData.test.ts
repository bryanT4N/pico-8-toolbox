import * as assert from 'assert';
import * as fs from 'fs';
import { Cart } from '../src/cart/cart';
import { readP8 } from '../src/cart/p8';
import { readP8Png } from '../src/cart/p8png';
import { analyzeCart } from '../src/analysis/usage';
import { buildViewData } from '../src/view/viewData';
import { basicCart, cartText, fixture } from './helpers';

describe('view data', () => {
  it('sends the memory as base64', () => {
    const cart = basicCart();
    const data = buildViewData({ fileName: 'basic.p8', cart, shared: 'undecided', notices: {} });
    assert.deepEqual(new Uint8Array(Buffer.from(data.memory, 'base64')), cart.memory);
    assert.deepEqual(data.analysis, JSON.parse(JSON.stringify(analyzeCart(cart, 'undecided'))));
  });
  it('sends the label as indexes, as an image, as none or as unreadable', () => {
    const p8 = buildViewData({ fileName: 'basic.p8', cart: basicCart(), shared: 'undecided', notices: {} });
    assert.equal(p8.label.kind, 'indexes');
    assert.deepEqual(new Uint8Array(Buffer.from((p8.label as { data: string }).data, 'base64')), basicCart().label);
    const png = fs.readFileSync(fixture('basic.p8.png'));
    const image = buildViewData({ fileName: 'basic.p8.png', cart: (readP8Png(png) as { cart: Cart }).cart, shared: 'map', png, notices: {} });
    assert.deepEqual(image.label, { kind: 'image', dataUri: 'data:image/png;base64,' + png.toString('base64') });
    assert.equal(image.analysis.graphics!.mapRows, 64);
    const none = (readP8(cartText([['__gfx__', []]])) as { cart: Cart }).cart;
    assert.deepEqual(buildViewData({ fileName: 'n.p8', cart: none, shared: 'undecided', notices: {} }).label, { kind: 'none' });
    const bad = (readP8(cartText([['__label__', ['w'.repeat(128)]]])) as { cart: Cart }).cart;
    assert.deepEqual(buildViewData({ fileName: 'b.p8', cart: bad, shared: 'undecided', notices: {} }).label, { kind: 'unreadable' });
  });
});
