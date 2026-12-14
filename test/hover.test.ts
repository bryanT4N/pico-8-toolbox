// The stub goes first, so that the glue below finds it in place of the vscode module.
import { disk, EventEmitter, Hover, host, installLs, memento as stateOf, ProgressLocation, resetHost, stubUri, TabInputCustom, tabGroup, uninstallLs } from './vscodeStub';
import * as assert from 'assert';
import * as fs from 'fs';
import { PNG } from 'pngjs';
import type * as vscode from 'vscode';
import { STANDARD_PALETTE } from '../src/cart/palette';
import type { CartCode } from '../src/code/ls';
import { openCartView } from '../src/commands/openCartView';
import { runCommand } from '../src/commands/cartCommands';
import { showInCartView } from '../src/commands/showInCartView';
import { activate, deactivate } from '../src/extension';
import { CartHoverProvider, HOVER_SELECTOR } from '../src/hover/hoverProvider';
import { sfxPng, spritePng } from '../src/hover/preview';
import type { PlayerOptions } from '../src/pico8/player';
import type { CartViewDeps } from '../src/view/cartView';
import { CodePalettes } from '../src/view/codePalettes';
import { PaletteStore } from '../src/view/paletteStore';
import { CartPanels } from '../src/view/panels';
import { HostMessage, RevealTarget } from '../src/view/protocol';
import { ALL_MAP, ALL_SPRITES } from '../src/cart/parts';
import { PartUsesStore } from '../src/view/partUses';
import { RecentCarts } from '../src/view/recent';
import { ShowTransparencyStore } from '../src/view/showTransparency';
import { TextRestore } from '../src/view/textRestore';
import { TransparencyStore } from '../src/view/transparencyStore';
import { SPLIT } from './artHelpers';
import { basicCart, cartText, codeOf, delay, fakeClock, fixture, lsApi, repoFile, sfxLine, sfxRows } from './helpers';
import { open as openView } from './hostHarness';
import { A, GARDEN, lit, pal, palt, tbl } from './paletteHelpers';

const BASIC = fs.readFileSync(fixture('basic.p8'), 'latin1');
const BASIC_CODE = 'spr(1,0,0)\nsfx(8)\nmusic(0)';
const SHOW = 'pico-8-toolbox.showInCartView';
const WAITING = 'Waiting for PICO-8-LS to read the workspace…';
const LINK = /^\[Show in Cart View\]\(command:pico-8-toolbox\.showInCartView\?([^()\s]*)\)$/;

// A cart that a window without a folder has open.
const ALONE = stubUri('/carts/alone.p8') as unknown as vscode.Uri;

function textDocument(path: string, text: string) {
  const lines = text.split(/\r?\n/);
  return { uri: stubUri(path), getText: () => text, lineAt: (line: number) => ({ text: lines[line] }) };
}

const memento = (values: Record<string, unknown> = {}): vscode.Memento => stateOf(values).state;

// The hover's paragraphs with the backslash escapes taken out, so that a test reads the text as it shows.
const shown = (hover: Hover) => hover.contents.value.split('\n\n').map(p => (LINK.test(p) ? p : p.replace(/\\(.)/g, '$1')));
// VS Code parses the link as a uri, which decodes its query, and then decodes the query again to read the arguments.
const linkArgs = (paragraph: string) => JSON.parse(decodeURIComponent(decodeURIComponent(LINK.exec(paragraph)![1])));
const image = (png: Buffer) => `![](data:image/png;base64,${png.toString('base64')})`;

// How VS Code 1.90 matches the pattern of a document filter against the path of a file: ** spans any folders, *
// any characters within a name, [...] one character of the set, and every other character only itself, in its case.
function globMatches(pattern: string, file: string): boolean {
  const source = pattern.replace(/\*\*\/|\*|\[[^\]]+\]|[^*[]/g, part => {
    if (part === '**/') return '(?:.*[/\\\\])?';
    if (part === '*') return '[^/\\\\]*';
    return part.startsWith('[') ? part : part.replace(/[.+?^${}()|\]\\]/g, '\\$&');
  });
  return new RegExp(`^${source}$`).test(file);
}

// The provider gets the settings of the carts from the states given, or from empty ones, and Show Transparency from the
// global state given, and reads the code with a service of its own, which is disposed after the hover.
async function hoverAt(document: ReturnType<typeof textDocument>, line: number, character: number,
  options: { shared?: vscode.Memento; palette?: vscode.Memento; transparency?: vscode.Memento; global?: vscode.Memento; recent?: RecentCarts } = {},
): Promise<Hover | undefined> {
  const codePalettes = new CodePalettes();
  const provider = new CartHoverProvider({
    shared: new PartUsesStore(options.shared ?? memento()), palette: new PaletteStore(options.palette ?? memento()),
    transparency: new TransparencyStore(options.transparency ?? memento()), showTransparency: new ShowTransparencyStore(options.global ?? memento()),
    codePalettes, recent: options.recent ?? new RecentCarts(),
  });
  try {
    const hover = await provider.provideHover(document as unknown as vscode.TextDocument, { line, character } as vscode.Position);
    return hover as unknown as Hover | undefined;
  } finally {
    codePalettes.dispose();
  }
}

