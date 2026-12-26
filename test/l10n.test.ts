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
      // An English message that needs two translations takes a comment, and VS Code looks it up as message/comment.
      assert.equal(/l10n\.t\(\s*(?!\s|'|\{ message: ')/.test(text), false, `${file}: l10n.t takes a single-quoted literal`);
      for (const m of text.matchAll(/l10n\.t\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(m[1].replace(/\\(.)/g, '$1'));
      for (const m of text.matchAll(/l10n\.t\(\{ message: '((?:[^'\\]|\\.)*)', comment: '((?:[^'\\]|\\.)*)' \}/g)) {
        keys.add(`${m[1]}/${m[2]}`.replace(/\\(.)/g, '$1'));
      }
    }
    assert.deepEqual(Object.keys(bundleZh).sort(), [...keys].sort());
  });
  it('keys a message with a comment apart from the same message without one', () => {
    assert.deepEqual(['{0} × {1} cells', '{0} × {1} cells/result'].map(key => bundleZh[key]), ['{0} × {1} 格', '共 {0} × {1} 格']);
    assert.deepEqual(['also updated: {0}', 'also updated: {0}/sound, memory', 'also updated: {0}/sound, code', 'also updated: {0}/music, code'].map(key => bundleZh[key]),
      ['已同时更新{0}的精灵编号', '已同时更新{0} 中的音效编号', '已同时更新{0}的音效编号', '已同时更新{0}的模式编号']);
  });
  it('names the sound that a paste reused as reused, in the Chinese it had', () => {
    assert.deepEqual(['reused instrument: SFX {0}', 'reused instruments: SFX {0}', 'reused SFX {0}'].map(key => bundleZh[key]),
      ['复用乐器音效 {0}', '复用乐器音效 {0}', '复用音效 {0}']);
  });
  it('separates list items with the Chinese enumeration comma', () => {
    assert.equal(bundleZh[', '], '、');
  });
  // The rows of the String table of the import from an image, English and Chinese, that its tasks have built.
  it('gives the Chinese of the import\'s strings as the String table has it', () => {
    const rows: [string, string][] = [
      ['The image cannot be read', '无法读取该图片'],
      ['The image is larger than 4096 × 4096 pixels', '图片超过 4096 × 4096 像素'],
      ['The image file is larger than 16 MB', '图片文件超过 16 MB'],
      ['Images', '图片'],
      ['Copied 1 sprite from the image', '已从图片复制 {0} 个精灵'],
      ['Copied {0} sprites from the image', '已从图片复制 {0} 个精灵'],
      ['{0}: 1 sprite from pixel {1}, {2}', '{0}：自像素 {1}，{2} 起的 1 个精灵'],
      ['{0}: {1} × {2} sprites from pixel {3}, {4}', '{0}：自像素 {3}，{4} 起的 {1} × {2} 个精灵'],
      ['1 sprite', '1 个精灵'],
      ['Import from Image', '从图片导入'],
      ['Choose Image…', '选择图片…'],
      ['PNG, GIF and BMP images.', '支持 PNG、GIF 和 BMP 格式的图片。'],
      ['Resample', '重新采样'],
      ['1/{0}', '1/{0}'],
      ['Every {0} × {0} pixels of the image make 1 pixel', '图片中每 {0} × {0} 个像素合并为 1 个像素'],
      ['Snap to the 8-Pixel Grid', '吸附到 8 像素网格'],
      ['Show in the Cart\'s Palette', '按卡带的调色板显示'],
      // The rows of task 6 whose English is new.
      ['{0}: {1} × {2} pixels', '{0}：{1} × {2} 像素'],
      ['resampled 1/{0}: {1} × {2} pixels', '按 1/{0} 重新采样后为 {1} × {2} 像素'],
      ['all pixels are transparent', '所选像素均为透明'],
      // The strings of Colour Mapping (import fixes brief 1, m6 brief 9).
      ['Colour Mapping', '颜色映射'],
      ['Colour Mapping: {0}', '颜色映射：{0}'],
      ['PICO-8 (as PICO-8\'s own import)', 'PICO-8（与 PICO-8 自带的导入相同）'],
      ['CIEDE2000 (by perceived colour difference)', 'CIEDE2000（按人眼感知的色差）'],
      ['Reset to Automatic', '恢复自动映射'],
      ['{0}, set by hand', '{0}，手动指定'],
      // The labels of the two strips of an image's colours (m6 design 3.2).
      ['Image', '原图'],
      ['Mapped', '映射后'],
      // The colour that the transparent pixels of a selection take (m6 Call 14).
      ['transparent pixels become colour {0}', '透明像素记为颜色 {0}'],
    ];
    assert.deepStrictEqual(rows.map(([english]) => bundleZh[english]), rows.map(([, chinese]) => chinese));
  });
  // A key in quotes does not count, since the same words name message types, icons, classes and tabs in these files.
  it('uses every webview string by name in the webview or in describe.ts', () => {
    const texts = [...sourceFiles(path.join('src', 'webview')), repoFile('src', 'view', 'describe.ts')].map(file => fs.readFileSync(file, 'utf8'));
    const used = (key: string) => texts.some(text => new RegExp(`\\bstrings\\.${key}\\b`).test(text));
    assert.deepEqual(Object.keys(webviewStrings()).filter(key => !used(key)), []);
  });
  it('gives the Chinese of the palette\'s strings as the String table has it', () => {
    const rows: [string, string][] = [
      ['Palette', '调色板'],
      ['Current Palette', '当前调色板'],
      ['Standard Colours', '标准颜色'],
      ['Hidden Colours', '隐藏颜色'],
      ['Colour {0} ({1})', '颜色 {0}（{1}）'],
      ['Colour {0} shown as colour {1} ({2})', '颜色 {0} 显示为颜色 {1}（{2}）'],
      ['Sprite sheet: no room to show it', '精灵表：空间不足，未显示'],
      ['Apply All', '全部应用'],
      ['Set the current palette to colours 0–15', '将当前调色板设为颜色 0–15'],
      ['Set the current palette to colours 128–143', '将当前调色板设为颜色 128–143'],
      ['used on the sprite sheet', '精灵表中使用了此颜色'],
      ['not used on the sprite sheet', '精灵表中未使用此颜色'],
      ['set in {0}, line {1}', '在 {0} 第 {1} 行设置'],
      ['the code sets colour {0} in {1}, line {2}', '代码在 {1} 第 {2} 行将其设为颜色 {0}'],
      ['no pal call sets this colour', '没有设置此颜色的 pal 调用'],
      ['Select a colour of the current palette first', '请先在当前调色板中选择要更改的颜色'],
      ['Set by the code', '由代码设置'],
      ['No pal call in the code sets the display palette.', '代码中没有设置显示调色板的 pal 调用。'],
      ['The display palette that the code sets cannot be read.', '无法读取代码设置的显示调色板。'],
      ['Reading the palette from the code needs PICO-8-LS 0.8.4 or later.', '从代码读取调色板需要 PICO-8-LS 0.8.4 或更高版本。'],
      ['Differs from the code.', '与代码不同。'],
      ['Revert', '恢复'],
      ['Show the palette that the code sets', '恢复为代码设置的调色板'],
      ['Show the standard palette', '恢复为标准调色板'],
      ['Write to Code', '写入代码'],
      ['Copy pal Call', '复制 pal 调用'],
      ['Make Transparent', '设为透明'],
      ['Make Opaque', '设为不透明'],
      ['transparent when drawn', '绘制时透明'],
      ['made transparent in {0}, line {1}', '在 {0} 第 {1} 行设为透明'],
      ['made opaque in {0}, line {1}', '在 {0} 第 {1} 行设为不透明'],
      ['Copy palt Call', '复制 palt 调用'],
      ['The transparent colours that the code sets cannot be read.', '无法读取代码设置的透明色。'],
      ['Show Transparency', '显示透明色'],
      ['Preset {0}', '预设 {0}'],
      ['Save Current Palette', '保存当前调色板'],
      ['Replace with Current Palette', '用当前调色板替换'],
      ['Wrote the palette to {0}, line {1}', '已将调色板写入 {0} 第 {1} 行'],
      ['Copied the call', '已复制调用'],
      ['Saved the current palette to Preset {0}', '已将当前调色板保存到预设 {0}'],
      ['Replaced Preset {0} with the current palette', '已用当前调色板替换预设 {0}'],
      ['Cleared Preset {0}', '已清空预设 {0}'],
      ['the code to replace in {0}, from line {1}, holds a section header line', '{0} 第 {1} 行起待替换的代码中包含段标题行'],
    ];
    assert.deepEqual(rows.map(([english]) => bundleZh[english]), rows.map(([, chinese]) => chinese));
  });
  // Line 3 of the info bar names the file and the line where the code sets a selected colour, so the last line of the
  // Palette panel names neither (import fixes brief 2).
  it('words the last line of the palette set by the code without a file or a line', () => {
    assert.equal(webviewStrings().setByCode, 'Set by the code');
    assert.equal(bundleZh['Set by the code: {0}, line {1}'], undefined);
  });
  it('gives the Chinese of the strings of Add Font as the String table has them (m7, m7 flow)', () => {
    const rows: [string, string][] = [
      ['added #include to {0}', '已在 {0} 加入 #include'],
      ['Fonts', '字体'],
      ['Add Font', '添加字体'],
      ['This font format cannot be read', '无法读取这种格式的字体'],
      ['The font is not a pixel font', '该字体不是像素字体'],
      ['The font\'s line is higher than 16 pixels', '字体的行高超过 16 像素'],
      ['The font file is larger than 64 MB', '字体文件超过 64 MB'],
      ['The font file cannot be read', '无法读取字体文件'],
    ];
    assert.deepStrictEqual(rows.map(([english]) => bundleZh[english]), rows.map(([, chinese]) => chinese));
  });
  it('gives the Chinese of the strings of the Text page as the String table has them (m7, m7 flow, m7 room)', () => {
    const rows: [string, string][] = [
      ['Text', '文字'],
      ['Add Font…', '添加字体…'],
      ['No font', '无字体'],
      ['Default', '默认'],
      ['{0} px', '{0} 像素'],
      ['PICO-8\'s font', 'PICO-8 的字体'],
      ['Add a pixel font to print Chinese, Japanese and other text', '添加像素字体后，print 可直接显示中文等文字'],
      ['Get a Pixel Font', '获取像素字体'],
      ['room for about {0} more characters of text', '还可写约 {0} 字'],
      ['{0} tokens', '{0} 个标记'],
      ['included in {0}, line {1}', '在 {0} 第 {1} 行包含'],
      ['{0} bytes', '{0} 字节'],
      ['only the characters written after {0}', '仅包含写在 {0} 之后的字符'],
      ['Only the Characters Written After {0}', '仅包含写在 {0} 之后的字符'],
      ['not in the font: {0}', '字体中缺少：{0}'],
      ['The font file cannot be found', '找不到字体文件'],
      ['Set as Default Font', '设为默认字体'],
      ['Remove Font', '移除字体'],
      ['Code', '代码'],
      ['Shared', '共享内存'],
    ];
    assert.deepStrictEqual(rows.map(([english]) => bundleZh[english]), rows.map(([, chinese]) => chinese));
  });
  it('gives the Chinese of the new strings of the Text page as the String table has them (m7 flow)', () => {
    const rows: [string, string][] = [
      ['Added the font', '已添加字体'],
      ['Removed the font', '已移除字体'],
      ['removed the #include from {0}', '已从 {0} 移除 #include'],
      ['The font file {0} cannot be found', '找不到字体文件 {0}'],
      ['{0} bytes over the cart\'s capacity', '超出卡带容量 {0} 字节'],
    ];
    assert.deepStrictEqual(rows.map(([english]) => bundleZh[english]), rows.map(([, chinese]) => chinese));
  });
  it('gives the Chinese of the strings of the token bar and the over line as the String table has them (m7 review), and of an export of several carts', () => {
    const rows: [string, string][] = [
      ['Tokens', '标记'],
      ['{0} tokens over PICO-8\'s limit', '超出标记上限 {0} 个'],
      ['{0} characters over PICO-8\'s limit', '超出字符上限 {0} 个'],
      ['{0} bytes over the cart\'s capacity', '超出卡带容量 {0} 字节'],
      ['The text does not fit in one cart, so the game cannot be exported to .p8.png. HTML and binary exports can hold several carts.',
        '文字超出单个卡带的容量，无法导出为 .p8.png。HTML 和可执行文件可以包含多个卡带。'],
      ['The code of {0} is over PICO-8\'s limit of 65,535 characters, so it cannot be exported.', '{0} 的代码超过 PICO-8 的上限 65,535 个字符，无法导出。'],
      ['Exported {0}, which includes {1}.', '已导出 {0}，其中包含 {1}。'],
      ['Exported {0}. The game also reads {1}, but a .p8.png holds only one cart.', '已导出 {0}。游戏还会读取 {1}，但 .p8.png 只能包含一个卡带。'],
      ['{0} and {1} more carts', '{0} 以及另外 {1} 个卡带'],
    ];
    assert.deepStrictEqual(rows.map(([english]) => bundleZh[english]), rows.map(([, chinese]) => chinese));
  });
  it('gives the Chinese of the strings of the text files and of a text over one cart as the String table has them (m8 carts)', () => {
    const rows: [string, string][] = [
      ['Add Text File…', '添加文本文件…'],
      ['Add Text File', '添加文本文件'],
      ['Text files', '文本文件'],
      ['Remove', '移除'],
      ['{0} more', '另有 {0} 个'],
      ['{0} cannot be found', '找不到文本文件 {0}'],
      ['{0} cannot be read', '无法读取文本文件 {0}'],
      ['{0} cannot be read as UTF-8', '文本文件 {0} 的编码不是 UTF-8'],
      ['Added the text file {0}', '已添加文本文件 {0}'],
      ['Added {0} text files', '已添加 {0} 个文本文件'],
      ['Removed the text file {0}', '已移除文本文件 {0}'],
      ['{0} bytes over one cart\'s capacity, too large for .p8.png', '超出单个卡带 {0} 字节，无法导出 .p8.png'],
      ['{0} characters over one cart\'s limit, too long for .p8.png', '超出单个卡带的字符上限 {0} 个，无法导出 .p8.png'],
    ];
    assert.deepStrictEqual(rows.map(([english]) => bundleZh[english]), rows.map(([, chinese]) => chinese));
  });
  it('gives formal Chinese for the words the user named', () => {
    assert.equal(bundleZh['Song at pattern {0}'], '起始于模式 {0} 的歌曲');
    assert.equal(bundleZh['Songs'], '歌曲');
    assert.equal(bundleZh['No selection'], '未选择');
    assert.equal(bundleZh['instruments SFX {0}'], '以音效 {0} 为乐器');
  });
});
