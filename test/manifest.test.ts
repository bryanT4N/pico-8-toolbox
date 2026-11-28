import * as assert from 'assert';
import * as fs from 'fs';
import { repoFile } from './helpers';

const json = (name: string) => JSON.parse(fs.readFileSync(repoFile(name), 'utf8'));
const pkg = json('package.json');
const nls = json('package.nls.json');
const nlsZh = json('package.nls.zh-cn.json');

describe('manifest', () => {
  it('offers the cart view for .p8 as an option and opens .p8.png in it by default', () => {
    assert.deepEqual(pkg.contributes.customEditors.map((e: any) => [e.viewType, e.selector, e.priority]), [
      ['pico-8-toolbox.cart', [{ filenamePattern: '*.p8' }], 'option'],
      ['pico-8-toolbox.cartImage', [{ filenamePattern: '*.p8.png' }], 'default']]);
  });
  it('contributes no language and no grammar', () => {
    assert.equal(pkg.contributes.languages, undefined); assert.equal(pkg.contributes.grammars, undefined);
  });
  it('has an English and a Chinese text for every manifest string', () => {
    const used = [...JSON.stringify(pkg).matchAll(/"%([^%"]+)%"/g)].map(m => m[1]).sort();
    assert.deepEqual(Object.keys(nls).sort(), [...new Set(used)]);
    assert.deepEqual(Object.keys(nlsZh).sort(), Object.keys(nls).sort());
  });
});