describe('hover in the code', () => {
  afterEach(resetHost);

  it('previews the sprite, the sfx and the song that a literal in a .p8 names, with the facts of the info bar and a link that shows it in the cart view', async () => {
    const document = textDocument('/carts/basic.p8', BASIC);
    const memory = basicCart().memory;
    const sprite = (await hoverAt(document, 4, 4))!;
    assert.deepEqual(shown(sprite).slice(0, -1), ['**Sprite 1**', image(spritePng(memory, 1, STANDARD_PALETTE)), 'x 8, y 0 · flags 0 · on the map']);
    assert.deepEqual(linkArgs(shown(sprite).at(-1)!), ['file:///carts/basic.p8', { tab: 'sprites', sprite: 1 }]);
    assert.deepEqual(sprite.range, { startLine: 4, startCharacter: 4, endLine: 4, endCharacter: 5 });
    assert.deepEqual(sprite.contents.isTrusted, { enabledCommands: [SHOW] });
    const sfx = (await hoverAt(document, 5, 4))!;
    assert.deepEqual(shown(sfx).slice(0, -1),
      ['**SFX 8**', image(sfxPng(memory, 8)), 'In music · speed 16 · instruments SFX 1 · patterns 0–2, channel 0']);
    assert.deepEqual(linkArgs(shown(sfx).at(-1)!), ['file:///carts/basic.p8', { tab: 'sfx', sfx: 8 }]);
    const music = (await hoverAt(document, 6, 6))!;
    assert.deepEqual(shown(music).slice(0, -1),
      ['**Song at pattern 0**', 'patterns 0–2, then back to 0 · channel 0 only · instruments SFX 1–2 · SFX 4, 8']);
    assert.deepEqual(linkArgs(shown(music).at(-1)!), ['file:///carts/basic.p8', { tab: 'music', selection: { kind: 'song', song: 0 } }]);
  });
  it('names the flags of a sprite, the loop or length of an sfx and a waveform instrument, which has no graph', async () => {
    const basic = textDocument('/carts/basic.p8', BASIC.replace(BASIC_CODE, 'spr(2)\nsfx(0)'));
    const texts = async (document: ReturnType<typeof textDocument>, line: number, character: number) =>
      shown((await hoverAt(document, line, character))!).slice(0, -1);
    assert.deepEqual((await texts(basic, 4, 4)).at(-1), 'x 16, y 0 · flags 0, 2, 7 · on the map');
    assert.deepEqual(await texts(basic, 5, 4), ['**SFX 0**', 'Not in music · speed 1 · waveform instrument']);
    const loops = textDocument('/carts/loops.p8', cartText([
      ['__lua__', ['sfx(1)', 'sfx(2)']],
      ['__sfx__', sfxRows({ 1: sfxLine('00100208', ['18070']), 2: sfxLine('00100400', ['18070']) })],
    ]));
    assert.deepEqual((await texts(loops, 3, 4)).at(-1), 'Not in music · speed 16 · loop 2–8');
    assert.deepEqual((await texts(loops, 4, 4)).at(-1), 'Not in music · speed 16 · length 4');
  });
  it('describes the song that music(n) starts, and the pattern for any other n up to 63, and links to the song or the pattern', async () => {
    const lines = ['music(4)', 'music(60)', 'music(1)', 'music(61)', 'music(3)', 'music(64)'];
    const basic = textDocument('/carts/basic.p8', BASIC.replace(BASIC_CODE, lines.join('\n')));
    const hover = async (line: number) => {
      const paragraphs = shown((await hoverAt(basic, line, 6))!);
      return { texts: paragraphs.slice(0, -1), target: linkArgs(paragraphs.at(-1)!)[1] };
    };
    const song = (n: number) => ({ tab: 'music', selection: { kind: 'song', song: n } });
    const pattern = (n: number) => ({ tab: 'music', selection: { kind: 'pattern', pattern: n } });
    // 4 off on channel 3 is its placeholder and names no sfx (design 3.1).
    const muted = 'muted SFX 4 (channels 1–2)';
    assert.deepEqual(await hover(4), { texts: ['**Song at pattern 4**', 'pattern 4, then stops · channel 0 only · SFX 4, 10'], target: song(1) });
    assert.deepEqual(await hover(5), { texts: ['**Song at pattern 60**', 'patterns 60–63, then stops · channel 0 only · SFX 4, 10'], target: song(2) });
    assert.deepEqual(await hover(6), { texts: ['**Pattern 1**', `in the song at 0 · SFX 8 · ${muted}`], target: pattern(1) });
    assert.deepEqual(await hover(7), { texts: ['**Pattern 61**', `in the song at 60 · SFX 10 · ${muted}`], target: pattern(61) });
    assert.deepEqual(await hover(8), { texts: ['**Pattern 3**', 'empty'], target: pattern(3) });
    assert.equal(await hoverAt(basic, 9, 6), undefined);
  });
  it('gives no link for a sprite of the shared memory where every part is map, nor for a section it cannot read, and escapes the cart name', async () => {
    const shared = memento({ 'pico-8-toolbox.sharedRegion:file:///carts/basic.p8': [...ALL_MAP] });
    const basic = textDocument('/carts/basic.p8', BASIC.replace(BASIC_CODE, 'spr(200)'));
    assert.deepEqual(shown((await hoverAt(basic, 4, 4, { shared }))!),
      ['Sprite 200 is in the shared memory, which this cart uses as map.']);
    const neverSet = shown((await hoverAt(basic, 4, 4))!);
    assert.deepEqual([neverSet[0], neverSet[2]], ['**Sprite 200**', 'x 64, y 96 · no flags · not on the map']);
    const bad = textDocument('/carts/[x]_y*.p8', BASIC.replace('0001800000c07', '0001800000C07'));
    const deaf = 'The \\_\\_sfx\\_\\_ section of \\[x\\]\\_y\\*\\.p8 has a line that PICO\\-8 Toolbox cannot read \\(line 303\\)\\.';
    assert.deepEqual([(await hoverAt(bad, 5, 4))!.contents.value, (await hoverAt(bad, 6, 6))!.contents.value], [deaf, deaf]);
    assert.equal(shown((await hoverAt(bad, 4, 4))!)[0], '**Sprite 1**');
  });
  // Under SPLIT sprite 130 lies in part 0, map, sprite 250 in part 7, other data, and sprite 200 in part 4, sprites.
  it('gives the words of its use and no picture for a sprite of a part that is not sprites', async () => {
    const shared = memento({ 'pico-8-toolbox.sharedRegion:file:///carts/basic.p8': [...SPLIT] });
    const basic = textDocument('/carts/basic.p8', BASIC.replace(BASIC_CODE, 'spr(130)\nspr(250)\nspr(200)'));
    const at = async (line: number) => shown((await hoverAt(basic, line, 4, { shared }))!);
    assert.deepEqual([await at(4), await at(5)], [
      ['Sprite 130 is in the shared memory, which this cart uses as map.'],
      ['Sprite 250 is in the shared memory, which this cart uses for other data.']]);
    const sprite200 = await at(6);
    assert.deepEqual(sprite200.slice(0, 2), ['**Sprite 200**', image(spritePng(basicCart().memory, 200, STANDARD_PALETTE))]);
    assert.deepEqual(linkArgs(sprite200.at(-1)!), ['file:///carts/basic.p8', { tab: 'sprites', sprite: 200 }]);
  });
  it('previews a sprite in the cart\'s current palette', async function () {
    this.timeout(3000);
    // The cart A, whose code holds spr(1) on line 3, counted from 0, includes game.lua, and holds spr(130) and sfx(8) on
    // lines 5 and 6, and whose sprite 1 starts with a pixel of 11.
    const text = cartText([['__lua__', ['spr(1)', '#include game.lua', 'spr(130)', 'sfx(8)']], ['__gfx__', ['0'.repeat(8) + 'b'.repeat(8) + '0'.repeat(112)]]]);
    const cart = textDocument('/carts/a.p8', text);
    disk.set(A, Buffer.from(text));
    const lua = textDocument('/carts/game.lua', 'spr(1)\n');
    // The colour of the first pixel of the hover's picture.
    const first = (hover: Hover | undefined) => {
      const png = PNG.sync.read(Buffer.from(/\(data:image\/png;base64,([^)]*)\)/.exec(hover!.contents.value)![1], 'base64'));
      return '#' + [...png.data.subarray(0, 3)].map(value => value.toString(16).padStart(2, '0')).join('');
    };
    // PICO-8-LS of version 3, whose answer for A, after the wait given, sets GARDEN by a table call.
    let asked = 0;
    const answers: Promise<CartCode>[] = [];
    const answering = (ms: number) => installLs(lsApi({
      apiVersion: 3,
      cartCode: () => {
        asked++;
        const answer = delay(ms).then(() => codeOf([A], [pal(3, tbl([0, GARDEN[0]], ...GARDEN.slice(1)), lit(1))]));
        answers.push(answer);
        return answer;
      },
    }));
    // GARDEN with entry 11 at 138, tried on A.
    const palette = memento({ ['pico-8-toolbox.palette:' + A]: GARDEN.map((value, entry) => (entry === 11 ? 138 : value)) });
    answering(0);
    const tried = [first(await hoverAt(cart, 3, 4, { palette })), first(await hoverAt(lua, 0, 4, { palette }))];
    const askedWhenTried = asked;
    const read = first(await hoverAt(cart, 3, 4));
    uninstallLs();
    const withoutLs = first(await hoverAt(cart, 3, 4));
    answering(1000);
    // Under SPLIT sprite 130 lies in part 0, map, so its hover shows a note; neither the note nor the item of sfx(8) draws
    // a palette, and each comes at once without a request. The milliseconds that each hover took, and what it shows.
    const shared = memento({ ['pico-8-toolbox.sharedRegion:' + A]: [...SPLIT] });
    const timed = async (hovering: Promise<Hover | undefined>) => {
      const from = Date.now(), hover = await hovering;
      return { ms: Date.now() - from, hover: hover! };
    };
    const askedBefore = asked;
    const note = await timed(hoverAt(cart, 5, 4, { shared })), sfx = await timed(hoverAt(cart, 6, 4));
    const askedForNone = asked - askedBefore;
    const slow = await timed(hoverAt(cart, 3, 4));
    await Promise.all(answers);
    assert.deepStrictEqual([tried, askedWhenTried, read, withoutLs, first(slow.hover)], [['#a8e72e', '#a8e72e'], 0, '#00b543', '#00e436', '#00e436']);
    assert.deepStrictEqual([shown(note.hover), shown(sfx.hover)[0], askedForNone],
      [['Sprite 130 is in the shared memory, which this cart uses as map.'], '**SFX 8**', 0]);
    assert.ok(note.ms < 250 && sfx.ms < 250, `the note came ${note.ms} ms and the sfx ${sfx.ms} ms after they were asked for`);
    assert.ok(slow.ms >= 290 && slow.ms < 700, `the picture came ${slow.ms} ms after it was asked for`);
  });
  // With Show Transparency pressed, the picture shows the cart's current transparent colours as the chequered ground,
  // #a0a0a0 in the square of its first pixel: those tried, else those that the code sets (m6 Calls 4 and 9).
  it('previews a sprite with its transparent colours as the chequered ground, with Show Transparency pressed', async function () {
    this.timeout(3000);
    // The cart A, whose code holds spr(1) on line 3, counted from 0, and whose sprite 1 starts with a pixel of 11.
    const text = cartText([['__lua__', ['spr(1)']], ['__gfx__', ['0'.repeat(8) + 'b'.repeat(8) + '0'.repeat(112)]]]);
    const cart = textDocument('/carts/a.p8', text);
    disk.set(A, Buffer.from(text));
    const first = (hover: Hover | undefined) => {
      const png = PNG.sync.read(Buffer.from(/\(data:image\/png;base64,([^)]*)\)/.exec(hover!.contents.value)![1], 'base64'));
      return '#' + [...png.data.subarray(0, 3)].map(value => value.toString(16).padStart(2, '0')).join('');
    };
    // PICO-8-LS of version 3, whose answer for A makes colour 11 transparent by palt(11,true).
    installLs(lsApi({ apiVersion: 3, cartCode: async () => codeOf([A], [palt(3, 11, true)]) }));
    const on = memento({ 'pico-8-toolbox.showTransparency': true });
    // Colour 11 tried opaque, with colour 0 transparent as by default; and the standard palette tried, under which the
    // transparent colours are still those that the code sets.
    const transparency = memento({ ['pico-8-toolbox.transparency:' + A]: STANDARD_PALETTE.map(value => value === 0) });
    const palette = memento({ ['pico-8-toolbox.palette:' + A]: [...STANDARD_PALETTE] });
    const shows = [
      first(await hoverAt(cart, 3, 4)), first(await hoverAt(cart, 3, 4, { global: on })), first(await hoverAt(cart, 3, 4, { global: on, transparency })),
      first(await hoverAt(cart, 3, 4, { global: on, palette })),
    ];
    assert.deepStrictEqual(shows, ['#00e436', '#a0a0a0', '#00e436', '#a0a0a0']);
  });
  it('passes the cart uri to the command as it is, whatever characters it holds', async () => {
    const link = shown((await hoverAt(textDocument('/carts/a (1) 100%25.p8', BASIC), 4, 4))!).at(-1)!;
    assert.deepEqual(linkArgs(link), ['file:///carts/a (1) 100%25.p8', { tab: 'sprites', sprite: 1 }]);
  });
  it('gives no hover off a number, in a file that is not a cart, nor in a .lua that is not a file on disk', async () => {
    const basic = textDocument('/carts/basic.p8', BASIC);
    assert.deepEqual(await Promise.all([hoverAt(basic, 4, 1), hoverAt(basic, 4, 5), hoverAt(basic, 3, 4)]), [undefined, undefined, undefined]);
    assert.equal(await hoverAt(textDocument('/carts/notes.p8', 'spr(1)\n'), 0, 4), undefined);
    disk.set('file:///carts/main.p8', Buffer.from(BASIC.replace(BASIC_CODE, '#include game.lua')));
    const lua = textDocument('/carts/game.lua', 'spr(1)\n');
    assert.notEqual(await hoverAt(lua, 0, 4), undefined);
    assert.equal(await hoverAt({ ...lua, uri: { ...lua.uri, scheme: 'git' } }, 0, 4), undefined);
  });
  it('previews from the cart that includes a .lua, the one viewed most recently, with unsaved changes, and names the cart', async () => {
    const including = (flags: string) => BASIC.replace(BASIC_CODE, '#include game.lua').replace('00018500', flags);
    disk.set('file:///carts/a.p8', Buffer.from(including('00018500')));
    disk.set('file:///carts/b.p8', Buffer.from(including('00038500')));
    disk.set('file:///carts/c.p8', Buffer.from(BASIC));
    const lua = textDocument('/carts/game.lua', 'spr(1)\n');
    const recent = new RecentCarts();
    const cartOf = async () => {
      const paragraphs = shown((await hoverAt(lua, 0, 4, { recent }))!);
      return [paragraphs.at(-3), paragraphs.at(-2), linkArgs(paragraphs.at(-1)!)[0]];
    };
    assert.deepEqual(await cartOf(), ['x 8, y 0 · flags 0 · on the map', 'Cart: a.p8', 'file:///carts/a.p8']);
    recent.touch('/carts/b.p8');
    assert.deepEqual(await cartOf(), ['x 8, y 0 · flags 0, 1 · on the map', 'Cart: b.p8', 'file:///carts/b.p8']);
    host.documents = [textDocument('/carts/c.p8', including('00078500'))];
    recent.touch('/carts/c.p8');
    assert.deepEqual(await cartOf(), ['x 8, y 0 · flags 0, 1, 2 · on the map', 'Cart: c.p8', 'file:///carts/c.p8']);
    assert.equal(await hoverAt(textDocument('/carts/other.lua', 'spr(1)\n'), 0, 4, { recent }), undefined);
  });
  it('is given for .p8 and .lua files on disk whose extension has any case, as VS Code matches the file patterns', () => {
    const paths = ['/carts/game.p8', 'C:\\Carts\\GAME.P8', '/carts/Game.P8', '/carts/game.p8.png', '/carts/game.p88',
      '/carts/main.lua', 'C:\\Carts\\MAIN.LUA', '/carts/main.Lua', '/carts/game.p8.lua', '/carts/notes.txt'];
    const patterns = HOVER_SELECTOR.flatMap(filter => (typeof filter.pattern === 'string' ? [filter.pattern] : []));
    assert.deepEqual(patterns.map(pattern => paths.filter(file => globMatches(pattern, file))), [
      ['/carts/game.p8', 'C:\\Carts\\GAME.P8', '/carts/Game.P8'],
      ['/carts/main.lua', 'C:\\Carts\\MAIN.LUA', '/carts/main.Lua', '/carts/game.p8.lua']]);
  });
});

