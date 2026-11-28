import * as assert from 'assert';
import * as fs from 'fs';
import { repoFile } from './helpers';

const json = (name: string) => JSON.parse(fs.readFileSync(repoFile(name), 'utf8'));
const pkg = json('package.json');
const nls = json('package.nls.json');
const nlsZh = json('package.nls.zh-cn.json');
const P8 = 'resourceFilename =~ /\\.p8$/i';
const P8PNG = 'resourceFilename =~ /\\.p8\\.png$/i';
const CART = 'resourceFilename =~ /\\.p8(\\.png)?$/i';
const LUA = 'resourceFilename =~ /\\.lua$/i';
const FILE = '!explorerResourceIsFolder';

// The file names that the regular expression of a when clause matches, of a fixed list.
function matched(when: string): string[] {
  const [, source, flags] = /=~ \/(.*)\/(\w*)/.exec(when)!;
  return ['game.p8', 'GAME.P8', 'game.p8.png', 'Game.P8.PNG', 'game.p8.lua', 'GAME.LUA', 'game.png', 'game.p8png']
    .filter(name => new RegExp(source, flags).test(name));
}

describe('manifest', () => {
  it('offers the cart view for .p8 as an option and opens .p8.png in it by default', () => {
    assert.deepEqual(pkg.contributes.customEditors.map((e: any) => [e.viewType, e.selector, e.priority]), [
      ['pico-8-toolbox.cart', [{ filenamePattern: '*.p8' }], 'option'],
      ['pico-8-toolbox.cartImage', [{ filenamePattern: '*.p8.png' }], 'default']]);
  });
  it('activates for the languages of PICO-8-LS and in workspaces with carts, and offers Open Cart View on .p8 files and, once active, on .lua files, in any case', () => {
    assert.deepEqual(pkg.activationEvents, ['onLanguage:pico-8', 'onLanguage:pico-8-lua', 'workspaceContains:**/*.p8']);
    assert.deepEqual(pkg.contributes.menus['editor/title'].map((m: any) => m.when),
      [`${P8} && activeCustomEditorId != pico-8-toolbox.cart`, `${LUA} && pico-8-toolbox.active`]);
    assert.deepEqual(matched(LUA), ['game.p8.lua', 'GAME.LUA']);
  });
  it('keeps Show in Cart View, which needs a cart and an item, out of the command palette, and offers Run and Convert there only for a cart in the active editor', () => {
    assert.deepEqual(pkg.contributes.menus.commandPalette, [
      { command: 'pico-8-toolbox.showInCartView', when: 'false' },
      { command: 'pico-8-toolbox.run', when: CART },
      { command: 'pico-8-toolbox.convert', when: P8PNG }]);
    assert.deepEqual([P8, P8PNG, CART].map(matched), [
      ['game.p8', 'GAME.P8'], ['game.p8.png', 'Game.P8.PNG'], ['game.p8', 'GAME.P8', 'game.p8.png', 'Game.P8.PNG']]);
  });
  it('has a machine setting for the PICO-8 path and a Select PICO-8 command', () => {
    const setting = pkg.contributes.configuration.properties['pico-8-toolbox.pico8Path'];
    assert.deepEqual([setting.type, setting.default, setting.scope], ['string', '', 'machine']);
    assert.ok(pkg.contributes.commands.some((c: any) => c.command === 'pico-8-toolbox.selectPico8'));
  });
  it('offers Run in PICO-8 on .p8 and .p8.png files, Convert to .p8 on .p8.png files and Open Cart View on .p8 files in the explorer, in any case and not on folders', () => {
    assert.deepEqual(pkg.contributes.menus['explorer/context'].map((m: any) => [m.command, m.group, m.when]), [
      ['pico-8-toolbox.run', 'pico-8-toolbox@1', `${CART} && ${FILE}`],
      ['pico-8-toolbox.convert', 'pico-8-toolbox@2', `${P8PNG} && ${FILE}`],
      ['pico-8-toolbox.openCartView', 'pico-8-toolbox@3', `${P8} && ${FILE}`]]);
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
