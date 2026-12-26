// The stub goes first, so that the strings below find it in place of the vscode module.
import './vscodeStub';
import * as assert from 'assert';
import * as fs from 'fs';
import { Cart } from '../src/cart/cart';
import { blankMemory, FLAGS, MAP, MUSIC, SFX, SFX_SIZE, spriteRowAddress } from '../src/cart/memory';
import { PNG_HEIGHT, PNG_WIDTH } from '../src/cart/p8png';
import { STANDARD_PALETTE } from '../src/cart/palette';
import { analyzeCart, SfxState } from '../src/analysis/usage';
import { ALL_MAP, ALL_SPRITES } from '../src/cart/parts';
import type { PartUses } from '../src/cart/parts';
import {
  describeCells, describeColour, describeImage, DescribeInput, describeLabel, describeMusic, describeSfx, describeSfxSet, describeSprites, describeText, format,
  Info, InfoPart, InfoTarget, ListItem, listItems, partText, ranges, spriteItems,
} from '../src/view/describe';
import type { Fitted } from '../src/art/fit';
import type { ImageSelection } from '../src/view/imageSelect';
import type { CodePaletteShown, PaletteData, TextFault, TextFontShown, TextOver, TextShown, WebviewStrings } from '../src/view/protocol';
import { webviewStrings } from '../src/view/strings';
import { SPLIT } from './artHelpers';
import { designCart, memoryOf, musicRows, repoFile, sfxLine, sfxRows } from './helpers';
import { GARDEN } from './paletteHelpers';

const strings = webviewStrings();
const bundleZh: Record<string, string> = JSON.parse(fs.readFileSync(repoFile('l10n', 'bundle.l10n.zh-cn.json'), 'utf8'));
const zhStrings = Object.fromEntries(Object.entries(webviewStrings()).map(([k, v]) => [k, bundleZh[v] ?? v])) as WebviewStrings;

function inputOf(cart: Cart, uses: PartUses = ALL_SPRITES): DescribeInput {
  return { memory: cart.memory, analysis: analyzeCart(cart, uses), uses, strings };
}

const design = inputOf(designCart());
const one = (x: number, y: number) => ({ x, y, w: 1, h: 1 });

const is = (actual: Info, expected: Info) => assert.deepStrictEqual(actual, expected);
const text = (value: string): InfoPart => ({ kind: 'text', text: value });
const link = (value: string, target: InfoTarget): InfoPart => ({ kind: 'link', text: value, target });
const flags = (...numbers: number[]): InfoPart => ({ kind: 'flags', text: 'flags', flags: numbers });
const state = (s: SfxState, value: string): InfoPart => ({ kind: 'state', state: s, text: value });
const list = (template: string, ...items: ListItem[]): InfoPart => ({ kind: 'list', template, items });
const first = (run: string) => Number(run.split('–')[0]);
const sfx = (run: string, template?: string): ListItem => ({ text: run, target: { tab: 'sfx', sfx: first(run) }, ...(template ? { template } : {}) });
const pattern = (run: string): ListItem => ({ text: run, target: { tab: 'music', selection: { kind: 'pattern', pattern: first(run) } } });
const item = (title: string, code: string, properties: InfoPart[], relations: InfoPart[]): Info => ({ kind: 'item', title, code, properties, relations });
const highlight = (on: boolean): InfoPart => ({ kind: 'highlight', text: on ? 'Clear highlight' : 'Highlight them', on });

// A memory where sprite 5 holds pixels of 11 and of 3 and sprite 130, which SPLIT uses as map, a pixel of 13, and the
// palette data of a code that sets GARDEN by one table call on line 6 of garden.p8, with the current palette given, which
// is GARDEN where nothing is tried (m5 palette Call 13).
const colours = (() => {
  const memory = blankMemory();
  memory[spriteRowAddress(5, 0)] = 0x3b;
  memory[spriteRowAddress(130, 0)] = 0x0d;
  return memory;
})();
const coloursInput = (uses: PartUses = ALL_SPRITES, words: WebviewStrings = strings): DescribeInput => ({
  memory: colours, analysis: analyzeCart({ format: 'p8', memory: colours, label: undefined, hasLabel: false, unreadable: [], layout: undefined }, uses), uses,
  strings: words,
});
const sixth = { file: 'garden.p8', line: 6 };
const gardenCode: CodePaletteShown = { kind: 'set', values: [...GARDEN], places: GARDEN.map(() => sixth) };
// The transparent colours of a code that sets none, which leave colour 0 alone transparent.
const plainClear: Pick<PaletteData, 'transparent' | 'transparencyTried' | 'codeTransparency'> =
  { transparent: STANDARD_PALETTE.map((_, colour) => colour === 0), transparencyTried: false, codeTransparency: { kind: 'none' } };
const paletteOf = (code: CodePaletteShown, current: readonly number[] = GARDEN, clear = plainClear): PaletteData =>
  ({ current: [...current], tried: false, canWrite: false, code, ...clear });
// The transparent colours of garden.p8 with palt(14,true) on line 7, and with palt(0,false) on line 8 as well (m6 Call 7).
const seventh = { file: 'garden.p8', line: 7 }, eighth = { file: 'garden.p8', line: 8 };
const gardenClear = (opaqueZero: boolean): typeof plainClear => ({
  transparent: STANDARD_PALETTE.map((_, colour) => colour === 14 || (colour === 0 && !opaqueZero)),
  transparencyTried: false,
  codeTransparency: {
    kind: 'set',
    places: STANDARD_PALETTE.map((_, colour) =>
      (colour === 14 ? { ...seventh, transparent: true } : colour === 0 && opaqueZero ? { ...eighth, transparent: false } : null)),
  },
});
const tried = (entry: number, colour: number) => GARDEN.map((value, at) => (at === entry ? colour : value));
// The three lines of an item as the info bar words them.
const linesOf = (info: Info, words: WebviewStrings = strings) =>
  (info.kind === 'item' ? [info.title, ...[info.properties, info.relations].map(parts => parts.map(part => partText(part, words)).join(' · '))] : info);
// Lines 2 and 3 of an item.
const lines23 = (info: Info, words: WebviewStrings = strings) => (info.kind === 'item' ? (linesOf(info, words) as string[]).slice(1) : info);
// tiles-x4.png of the UI check, a file of 256 × 192 pixels at the scale 4, whose source picture is 64 × 48, and a
// selection in it with a fit with opaque pixels or none and transparent pixels or none (m5 image Call 11), which take the
// colour given, 0 unless named (m6 Call 10): the last pixel where it has opaque ones, else every pixel. describeImage
// reads only whether the fit has each and the colour of its transparent pixels.
const TILES = { name: 'tiles-x4.png', file: { width: 256, height: 192 }, scale: 4, source: { width: 64, height: 48 }, sheet: true };
const fitOf = (opaque: boolean, transparent: boolean, value = 0): Fitted => {
  const values = new Uint8Array(64), clear = new Uint8Array(64);
  if (transparent) for (let at = opaque ? 63 : 0; at < 64; at++) [values[at], clear[at]] = [value, 1];
  return { width: 8, height: 8, values, clear, transparent, opaque };
};
const selected = (selection: ImageSelection, fitted: Fitted) => ({ ...TILES, selection, fitted });