describe('Show in Cart View', () => {
  afterEach(resetHost);
  const sfx8: RevealTarget = { tab: 'sfx', sfx: 8 };
  const opened = () => host.executed.map(([command, uri, viewType, column]) => [command, String(uri), viewType, column]);

  it('reveals the item in the cart view of the cart when one is open', async () => {
    const panels = new CartPanels();
    const posted: HostMessage[] = [];
    const panel = {
      visible: true,
      active: true,
      revealed: 0,
      reveal() { panel.revealed++; },
      webview: { postMessage: async (message: HostMessage) => { posted.push(message); return true; } },
      onDidChangeViewState: new EventEmitter<void>().event,
    };
    panels.register('file:///carts/basic.p8', panel as unknown as vscode.WebviewPanel);
    await showInCartView(panels, 'file:///carts/basic.p8', sfx8);
    assert.deepEqual([posted, panel.revealed, host.executed], [[{ type: 'reveal', target: sfx8 }], 1, []]);
  });
  it('opens the cart view beside, or in the group of a cart view tab not loaded yet, and leaves the item for the view to reveal once ready', async () => {
    const panels = new CartPanels();
    await showInCartView(panels, 'file:///carts/basic.p8', sfx8);
    assert.deepEqual(opened(), [['vscode.openWith', 'file:///carts/basic.p8', 'pico-8-toolbox.cart', -2]]);
    assert.deepEqual(panels.takePendingReveal('file:///carts/basic.p8'), sfx8);
    host.executed = [];
    host.tabGroups = [tabGroup(3, [new TabInputCustom(stubUri('/carts/basic.p8.png'), 'pico-8-toolbox.cartImage')])];
    await showInCartView(panels, 'file:///carts/basic.p8.png', { tab: 'sprites', sprite: 3 });
    assert.deepEqual(opened(), [['vscode.openWith', 'file:///carts/basic.p8.png', 'pico-8-toolbox.cartImage', 3]]);
  });
  it('forgets the item when the cart view cannot be opened, so that the next view of the cart does not select it, and passes the error on', async () => {
    const panels = new CartPanels();
    host.commandError = new Error('the file does not exist');
    await assert.rejects(showInCartView(panels, 'file:///carts/gone.p8', sfx8), /the file does not exist/);
    assert.deepEqual([opened(), panels.takePendingReveal('file:///carts/gone.p8')],
      [[['vscode.openWith', 'file:///carts/gone.p8', 'pico-8-toolbox.cart', -2]], undefined]);
  });
  it('does nothing for arguments that are not a cart uri and a target in range', async () => {
    const panels = new CartPanels();
    await showInCartView(panels, 42, sfx8);
    await showInCartView(panels, 'file:///carts/basic.p8', { tab: 'sfx', sfx: 64 });
    await showInCartView(panels, 'file:///carts/basic.p8', undefined);
    assert.deepEqual([host.executed, panels.takePendingReveal('file:///carts/basic.p8')], [[], undefined]);
  });
  it('takes only a .p8 or .p8.png uri, in any case and of any scheme, and neither reveals nor keeps the item for another file', async () => {
    const panels = new CartPanels();
    const posted: HostMessage[] = [];
    const panel = {
      visible: true,
      active: true,
      revealed: 0,
      reveal() { panel.revealed++; },
      webview: { postMessage: async (message: HostMessage) => { posted.push(message); return true; } },
      onDidChangeViewState: new EventEmitter<void>().event,
    };
    panels.register('file:///carts/notes.txt', panel as unknown as vscode.WebviewPanel);
    for (const uri of ['file:///carts/notes.txt', 'file:///carts/notes.txt.p8x', 'untitled:Untitled-1']) await showInCartView(panels, uri, sfx8);
    assert.deepEqual([posted, panel.revealed, host.executed], [[], 0, []]);
    assert.deepEqual(['file:///carts/notes.txt', 'file:///carts/notes.txt.p8x', 'untitled:Untitled-1'].map(key => panels.takePendingReveal(key)),
      [undefined, undefined, undefined]);
    await showInCartView(panels, 'file:///carts/BASIC.P8', sfx8);
    await showInCartView(panels, 'git:/carts/basic.P8.Png', sfx8);
    assert.deepEqual(opened(), [
      ['vscode.openWith', 'file:///carts/BASIC.P8', 'pico-8-toolbox.cart', -2],
      ['vscode.openWith', 'git:/carts/basic.P8.Png', 'pico-8-toolbox.cartImage', -2]]);
  });
});

