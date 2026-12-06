// The stub goes first, so that the strings below find it in place of the vscode module.
import { translated } from './vscodeStub';
import * as assert from 'assert';
import * as fs from 'fs';
import type { ArtClip, CopyRefusal } from '../src/art/clip';
import type { Answers } from '../src/art/operate';
import type { ArtDone, ArtStop } from '../src/art/stops';
import type { Rect } from '../src/art/target';
import type { SharedRegion } from '../src/cart/cart';
import { blankMemory } from '../src/cart/memory';
import type { Action } from '../src/cart/refusal';
import { wordArtResult } from '../src/view/artResults';
import type { ArtWords } from '../src/view/artResults';
import { partText } from '../src/view/describe';
import type { InfoPart, InfoTarget } from '../src/view/describe';
import type { EditTab, OperationResult } from '../src/view/protocol';
import type { CodeNote, ResultStrings } from '../src/view/results';
import { resultStrings } from '../src/view/strings';
import { range, repoFile } from './helpers';

const en = resultStrings();
const zh = translated(JSON.parse(fs.readFileSync(repoFile('l10n', 'bundle.l10n.zh-cn.json'), 'utf8')), resultStrings);

const lines = (r: OperationResult, strings: ResultStrings) => [
  r.summary + (r.call ? ' ' + r.call : ''),
  r.changed.map(part => partText(part, strings)).join(' · '),
  r.notes.map(part => partText(part, strings)).join(' · '),
];

// The result in both languages, which differ only in their words.
function says(words: ArtWords, english: string[], chinese: string[], shared: SharedRegion = 'sprites'): OperationResult {
  const r = { en: wordArtResult(7, words, shared, en), zh: wordArtResult(7, words, shared, zh) };
  assert.deepStrictEqual(lines(r.en, en), english);
  assert.deepStrictEqual(lines(r.zh, zh), chinese);
  return r.en;
}

const MEMORY = blankMemory();
const SRC = 'file:///carts/source.p8';

// The code was read in full and has no sprite call with an argument that is not a number.
const CHECKED: CodeNote = { kind: 'checked', edits: [], unnumbered: 0, partial: false };

const same = (numbers: number[]): [number, number][] => numbers.map(n => [n, n]);
const shifted = (numbers: number[], by: number): [number, number][] => numbers.map(n => [n, n + by]);

const sprites = (numbers: number[], rect: Rect): ArtClip => ({ kind: 'sprites', uri: SRC, file: 'source.p8', memory: MEMORY, rect, sprites: numbers });
const cells = (values: number[], rect: Rect): ArtClip => ({ kind: 'map', uri: SRC, file: 'source.p8', memory: MEMORY, rect, values });

// A block of sprites, at its place, or placed one by one without at.
function block(at: number | undefined, w: number, h: number, mapping: [number, number][], added: number[], reused: number[] = []): ArtDone {
  return { kind: 'sprites', memory: MEMORY, ...(at === undefined ? {} : { at }), w, h, mapping, added, reused };
}

function region(rect: Rect, mapping: [number, number][], added: number[], reused: number[], overwritten = 0, scattered = false): ArtDone {
  return { kind: 'region', memory: MEMORY, rect, mapping, added, reused, overwritten, scattered };
}

function replacedSprites(at: number, w: number, h: number, changed: Pick<Extract<ArtDone, { kind: 'spritesReplaced' }>, 'cleared' | 'changed' | 'flags' | 'cells'>): ArtDone {
  return { kind: 'spritesReplaced', memory: MEMORY, at, w, h, ...changed };
}

const done = (what: ArtDone, more: Partial<Extract<ArtWords, { kind: 'done' }>> = {}): ArtWords =>
  ({ kind: 'done', action: 'paste', done: what, uses: 0, code: CHECKED, ...more });

type Moved = Extract<ArtDone, { kind: 'spritesMoved' }>;

// A move of the block rect to sprite to, which is no swap and found no map cell unless more says.
const moved = (rect: Rect, to: number, more: Partial<Pick<Moved, 'swapped' | 'cells' | 'followed'>> = {}): ArtDone =>
  ({ kind: 'spritesMoved', memory: MEMORY, rect, to, swapped: false, cells: 0, followed: true, ...more });
const move = (what: ArtDone, more: Partial<Extract<ArtWords, { kind: 'done' }>> = {}): ArtWords => done(what, { action: 'move', ...more });

// Sprites 32, 33, 48 and 49, and sprite 5 alone.
const BLOCK_32: Rect = { x: 0, y: 2, w: 2, h: 2 };
const SPRITE_5: Rect = { x: 5, y: 0, w: 1, h: 1 };

// The code was read in full, and the move rewrote two literals in it.
const GAME = 'file:///carts/game.p8';
const TWO_EDITS: CodeNote = {
  kind: 'checked',
  edits: [{ file: GAME, range: range(3, 4, 6), text: '36' }, { file: GAME, range: range(5, 5, 7), text: '37' }],
  unnumbered: 0,
  partial: false,
};

const stopped = (stop: ArtStop | CopyRefusal, more: { action?: Action; tab?: EditTab; options?: Answers[] } = {}): ArtWords =>
  ({ kind: 'stopped', tab: more.tab ?? 'sprites', action: more.action ?? 'paste', stop, options: more.options ?? [] });

function listPart(part: InfoPart | undefined): Extract<InfoPart, { kind: 'list' }> {
  return part?.kind === 'list' ? part : assert.fail('not a list: ' + JSON.stringify(part));
}

const targets = (part: InfoPart | undefined): (InfoTarget | undefined)[] => listPart(part).items.map(item => item.target);
const run = (sprite: number, w: number): InfoTarget => ({ tab: 'sprites', sprite, w, h: 1 });

// The sprites and the values of the region of design 2.6 and 7.6: its cells name 13 sprites, of which the target has 1,
// 16–18 and 26, equal, on the same numbers.
const VALUES = [1, 3, 16, 17, 18, 25, 26, 32, 33, 34, 35, 48, 49];
const ADDED = [3, 25, 32, 33, 34, 35, 48, 49];
const REUSED = [1, 16, 17, 18, 26];
const AT_16_0 = { x: 16, y: 0, w: 16, h: 16 };
const AT_4_6 = { x: 4, y: 6, w: 16, h: 16 };