describe('the info bar', () => {
  // Line 3 says on the map, whether one cell uses the sprite or many, and counts no cell.
  it('describes one sprite: its place and flags on line 2, and on line 3 that the map uses it, a link that highlights its cells', () => {
    is(describeSprites(one(3, 0), design), item('Sprite 3', 'spr(3, x, y)', [text('x 24, y 0'), flags(2)], [link('on the map', { tab: 'map', highlight: one(3, 0) })]));
    is(describeSprites(one(2, 1), design), item('Sprite 18', 'spr(18, x, y)', [text('x 16, y 8'), flags(0)], [link('on the map', { tab: 'map', highlight: one(2, 1) })]));
  });

  it('describes a block by its place, its size in pixels and its size in sprites, and on line 3 whether the map uses any of its sprites, a link that highlights all their cells', () => {
    is(describeSprites({ x: 0, y: 2, w: 2, h: 2 }, design), item('Sprites 32 to 49', 'spr(32, x, y, 2, 2)', [text('x 0, y 16'), text('16 × 16 px'), text('2 × 2')], [text('not on the map')]));
    is(describeSprites({ x: 3, y: 1, w: 2, h: 3 }, design), item('Sprites 19 to 52', 'spr(19, x, y, 2, 3)', [text('x 24, y 8'), text('16 × 24 px'), text('2 × 3')], [text('not on the map')]));
    is(describeSprites({ x: 2, y: 0, w: 2, h: 2 }, design),
      item('Sprites 2 to 19', 'spr(2, x, y, 2, 2)', [text('x 16, y 0'), text('16 × 16 px'), text('2 × 2')], [link('on the map', { tab: 'map', highlight: { x: 2, y: 0, w: 2, h: 2 } })]));
  });

  it('says on line 3 that map() leaves sprite 0 empty, and on line 2 that a sprite with no pixels and no flags is empty', () => {
    is(describeSprites(one(0, 0), design), item('Sprite 0', 'spr(0, x, y)', [text('x 0, y 0')], [text('map() leaves cells with sprite 0 empty')]));
    is(describeSprites(one(5, 0), design), item('Sprite 5', 'spr(5, x, y)', [text('x 40, y 0'), text('empty')], []));
    is(describeSprites(one(0, 2), design), item('Sprite 32', 'spr(32, x, y)', [text('x 0, y 16'), text('no flags')], [text('not on the map')]));
    is(describeCells(one(0, 0), null, design), item('Cell 0, 0', 'mget(0, 0)', [text('sprite 0, drawn as empty')], []));
    const cart = designCart();
    cart.memory[FLAGS] = 1;
    cart.memory[MAP + 5] = 5;
    const input = inputOf(cart);
    is(describeSprites(one(0, 0), input), item('Sprite 0', 'spr(0, x, y)', [text('x 0, y 0'), flags(0)], [text('map() leaves cells with sprite 0 empty')]));
    is(describeSprites(one(5, 0), input), item('Sprite 5', 'spr(5, x, y)', [text('x 40, y 0'), text('empty')], [link('on the map', { tab: 'map', highlight: one(5, 0) })]));
  });

  it('describes a cell: its sprite and flags on line 2, and on line 3 whether other cells use the sprite, with the highlight toggle where they do, on while the highlight is its sprite alone', () => {
    const sprite3 = [link('sprite 3', { tab: 'sprites', sprite: 3 }), flags(2)];
    is(describeCells(one(10, 8), null, design), item('Cell 10, 8', 'mget(10, 8)', sprite3, [text('other cells use it as well'), highlight(false)]));
    is(describeCells(one(10, 8), one(3, 0), design), item('Cell 10, 8', 'mget(10, 8)', sprite3, [text('other cells use it as well'), highlight(true)]));
    is(describeCells(one(10, 8), { x: 2, y: 0, w: 2, h: 2 }, design), item('Cell 10, 8', 'mget(10, 8)', sprite3, [text('other cells use it as well'), highlight(false)]));
    is(describeCells(one(0, 20), null, design), item('Cell 0, 20', 'mget(0, 20)', [link('sprite 18', { tab: 'sprites', sprite: 18 }), flags(0)], [text('only this cell uses it')]));
  });

  it('words line 3 of a sprite, a block and a cell in Chinese', () => {
    const zh: DescribeInput = { ...design, strings: zhStrings };
    const line3 = (info: Info) => (info.kind === 'item' ? info.relations.map(part => partText(part, zhStrings)).join(' · ') : info.kind);
    assert.deepStrictEqual([
      line3(describeSprites(one(3, 0), zh)), line3(describeSprites({ x: 2, y: 0, w: 2, h: 2 }, zh)), line3(describeSprites({ x: 0, y: 2, w: 2, h: 2 }, zh)),
      line3(describeCells(one(10, 8), null, zh)), line3(describeCells(one(0, 20), null, zh)),
    ], ['用于地图', '用于地图', '未用于地图', '其他单元格也使用此精灵 · 突出显示', '仅此单元格使用此精灵']);
  });

  it('names the sprite of a cell without a link or a highlight toggle when it is 128 or more and every part is map, and links it otherwise', () => {
    const cart = designCart();
    cart.memory[FLAGS + 128] = 2;
    cart.memory.set([128, 128, 127], MAP + 2 * 128 + 3);
    is(describeCells(one(3, 2), null, inputOf(cart, ALL_MAP)), item('Cell 3, 2', 'mget(3, 2)', [text('sprite 128'), flags(1)], [text('other cells use it as well')]));
    is(describeCells(one(3, 2), null, inputOf(cart, ALL_SPRITES)),
      item('Cell 3, 2', 'mget(3, 2)', [link('sprite 128', { tab: 'sprites', sprite: 128 }), flags(1)], [text('other cells use it as well'), highlight(false)]));
    is(describeCells(one(5, 2), null, inputOf(cart, ALL_MAP)), item('Cell 5, 2', 'mget(5, 2)', [link('sprite 127', { tab: 'sprites', sprite: 127 }), text('no flags')], [text('only this cell uses it')]));
  });

  it('describes an area by its size in cells, and the sprites its cells use on line 3, each run within a row of the sheet a link that selects it', () => {
    is(describeCells({ x: 16, y: 4, w: 12, h: 6 }, null, design), item('Cells 16, 4 to 27, 9', 'map(16, 4, x, y, 12, 6)', [text('12 × 6 cells')], [text('all cells are empty')]));
    is(describeCells({ x: 8, y: 6, w: 6, h: 4 }, null, design),
      item('Cells 8, 6 to 13, 9', 'map(8, 6, x, y, 6, 4)', [text('6 × 4 cells')], [list('uses sprite {0}', { text: '3', target: { tab: 'sprites', sprite: 3, w: 1, h: 1 } })]));
    const cart = designCart();
    cart.memory.set([14, 15, 16, 17, 18], MAP + 2 * 128 + 40);
    const run = (first: number, last: number) => ({ text: `${first}–${last}`, target: { tab: 'sprites', sprite: first, w: last - first + 1, h: 1 } as InfoTarget });
    is(describeCells({ x: 40, y: 2, w: 5, h: 1 }, null, inputOf(cart)),
      item('Cells 40, 2 to 44, 2', 'map(40, 2, x, y, 5, 1)', [text('5 × 1 cells')], [list('uses 5 sprites: {0}', run(14, 15), run(16, 18))]));
  });

  it('writes the sprites 128 and above that an area uses as plain text where every part is map, and links them otherwise', () => {
    const cart = designCart();
    cart.memory.set([126, 127, 128, 129], MAP + 2 * 128 + 40);
    const run = (first: number, last: number): ListItem => ({ text: `${first}–${last}`, target: { tab: 'sprites', sprite: first, w: last - first + 1, h: 1 } });
    const area = (uses: PartUses) => describeCells({ x: 40, y: 2, w: 4, h: 1 }, null, inputOf(cart, uses));
    is(area(ALL_MAP), item('Cells 40, 2 to 43, 2', 'map(40, 2, x, y, 4, 1)', [text('4 × 1 cells')], [list('uses 4 sprites: {0}', run(126, 127), { text: '128–129' })]));
    is(area(ALL_SPRITES), item('Cells 40, 2 to 43, 2', 'map(40, 2, x, y, 4, 1)', [text('4 × 1 cells')], [list('uses 4 sprites: {0}', run(126, 127), run(128, 129))]));
  });

  // Sprites 128–143 are part 0, which SPLIT uses as map, and sprites 192–207 part 4, which it uses as sprites.
  it('names a sprite of a part that is not sprites as plain text', () => {
    assert.deepStrictEqual(spriteItems([126, 127, 128, 129], SPLIT),
      [{ text: '126–127', target: { tab: 'sprites', sprite: 126, w: 2, h: 1 } }, { text: '128–129' }]);
    const cart = designCart();
    cart.memory.set([130, 200], MAP + 2 * 128 + 3);
    const named = (x: number) => {
      const info = describeCells(one(x, 2), null, inputOf(cart, SPLIT));
      return info.kind === 'item' ? info.properties[0] : info;
    };
    assert.deepStrictEqual([named(3), named(4)], [text('sprite 130'), link('sprite 200', { tab: 'sprites', sprite: 200 })]);
  });

  // Each of sprites 130 and 200 fills two cells of row 2, which is map under every setting.
  it('offers the highlight toggle on a cell only where its sprite lies in a place for sprites', () => {
    const cart = designCart();
    cart.memory.set([130, 130, 200, 200], MAP + 2 * 128 + 3);
    const relations = (x: number) => {
      const info = describeCells(one(x, 2), null, inputOf(cart, SPLIT));
      return info.kind === 'item' ? info.relations : info;
    };
    assert.deepStrictEqual([relations(3), relations(5)], [[text('other cells use it as well')], [text('other cells use it as well'), highlight(false)]]);
  });

  it('describes an sfx: its state and settings on line 2, its instruments, then the patterns that play it, on line 3', () => {
    is(describeSfx(9, design), item('SFX 9', 'sfx(9)', [state('music', 'In music'), text('speed 16')],
      [list('instruments SFX {0}', sfx('6')), list('patterns {0}, channel 1', pattern('0–3'))]));
  });

  it('links each run of the patterns that play an sfx and of the patterns that hold it muted', () => {
    is(describeSfx(11, design), item('SFX 11', 'sfx(11)', [state('music', 'In music'), text('speed 16')],
      [list('patterns {0}, channel 3', pattern('2–3'), pattern('10–11')), list('muted in patterns {0}', pattern('0–1'), pattern('8–9'))]));
    is(describeSfx(14, design), item('SFX 14', 'sfx(14)', [state('music', 'In music'), text('speed 12')],
      [list('pattern {0}, channel 0', pattern('4')), list('muted in pattern {0}', pattern('4'))]));
  });

  it('links an instrument to the sfx that play it', () => {
    is(describeSfx(6, design), item('SFX 6', 'sfx(6)', [state('instrument', 'Instrument'), text('speed 2')], [list('instrument of SFX {0}', sfx('9'))]));
  });

  it('gives the loop or the length of an sfx and says when it is a waveform instrument, and gives no settings for an empty sfx', () => {
    const cart = designCart();
    const header = (n: number) => SFX + n * SFX_SIZE + 64;
    cart.memory.set([4, 8], header(0) + 2);
    cart.memory.set([12, 0], header(8) + 2);
    cart.memory[header(6) + 2] = 0x80;
    const input = inputOf(cart);
    is(describeSfx(0, input), item('SFX 0', 'sfx(0)', [state('unused', 'Not in music'), text('speed 6'), text('loop 4–8')], []));
    is(describeSfx(8, input), item('SFX 8', 'sfx(8)', [state('music', 'In music'), text('speed 16'), text('length 12')], [list('patterns {0}, channel 0', pattern('0–3'))]));
    is(describeSfx(6, input), item('SFX 6', 'sfx(6)', [state('instrument', 'Instrument'), text('speed 2'), text('waveform instrument')], [list('instrument of SFX {0}', sfx('9'))]));
    is(describeSfx(20, input), item('SFX 20', 'sfx(20)', [state('empty', 'Empty')], []));
  });

  it('names the waveform flag of an sfx outside 0–7, which no note can play as an instrument, apart from a waveform instrument', () => {
    const cart = designCart();
    const header = (n: number) => SFX + n * SFX_SIZE + 64;
    cart.memory[header(6) + 2] = 0x80;
    cart.memory[header(20) + 2] = 0x80;
    const input = inputOf(cart);
    is(describeSfx(6, input), item('SFX 6', 'sfx(6)', [state('instrument', 'Instrument'), text('speed 2'), text('waveform instrument')], [list('instrument of SFX {0}', sfx('9'))]));
    is(describeSfx(20, input), item('SFX 20', 'sfx(20)', [state('unused', 'Not in music'), text('speed 16'), text('waveform flag')], []));
  });

  it('describes several sfx: a run by its numbers and others by their count, counted by state in the order of the chips on line 2, and their relations merged on line 3', () => {
    // SFX 4 and 9 play SFX 2 as their instrument; pattern 0 plays SFX 4 and 5, and pattern 1 SFX 5 and 9; SFX 6 is empty.
    const memory = memoryOf([
      ['__sfx__', sfxRows({ 2: sfxLine('00100000', ['18300']), 4: sfxLine('00100000', ['18a30']), 5: sfxLine('00100000', ['18300']), 9: sfxLine('00100000', ['18a30']) })],
      ['__music__', musicRows({ 0: '00 04054344', 1: '00 05094344' })],
    ]);
    const input = inputOf({ format: 'p8', memory, label: undefined, hasLabel: false, unreadable: [], layout: undefined });
    is(describeSfxSet([6, 4, 5], input), { kind: 'item', title: 'SFX 4–6', properties: [state('music', 'In music 2'), state('empty', 'Empty 1')],
      relations: [list('instruments SFX {0}', sfx('2')), list('patterns {0}', pattern('0–1'))] });
    is(describeSfxSet([9, 2, 5, 20], input), { kind: 'item', title: '4 SFX', properties: [state('music', 'In music 2'), state('instrument', 'Instrument 1'), state('empty', 'Empty 1')],
      relations: [list('instruments SFX {0}', sfx('2')), list('patterns {0}', pattern('0–1')), list('instrument of SFX {0}', sfx('4'), sfx('9'))] });
    is(describeSfxSet([4, 20], input), { kind: 'item', title: '2 SFX', properties: [state('music', 'In music 1'), state('empty', 'Empty 1')],
      relations: [list('instruments SFX {0}', sfx('2')), list('pattern {0}', pattern('0'))] });
    // One sfx is described as alone, with its call, and none as no selection.
    assert.deepStrictEqual(describeSfxSet([9], input), describeSfx(9, input));
    assert.deepStrictEqual(describeSfxSet([], input), { kind: 'none', text: 'No selection' });

    const zh = describeSfxSet([4, 5, 6], { ...input, strings: zhStrings });
    assert.deepStrictEqual(zh.kind === 'item' && [zh.title, zh.properties.map(p => partText(p, zhStrings)).join(' · '), zh.relations.map(p => partText(p, zhStrings)).join(' · ')],
      ['音效 4–6', '2 个用于音乐 · 1 个为空', '以音效 2 为乐器 · 用于模式 0–1']);
  });

  it('describes a song: its patterns and channels on line 2, its instruments and its sfx as runs on line 3', () => {
    is(describeMusic({ kind: 'song', song: 2 }, design), item('Song at pattern 8', 'music(8)',
      [text('patterns 8–11, then back to 8'), text('channels 0–3'), text('channel 3 muted in 8–9')], [list('SFX {0}', sfx('10–13'))]));
    is(describeMusic({ kind: 'song', song: 1 }, design), item('Song at pattern 4', 'music(4)',
      [text('pattern 4, then stops'), text('channel 0 only')], [list('SFX {0}', sfx('14'))]));
    // Songs selected together have no call: line 2 names their patterns, and line 3 merges their instruments and sfx.
    is(describeMusic({ kind: 'songs', songs: [1, 2] }, design), { kind: 'item', title: '2 songs', properties: [text('patterns 4, 8–11')], relations: [list('SFX {0}', sfx('10–14'))] });
    is(describeMusic({ kind: 'songs', songs: [0, 1, 2] }, design), { kind: 'item', title: '3 songs', properties: [text('patterns 0–4, 8–11')],
      relations: [list('instruments SFX {0}', sfx('6')), list('SFX {0}', sfx('8–14'))] });
    // A song past the three of the cart, as a result can name before the view shows its edit, is left out.
    assert.deepStrictEqual([describeMusic({ kind: 'song', song: 3 }, design), describeMusic({ kind: 'songs', songs: [3, 4] }, design)],
      [{ kind: 'none', text: 'No selection' }, { kind: 'none', text: 'No selection' }]);
    assert.deepStrictEqual(describeMusic({ kind: 'songs', songs: [2, 3] }, design), describeMusic({ kind: 'song', song: 2 }, design));
    is(describeMusic({ kind: 'song', song: 0 }, design), item('Song at pattern 0', 'music(0)',
      [text('patterns 0–3, then back to 0'), text('channels 0–3'), text('channel 3 muted in 0–1')], [list('instruments SFX {0}', sfx('6')), list('SFX {0}', sfx('8–11'))]));
  });

  it('puts a short instruments list before a long list of sfx, so that a cut line loses only the end of the longer one', () => {
    // Patterns 0–5 become one song that stops at 5, and SFX 9 plays SFX 6 as its instrument.
    const cart = designCart();
    const channels = [[4, 9, 11, 12], [13, 14, 16, 17], [18, 19, 24, 25], [32, 33, 34, 35], [36, 40, 41, 42], [43, 44, 0x80 | 58, 8]];
    channels.forEach((bytes, p) => cart.memory.set(bytes, MUSIC + p * 4));
    const input = inputOf(cart);
    assert.deepStrictEqual(input.analysis.sound!.songs[0], { first: 0, last: 5, starts: [0], loopTo: null });
    const info = describeMusic({ kind: 'song', song: 0 }, input);
    assert.deepStrictEqual(info.kind === 'item' && info.relations.map(part => partText(part, strings)),
      ['instruments SFX 6', 'SFX 4, 8–9, 11–14, 16–19, 24–25, 32–36, 40–44, 58']);
  });

  it('says that a song goes back to its loop start when the loop starts after the first pattern', () => {
    const cart = designCart();
    cart.memory[MUSIC] &= 0x7f;
    cart.memory[MUSIC + 4] |= 0x80;
    const info = describeMusic({ kind: 'song', song: 0 }, inputOf(cart));
    assert.deepStrictEqual(info.kind === 'item' && info.properties[0], text('patterns 0–3, then back to 1'));
  });

  it('leaves the default patterns inside a song out of the muted channels of the song', () => {
    const cart = designCart();
    // Pattern 20 has a loop start and pattern 24 a loop end; 21 and 22 keep the default 41 42 43 44.
    cart.memory.set([0x80 | 8, 9, 10, 0x40 | 11], MUSIC + 20 * 4);
    cart.memory.set([8, 9, 10, 11], MUSIC + 23 * 4);
    cart.memory.set([8, 0x80 | 9, 10, 11], MUSIC + 24 * 4);
    const input = inputOf(cart);
    assert.deepStrictEqual(input.analysis.sound!.songs[3], { first: 20, last: 24, starts: [20, 23], loopTo: null });
    is(describeMusic({ kind: 'song', song: 3 }, input), item('Song at pattern 20', 'music(20)',
      [text('patterns 20–24, then stops'), text('channels 0–3'), text('channel 3 muted in 20')],
      [list('instruments SFX {0}', sfx('6')), list('SFX {0}', sfx('8–11'))]));
  });

  it('describes a pattern: its song and flags on line 2, its sfx and its muted sfx with their channels on line 3, and an empty pattern without code', () => {
    is(describeMusic({ kind: 'pattern', pattern: 9 }, design), item('Pattern 9', 'music(9)',
      [link('in the song at 8', { tab: 'music', selection: { kind: 'song', song: 2 } })],
      [list('SFX {0}', sfx('10'), sfx('12–13')), list('muted SFX {0}', sfx('11', '{0} (channel 3)'))]));
    is(describeMusic({ kind: 'pattern', pattern: 4 }, design), item('Pattern 4', 'music(4)',
      [link('in the song at 4', { tab: 'music', selection: { kind: 'song', song: 1 } }), text('stop')],
      [list('SFX {0}', sfx('14')), list('muted SFX {0}', sfx('14', '{0} (channels 1–3)'))]));
    const last = (p: number) => {
      const info = describeMusic({ kind: 'pattern', pattern: p }, design);
      return info.kind === 'item' ? info.properties[info.properties.length - 1] : info;
    };
    assert.deepStrictEqual([last(8), last(11)], [text('loop start'), text('loop end')]);
    is(describeMusic({ kind: 'pattern', pattern: 30 }, design), { kind: 'item', title: 'Pattern 30', properties: [text('empty')], relations: [] });
  });

  it('lists the muted sfx of a pattern that has every channel off, by number, without its placeholders', () => {
    // Channels 2 and 3 hold 3 and 4, their placeholders, which name no sfx (design 3.1).
    const cart = designCart();
    cart.memory.set([0x69, 0x6a, 0x43, 0x44], MUSIC + 20 * 4);
    is(describeMusic({ kind: 'pattern', pattern: 20 }, inputOf(cart)), item('Pattern 20', 'music(20)', [],
      [list('muted SFX {0}', sfx('41', '{0} (channel 0)'), sfx('42', '{0} (channel 1)'))]));
  });

  it('leaves out a placeholder and lists a muted reference of the same number on another channel, as the sfx states count them', () => {
    // SFX 2 off on channel 1 is its placeholder, and off on channel 2 a muted reference; 4 on channel 3 is a placeholder
    // (design 3.1).
    const cart = designCart();
    cart.memory.set([8, 0x42, 0x42, 0x44], MUSIC + 20 * 4);
    const input = inputOf(cart);
    is(describeMusic({ kind: 'pattern', pattern: 20 }, input), item('Pattern 20', 'music(20)',
      [link('in the song at 20', { tab: 'music', selection: { kind: 'song', song: 3 } })],
      [list('SFX {0}', sfx('8')), list('muted SFX {0}', sfx('2', '{0} (channel 2)'))]));
    assert.deepStrictEqual([input.analysis.sound!.sfx[2].mutedPatterns, input.analysis.sound!.sfx[4].mutedPatterns], [[20], []]);
  });

  it('says No selection on every tab with nothing selected, and when the section has no analysis', () => {
    const none: Info = { kind: 'none', text: 'No selection' };
    assert.deepStrictEqual(
      [describeSprites(undefined, design), describeCells(undefined, null, design), describeSfx(undefined, design), describeMusic(undefined, design)],
      [none, none, none, none]);
    const unreadable: DescribeInput = { ...design, analysis: { graphics: undefined, sound: undefined } };
    assert.deepStrictEqual(
      [describeSprites(one(3, 0), unreadable), describeCells(one(10, 8), null, unreadable), describeSfx(9, unreadable),
        describeMusic({ kind: 'song', song: 0 }, unreadable)],
      [none, none, none, none]);
  });

  it('describes a cell of the current palette', () => {
    const garden = paletteOf(gardenCode), place = (words: string, colour: number): InfoPart => ({ kind: 'place', text: words, colour });
    is(describeColour(11, garden, coloursInput()),
      { kind: 'item', title: 'Colour 11 shown as colour 139 (#00b543)', properties: [text('used on the sprite sheet')], relations: [place('set in garden.p8, line 6', 11)] });
    assert.deepStrictEqual(linesOf(describeColour(4, garden, coloursInput())), ['Colour 4 (#ab5236)', 'not used on the sprite sheet', 'set in garden.p8, line 6']);
    assert.deepStrictEqual([ALL_SPRITES, SPLIT].map(uses => linesOf(describeColour(13, garden, coloursInput(uses)))),
      [['Colour 13 (#83769c)', 'used on the sprite sheet', 'set in garden.p8, line 6'], ['Colour 13 (#83769c)', 'not used on the sprite sheet', 'set in garden.p8, line 6']]);
    // Entry 0 has no use sentence, and only the default makes it transparent here.
    is(describeColour(0, garden, coloursInput()),
      { kind: 'item', title: 'Colour 0 (#000000)', properties: [text('transparent when drawn')], relations: [place('set in garden.p8, line 6', 0)] });
    // Entry 11 tried at 11, where the code sets 139; entry 4, which the try leaves as the code sets it, has the line of an
    // entry that shows what the code sets.
    const elevenTried = { ...paletteOf(gardenCode, tried(11, 11)), tried: true };
    is(describeColour(11, elevenTried, coloursInput()),
      { kind: 'item', title: 'Colour 11 (#00e436)', properties: [text('used on the sprite sheet')], relations: [place('the code sets colour 139 in garden.p8, line 6', 11)] });
    assert.deepStrictEqual(linesOf(describeColour(4, elevenTried, coloursInput())), ['Colour 4 (#ab5236)', 'not used on the sprite sheet', 'set in garden.p8, line 6']);

    // The code sets colours 1 and 11 by a call each, on lines 4 and 7.
    const fourth = { file: 'garden.p8', line: 4 };
    const values = STANDARD_PALETTE.map(value => (value === 1 ? 129 : value === 11 ? 139 : value));
    const entries: CodePaletteShown = { kind: 'set', values, places: values.map((_, at) => (at === 1 ? fourth : at === 11 ? seventh : null)) };
    const relations = (entry: number, palette: PaletteData) => {
      const info = describeColour(entry, palette, coloursInput());
      return info.kind === 'item' ? info.relations : info;
    };
    assert.deepStrictEqual([1, 5, 11].map(entry => relations(entry, paletteOf(entries, values))),
      [[place('set in garden.p8, line 4', 1)], [text('no pal call sets this colour')], [place('set in garden.p8, line 7', 11)]]);
    for (let entry = 0; entry < 16; entry++) {
      assert.deepStrictEqual(relations(entry, paletteOf({ kind: 'none' }, STANDARD_PALETTE)), [text('no pal call sets this colour')], `entry ${entry} under none`);
      for (const kind of ['unreadable', 'needsLs', 'notRead'] as const) assert.deepStrictEqual(relations(entry, paletteOf({ kind }, STANDARD_PALETTE)), [], `entry ${entry} under ${kind}`);
    }
    assert.equal(partText(place('set in garden.p8, line 6', 11), strings), 'set in garden.p8, line 6');
  });

  it('says of a cell of the current palette whether it is transparent, and where the code makes it transparent or opaque', () => {
    const place = (words: string, colour: number): InfoPart => ({ kind: 'place', text: words, colour });
    const palt = (words: string, colour: number): InfoPart => ({ kind: 'place', text: words, colour, palt: true });
    const garden = paletteOf(gardenCode, GARDEN, gardenClear(false));
    is(describeColour(14, garden, coloursInput()), {
      kind: 'item', title: 'Colour 14 (#ff77a8)', properties: [text('not used on the sprite sheet'), text('transparent when drawn')],
      relations: [place('set in garden.p8, line 6', 14), palt('made transparent in garden.p8, line 7', 14)],
    });
    // Entry 0, which has no use sentence, transparent by default, and made opaque by palt(0,false).
    assert.deepStrictEqual(linesOf(describeColour(0, garden, coloursInput())), ['Colour 0 (#000000)', 'transparent when drawn', 'set in garden.p8, line 6']);
    assert.deepStrictEqual(linesOf(describeColour(0, paletteOf(gardenCode, GARDEN, gardenClear(true)), coloursInput())),
      ['Colour 0 (#000000)', '', 'set in garden.p8, line 6 · made opaque in garden.p8, line 8']);
    // A try shows on line 2, while line 3 says what the code does; entry 11 is opaque.
    const tried = { ...garden, transparent: garden.transparent.map((on, colour) => (colour === 14 ? false : colour === 11 || on)), transparencyTried: true };
    assert.deepStrictEqual([14, 11].map(entry => linesOf(describeColour(entry, tried, coloursInput()))), [
      ['Colour 14 (#ff77a8)', 'not used on the sprite sheet', 'set in garden.p8, line 6 · made transparent in garden.p8, line 7'],
      ['Colour 11 shown as colour 139 (#00b543)', 'used on the sprite sheet · transparent when drawn', 'set in garden.p8, line 6'],
    ]);
    // Without pal calls the line says so before the palt call; where the code sets no transparency, or it is not read,
    // line 3 says nothing of it.
    assert.deepStrictEqual(lines23(describeColour(14, paletteOf({ kind: 'none' }, STANDARD_PALETTE, gardenClear(false)), coloursInput())),
      ['not used on the sprite sheet · transparent when drawn', 'no pal call sets this colour · made transparent in garden.p8, line 7']);
    for (const kind of ['none', 'unreadable', 'needsLs', 'notRead'] as const) {
      const info = describeColour(14, paletteOf(gardenCode, GARDEN, { ...gardenClear(false), codeTransparency: { kind } }), coloursInput());
      assert.deepStrictEqual(lines23(info), ['not used on the sprite sheet · transparent when drawn', 'set in garden.p8, line 6'], kind);
    }
  });

  // Line 3 says how a part of the image gets into the cart, where the sheet is there to take one.
  it('describes the image and its selection', () => {
    const importing = 'Select an area and drag it to the sprite sheet to import it';
    is(describeImage(TILES, strings),
      { kind: 'item', title: 'tiles-x4.png: 256 × 192 pixels', properties: [text('resampled 1/4: 64 × 48 pixels')], relations: [text(importing)] });
    assert.deepStrictEqual(linesOf(describeImage({ ...TILES, scale: 1, source: { width: 256, height: 192 } }, strings)), ['tiles-x4.png: 256 × 192 pixels', '', importing]);
    assert.deepStrictEqual(linesOf(describeImage({ ...TILES, sheet: false }, strings)), ['tiles-x4.png: 256 × 192 pixels', 'resampled 1/4: 64 × 48 pixels', '']);
    assert.deepStrictEqual(linesOf(describeImage(selected({ x: 16, y: 0, w: 2, h: 2 }, fitOf(true, false)), strings)),
      ['tiles-x4.png: 2 × 2 sprites from pixel 16, 0', '', '']);
    assert.deepStrictEqual(linesOf(describeImage(selected({ x: 19, y: 34, w: 1, h: 1 }, fitOf(true, true)), strings)),
      ['tiles-x4.png: 1 sprite from pixel 19, 34', 'transparent pixels become colour 0', '']);
    // Line 2 says the colour that the transparent pixels take, where the selection has them beside opaque ones, that all
    // are transparent where it has no opaque one, whatever colour they take, and nothing of the colours of its opaque
    // pixels; line 3 is empty (m6 Call 14).
    const lines = (fitted: Fitted) => linesOf(describeImage(selected({ x: 0, y: 0, w: 1, h: 1 }, fitted), strings));
    assert.deepStrictEqual([fitOf(true, false), fitOf(true, true), fitOf(true, true, 14), fitOf(false, true), fitOf(false, true, 14)].map(lines), [
      ['tiles-x4.png: 1 sprite from pixel 0, 0', '', ''],
      ['tiles-x4.png: 1 sprite from pixel 0, 0', 'transparent pixels become colour 0', ''],
      ['tiles-x4.png: 1 sprite from pixel 0, 0', 'transparent pixels become colour 14', ''],
      ['tiles-x4.png: 1 sprite from pixel 0, 0', 'all pixels are transparent', ''],
      ['tiles-x4.png: 1 sprite from pixel 0, 0', 'all pixels are transparent', ''],
    ]);
  });

  it('gives the Label tab its size, the size of the cart image for a .p8.png, and No label without one', () => {
    is(describeLabel('indexes', strings), { kind: 'item', title: 'Label 128 × 128', properties: [], relations: [] });
    is(describeLabel('image', strings), { kind: 'item', title: `Cart image ${PNG_WIDTH} × ${PNG_HEIGHT}`, properties: [], relations: [] });
    is(describeLabel('none', strings), { kind: 'none', text: 'No label' });
  });

  it('writes a list once, sorted, with its runs as ranges that link to their first number', () => {
    const items = listItems([16, 4, 11, 12, 13, 14, 17, 18, 19, 4], n => ({ tab: 'sfx', sfx: n }));
    assert.deepStrictEqual(items, [sfx('4'), sfx('11–14'), sfx('16–19')]);
    assert.equal(partText(list('SFX {0}', ...items), strings), 'SFX 4, 11–14, 16–19');
    assert.equal(partText(list('音效 {0}', ...items), { ...strings, listSeparator: '、' }), '音效 4、11–14、16–19');
    assert.equal(partText(list('muted SFX {0}', sfx('3', '{0} (channel 2)'), sfx('14', '{0} (channels 1–3)')), strings), 'muted SFX 3 (channel 2), 14 (channels 1–3)');
    assert.equal(partText(flags(0, 2, 7), strings), 'flags 0, 2, 7');
  });

  it('joins ranges', () => {
    assert.equal(ranges([9, 0, 1, 2, 3, 8, 11], ', '), '0–3, 8–9, 11');
    assert.equal(ranges([5, 5, 7, 6], ', '), '5–7');
    assert.equal(ranges([], ', '), '');
  });
});