describe('Open Cart View on a .lua', () => {
  afterEach(resetHost);
  const lua = stubUri('/carts/game.lua') as unknown as vscode.Uri;
  const includes = Buffer.from(BASIC.replace(BASIC_CODE, '#include game.lua'));
  const opened = () => host.executed.map(([command, uri, viewType]) => [command, String(uri), viewType]);

  it('says so when no cart in the folder includes the file', async () => {
    disk.set('file:///carts/basic.p8', Buffer.from(BASIC));
    await openCartView(lua, new RecentCarts());
    assert.deepEqual([host.messages, host.executed], [['No .p8 file in the folder of game.lua includes it with #include.'], []]);
  });
  it('opens the cart that includes the file', async () => {
    disk.set('file:///carts/basic.p8', Buffer.from(BASIC));
    disk.set('file:///carts/main.p8', includes);
    await openCartView(lua, new RecentCarts());
    assert.deepEqual([opened(), host.quickPicks], [[['vscode.openWith', 'file:///carts/main.p8', 'pico-8-toolbox.cart']], []]);
  });
  it('lets the user pick one of several carts, the most recently viewed first', async () => {
    for (const name of ['a', 'b', 'c']) disk.set(`file:///carts/${name}.p8`, includes);
    const recent = new RecentCarts();
    recent.touch('/carts/b.p8');
    recent.touch('/carts/c.p8');
    host.pick = items => items[2];
    await openCartView(lua, recent);
    const [{ items, options }] = host.quickPicks;
    assert.deepEqual([(items as { label: string }[]).map(item => item.label), options], [['c.p8', 'b.p8', 'a.p8'], { placeHolder: 'Select a cart that includes game.lua' }]);
    assert.deepEqual(opened(), [['vscode.openWith', 'file:///carts/a.p8', 'pico-8-toolbox.cart']]);
    host.pick = () => undefined;
    await openCartView(lua, recent);
    assert.equal(host.executed.length, 1);
  });
  it('asks for a .p8 or an included .lua file when given another file', async () => {
    await openCartView(stubUri('/carts/notes.txt') as unknown as vscode.Uri, new RecentCarts());
    assert.deepEqual(host.messages, ['Open a .p8 file, or a .lua file that a .p8 file includes, to open its cart view.']);
  });
});

