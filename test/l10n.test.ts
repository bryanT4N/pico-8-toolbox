// The stub goes first, so that the strings below find it in place of the vscode module.
import './vscodeStub';
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { webviewStrings } from '../src/view/strings';
import { repoFile } from './helpers';

const bundleZh = JSON.parse(fs.readFileSync(repoFile('l10n', 'bundle.l10n.zh-cn.json'), 'utf8'));

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(repoFile(dir), { withFileTypes: true }).flatMap(entry => {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(relative);
    return entry.name.endsWith('.ts') ? [repoFile(relative)] : [];
  });
}

describe('runtime strings', () => {
  it('translates every runtime string into Chinese, and only those', () => {
    const keys = new Set<string>();
    for (const file of sourceFiles('src')) {
      const text = fs.readFileSync(file, 'utf8');
      assert.equal(/l10n\.t\(\s*[^'\s]/.test(text), false, `${file}: l10n.t takes a single-quoted literal`);
      for (const m of text.matchAll(/l10n\.t\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(m[1].replace(/\\(.)/g, '$1'));
    }
    assert.deepEqual(Object.keys(bundleZh).sort(), [...keys].sort());
  });
  it('separates list items with the Chinese enumeration comma', () => {
    assert.equal(bundleZh[', '], '、');
  });
  // A key in quotes does not count, since the same words name message types, icons, classes and tabs in these files.
  it('uses every webview string by name in the webview or in describe.ts', () => {
    const texts = [...sourceFiles(path.join('src', 'webview')), repoFile('src', 'view', 'describe.ts')].map(file => fs.readFileSync(file, 'utf8'));
    const used = (key: string) => texts.some(text => new RegExp(`\\bstrings\\.${key}\\b`).test(text));
    assert.deepEqual(Object.keys(webviewStrings()).filter(key => !used(key)), []);
  });
  it('gives formal Chinese for the words the user named', () => {
    assert.equal(bundleZh['Song at pattern {0}'], '起始于模式 {0} 的歌曲');
    assert.equal(bundleZh['Songs'], '歌曲');
    assert.equal(bundleZh['No selection'], '未选择');
    assert.equal(bundleZh['instruments SFX {0}'], '以音效 {0} 为乐器');
  });
});