describe('the Chinese of the info bar', () => {
  const memory = memoryOf([
    ['__sfx__', sfxRows({ 6: sfxLine('00100000', ['18300']), 9: sfxLine('00100000', ['18e30']),
      8: sfxLine('00100000', ['18300']), 10: sfxLine('00100000', ['18300']), 11: sfxLine('00100000', ['18300']) })],
    ['__music__', musicRows({ 0: '00 08090a0b', 1: '00 08090a0b', 2: '00 08090a0b', 3: '02 08090a0b' })],
  ]);
  const testCart: Cart = { format: 'p8', memory, label: undefined, hasLabel: false, unreadable: [], layout: undefined };
  const enInput: DescribeInput = { memory, analysis: analyzeCart(testCart, ALL_SPRITES), uses: ALL_SPRITES, strings };
  const zhInput: DescribeInput = { ...enInput, strings: zhStrings };
  const parts = (info: Info, s: WebviewStrings) => info.kind === 'item' ? info.relations.map(p => partText(p, s)).join(' · ') : '';

  it('words the relations of an sfx and a song with verbs', () => {
    assert.equal(parts(describeSfx(9, zhInput), zhStrings), '以音效 6 为乐器 · 用于模式 0–3（声道 1）');
    assert.equal(parts(describeMusic({ kind: 'song', song: 0 }, zhInput), zhStrings), '以音效 6 为乐器 · 使用音效 8–11');
  });

  it('gives the same English as on main with the new templates', () => {
    assert.equal(parts(describeSfx(9, enInput), strings), 'instruments SFX 6 · patterns 0–3, channel 1');
    assert.equal(parts(describeMusic({ kind: 'song', song: 0 }, enInput), strings), 'instruments SFX 6 · SFX 8–11');
  });

  // Each line built from its row of the String table, with the values of the English line in its places.
  it('describes a cell of the current palette', () => {
    const input = coloursInput(ALL_SPRITES, zhStrings), garden = paletteOf(gardenCode), zh = (info: Info) => linesOf(info, zhStrings);
    assert.deepStrictEqual(zh(describeColour(11, garden, input)),
      [format('颜色 {0} 显示为颜色 {1}（{2}）', 11, 139, '#00b543'), '精灵表中使用了此颜色', format('在 {0} 第 {1} 行设置', 'garden.p8', 6)]);
    assert.deepStrictEqual(zh(describeColour(0, garden, input)), [format('颜色 {0}（{1}）', 0, '#000000'), '绘制时透明', format('在 {0} 第 {1} 行设置', 'garden.p8', 6)]);
    assert.deepStrictEqual(zh(describeColour(11, { ...paletteOf(gardenCode, tried(11, 11)), tried: true }, input)),
      [format('颜色 {0}（{1}）', 11, '#00e436'), '精灵表中使用了此颜色', format('代码在 {1} 第 {2} 行将其设为颜色 {0}', 139, 'garden.p8', 6)]);
    assert.deepStrictEqual(lines23(describeColour(14, paletteOf(gardenCode, GARDEN, gardenClear(false)), input), zhStrings),
      ['精灵表中未使用此颜色 · 绘制时透明', `${format('在 {0} 第 {1} 行设置', 'garden.p8', 6)} · ${format('在 {0} 第 {1} 行设为透明', 'garden.p8', 7)}`]);
    assert.deepStrictEqual(lines23(describeColour(0, paletteOf(gardenCode, GARDEN, gardenClear(true)), input), zhStrings),
      ['', `${format('在 {0} 第 {1} 行设置', 'garden.p8', 6)} · ${format('在 {0} 第 {1} 行设为不透明', 'garden.p8', 8)}`]);
  });

  it('describes the image and its selection', () => {
    const zh = (info: Info) => linesOf(info, zhStrings);
    assert.deepStrictEqual(zh(describeImage(TILES, zhStrings)),
      [format('{0}：{1} × {2} 像素', 'tiles-x4.png', 256, 192), format('按 1/{0} 重新采样后为 {1} × {2} 像素', 4, 64, 48), '选择区域并拖到精灵表即可导入']);
    assert.deepStrictEqual(zh(describeImage(selected({ x: 16, y: 0, w: 2, h: 2 }, fitOf(true, false)), zhStrings)),
      [format('{0}：自像素 {3}，{4} 起的 {1} × {2} 个精灵', 'tiles-x4.png', 2, 2, 16, 0), '', '']);
    assert.deepStrictEqual(zh(describeImage(selected({ x: 19, y: 34, w: 1, h: 1 }, fitOf(true, true, 14)), zhStrings)),
      [format('{0}：自像素 {1}，{2} 起的 1 个精灵', 'tiles-x4.png', 19, 34), format('透明像素记为颜色 {0}', 14), '']);
    assert.deepStrictEqual(zh(describeImage(selected({ x: 19, y: 34, w: 1, h: 1 }, fitOf(false, true, 14)), zhStrings)),
      [format('{0}：自像素 {1}，{2} 起的 1 个精灵', 'tiles-x4.png', 19, 34), '所选像素均为透明', '']);
  });
});