describe('Run', () => {
  afterEach(resetHost);
  const lua = stubUri('/carts/game.lua') as unknown as vscode.Uri;
  const includes = Buffer.from(BASIC.replace(BASIC_CODE, '#include game.lua'));
  const runner = () => {
    const ran: string[][] = [];
    return { ran, actions: { run: async (cart: { uri: vscode.Uri; format: string }) => { ran.push([String(cart.uri), cart.format]); } } };
  };

  it('on a .lua runs the cart that includes it, the most recently viewed of several first in the list', async () => {
    const { ran, actions } = runner();
    disk.set('file:///carts/basic.p8', Buffer.from(BASIC));
    disk.set('file:///carts/main.p8', includes);
    await runCommand(actions, new RecentCarts(), lua);
    assert.deepEqual([ran, host.quickPicks], [[['file:///carts/main.p8', 'p8']], []]);
    for (const name of ['a', 'b']) disk.set(`file:///carts/${name}.p8`, includes);
    const recent = new RecentCarts();
    recent.touch('/carts/b.p8');
    host.pick = items => items[1];
    await runCommand(actions, recent, lua);
    const [{ items, options }] = host.quickPicks;
    assert.deepEqual([(items as { label: string }[]).map(item => item.label), options], [['b.p8', 'a.p8', 'main.p8'], { placeHolder: 'Select a cart that includes game.lua' }]);
    host.pick = () => undefined;
    await runCommand(actions, recent, lua);
    assert.deepEqual(ran, [['file:///carts/main.p8', 'p8'], ['file:///carts/a.p8', 'p8']]);
  });
  it('on a .lua that no cart includes says so and runs nothing', async () => {
    const { ran, actions } = runner();
    disk.set('file:///carts/basic.p8', Buffer.from(BASIC));
    await runCommand(actions, new RecentCarts(), lua);
    assert.deepEqual([host.messages, ran], [['No .p8 file in the folder of game.lua includes it with #include.'], []]);
  });
});