describe('the words of the results of sprites and map', () => {
  it('words a copy', () => {
    const block4 = says({ kind: 'copied', clip: sprites([32, 33, 48, 49], { x: 0, y: 2, w: 2, h: 2 }) },
      ['Copied 4 sprites', 'pixels and flags of sprites 32–33, 48–49', ''], ['已复制 4 个精灵', '精灵 32–33、48–49 的像素和标志', '']);
    assert.deepStrictEqual([block4.id, block4.tab, block4.outcome, block4.undo, block4.call, 'select' in block4], [7, 'sprites', 'done', false, undefined, false]);
    says({ kind: 'copied', clip: sprites([32], { x: 0, y: 2, w: 1, h: 1 }) }, ['Copied sprite 32', 'pixels and flags of sprite 32', ''],
      ['已复制精灵 32', '精灵 32 的像素和标志', '']);
    const map = says({ kind: 'copied', clip: cells(VALUES, AT_16_0) }, ['Copied the map region', '16 × 16 cells, with the 13 sprites they use', ''],
      ['已复制地图区域', '共 16 × 16 格，另含所用的 13 个精灵', '']);
    assert.deepStrictEqual([map.tab, map.outcome, map.undo, 'select' in map], ['map', 'done', false, false]);
    says({ kind: 'copied', clip: cells([5], { x: 0, y: 0, w: 4, h: 2 }) }, ['Copied the map region', '4 × 2 cells, with the sprite they use', ''],
      ['已复制地图区域', '共 4 × 2 格，另含所用的 1 个精灵', '']);
  });

  it('words a paste of sprites', () => {
    const r = says(done(block(32, 2, 2, same([32, 33, 48, 49]), [32, 33, 48, 49])),
      ['Pasted spr(32, x, y, 2, 2)', 'added sprites 32–33, 48–49', 'same numbers as in the source cart'],
      ['已粘贴 spr(32, x, y, 2, 2)', '新增精灵 32–33、48–49', '编号与来源卡带一致']);
    assert.deepStrictEqual([r.tab, r.outcome, r.undo, r.call], ['sprites', 'done', true, 'spr(32, x, y, 2, 2)']);
    says(done(block(34, 2, 2, shifted([32, 33, 48, 49], 2), [34, 35, 50, 51])),
      ['Pasted spr(34, x, y, 2, 2)', 'added sprites 34–35, 50–51', 'renumbered: sprite 32 → 34 (each number plus 2)'],
      ['已粘贴 spr(34, x, y, 2, 2)', '新增精灵 34–35、50–51', '编号变更：精灵 32 → 34（各编号加 2）']);
    says(done(block(32, 2, 2, shifted([34, 35, 50, 51], -2), [32, 33, 48, 49])),
      ['Pasted spr(32, x, y, 2, 2)', 'added sprites 32–33, 48–49', 'renumbered: sprite 34 → 32 (each number minus 2)'],
      ['已粘贴 spr(32, x, y, 2, 2)', '新增精灵 32–33、48–49', '编号变更：精灵 34 → 32（各编号减 2）']);
    says(done(block(40, 1, 1, same([40]), [40])), ['Pasted spr(40, x, y)', 'added sprite 40', 'same numbers as in the source cart'],
      ['已粘贴 spr(40, x, y)', '新增精灵 40', '编号与来源卡带一致']);
    // Sprite 9 of the target is taken, and the copy of sprite 9 went to sprite 1: one number moved, which line 3 names
    // without a shift.
    says(done(block(1, 1, 1, [[9, 1]], [1])), ['Pasted spr(1, x, y)', 'added sprite 1', 'renumbered: sprite 9 → 1'],
      ['已粘贴 spr(1, x, y)', '新增精灵 1', '编号变更：精灵 9 → 1']);
    // Sprite 33 of the target is equal to the copy's.
    says(done(block(32, 2, 2, same([32, 33, 48, 49]), [32, 48, 49], [33])),
      ['Pasted spr(32, x, y, 2, 2)', 'added sprites 32, 48–49 · reused sprite 33', 'same numbers as in the source cart'],
      ['已粘贴 spr(32, x, y, 2, 2)', '新增精灵 32、48–49 · 复用精灵 33', '编号与来源卡带一致']);

    // One by one has no call, and line 3 lists each sprite.
    const scattered = says(done(block(undefined, 2, 2, [[32, 9], [33, 20], [48, 37], [49, 54]], [9, 20, 37, 54])),
      ['Pasted 4 sprites', 'added sprites 9, 20, 37, 54', 'renumbered: sprite 32 → 9 · 33 → 20 · 48 → 37 · 49 → 54'],
      ['已粘贴 4 个精灵', '新增精灵 9、20、37、54', '编号变更：精灵 32 → 9 · 33 → 20 · 48 → 37 · 49 → 54']);
    assert.deepStrictEqual([scattered.call, scattered.undo], [undefined, true]);
    // The copy is 2 × 1 with one sprite empty.
    says(done(block(undefined, 2, 1, [[33, 9]], [9])), ['Pasted 1 sprite', 'added sprite 9', 'renumbered: sprite 33 → 9'],
      ['已粘贴 1 个精灵', '新增精灵 9', '编号变更：精灵 33 → 9']);
    // Runs that moved together are one part each; after one by one even a shift that they share is not a shift of the
    // block, and a sprite that landed on its own number is listed with the others.
    says(done(block(undefined, 2, 2, [[32, 40], [33, 41], [48, 60]], [40, 41, 60])),
      ['Pasted 3 sprites', 'added sprites 40–41, 60', 'renumbered: sprites 32–33 → 40–41 · 48 → 60'],
      ['已粘贴 3 个精灵', '新增精灵 40–41、60', '编号变更：精灵 32–33 → 40–41 · 48 → 60']);
    says(done(block(undefined, 2, 1, [[32, 9], [33, 10]], [9, 10])), ['Pasted 2 sprites', 'added sprites 9–10', 'renumbered: sprites 32–33 → 9–10'],
      ['已粘贴 2 个精灵', '新增精灵 9–10', '编号变更：精灵 32–33 → 9–10']);
    says(done(block(undefined, 2, 2, [[32, 9], [33, 33], [48, 37]], [9, 33, 37])),
      ['Pasted 3 sprites', 'added sprites 9, 33, 37', 'renumbered: sprite 32 → 9 · 33 → 33 · 48 → 37'],
      ['已粘贴 3 个精灵', '新增精灵 9、33、37', '编号变更：精灵 32 → 9 · 33 → 33 · 48 → 37']);
  });

  it('words an equal block', () => {
    const r = says(done(block(34, 2, 2, shifted([32, 33, 48, 49], 2), [], [34, 35, 50, 51])),
      ['Already here spr(34, x, y, 2, 2)', 'sprites 34–35, 50–51 are the same as the copy; nothing changed', 'renumbered: sprite 32 → 34 (each number plus 2)'],
      ['已有相同的精灵 spr(34, x, y, 2, 2)', '精灵 34–35、50–51 与复制的内容相同，未作修改', '编号变更：精灵 32 → 34（各编号加 2）']);
    assert.deepStrictEqual([r.tab, r.outcome, r.undo, r.select], ['sprites', 'done', false, { tab: 'sprites', rect: { x: 2, y: 2, w: 2, h: 2 } }]);
    says(done(block(40, 1, 1, same([40]), [], [40])),
      ['Already here spr(40, x, y)', 'sprite 40 is the same as the copy; nothing changed', 'same numbers as in the source cart'],
      ['已有相同的精灵 spr(40, x, y)', '精灵 40 与复制的内容相同，未作修改', '编号与来源卡带一致']);
    // A replace that changes nothing answers as a paste that found an equal block (Call 12).
    const unchanged = says(done(block(32, 2, 2, same([32, 33, 48, 49]), [], [32, 33, 48, 49]), { action: 'replace' }),
      ['Already here spr(32, x, y, 2, 2)', 'sprites 32–33, 48–49 are the same as the copy; nothing changed', 'same numbers as in the source cart'],
      ['已有相同的精灵 spr(32, x, y, 2, 2)', '精灵 32–33、48–49 与复制的内容相同，未作修改', '编号与来源卡带一致']);
    assert.equal(unchanged.undo, false);
  });

  it('words a paste of a region', () => {
    const r = says(done(region(AT_16_0, same(VALUES), ADDED, REUSED)),
      ['Pasted map(16, 0, x, y, 16, 16)', 'added sprites 3, 25, 32–35, 48–49 · reused sprites 1, 16–18, 26', 'same numbers as in the source cart'],
      ['已粘贴 map(16, 0, x, y, 16, 16)', '新增精灵 3、25、32–35、48–49 · 复用精灵 1、16–18、26', '编号与来源卡带一致']);
    assert.deepStrictEqual([r.tab, r.outcome, r.undo, r.call], ['map', 'done', true, 'map(16, 0, x, y, 16, 16)']);
    // The group moved by 32, and the sprites that kept their numbers are not in line 3.
    const moved = VALUES.map((v): [number, number] => [v, ADDED.includes(v) ? v + 32 : v]);
    says(done(region(AT_16_0, moved, ADDED.map(v => v + 32), REUSED)),
      ['Pasted map(16, 0, x, y, 16, 16)', 'added sprites 35, 57, 64–67, 80–81 · reused sprites 1, 16–18, 26', 'renumbered: sprite 3 → 35 (each number plus 32)'],
      ['已粘贴 map(16, 0, x, y, 16, 16)', '新增精灵 35、57、64–67、80–81 · 复用精灵 1、16–18、26', '编号变更：精灵 3 → 35（各编号加 32）']);
    // Sprites 32 and 33 of the target are equal to the copy's and sprite 3 is taken, so that only 3 moved: a shift would
    // read as if 32 and 33 had moved too.
    says(done(region({ x: 4, y: 6, w: 3, h: 1 }, [[3, 1], [32, 32], [33, 33]], [1], [32, 33])),
      ['Pasted map(4, 6, x, y, 3, 1)', 'added sprite 1 · reused sprites 32–33', 'renumbered: sprite 3 → 1'],
      ['已粘贴 map(4, 6, x, y, 3, 1)', '新增精灵 1 · 复用精灵 32–33', '编号变更：精灵 3 → 1']);
    // One by one lists each sprite that it renumbered, even where they moved by one amount.
    says(done(region(AT_16_0, [[1, 1], [3, 9], [25, 31]], [9, 31], [1], 0, true)),
      ['Pasted map(16, 0, x, y, 16, 16)', 'added sprites 9, 31 · reused sprite 1', 'renumbered: sprite 3 → 9 · 25 → 31'],
      ['已粘贴 map(16, 0, x, y, 16, 16)', '新增精灵 9、31 · 复用精灵 1', '编号变更：精灵 3 → 9 · 25 → 31']);
    // A use set by a button comes first.
    says(done(region(AT_16_0, same(VALUES), ADDED, REUSED), { setUse: 'sprites' }),
      ['Pasted map(16, 0, x, y, 16, 16)', 'shared memory set to Sprites · added sprites 3, 25, 32–35, 48–49 · reused sprites 1, 16–18, 26', 'same numbers as in the source cart'],
      ['已粘贴 map(16, 0, x, y, 16, 16)', '共享内存已设为“精灵” · 新增精灵 3、25、32–35、48–49 · 复用精灵 1、16–18、26', '编号与来源卡带一致']);
    says(done(region(AT_16_0, same([1]), [], [1]), { setUse: 'map' }),
      ['Pasted map(16, 0, x, y, 16, 16)', 'shared memory set to Map · reused sprite 1', 'same numbers as in the source cart'],
      ['已粘贴 map(16, 0, x, y, 16, 16)', '共享内存已设为“地图” · 复用精灵 1', '编号与来源卡带一致'], 'map');
  });

  it('words a replace', () => {
    const r = says(done(region(AT_4_6, same(VALUES), ADDED, REUSED, 66), { action: 'replace' }),
      ['Replaced map(4, 6, x, y, 16, 16)', 'added sprites 3, 25, 32–35, 48–49 · reused sprites 1, 16–18, 26', 'same numbers as in the source cart · over 66 cells that had content'],
      ['已替换 map(4, 6, x, y, 16, 16)', '新增精灵 3、25、32–35、48–49 · 复用精灵 1、16–18、26', '编号与来源卡带一致 · 覆盖 66 格原有内容']);
    assert.deepStrictEqual([r.tab, r.outcome, r.undo], ['map', 'done', true]);
    says(done(region(AT_4_6, same(VALUES), ADDED, REUSED, 0), { action: 'replace' }),
      ['Replaced map(4, 6, x, y, 16, 16)', 'added sprites 3, 25, 32–35, 48–49 · reused sprites 1, 16–18, 26', 'same numbers as in the source cart'],
      ['已替换 map(4, 6, x, y, 16, 16)', '新增精灵 3、25、32–35、48–49 · 复用精灵 1、16–18、26', '编号与来源卡带一致']);
    says(done(region(AT_4_6, same(VALUES), ADDED, REUSED, 1), { action: 'replace' }),
      ['Replaced map(4, 6, x, y, 16, 16)', 'added sprites 3, 25, 32–35, 48–49 · reused sprites 1, 16–18, 26', 'same numbers as in the source cart · over 1 cell that had content'],
      ['已替换 map(4, 6, x, y, 16, 16)', '新增精灵 3、25、32–35、48–49 · 复用精灵 1、16–18、26', '编号与来源卡带一致 · 覆盖 1 格原有内容']);

    const changed = says(done(replacedSprites(32, 2, 2, { cleared: [], changed: [32, 33, 48, 49], flags: 0, cells: 8 }), { action: 'replace', uses: 2 }),
      ['Replaced spr(32, x, y, 2, 2)', 'changed sprites 32–33, 48–49', 'affected: 8 map cells · 2 places in code'],
      ['已替换 spr(32, x, y, 2, 2)', '更改精灵 32–33、48–49', '受影响：地图中 8 格 · 代码中 2 处']);
    assert.deepStrictEqual([changed.tab, changed.outcome, changed.undo], ['sprites', 'done', true]);
    assert.deepStrictEqual(changed.notes[1], { kind: 'code', text: '2 places in code', id: 7 });
    // Sprites 13–15 of the replaced rows are empty in the copy.
    says(done(replacedSprites(0, 16, 4, { cleared: [13, 14, 15], changed: [32, 33, 48, 49], flags: 2, cells: 8 }), { action: 'replace', uses: 2 }),
      ['Replaced spr(0, x, y, 16, 4)', 'cleared sprites 13–15 · changed sprites 32–33, 48–49 · the flags of 2 sprites changed', 'affected: 8 map cells · 2 places in code'],
      ['已替换 spr(0, x, y, 16, 4)', '清空精灵 13–15 · 更改精灵 32–33、48–49 · 2 个精灵的标志有变更', '受影响：地图中 8 格 · 代码中 2 处']);
    const inCode = says(done(replacedSprites(32, 2, 1, { cleared: [32], changed: [33], flags: 1, cells: 0 }), { action: 'replace', uses: 1 }),
      ['Replaced spr(32, x, y, 2, 1)', 'cleared sprite 32 · changed sprite 33 · the flags of 1 sprite changed', 'affected: 1 place in code'],
      ['已替换 spr(32, x, y, 2, 1)', '清空精灵 32 · 更改精灵 33 · 1 个精灵的标志有变更', '受影响：代码中 1 处']);
    assert.deepStrictEqual(inCode.notes, [{ kind: 'code', text: 'affected: 1 place in code', id: 7 }]);
    says(done(replacedSprites(32, 1, 1, { cleared: [], changed: [32], flags: 0, cells: 1 }), { action: 'replace' }),
      ['Replaced spr(32, x, y)', 'changed sprite 32', 'affected: 1 map cell'], ['已替换 spr(32, x, y)', '更改精灵 32', '受影响：地图中 1 格']);
    says(done(replacedSprites(32, 1, 1, { cleared: [], changed: [32], flags: 0, cells: 0 }), { action: 'replace' }),
      ['Replaced spr(32, x, y)', 'changed sprite 32', ''], ['已替换 spr(32, x, y)', '更改精灵 32', '']);
  });

  it('words a clear', () => {
    says(done({ kind: 'spritesCleared', memory: MEMORY, rect: { x: 2, y: 2, w: 2, h: 2 }, sprites: [34, 35, 50, 51], cells: 24 }, { action: 'clear' }),
      ['Cleared 4 sprites', 'pixels and flags of sprites 34–35, 50–51', 'affected: 24 map cells'],
      ['已清空 4 个精灵', '精灵 34–35、50–51 的像素和标志', '受影响：地图中 24 格']);
    // A clear keeps the selection it was asked on, the empty sprites in it included.
    const wider = { x: 2, y: 2, w: 3, h: 2 };
    const kept = says(done({ kind: 'spritesCleared', memory: MEMORY, rect: wider, sprites: [34, 35, 50, 51], cells: 24 }, { action: 'clear', uses: 2 }),
      ['Cleared 4 sprites', 'pixels and flags of sprites 34–35, 50–51', 'affected: 24 map cells · 2 places in code'],
      ['已清空 4 个精灵', '精灵 34–35、50–51 的像素和标志', '受影响：地图中 24 格 · 代码中 2 处']);
    assert.deepStrictEqual([kept.tab, kept.outcome, kept.undo, kept.select], ['sprites', 'done', true, { tab: 'sprites', rect: wider }]);
    says(done({ kind: 'spritesCleared', memory: MEMORY, rect: { x: 2, y: 2, w: 1, h: 1 }, sprites: [34], cells: 0 }, { action: 'clear', uses: 1 }),
      ['Cleared sprite 34', 'pixels and flags of sprite 34', 'affected: 1 place in code'], ['已清空精灵 34', '精灵 34 的像素和标志', '受影响：代码中 1 处']);
    const map = says(done({ kind: 'regionCleared', memory: MEMORY, rect: AT_16_0, cells: 66 }, { action: 'clear' }),
      ['Cleared the map region', '16 × 16 cells, 66 of them had content', ''], ['已清空地图区域', '共 16 × 16 格，其中 66 格原有内容', '']);
    assert.deepStrictEqual([map.tab, map.outcome, map.undo, map.select], ['map', 'done', true, { tab: 'map', rect: AT_16_0 }]);
  });

  // Line 1 has no call, and line 2 has no "affected:" (move Call 12).
  it('words a move', () => {
    // No mset call was left, which reads as when the count is not given.
    const r = says(move(moved(BLOCK_32, 36, { cells: 8 }), { msetLeft: 0, code: TWO_EDITS }),
      ['Moved 4 sprites to sprite 36', '8 map cells · 2 places in code', ''], ['已将 4 个精灵移至精灵 36', '地图中 8 格 · 代码中 2 处', '']);
    // The block is selected at its new place.
    assert.deepStrictEqual([r.tab, r.outcome, r.undo, r.call, r.select], ['sprites', 'done', true, undefined, { tab: 'sprites', rect: { x: 4, y: 2, w: 2, h: 2 } }]);
    says(move(moved(SPRITE_5, 9)), ['Moved sprite 5 to 9', '', ''], ['已将精灵 5 移至 9', '', '']);
    says(move(moved(BLOCK_32, 36, { cells: 1 })), ['Moved 4 sprites to sprite 36', '1 map cell', ''], ['已将 4 个精灵移至精灵 36', '地图中 1 格', '']);
    // The two places are apart and the new one held sprites that are not empty (move Call 2).
    says(move(moved(BLOCK_32, 40, { swapped: true, cells: 24 }), { code: { ...TWO_EDITS, unnumbered: 1 } }),
      ['Swapped the 4 sprites at 32 and at 40', '24 map cells · 2 places in code', 'Not checked: 1 call with an argument that is not a number'],
      ['已交换精灵 32 与 40 起的各 4 个精灵', '地图中 24 格 · 代码中 2 处', '未检查：1 处调用的参数不是字面量']);
    says(move(moved(SPRITE_5, 9, { swapped: true })), ['Swapped sprites 5 and 9', '', ''], ['已交换精灵 5 与 9', '', '']);

    // While the map does not follow, line 2 names the cells and then the mset calls that were left (move Call 6).
    says(move(moved(BLOCK_32, 40, { swapped: true, cells: 24, followed: false }), { code: TWO_EDITS }),
      ['Swapped the 4 sprites at 32 and at 40', '24 map cells not updated · 2 places in code', ''],
      ['已交换精灵 32 与 40 起的各 4 个精灵', '地图中 24 格未更新 · 代码中 2 处', '']);
    says(move(moved(BLOCK_32, 36, { cells: 1, followed: false })), ['Moved 4 sprites to sprite 36', '1 map cell not updated', ''],
      ['已将 4 个精灵移至精灵 36', '地图中 1 格未更新', '']);
    says(move(moved(BLOCK_32, 36, { followed: false })), ['Moved 4 sprites to sprite 36', '', ''], ['已将 4 个精灵移至精灵 36', '', '']);
    says(move(moved(BLOCK_32, 40, { swapped: true, cells: 24, followed: false }), { msetLeft: 1, code: TWO_EDITS }),
      ['Swapped the 4 sprites at 32 and at 40', '24 map cells not updated · 1 mset call not updated · 2 places in code', ''],
      ['已交换精灵 32 与 40 起的各 4 个精灵', '地图中 24 格未更新 · 1 处 mset 调用未更新 · 代码中 2 处', '']);
    says(move(moved(BLOCK_32, 36, { followed: false }), { msetLeft: 2, code: TWO_EDITS }),
      ['Moved 4 sprites to sprite 36', '2 mset calls not updated · 2 places in code', ''], ['已将 4 个精灵移至精灵 36', '2 处 mset 调用未更新 · 代码中 2 处', '']);

    // A use set by a button comes first.
    says(move(moved(BLOCK_32, 36, { cells: 8 }), { setUse: 'map' }), ['Moved 4 sprites to sprite 36', 'shared memory set to Map · 8 map cells', ''],
      ['已将 4 个精灵移至精灵 36', '共享内存已设为“地图” · 地图中 8 格', ''], 'map');
  });

  // The places in code of line 2 list the literals that changed, and the link of line 3 the calls whose rectangle did
  // not move as a whole, which come before the notes about code (move Calls 8 and 12).
  it('links the calls whose rectangle did not move as a whole', () => {
    const r = says(move(moved(BLOCK_32, 36, { cells: 8 }), { uses: 2, code: { ...TWO_EDITS, unnumbered: 1 } }),
      ['Moved 4 sprites to sprite 36', '8 map cells · 2 places in code', '2 calls draw rectangles that did not move as a whole · Not checked: 1 call with an argument that is not a number'],
      ['已将 4 个精灵移至精灵 36', '地图中 8 格 · 代码中 2 处', '2 处调用绘制的矩形未作为整体移动 · 未检查：1 处调用的参数不是字面量']);
    assert.deepStrictEqual([r.changed[1], r.notes[0]], [{ kind: 'code', text: '2 places in code', id: 7 }, { kind: 'code', text: '2 calls draw rectangles that did not move as a whole', id: 7 }]);
    says(move(moved(BLOCK_32, 36, { cells: 8 }), { uses: 1, code: TWO_EDITS }),
      ['Moved 4 sprites to sprite 36', '8 map cells · 2 places in code', '1 call draws a rectangle that did not move as a whole'],
      ['已将 4 个精灵移至精灵 36', '地图中 8 格 · 代码中 2 处', '1 处调用绘制的矩形未作为整体移动']);
  });

  it('words each stop', () => {
    const alone = (line: string) => [line, '', ''];
    const rows: { words: ArtWords; en: string[]; zh: string[] }[] = [
      {
        words: stopped({ kind: 'pastMapEdge', rect: { x: 120, y: 0, w: 16, h: 16 }, edge: 'column', last: 31 }, { tab: 'map' }),
        en: ['Can\'t paste: past the edge of the map', '16 × 16 cells from cell 120, 0 reach past column 127', ''],
        zh: ['无法粘贴：超出地图范围', '自单元格 120，0 起的 16 × 16 格超出第 127 列', ''],
      },
      {
        words: stopped({ kind: 'pastMapEdge', rect: { x: 0, y: 20, w: 16, h: 16 }, edge: 'row', last: 31 }, { tab: 'map' }),
        en: ['Can\'t paste: past the edge of the map', '16 × 16 cells from cell 0, 20 reach past row 31', ''],
        zh: ['无法粘贴：超出地图范围', '自单元格 0，20 起的 16 × 16 格超出第 31 行', ''],
      },
      {
        words: stopped({ kind: 'pastMapEdge', rect: { x: 0, y: 50, w: 16, h: 16 }, edge: 'row', last: 63 }, { tab: 'map', action: 'replace' }),
        en: ['Can\'t replace: past the edge of the map', '16 × 16 cells from cell 0, 50 reach past row 63', ''],
        zh: ['无法替换：超出地图范围', '自单元格 0，50 起的 16 × 16 格超出第 63 行', ''],
      },
      {
        words: stopped({ kind: 'cellsHaveContent', rect: AT_4_6, cells: 66 }, { tab: 'map', options: [{ replace: true }] }),
        en: ['Can\'t paste: the target cells have content', '66 of cells 4, 6 to 19, 21 are not empty', 'Replace These Cells'],
        zh: ['无法粘贴：目标区域已有内容', '单元格 4，6 至 19，21 中有 66 格不为空', '替换此区域'],
      },
      {
        words: stopped({ kind: 'cellsHaveContent', rect: AT_4_6, cells: 1 }, { tab: 'map', options: [{ replace: true }] }),
        en: ['Can\'t paste: the target cells have content', '1 of cells 4, 6 to 19, 21 is not empty', 'Replace These Cells'],
        zh: ['无法粘贴：目标区域已有内容', '单元格 4，6 至 19，21 中有 1 格不为空', '替换此区域'],
      },
      {
        words: stopped({ kind: 'noPlace', w: 2, h: 2, free: 16, largest: { w: 2, h: 1, at: 100 }, scatter: true }, { options: [{ scatter: true }] }),
        en: ['No room: no free place of 2 × 2', '16 free sprites · the largest free place is 2 × 1, at sprite 100', 'Place One by One'],
        zh: ['无法粘贴：没有 2 × 2 的空位', '空精灵共 16 个 · 最大的空位为 2 × 1，位于精灵 100', '逐个放入空位'],
      },
      // Fewer free sprites than the copy's: no button.
      {
        words: stopped({ kind: 'noPlace', w: 2, h: 2, free: 1, largest: { w: 1, h: 1, at: 100 }, scatter: false }),
        en: ['No room: no free place of 2 × 2', '1 free sprite · the largest free place is 1 × 1, at sprite 100', ''],
        zh: ['无法粘贴：没有 2 × 2 的空位', '空精灵共 1 个 · 最大的空位为 1 × 1，位于精灵 100', ''],
      },
      {
        words: stopped({ kind: 'noPlace', w: 2, h: 2, free: 0, scatter: false }),
        en: ['No room: no free place of 2 × 2', '0 free sprites', ''], zh: ['无法粘贴：没有 2 × 2 的空位', '空精灵共 0 个', ''],
      },
      { words: stopped({ kind: 'noFreeSprite' }), en: alone('No room: no free sprite'), zh: alone('无法粘贴：没有空精灵') },
      {
        words: stopped({ kind: 'noGroupPlace', need: 13, free: 16, scatter: true }, { tab: 'map', options: [{ scatter: true }] }),
        en: ['Can\'t paste: the sprites it uses cannot keep their arrangement', '13 sprites to place, free: 16', 'Place the Sprites One by One'],
        zh: ['无法粘贴：所用的精灵无法保持排列', '需要 13 个空精灵，可用 16 个', '将精灵逐个放入空位'],
      },
      {
        words: stopped({ kind: 'noGroupPlace', need: 13, free: 16, scatter: true }, { tab: 'map', action: 'replace', options: [{ replace: true, scatter: true }] }),
        en: ['Can\'t replace: the sprites it uses cannot keep their arrangement', '13 sprites to place, free: 16', 'Place the Sprites One by One'],
        zh: ['无法替换：所用的精灵无法保持排列', '需要 13 个空精灵，可用 16 个', '将精灵逐个放入空位'],
      },
      {
        words: stopped({ kind: 'noGroupPlace', need: 1, free: 0, scatter: false }, { tab: 'map' }),
        en: ['Can\'t paste: the sprites it uses cannot keep their arrangement', '1 sprite to place, free: 0', ''],
        zh: ['无法粘贴：所用的精灵无法保持排列', '需要 1 个空精灵，可用 0 个', ''],
      },
      {
        words: stopped({ kind: 'anchorTaken', at: 100, w: 2, h: 2, taken: [101] }),
        en: ['No room: no free place of 2 × 2 from sprite 100', 'sprite 101 is taken', ''],
        zh: ['无法粘贴：自精灵 100 起没有 2 × 2 的空位', '精灵 101 已有内容或已被使用', ''],
      },
      {
        words: stopped({ kind: 'anchorTaken', at: 100, w: 2, h: 2, taken: [101, 116, 117] }),
        en: ['No room: no free place of 2 × 2 from sprite 100', 'sprites 101, 116–117 are taken', ''],
        zh: ['无法粘贴：自精灵 100 起没有 2 × 2 的空位', '精灵 101、116–117 已有内容或已被使用', ''],
      },
      {
        words: stopped({ kind: 'pastSheet', at: 47, w: 2, h: 2 }),
        en: alone('Can\'t paste: 2 × 2 sprites from sprite 47 reach past the sprite sheet'), zh: alone('无法粘贴：自精灵 47 起的 2 × 2 个精灵超出精灵表'),
      },
      {
        words: stopped({ kind: 'pastSheet', at: 47, w: 2, h: 2 }, { action: 'replace' }),
        en: alone('Can\'t replace: 2 × 2 sprites from sprite 47 reach past the sprite sheet'), zh: alone('无法替换：自精灵 47 起的 2 × 2 个精灵超出精灵表'),
      },
      {
        words: stopped({ kind: 'sharedIsMap' }, { action: 'replace' }),
        en: alone('Can\'t replace: this cart uses sprites 128–255 as map rows'), zh: alone('无法替换：此卡带将精灵 128–255 用作地图'),
      },
      {
        words: stopped({ kind: 'sharedIsMap' }),
        en: alone('Can\'t paste: this cart uses sprites 128–255 as map rows'), zh: alone('无法粘贴：此卡带将精灵 128–255 用作地图'),
      },
      {
        words: stopped({ kind: 'replaceNeedsSprites' }, { tab: 'map', action: 'replace' }),
        en: alone('To replace sprites, select the place on the Sprites tab first'), zh: alone('请先在“精灵”页选择要替换的位置'),
      },
      {
        words: stopped({ kind: 'replaceNeedsCells' }, { tab: 'sfx', action: 'replace' }),
        en: alone('To replace map cells, select the place on the Map tab first'), zh: alone('请先在“地图”页选择要替换的位置'),
      },
      {
        words: stopped({ kind: 'sharedNotSet', reason: 'noRoomLow', uses: ['sprites'] }, { options: [{ use: 'sprites' }] }),
        en: ['Can\'t paste: the use of the shared memory is not set', 'no room in sprites 1–127; the sprites would go into sprites 128–255, in the shared memory', 'Use as Sprites and Paste'],
        zh: ['无法粘贴：共享内存的用途未设置', '精灵 1–127 中空位不足，须放入共享内存中的精灵 128–255', '用作精灵并粘贴'],
      },
      {
        words: stopped({ kind: 'sharedNotSet', reason: 'spritesShared', uses: ['sprites'] }, { options: [{ use: 'sprites' }] }),
        en: ['Can\'t paste: the use of the shared memory is not set', 'sprites 128–255 are in the shared memory', 'Use as Sprites and Paste'],
        zh: ['无法粘贴：共享内存的用途未设置', '精灵 128–255 位于共享内存中', '用作精灵并粘贴'],
      },
      {
        words: stopped({ kind: 'sharedNotSet', reason: 'rowsShared', rows: [32, 35], uses: ['map'] }, { tab: 'map', options: [{ use: 'map' }] }),
        en: ['Can\'t paste: the use of the shared memory is not set', 'rows 32–35 are in the shared memory', 'Use as Map and Paste'],
        zh: ['无法粘贴：共享内存的用途未设置', '第 32–35 行位于共享内存中', '用作地图并粘贴'],
      },
      {
        words: stopped({ kind: 'sharedNotSet', reason: 'rowsShared', rows: [32, 32], uses: ['map'] }, { tab: 'map', options: [{ use: 'map' }] }),
        en: ['Can\'t paste: the use of the shared memory is not set', 'row 32 is in the shared memory', 'Use as Map and Paste'],
        zh: ['无法粘贴：共享内存的用途未设置', '第 32 行位于共享内存中', '用作地图并粘贴'],
      },
      // The map use has a question of its own, so no use completes.
      {
        words: stopped({ kind: 'sharedNotSet', reason: 'rowsShared', rows: [40, 41], uses: [] }, { tab: 'map' }),
        en: ['Can\'t paste: the use of the shared memory is not set', 'rows 40–41 are in the shared memory', ''],
        zh: ['无法粘贴：共享内存的用途未设置', '第 40–41 行位于共享内存中', ''],
      },
      {
        words: stopped({ kind: 'sharedNotSet', reason: 'differ', uses: ['sprites', 'map'] }, { options: [{ use: 'sprites' }, { use: 'map' }] }),
        en: ['Can\'t paste: the use of the shared memory is not set', 'the two uses give different results', 'Use as Sprites and Paste · Use as Map and Paste'],
        zh: ['无法粘贴：共享内存的用途未设置', '两种用途下的结果不同', '用作精灵并粘贴 · 用作地图并粘贴'],
      },
      {
        words: stopped({ kind: 'sharedNotSet', reason: 'differ', uses: ['sprites', 'map'] }, { action: 'replace', options: [{ use: 'sprites' }, { use: 'map' }] }),
        en: ['Can\'t replace: the use of the shared memory is not set', 'the two uses give different results', 'Use as Sprites and Replace · Use as Map and Replace'],
        zh: ['无法替换：共享内存的用途未设置', '两种用途下的结果不同', '用作精灵并替换 · 用作地图并替换'],
      },
      {
        words: stopped({ kind: 'sharedNotSet', reason: 'differ', uses: ['sprites', 'map'] }, { action: 'clear', options: [{ use: 'sprites' }, { use: 'map' }] }),
        en: ['Can\'t clear: the use of the shared memory is not set', 'the two uses give different results', 'Use as Sprites and Clear · Use as Map and Clear'],
        zh: ['无法清空：共享内存的用途未设置', '两种用途下的结果不同', '用作精灵并清空 · 用作地图并清空'],
      },
      {
        words: stopped({ kind: 'sharedNotSet', reason: 'differ', uses: ['map'] }, { tab: 'map', action: 'clear', options: [{ use: 'map' }] }),
        en: ['Can\'t clear: the use of the shared memory is not set', 'the two uses give different results', 'Use as Map and Clear'],
        zh: ['无法清空：共享内存的用途未设置', '两种用途下的结果不同', '用作地图并清空'],
      },
      { words: stopped({ kind: 'emptySprites' }, { action: 'copy' }), en: alone('Can\'t copy: the selected sprites are empty'), zh: alone('无法复制：所选精灵均为空') },
      { words: stopped({ kind: 'emptyCells' }, { tab: 'map', action: 'copy' }), en: alone('Can\'t copy: the selected cells are empty'), zh: alone('无法复制：所选单元格均为空') },
      {
        words: stopped({ kind: 'cellsNameMapRows' }, { tab: 'map', action: 'copy' }),
        en: alone('Can\'t copy: the cells name sprites 128–255, which this cart uses as map rows'), zh: alone('无法复制：所选区域引用了精灵 128–255，而此卡带将其用作地图'),
      },
    ];
    for (const { words, en: english, zh: chinese } of rows) {
      const r = says(words, english, chinese);
      if (words.kind !== 'stopped') assert.fail('not a stop');
      assert.deepStrictEqual([r.tab, r.outcome, r.undo, r.call, 'select' in r], [words.tab, 'refused', false, undefined, false], JSON.stringify(words.stop));
    }
    // The option's own use names its button, in the order of the options, whatever the order of the stop's uses.
    const swapped = says(stopped({ kind: 'sharedNotSet', reason: 'differ', uses: ['sprites', 'map'] }, { options: [{ use: 'map' }, { use: 'sprites' }] }),
      ['Can\'t paste: the use of the shared memory is not set', 'the two uses give different results', 'Use as Map and Paste · Use as Sprites and Paste'],
      ['无法粘贴：共享内存的用途未设置', '两种用途下的结果不同', '用作地图并粘贴 · 用作精灵并粘贴']);
    assert.deepStrictEqual(swapped.notes, [
      { kind: 'fix', text: 'Use as Map and Paste', id: 7, option: 0 },
      { kind: 'fix', text: 'Use as Sprites and Paste', id: 7, option: 1 },
    ]);
  });

  it('words the stops of a move', () => {
    const zero = says(stopped({ kind: 'spriteZero' }, { action: 'move' }),
      ['Can\'t move: sprite 0 stands for an empty map cell', '', ''], ['无法移动：精灵 0 表示地图中的空单元格', '', '']);
    assert.deepStrictEqual([zero.tab, zero.outcome, zero.undo, zero.notes], ['sprites', 'refused', false, []]);
    says(stopped({ kind: 'sharedIsMap' }, { action: 'move' }),
      ['Can\'t move: this cart uses sprites 128–255 as map rows', '', ''], ['无法移动：此卡带将精灵 128–255 用作地图', '', '']);
    // The buttons set the use and go on with the move (move Call 5).
    const differ = says(stopped({ kind: 'sharedNotSet', reason: 'differ', uses: ['sprites', 'map'] }, { action: 'move', options: [{ use: 'sprites' }, { use: 'map' }] }),
      ['Can\'t move: the use of the shared memory is not set', 'the two uses give different results', 'Use as Sprites and Move · Use as Map and Move'],
      ['无法移动：共享内存的用途未设置', '两种用途下的结果不同', '用作精灵并移动 · 用作地图并移动']);
    assert.deepStrictEqual(differ.notes, [
      { kind: 'fix', text: 'Use as Sprites and Move', id: 7, option: 0 },
      { kind: 'fix', text: 'Use as Map and Move', id: 7, option: 1 },
    ]);
    const shared = says(stopped({ kind: 'sharedNotSet', reason: 'spritesShared', uses: ['sprites'] }, { action: 'move', options: [{ use: 'sprites' }] }),
      ['Can\'t move: the use of the shared memory is not set', 'sprites 128–255 are in the shared memory', 'Use as Sprites and Move'],
      ['无法移动：共享内存的用途未设置', '精灵 128–255 位于共享内存中', '用作精灵并移动']);
    assert.deepStrictEqual(shared.notes, [{ kind: 'fix', text: 'Use as Sprites and Move', id: 7 }]);
  });

  it('links the cells and the largest free place', () => {
    const parts = (words: ArtWords) => wordArtResult(7, words, 'sprites', en);
    // The cells are one link, which selects them.
    const cellsStop = parts(stopped({ kind: 'cellsHaveContent', rect: AT_4_6, cells: 66 }, { tab: 'map', options: [{ replace: true }] }));
    assert.deepStrictEqual([cellsStop.changed.length, listPart(cellsStop.changed[0]).items], [1, [{ text: '4, 6 to 19, 21', target: { tab: 'map', region: AT_4_6 } }]]);
    // The sprite of the largest free place selects that place.
    const noPlace = parts(stopped({ kind: 'noPlace', w: 2, h: 2, free: 16, largest: { w: 2, h: 1, at: 100 }, scatter: true }, { options: [{ scatter: true }] }));
    assert.deepStrictEqual(targets(noPlace.changed[1]), [{ tab: 'sprites', sprite: 100, w: 2, h: 1 }]);
  });

  // The options are what the host runs the operation again with when a button is clicked (Call 15), so the buttons are
  // the options, whatever the stop says.
  it('gives a stop one button for each of its options, with option only where there are two', () => {
    const notes = (words: ArtWords) => wordArtResult(7, words, 'sprites', en).notes;
    assert.deepStrictEqual(notes(stopped({ kind: 'cellsHaveContent', rect: AT_4_6, cells: 66 }, { tab: 'map', options: [{ replace: true }] })),
      [{ kind: 'fix', text: 'Replace These Cells', id: 7 }]);
    assert.deepStrictEqual(notes(stopped({ kind: 'noPlace', w: 2, h: 2, free: 16, scatter: true }, { options: [{ scatter: true }] })),
      [{ kind: 'fix', text: 'Place One by One', id: 7 }]);
    assert.deepStrictEqual(notes(stopped({ kind: 'noGroupPlace', need: 13, free: 16, scatter: true }, { tab: 'map', action: 'replace', options: [{ replace: true, scatter: true }] })),
      [{ kind: 'fix', text: 'Place the Sprites One by One', id: 7 }]);
    assert.deepStrictEqual(notes(stopped({ kind: 'sharedNotSet', reason: 'rowsShared', rows: [32, 35], uses: ['map'] }, { tab: 'map', options: [{ use: 'map' }] })),
      [{ kind: 'fix', text: 'Use as Map and Paste', id: 7 }]);
    // The option's own use names its button, in the order of the options.
    assert.deepStrictEqual(notes(stopped({ kind: 'sharedNotSet', reason: 'differ', uses: ['sprites', 'map'] }, { options: [{ use: 'sprites' }, { use: 'map' }] })), [
      { kind: 'fix', text: 'Use as Sprites and Paste', id: 7, option: 0 },
      { kind: 'fix', text: 'Use as Map and Paste', id: 7, option: 1 },
    ]);
    assert.deepStrictEqual(notes(stopped({ kind: 'sharedNotSet', reason: 'differ', uses: ['sprites', 'map'] },
      { tab: 'map', action: 'replace', options: [{ replace: true, use: 'sprites' }, { replace: true, use: 'map' }] })), [
      { kind: 'fix', text: 'Use as Sprites and Replace', id: 7, option: 0 },
      { kind: 'fix', text: 'Use as Map and Replace', id: 7, option: 1 },
    ]);

    // No option, no button, though the stop could scatter or offer uses.
    assert.deepStrictEqual(notes(stopped({ kind: 'noPlace', w: 2, h: 2, free: 16, scatter: true })), []);
    assert.deepStrictEqual(notes(stopped({ kind: 'noGroupPlace', need: 13, free: 16, scatter: true }, { tab: 'map' })), []);
    assert.deepStrictEqual(notes(stopped({ kind: 'sharedNotSet', reason: 'differ', uses: ['sprites', 'map'] })), []);
    assert.deepStrictEqual(notes(stopped({ kind: 'sharedNotSet', reason: 'rowsShared', rows: [40, 41], uses: ['map'] }, { tab: 'map' })), []);
    // A stop of a kind without a button, and a copy refused, have none whatever options holds.
    assert.deepStrictEqual(notes(stopped({ kind: 'anchorTaken', at: 100, w: 2, h: 2, taken: [101] }, { options: [{ scatter: true }] })), []);
    assert.deepStrictEqual(notes(stopped({ kind: 'emptyCells' }, { tab: 'map', action: 'copy', options: [{ use: 'map' }] })), []);
  });

  it('notes what was not checked in code after the numbers', () => {
    const block4 = block(32, 2, 2, same([32, 33, 48, 49]), [32, 33, 48, 49]);
    const absent = says(done(block4, { code: { kind: 'absent' } }),
      ['Pasted spr(32, x, y, 2, 2)', 'added sprites 32–33, 48–49', 'same numbers as in the source cart · numbers in code not checked · Install PICO-8-LS'],
      ['已粘贴 spr(32, x, y, 2, 2)', '新增精灵 32–33、48–49', '编号与来源卡带一致 · 未检查代码中的编号 · 安装 PICO-8-LS']);
    assert.deepStrictEqual(absent.notes[2], { kind: 'install', text: 'Install PICO-8-LS' });
    says(done(block4, { code: { ...CHECKED, unnumbered: 2 } }),
      ['Pasted spr(32, x, y, 2, 2)', 'added sprites 32–33, 48–49', 'same numbers as in the source cart · Not checked: 2 calls with an argument that is not a number'],
      ['已粘贴 spr(32, x, y, 2, 2)', '新增精灵 32–33、48–49', '编号与来源卡带一致 · 未检查：2 处调用的参数不是字面量']);
    says(done(region(AT_4_6, same(VALUES), ADDED, REUSED, 66), { action: 'replace', code: { ...CHECKED, partial: true } }),
      ['Replaced map(4, 6, x, y, 16, 16)', 'added sprites 3, 25, 32–35, 48–49 · reused sprites 1, 16–18, 26',
        'same numbers as in the source cart · over 66 cells that had content · Not checked: code that PICO-8-LS could not read'],
      ['已替换 map(4, 6, x, y, 16, 16)', '新增精灵 3、25、32–35、48–49 · 复用精灵 1、16–18、26', '编号与来源卡带一致 · 覆盖 66 格原有内容 · 未检查：语言服务器未能读取的代码']);
    says(done(replacedSprites(32, 2, 2, { cleared: [], changed: [32, 33, 48, 49], flags: 0, cells: 8 }), { action: 'replace', code: { kind: 'unread' } }),
      ['Replaced spr(32, x, y, 2, 2)', 'changed sprites 32–33, 48–49', 'affected: 8 map cells · numbers in code not checked'],
      ['已替换 spr(32, x, y, 2, 2)', '更改精灵 32–33、48–49', '受影响：地图中 8 格 · 未检查代码中的编号']);
    says(done({ kind: 'spritesCleared', memory: MEMORY, rect: { x: 2, y: 2, w: 2, h: 2 }, sprites: [34, 35, 50, 51], cells: 24 }, { action: 'clear', code: { kind: 'absent' } }),
      ['Cleared 4 sprites', 'pixels and flags of sprites 34–35, 50–51', 'affected: 24 map cells · numbers in code not checked · Install PICO-8-LS'],
      ['已清空 4 个精灵', '精灵 34–35、50–51 的像素和标志', '受影响：地图中 24 格 · 未检查代码中的编号 · 安装 PICO-8-LS']);
    // A clear of a region does not read the code (Call 19).
    says(done({ kind: 'regionCleared', memory: MEMORY, rect: AT_16_0, cells: 66 }, { action: 'clear', code: { kind: 'absent' } }),
      ['Cleared the map region', '16 × 16 cells, 66 of them had content', ''], ['已清空地图区域', '共 16 × 16 格，其中 66 格原有内容', '']);
  });

  it('links the sprites it names', () => {
    // Each run selects itself, and a run is split where a row of the sheet ends.
    const pasted = says(done(region(AT_16_0, same([1, 14, 15, 16, 17, 30, 31, 32, 33]), [14, 15, 16, 17], [1, 30, 31, 32, 33])),
      ['Pasted map(16, 0, x, y, 16, 16)', 'added sprites 14–15, 16–17 · reused sprites 1, 30–31, 32–33', 'same numbers as in the source cart'],
      ['已粘贴 map(16, 0, x, y, 16, 16)', '新增精灵 14–15、16–17 · 复用精灵 1、30–31、32–33', '编号与来源卡带一致']);
    assert.deepStrictEqual([targets(pasted.changed[0]), targets(pasted.changed[1])], [[run(14, 2), run(16, 2)], [run(1, 1), run(30, 2), run(32, 2)]]);
    const replaced = says(done(replacedSprites(0, 16, 4, { cleared: [14, 15, 16], changed: [47, 48], flags: 0, cells: 0 }), { action: 'replace' }),
      ['Replaced spr(0, x, y, 16, 4)', 'cleared sprites 14–15, 16 · changed sprites 47, 48', ''],
      ['已替换 spr(0, x, y, 16, 4)', '清空精灵 14–15、16 · 更改精灵 47、48', '']);
    assert.deepStrictEqual([targets(replaced.changed[0]), targets(replaced.changed[1])], [[run(14, 2), run(16, 1)], [run(47, 1), run(48, 1)]]);
    const equal = says(done(block(34, 2, 2, same([34, 35, 50, 51]), [], [34, 35, 50, 51])),
      ['Already here spr(34, x, y, 2, 2)', 'sprites 34–35, 50–51 are the same as the copy; nothing changed', 'same numbers as in the source cart'],
      ['已有相同的精灵 spr(34, x, y, 2, 2)', '精灵 34–35、50–51 与复制的内容相同，未作修改', '编号与来源卡带一致']);
    assert.deepStrictEqual(targets(equal.changed[0]), [run(34, 2), run(50, 2)]);
    const copied = says({ kind: 'copied', clip: sprites([32, 33, 48, 49], { x: 0, y: 2, w: 2, h: 2 }) },
      ['Copied 4 sprites', 'pixels and flags of sprites 32–33, 48–49', ''], ['已复制 4 个精灵', '精灵 32–33、48–49 的像素和标志', '']);
    assert.deepStrictEqual(targets(copied.changed[0]), [run(32, 2), run(48, 2)]);
    const taken = says(stopped({ kind: 'anchorTaken', at: 100, w: 2, h: 2, taken: [101, 116, 117] }),
      ['No room: no free place of 2 × 2 from sprite 100', 'sprites 101, 116–117 are taken', ''],
      ['无法粘贴：自精灵 100 起没有 2 × 2 的空位', '精灵 101、116–117 已有内容或已被使用', '']);
    assert.deepStrictEqual(targets(taken.changed[0]), [run(101, 1), run(116, 2)]);

    // While the shared memory is the map, sprites 128–255 cannot be selected, and a run of them is words alone.
    const clear: ArtDone = { kind: 'spritesCleared', memory: MEMORY, rect: { x: 14, y: 7, w: 4, h: 2 }, sprites: [126, 127, 128, 129], cells: 0 };
    const asSprites = says(done(clear, { action: 'clear' }), ['Cleared 4 sprites', 'pixels and flags of sprites 126–127, 128–129', ''],
      ['已清空 4 个精灵', '精灵 126–127、128–129 的像素和标志', '']);
    assert.deepStrictEqual(targets(asSprites.changed[0]), [run(126, 2), run(128, 2)]);
    const asMap = says(done(clear, { action: 'clear' }), ['Cleared 4 sprites', 'pixels and flags of sprites 126–127, 128–129', ''],
      ['已清空 4 个精灵', '精灵 126–127、128–129 的像素和标志', ''], 'map');
    assert.deepStrictEqual(listPart(asMap.changed[0]).items, [{ text: '126–127', target: run(126, 2) }, { text: '128–129' }]);
  });

  it('selects what it placed', () => {
    const at = (words: ArtWords) => wordArtResult(7, words, 'sprites', en).select;
    assert.deepStrictEqual(at(done(block(34, 2, 2, shifted([32, 33, 48, 49], 2), [34, 35, 50, 51]))), { tab: 'sprites', rect: { x: 2, y: 2, w: 2, h: 2 } });
    assert.deepStrictEqual(at(done(block(40, 1, 3, same([40, 72]), [40, 72]))), { tab: 'sprites', rect: { x: 8, y: 2, w: 1, h: 3 } });
    // After one by one, the lowest of the sprites it placed.
    assert.deepStrictEqual(at(done(block(undefined, 2, 2, [[32, 20], [33, 9], [48, 37]], [9, 20, 37]))), { tab: 'sprites', rect: { x: 9, y: 0, w: 1, h: 1 } });
    assert.deepStrictEqual(at(done(region(AT_16_0, same(VALUES), ADDED, REUSED))), { tab: 'map', rect: AT_16_0 });
    assert.deepStrictEqual(at(done(region(AT_4_6, same(VALUES), ADDED, REUSED, 66), { action: 'replace' })), { tab: 'map', rect: AT_4_6 });
    assert.deepStrictEqual(at(done(replacedSprites(33, 2, 2, { cleared: [], changed: [33], flags: 0, cells: 0 }), { action: 'replace' })),
      { tab: 'sprites', rect: { x: 1, y: 2, w: 2, h: 2 } });
  });
});
