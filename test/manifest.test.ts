// The stub goes first, so that ls.ts finds it in place of the vscode module.
import './vscodeStub';
import * as assert from 'assert';
import * as fs from 'fs';
import { listFiles, PackageManager } from '@vscode/vsce';
import { cartFormat } from '../src/cart/cart';
import { PICO8_LS } from '../src/code/ls';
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
const VIEWS = 'activeCustomEditorId == pico-8-toolbox.cart || activeCustomEditorId == pico-8-toolbox.cartImage';

const NAMES = ['game.p8', 'GAME.P8', 'game.p8.png', 'Game.P8.PNG', 'game.p8.lua', 'GAME.LUA', 'game.png', 'game.p8png'];

// The file names of NAMES that the regular expression of a when clause matches.
function matched(when: string): string[] {
  const [, source, flags] = /=~ \/(.*)\/(\w*)/.exec(when)!;
  return NAMES.filter(name => new RegExp(source, flags).test(name));
}

describe('manifest', () => {
  it('needs VS Code 1.90 or later, the first release whose editor title bars show the actions of a cart view in a group without the focus', () => {
    // Before 1.90 customEditors.ts bound activeCustomEditorId to the global context, from the focused editor only, so a
    // when clause that tests it read the focused editor in every group: a cart view beside a focused text editor lost
    // Export, Show Code and Convert to .p8, and the test of Open Cart View that the key is not the cart view went wrong
    // in both groups. Run tests only the file name, which each group keeps for itself. microsoft/vscode#213398, in
    // 1.90.0, gives each group its own activeCustomEditorId. A lower engine needs other when clauses for those actions.
    assert.equal(pkg.engines.vscode, '^1.90.0');
  });
  it('offers the cart view for .p8 as an option and opens .p8.png in it by default', () => {
    assert.deepEqual(pkg.contributes.customEditors.map((e: any) => [e.viewType, e.selector, e.priority]), [
      ['pico-8-toolbox.cart', [{ filenamePattern: '*.p8' }], 'option'],
      ['pico-8-toolbox.cartImage', [{ filenamePattern: '*.p8.png' }], 'default']]);
  });
  it('activates for the languages of PICO-8-LS and in workspaces with carts', () => {
    assert.deepEqual(pkg.activationEvents, ['onLanguage:pico-8', 'onLanguage:pico-8-lua', 'workspaceContains:**/*.p8']);
  });
  it('puts Open Cart View in the title bar of a .p8 outside its cart view and of a .lua once active, then Run on any cart and on a .lua once active, the Export menu in both cart views and Show Code in the cart view of a .p8, in that order, puts Convert in the overflow of the cart view of a .p8.png and the comparison with a kept version in that of a .p8, Restore This Version in the title bar of the group whose active tab is a diff with a kept version, lists HTML, Binary, .p8.png for a .p8 only and Sprite Sheet in the Export menu in that order, and matches .lua in any case', () => {
    assert.deepEqual(pkg.contributes.menus['editor/title'].map((m: any) => [m.command ?? m.submenu, m.group, m.when]), [
      ['pico-8-toolbox.openCartView', 'navigation', `${P8} && activeCustomEditorId != pico-8-toolbox.cart`],
      ['pico-8-toolbox.openCartView', 'navigation', `${LUA} && pico-8-toolbox.active`],
      ['pico-8-toolbox.run', 'navigation@1', `${CART} || ${LUA} && pico-8-toolbox.active`],
      ['pico-8-toolbox.export', 'navigation@2', VIEWS],
      ['pico-8-toolbox.showCode', 'navigation@3', 'activeCustomEditorId == pico-8-toolbox.cart'],
      ['pico-8-toolbox.convert', '1_cart@1', 'activeCustomEditorId == pico-8-toolbox.cartImage'],
      ['pico-8-toolbox.compareKept', '1_cart@2', P8],
      ['pico-8-toolbox.restoreKept', 'navigation', 'pico-8-toolbox.keptDiff && activeEditor == workbench.editors.textDiffEditor']]);
    assert.deepEqual(pkg.contributes.menus['pico-8-toolbox.export'].map((m: any) => [m.command, m.when]), [
      ['pico-8-toolbox.exportHtml', undefined], ['pico-8-toolbox.exportBin', undefined],
      ['pico-8-toolbox.exportP8png', P8], ['pico-8-toolbox.exportSheet', undefined]]);
    // VS Code orders the items of a menu group by title unless each has an order.
    assert.deepEqual(pkg.contributes.menus['pico-8-toolbox.export'].map((m: any) => m.group), ['1_export@1', '1_export@2', '1_export@3', '1_export@4']);
    assert.deepEqual(matched(LUA), ['game.p8.lua', 'GAME.LUA']);
  });
  it('keeps Show in Cart View out of the command palette and offers Run and the exports there for a cart in the active editor, Convert only for a .p8.png, the .p8.png export only for a .p8 Show Code only in the cart view of a .p8 and the comparison with a kept version for a .p8, in any case, and keeps Restore This Version out of it', () => {
    assert.deepEqual(pkg.contributes.menus.commandPalette, [
      { command: 'pico-8-toolbox.showInCartView', when: 'false' },
      { command: 'pico-8-toolbox.run', when: CART },
      { command: 'pico-8-toolbox.convert', when: P8PNG },
      { command: 'pico-8-toolbox.exportHtml', when: CART },
      { command: 'pico-8-toolbox.exportBin', when: CART },
      { command: 'pico-8-toolbox.exportSheet', when: CART },
      { command: 'pico-8-toolbox.exportP8png', when: P8 },
      { command: 'pico-8-toolbox.showCode', when: 'activeCustomEditorId == pico-8-toolbox.cart' },
      { command: 'pico-8-toolbox.compareKept', when: P8 },
      { command: 'pico-8-toolbox.restoreKept', when: 'false' }]);
    assert.deepEqual([P8, P8PNG, CART].map(matched), [
      ['game.p8', 'GAME.P8'], ['game.p8.png', 'Game.P8.PNG'], ['game.p8', 'GAME.P8', 'game.p8.png', 'Game.P8.PNG']]);
  });
  it('takes a file for a .p8 or a .p8.png cart by the end of its path, in any case, as the when clauses of the menus do', () => {
    assert.deepEqual(NAMES.filter(name => cartFormat(name) === 'p8'), matched(P8));
    assert.deepEqual(NAMES.filter(name => cartFormat(name) === 'p8png'), matched(P8PNG));
    assert.deepEqual(['/c:/Carts/GAME.P8', '/carts/folder.p8/notes.txt', '/carts/art.P8.png'].map(cartFormat), ['p8', undefined, 'p8png']);
  });
  it('has a machine setting for the PICO-8 path and a Select PICO-8 command', () => {
    const setting = pkg.contributes.configuration.properties['pico-8-toolbox.pico8Path'];
    assert.deepEqual([setting.type, setting.default, setting.scope], ['string', '', 'machine']);
    assert.ok(pkg.contributes.commands.some((c: any) => c.command === 'pico-8-toolbox.selectPico8'));
  });
  it('offers Run in PICO-8 on .p8 and .p8.png files, Convert to .p8 on .p8.png files and Open Cart View and the comparison with a kept version on .p8 files in the explorer, in any case and not on folders', () => {
    assert.deepEqual(pkg.contributes.menus['explorer/context'].map((m: any) => [m.command, m.group, m.when]), [
      ['pico-8-toolbox.run', 'pico-8-toolbox@1', `${CART} && ${FILE}`],
      ['pico-8-toolbox.convert', 'pico-8-toolbox@2', `${P8PNG} && ${FILE}`],
      ['pico-8-toolbox.openCartView', 'pico-8-toolbox@3', `${P8} && ${FILE}`],
      ['pico-8-toolbox.compareKept', 'pico-8-toolbox@4', `${P8} && ${FILE}`]]);
  });
  it('names PICO-8-LS as the one member of its extension pack, so that the marketplace installs it along, and never depends on it, so that it can be turned off (m7 flow Call 13)', () => {
    const names = (field: unknown) => /pico-?8-ls/i.test(JSON.stringify(field ?? {}));
    assert.deepEqual([pkg.extensionPack, pkg.extensionDependencies, [pkg.dependencies, pkg.devDependencies].some(names)], [[PICO8_LS], undefined, false]);
  });
  // A developer whose own setting reads files as GBK, as is common for C++ projects on Chinese Windows, still reads and
  // writes a cart and its Lua files in UTF-8, as PICO-8 does; the defaults hold for the two languages of PICO-8-LS alone
  // (m7 flow Ruling 5).
  it('reads and writes the files of the languages of PICO-8-LS in UTF-8 by default, whatever encoding is set or guessed elsewhere', () => {
    const utf8 = { 'files.encoding': 'utf8', 'files.autoGuessEncoding': false };
    assert.deepStrictEqual(pkg.contributes.configurationDefaults, { '[pico-8]': utf8, '[pico-8-lua]': utf8 });
  });
  // VS Code merges it with PICO-8-LS's, so that the defaults above hold for a cart and a cart opened alone activates the
  // Toolbox without PICO-8-LS too (m7 flow Ruling 65).
  it('contributes the language of a .p8 with the id and the aliases of PICO-8-LS\'s, and no grammar', () => {
    assert.deepStrictEqual(pkg.contributes.languages, [{ id: 'pico-8', aliases: ['PICO-8', 'pico-8', 'PICO8', 'pico8'], extensions: ['.p8'] }]);
    assert.equal(pkg.contributes.grammars, undefined);
  });
  it('has an English and a Chinese text for every manifest string', () => {
    const used = [...JSON.stringify(pkg).matchAll(/"%([^%"]+)%"/g)].map(m => m[1]).sort();
    assert.deepEqual(Object.keys(nls).sort(), [...new Set(used)]);
    assert.deepEqual(Object.keys(nlsZh).sort(), Object.keys(nls).sort());
  });
  it('packages the manifest and its texts, the documents, the license and the notices of the bundled code, the bundles, the style sheet, the helper of the hidden desktop and the icon, and nothing else', async function () {
    this.timeout(10000);
    // The bundles exist once the extension is built, as it is before the package step lists the files.
    const bundles = ['dist/extension.js', 'dist/webview.js'].filter(file => fs.existsSync(repoFile(file)));
    const files = await listFiles({ cwd: repoFile(), packageManager: PackageManager.None });
    assert.deepEqual(files.sort(), [
      'package.json', 'package.nls.json', 'package.nls.zh-cn.json', 'l10n/bundle.l10n.zh-cn.json',
      'README.md', 'README.zh-CN.md', 'CHANGELOG.md', 'LICENSE', 'THIRD-PARTY-NOTICES.md',
      'media/cart.css', 'media/hidden-desktop.ps1', 'img/icon.png', ...bundles].sort());
  });
  it('carries the license notice of each runtime dependency, which esbuild bundles into the extension', () => {
    const lf = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const notices = lf(repoFile('THIRD-PARTY-NOTICES.md'));
    for (const name of Object.keys(pkg.dependencies)) {
      const { version } = JSON.parse(lf(repoFile('node_modules', name, 'package.json')));
      assert.ok(notices.includes(`\n## ${name} ${version}\n`), `${name} ${version} has no section`);
      assert.ok(notices.includes(lf(repoFile('node_modules', name, 'LICENSE'))), `${name} has no license text`);
    }
  });
});