describe('the carts of a .lua with PICO-8-LS', () => {
  const including = (name: string) => Buffer.from(BASIC.replace(BASIC_CODE, `#include ${name}`));
  const lua = textDocument('/ws/lib/game.lua', 'spr(1)\n');
  const uriOf = (document: ReturnType<typeof textDocument>) => document.uri as unknown as vscode.Uri;
  const opened = () => host.executed.map(([command, uri]) => [command, String(uri)]);
  const answering = (cartsIncluding: () => Promise<string[]>) => installLs(lsApi({ cartsIncluding }));
  const offered = () => host.quickPicks.map(({ items }) => (items as { label: string; description?: string }[]).map(item => [item.label, item.description]));
  const cartLine = async (document: ReturnType<typeof textDocument>, recent: RecentCarts) => shown((await hoverAt(document, 0, 4, { recent }))!).at(-2);
  beforeEach(() => {
    host.workspaceFolders = ['/ws'];
    disk.set('file:///ws/game/main.p8', including('../lib/game.lua'));
  });
  afterEach(resetHost);

  it('previews a .lua from the cart PICO-8-LS names in another folder of the workspace', async () => {
    answering(async () => ['file:///ws/game/main.p8']);
    const paragraphs = shown((await hoverAt(lua, 0, 4))!);
    assert.deepEqual([paragraphs.at(-2), linkArgs(paragraphs.at(-1)!)[0]], ['Cart: game/main.p8', 'file:///ws/game/main.p8']);
    await openCartView(uriOf(lua), new RecentCarts());
    assert.deepEqual([opened(), host.quickPicks], [[['vscode.openWith', 'file:///ws/game/main.p8']], []]);
  });
  it('on a .lua for which PICO-8-LS finds no cart in the workspace, says so of the workspace', async () => {
    answering(async () => []);
    await openCartView(uriOf(lua), new RecentCarts());
    assert.deepEqual([host.messages, host.executed], [['No .p8 file in the workspace includes game.lua with #include.'], []]);
    assert.equal(await hoverAt(lua, 0, 4), undefined);
  });
  it('in the workspace, adds the carts of the folder of the .lua that include it, as one in a folder that PICO-8-LS does not read', async () => {
    // PICO-8-LS does not read a folder that files.exclude hides, nor a folder inside a workspace folder whose name starts
    // with a dot.
    disk.set('file:///ws/lib/side.p8', including('game.lua'));
    answering(async () => []);
    assert.equal(await cartLine(lua, new RecentCarts()), 'Cart: side.p8');
    await openCartView(uriOf(lua), new RecentCarts());
    assert.deepEqual([opened(), host.messages], [[['vscode.openWith', 'file:///ws/lib/side.p8']], []]);
  });
  it('in the workspace, offers the carts PICO-8-LS names first, then those of the folder it does not name, each once', async () => {
    disk.set('file:///ws/lib/side.p8', including('game.lua'));
    disk.set('file:///ws/lib/zz.p8', including('game.lua'));
    answering(async () => ['file:///ws/game/main.p8', 'file:///ws/lib/side.p8']);
    await openCartView(uriOf(lua), new RecentCarts());
    assert.deepEqual(offered(), [[['main.p8', 'game'], ['side.p8', undefined], ['zz.p8', undefined]]]);
    assert.equal(await cartLine(lua, new RecentCarts()), 'Cart: game/main.p8');
  });
  it('on a .lua outside the workspace, offers the carts of its folder with those PICO-8-LS names', async () => {
    disk.set('file:///loose/a.p8', including('game.lua'));
    disk.set('file:///elsewhere/b.p8', including('../loose/game.lua'));
    answering(async () => ['file:///elsewhere/b.p8']);
    const loose = textDocument('/loose/game.lua', 'spr(1)\n');
    const recent = new RecentCarts();
    await openCartView(uriOf(loose), recent);
    // The folder of b.p8 is outside the workspace, so its path stays whole.
    assert.deepEqual(offered(), [[['a.p8', undefined], ['b.p8', '/elsewhere']]]);
    assert.equal(await cartLine(loose, recent), 'Cart: a.p8');
    recent.touch('/elsewhere/b.p8');
    assert.equal(await cartLine(loose, recent), 'Cart: /elsewhere/b.p8');
  });
  it('lists a cart of the folder of a .lua outside the workspace once when PICO-8-LS names it too', async () => {
    disk.set('file:///loose/a.p8', including('game.lua'));
    answering(async () => ['file:///elsewhere/b.p8', 'file:///loose/a.p8']);
    await openCartView(uriOf(textDocument('/loose/game.lua', 'spr(1)\n')), new RecentCarts());
    assert.deepEqual(offered(), [[['a.p8', undefined], ['b.p8', '/elsewhere']]]);
  });
  it('tells apart carts of the same name in other folders by their folder in the workspace', async () => {
    answering(async () => ['file:///ws/demo/main.p8', 'file:///ws/game/main.p8']);
    await openCartView(uriOf(lua), new RecentCarts());
    assert.deepEqual(offered(), [[['main.p8', 'demo'], ['main.p8', 'game']]]);
  });
  it('describes a cart at the root of a workspace folder by the name of that folder', async () => {
    disk.set('file:///ws/lib/main.p8', including('util.lua'));
    disk.set('file:///ws/main.p8', including('lib/util.lua'));
    answering(async () => ['file:///ws/game/main.p8', 'file:///ws/lib/main.p8', 'file:///ws/main.p8']);
    const util = textDocument('/ws/lib/util.lua', 'spr(1)\n');
    const recent = new RecentCarts();
    await openCartView(uriOf(util), recent);
    assert.deepEqual(offered(), [[['main.p8', 'game'], ['main.p8', undefined], ['main.p8', 'ws']]]);
    recent.touch('/ws/lib/main.p8');
    assert.equal(await cartLine(util, recent), 'Cart: main.p8');
    recent.touch('/ws/main.p8');
    assert.equal(await cartLine(util, recent), 'Cart: ws/main.p8');
  });
  it('falls back to the carts of the folder when the request to PICO-8-LS fails', async () => {
    disk.set('file:///ws/lib/side.p8', including('game.lua'));
    answering(async () => { throw new Error('the server is restarting'); });
    assert.equal(shown((await hoverAt(lua, 0, 4))!).at(-2), 'Cart: side.p8');
    await openCartView(uriOf(textDocument('/ws/lib/orphan.lua', 'spr(1)\n')), new RecentCarts());
    assert.deepEqual(host.messages, ['No .p8 file in the folder of orphan.lua includes it with #include.']);
  });
  it('shows nothing for an answer of PICO-8-LS within 500 ms, and a notification from then on until a later one comes, which the hover does not show', async function () {
    this.timeout(5000);
    answering(() => delay(100).then(() => ['file:///ws/game/main.p8']));
    await openCartView(uriOf(lua), new RecentCarts());
    assert.deepEqual(host.progress, []);
    let answer!: (carts: string[]) => void;
    const later = new Promise<string[]>(resolve => { answer = resolve; });
    answering(() => later);
    const opening = openCartView(uriOf(lua), new RecentCarts());
    const hovering = cartLine(lua, new RecentCarts());
    await delay(400);
    assert.deepEqual(host.progress, []);
    await delay(200);
    assert.deepEqual(host.progress, [{ title: WAITING, location: ProgressLocation.Notification, closed: false }]);
    answer(['file:///ws/game/main.p8']);
    await opening;
    assert.deepEqual(host.progress, [{ title: WAITING, location: ProgressLocation.Notification, closed: true }]);
    assert.deepEqual([opened(), await hovering], [[['vscode.openWith', 'file:///ws/game/main.p8'], ['vscode.openWith', 'file:///ws/game/main.p8']], 'Cart: game/main.p8']);
  });
});