// The fonts of the frames of the approved page (m7 flow Call 10): lark.p8 includes lark.text.lua at its line 6, its 12 px
// font is the default, and its 10 px font lacks three characters that the cart writes.
describe('the info of the Text page', () => {
  const F12 = 'fusion-pixel-12px-proportional-zh_hans.bdf', F10 = 'fusion-pixel-10px-proportional-zh_hans.bdf';
  const font12: TextFontShown = { code: 1, name: F12, size: 12, only: false, bytes: 1381, missing: [] };
  const font10: TextFontShown = { code: 2, name: F10, size: 10, only: false, bytes: 4588, missing: ['蛳', '孬', '鲅'] };
  const steady: TextShown = { fonts: [font12], default: 1, canAdd: true, texts: [], file: { name: 'lark.text.lua', line: 6 }, more: 2300, tokens: 692 };
  // The first show of a page may come before the numbers are worked out.
  const early: TextShown = { fonts: [{ ...font12, bytes: undefined }], default: 1, canAdd: true, texts: [], file: { name: 'lark.text.lua', line: 6 } };
  const NONE: TextShown = { fonts: [], canAdd: true, texts: [] };
  // The three lines as the bar shows them, and whether line 1 is a none, in the grey of what is not there.
  const shown = (info: Info, words: WebviewStrings = strings): { none: boolean; lines: string[] } => {
    const line = (parts: InfoPart[] = []) => parts.map(part => partText(part, words)).join(' · ');
    if (info.kind === 'result') throw new Error('the Text page describes no result');
    return { none: info.kind === 'none', lines: [info.kind === 'item' ? info.title : info.text, line(info.properties), line(info.relations)] };
  };
  const textInfo = (text: TextShown, font?: number, words: WebviewStrings = strings) => describeText(text, font, 'lark.p8', words);

  it('says No font as a none for a cart without a font, what a font is for, and where to get one', () => {
    is(textInfo(NONE), {
      kind: 'none', text: 'No font', properties: [text('Add a pixel font to print Chinese, Japanese and other text')],
      relations: [{ kind: 'fontGuide', text: 'Get a Pixel Font' }],
    });
  });

  it('names the generated file with the text that the cart still holds and the tokens, and links the line of the cart that includes it', () => {
    is(textInfo(steady), {
      kind: 'item', title: 'lark.text.lua', properties: [text('room for about 2,300 more characters of text'), text('692 tokens')],
      relations: [{ kind: 'include', text: 'included in lark.p8, line 6' }],
    });
  });

  it('leaves line 2 empty on a first show that comes before the numbers, and nothing else of the bar moves when they come', () => {
    assert.deepStrictEqual([shown(textInfo(early)), shown(textInfo(steady))], [
      { none: false, lines: ['lark.text.lua', '', 'included in lark.p8, line 6'] },
      { none: false, lines: ['lark.text.lua', 'room for about 2,300 more characters of text · 692 tokens', 'included in lark.p8, line 6'] },
    ]);
    assert.deepStrictEqual(shown(textInfo(early, 1)), { none: false, lines: [F12, '', ''] });
  });

  // The one number that matters then, which a line cut at its end would hide (m7 flow Ruling 60).
  it('gives only the bytes for which the export has no room, where the cart is over its capacity', () => {
    const over: TextShown = { ...steady, over: { bytes: 1234 } };
    is(textInfo(over), {
      kind: 'item', title: 'lark.text.lua', properties: [text('1,234 bytes over the cart\'s capacity')],
      relations: [{ kind: 'include', text: 'included in lark.p8, line 6' }],
    });
  });

  // The limit that binds, as the bars show each (m7 review F4).
  it('names each limit that the cart is over on the over line: the tokens, then the bytes, then the characters', () => {
    is(textInfo({ ...steady, over: { tokens: 103, bytes: 1234 } }), {
      kind: 'item', title: 'lark.text.lua', properties: [text('103 tokens over PICO-8\'s limit'), text('1,234 bytes over the cart\'s capacity')],
      relations: [{ kind: 'include', text: 'included in lark.p8, line 6' }],
    });
    const lineOf = (over: TextOver, words = strings) => shown(textInfo({ ...steady, over }, undefined, words), words).lines[1];
    assert.deepStrictEqual([lineOf({ characters: 65536, bytes: 1234, tokens: 103 }), lineOf({ characters: 2 }), lineOf({ tokens: 103 }, zhStrings)], [
      '103 tokens over PICO-8\'s limit · 1,234 bytes over the cart\'s capacity · 65,536 characters over PICO-8\'s limit', '2 characters over PICO-8\'s limit',
      '超出标记上限 103 个',
    ]);
  });

  it('says how far the text is over one cart where further carts take it, in bytes or else in characters, and no number besides', () => {
    const { more, ...without } = steady;
    const lineOf = (beyond: TextShown['beyond'], words = strings, others: Partial<TextShown> = {}) => shown(textInfo({ ...without, ...others, beyond }, undefined, words), words).lines[1];
    assert.deepStrictEqual([lineOf({ bytes: 3528 }), lineOf({ bytes: 3528, characters: 12 }), lineOf({ characters: 1234 })], [
      '3,528 bytes over one cart\'s capacity, too large for .p8.png', '3,528 bytes over one cart\'s capacity, too large for .p8.png',
      '1,234 characters over one cart\'s limit, too long for .p8.png',
    ]);
    assert.deepStrictEqual([lineOf({ bytes: 3528 }, zhStrings), lineOf({ characters: 1234 }, zhStrings)], ['超出单个卡带 3,528 字节，无法导出 .p8.png', '超出单个卡带的字符上限 1,234 个，无法导出 .p8.png']);
    // What keeps the game from running, or its text from being complete, comes first.
    assert.equal(lineOf({ bytes: 3528 }, strings, { over: { tokens: 103 } }), '103 tokens over PICO-8\'s limit');
  });

  it('names the text files that cannot be read, by the reason, after the limits that the cart is over', () => {
    const file = (name: string, fault?: TextFault) => ({ file: `../${name}`, name, path: `/texts/${name}`, ...(fault && { fault }) });
    const texts = [file('a.txt'), file('b.txt', 'notUtf8'), file('c.json', 'notFound'), file('d.csv', 'unreadable'), file('e.json', 'notFound')];
    const lineOf = (words = strings, others: Partial<TextShown> = {}) => shown(textInfo({ ...steady, texts, ...others }, undefined, words), words).lines[1];
    assert.deepStrictEqual([lineOf(), lineOf(zhStrings), lineOf(strings, { over: { bytes: 7 }, texts: texts.slice(0, 2) }), lineOf(strings, { beyond: { bytes: 7 }, texts: texts.slice(0, 1) })], [
      'c.json, e.json cannot be found · d.csv cannot be read · b.txt cannot be read as UTF-8',
      '找不到文本文件 c.json、e.json · 无法读取文本文件 d.csv · 文本文件 b.txt 的编码不是 UTF-8',
      '7 bytes over the cart\'s capacity · b.txt cannot be read as UTF-8', '7 bytes over one cart\'s capacity, too large for .p8.png',
    ]);
  });

  it('describes a selected font by its file, its share of the glyph data and whether it holds only the characters written after its code', () => {
    const two: TextShown = { ...steady, fonts: [font12, { ...font10, only: true, bytes: 167, missing: [] }] };
    is(textInfo(two, 2), { kind: 'item', title: F10, properties: [text('167 bytes'), text('only the characters written after \\^f2')], relations: [] });
    is(textInfo(two, 1), { kind: 'item', title: F12, properties: [text('1,381 bytes')], relations: [] });
    // Before the numbers only is all that line 2 says.
    const without: TextShown = { ...two, fonts: [{ ...font12, bytes: undefined }, { ...font10, only: true, bytes: undefined, missing: [] }] };
    assert.deepStrictEqual(shown(textInfo(without, 2)).lines, [F10, 'only the characters written after \\^f2', '']);
    assert.deepStrictEqual(shown(textInfo(without, 1)).lines, [F12, '', '']);
  });

  it('says that the file of a font that is not found cannot be found, alone on line 2', () => {
    const missing: TextShown = { ...steady, fonts: [font12, { code: 2, name: F10, only: true, missing: [] }] };
    assert.deepStrictEqual(shown(textInfo(missing, 2)), { none: false, lines: [F10, 'The font file cannot be found', ''] });
  });

  it('lists the characters that a font lacks on line 3', () => {
    const two: TextShown = { ...steady, fonts: [font12, font10] };
    assert.deepStrictEqual(shown(textInfo(two, 2)), { none: false, lines: [F10, '4,588 bytes', 'not in the font: 蛳, 孬, 鲅'] });
  });

  it('shows the cart\'s text with nothing selected for a code that the cart has no font of', () => {
    assert.deepStrictEqual(textInfo(steady, 4), textInfo(steady));
  });

  it('groups the numbers by thousands with a comma, in Chinese as well', () => {
    const big: TextShown = { ...steady, fonts: [{ ...font12, bytes: 1234567 }], more: 1234567, tokens: 999 };
    assert.deepStrictEqual(shown(textInfo(big)).lines.slice(1, 2), ['room for about 1,234,567 more characters of text · 999 tokens']);
    assert.deepStrictEqual(shown(textInfo(big, 1)).lines.slice(1, 2), ['1,234,567 bytes']);
    assert.deepStrictEqual(shown(textInfo(steady, undefined, zhStrings), zhStrings),
      { none: false, lines: ['lark.text.lua', '还可写约 2,300 字 · 692 个标记', '在 lark.p8 第 6 行包含'] });
    assert.deepStrictEqual(shown(textInfo({ ...big, over: { bytes: 4321 } }, undefined, zhStrings), zhStrings).lines.slice(1, 2), ['超出卡带容量 4,321 字节']);
    const two: TextShown = { ...steady, fonts: [font12, { ...font10, only: true }] };
    assert.deepStrictEqual(shown(textInfo(two, 2, zhStrings), zhStrings),
      { none: false, lines: [F10, '4,588 字节 · 仅包含写在 \\^f2 之后的字符', '字体中缺少：蛳、孬、鲅'] });
    assert.deepStrictEqual(shown(textInfo({ ...two, fonts: [font12, { code: 2, name: F10, only: false, missing: [] }] }, 2, zhStrings), zhStrings),
      { none: false, lines: [F10, '找不到字体文件', ''] });
    assert.deepStrictEqual(shown(textInfo(NONE, undefined, zhStrings), zhStrings),
      { none: true, lines: ['无字体', '添加像素字体后，print 可直接显示中文等文字', '获取像素字体'] });
  });
});