describe('activation', () => {
  afterEach(resetHost);

  // What VS Code gives activate in a window with these states, each empty unless it is given.
  interface States { workspace?: vscode.Memento; global?: vscode.Memento }
  const contextOf = ({ workspace = memento(), global = memento() }: States = {}) => ({
    subscriptions: [] as { dispose(): void }[], workspaceState: workspace, globalState: global, extensionUri: stubUri('/extension'), globalStorageUri: stubUri('/storage'),
  });

  // What use gives for the deps of the cart views right after the activation of a window with these states, which then
  // closes.
  async function inWindow<T>(states: States, use: (deps: CartViewDeps) => T | Promise<T>): Promise<T> {
    const context = contextOf(states);
    activate(context as unknown as vscode.ExtensionContext);
    const given = await use((host.customEditorProviders[0] as { deps: CartViewDeps }).deps);
    for (const subscription of context.subscriptions) subscription.dispose();
    await deactivate();
    resetHost();
    return given;
  }

  it('registers the hover once for the documents of PICO-8-LS and for .p8 and .lua files, and the commands that the manifest contributes', async () => {
    const context = contextOf();
    activate(context as unknown as vscode.ExtensionContext);
    // The context key shows Open Cart View and Run on .lua files only where the extension is active.
    assert.deepEqual(host.executed, [['setContext', 'pico-8-toolbox.active', true]]);
    host.executed = [];
    assert.deepEqual(host.hoverProviders.map(h => h.selector), [[
      { language: 'pico-8' }, { language: 'pico-8-lua' }, { scheme: 'file', pattern: '**/*.[pP]8' }, { scheme: 'file', pattern: '**/*.[lL][uU][aA]' }]]);
    assert.equal(host.hoverProviders[0].provider instanceof CartHoverProvider, true);
    const manifest = JSON.parse(fs.readFileSync(repoFile('package.json'), 'utf8'));
    assert.deepEqual([...host.commands.keys()].sort(), manifest.contributes.commands.map((c: { command: string }) => c.command).sort());
    assert.deepEqual(host.customEditors, ['pico-8-toolbox.cart', 'pico-8-toolbox.cartImage']);
    await host.commands.get(SHOW)!('file:///carts/basic.p8', { tab: 'music', selection: { kind: 'pattern', pattern: 4 } });
    assert.deepEqual(host.executed.map(([command, uri]) => [command, String(uri)]), [['vscode.openWith', 'file:///carts/basic.p8']]);
    for (const subscription of context.subscriptions) subscription.dispose();
    // The player that activate made, which started nothing, ends at once.
    await deactivate();
  });

  it('writes why PICO-8 is started directly, and why a sound operation failed, to the log channel PICO-8 Toolbox, disposed with the extension', async () => {
    const context = contextOf();
    activate(context as unknown as vscode.ExtensionContext);
    assert.deepEqual(host.outputChannels.map(channel => [channel.name, channel.options]), [['PICO-8 Toolbox', { log: true }]]);
    const [channel] = host.outputChannels;
    // What the cart views are given, and the options of the player that activate made.
    const { deps } = host.customEditorProviders[0] as { deps: CartViewDeps };
    const { options } = deps.player as unknown as { options: PlayerOptions };
    options.onVisible?.('CreateProcess error 2');
    const failure = new Error('disk gone');
    deps.log.error('A sound operation failed:', failure);
    assert.deepEqual(channel.lines, [
      ['warn', 'PICO-8 could not be started on a hidden desktop, so it is started directly: CreateProcess error 2'],
      ['error', 'A sound operation failed:', failure]]);
    for (const subscription of context.subscriptions) subscription.dispose();
    assert.equal(channel.disposed, true);
    await deactivate();
  });

  it('gives the keeping in step of generated files the restoration of the text after a save by PICO-8, which is disposed with the extension (m7 Call 14)', async () => {
    const context = contextOf();
    activate(context as unknown as vscode.ExtensionContext);
    const { deps } = host.customEditorProviders[0] as { deps: CartViewDeps };
    const restore = context.subscriptions.find((subscription): subscription is TextRestore => subscription instanceof TextRestore);
    assert.equal(restore !== undefined && deps.text.settled === restore.settled, true);
    for (const subscription of context.subscriptions) subscription.dispose();
    await deactivate();
  });

  it('keeps the fonts of a cart in the global state, which a window without a folder shares with every other (Ruling 22)', async () => {
    const workspace = stateOf(), global = stateOf(), setting = { fonts: [{ code: 1, file: '/fonts/a.bdf' }], default: 1 };
    await inWindow({ workspace: workspace.state, global: global.state }, async deps => { await deps.text.settings.set(ALONE, setting); });
    const second = await inWindow({ global: global.state }, deps => deps.text.setting(ALONE));
    assert.deepStrictEqual([[...workspace.stored.keys()], global.stored.get('pico-8-toolbox.text:file:///carts/alone.p8'), second], [[], setting, setting]);
  });

  describe('the settings that each cart keeps (m7 flow Call 12)', () => {
    // Each under the key where earlier builds kept it in the workspace state, and other than for a cart that was never
    // set.
    const SETTINGS = {
      'pico-8-toolbox.sharedRegion:file:///carts/alone.p8': [...SPLIT],
      'pico-8-toolbox.mapFollows:file:///carts/alone.p8': false,
      'pico-8-toolbox.palette:file:///carts/alone.p8': [...GARDEN],
      'pico-8-toolbox.transparency:file:///carts/alone.p8': GARDEN.map((_, entry) => entry === 3),
      'pico-8-toolbox.sheetPanels:file:///carts/alone.p8': ['image'],
      'pico-8-toolbox.picks:file:///carts/alone.p8': [[0xff004d, 9]],
    };
    const settingsIn = ({ shared, mapFollows, palette, transparency, sheetPanels, picks }: CartViewDeps) =>
      [shared, mapFollows, palette, transparency, sheetPanels, picks].map(store => store.get(ALONE));
    const clock = fakeClock();
    beforeEach(clock.install);
    afterEach(clock.uninstall);

    it('moves them from the workspace state to the global state, where the views find them at once, and so does every later window', async () => {
      const workspace = stateOf(SETTINGS), global = stateOf();
      const atOnce = await inWindow({ workspace: workspace.state, global: global.state }, async deps => {
        const found = settingsIn(deps);
        await clock.tick(2100);
        return found;
      });
      const later = await inWindow({ global: global.state }, settingsIn);
      assert.deepStrictEqual([atOnce, later, [...workspace.stored]], [Object.values(SETTINGS), Object.values(SETTINGS), []]);
    });

    it('shows a cart again at the end of the move whose view came while the write of another window had taken the settings out, and leaves the other views alone', async () => {
      const global = stateOf();
      const shown = await inWindow({ workspace: memento(SETTINGS), global: global.state }, async deps => {
        const view = () => openView(deps, stubUri('/carts/alone.p8'), cartText([]));
        const before = view();
        await clock.tick(300);
        global.stored.clear();
        const meanwhile = view();
        await clock.tick(5000);
        return [before, meanwhile].map(({ posted, close }) => {
          close();
          return posted.flatMap(m => (m.type === 'show' ? [m.data.uses] : []));
        });
      });
      assert.deepStrictEqual(shown, [[SPLIT], [ALL_SPRITES, SPLIT]]);
    });

    it('moves nothing over what a person sets before the move is done, and does not bring back what a person reverts', async () => {
      const workspace = stateOf(SETTINGS);
      const [left, later] = await inWindow({ workspace: workspace.state }, async deps => {
        await clock.tick(800);
        await deps.shared.set(ALONE, ALL_MAP);
        await deps.mapFollows.set(ALONE, true);
        await deps.palette.set(ALONE, undefined);
        await deps.transparency.set(ALONE, undefined);
        await deps.sheetPanels.set(ALONE, []);
        await deps.picks.set(ALONE, undefined);
        const held = [...workspace.stored.keys()];
        await clock.tick(5000);
        return [held, settingsIn(deps)];
      });
      assert.deepStrictEqual([left, later], [[], [ALL_MAP, true, undefined, undefined, [], undefined]]);
    });

    it('keeps them in the global state when they are set, which a window without a folder shares with every other', async () => {
      const workspace = stateOf(), global = stateOf();
      await inWindow({ workspace: workspace.state, global: global.state }, async ({ shared, mapFollows, palette, transparency, sheetPanels, picks }) => {
        await shared.set(ALONE, SPLIT);
        await mapFollows.set(ALONE, false);
        await palette.set(ALONE, [...GARDEN]);
        await transparency.set(ALONE, GARDEN.map((_, entry) => entry === 3));
        await sheetPanels.set(ALONE, ['image']);
        await picks.set(ALONE, [[0xff004d, 9]]);
      });
      const later = await inWindow({ global: global.state }, settingsIn);
      assert.deepStrictEqual([[...workspace.stored], Object.fromEntries(global.stored), later], [[], SETTINGS, Object.values(SETTINGS)]);
    });

    it('leaves them in the workspace state where they cannot be stored in the global state, and writes the failure to the log', async () => {
      const workspace = stateOf(SETTINGS);
      const lines = await inWindow({ workspace: workspace.state, global: stateOf({}, { failUpdate: true }).state }, async () => {
        await clock.tick(0);
        return host.outputChannels.flatMap(channel => channel.lines).map(line => line.map(String));
      });
      assert.deepStrictEqual([lines, Object.fromEntries(workspace.stored)],
        [[['error', 'The settings of the carts could not be moved out of the workspace state:', 'Error: storage full']], SETTINGS]);
    });
  });
});
