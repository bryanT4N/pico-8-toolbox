// The stub goes first, so that the glue below finds it in place of the vscode module.
import { disk, host, installLs, Range, stubUri } from './vscodeStub';
import * as assert from 'assert';
import * as vscode from 'vscode';
import type { SharedRegion } from '../src/cart/cart';
import { blankMemory, SHARED } from '../src/cart/memory';
import { readP8 } from '../src/cart/p8';
import type { Incomplete } from '../src/code/ls';
import type { CartViewDeps } from '../src/view/cartView';
import type { ArtTarget, Rect, ViewMessage } from '../src/view/protocol';
import { others, sheet, withCells } from './artHelpers';
import { cartText, firstDiff, gffRows, gfxRows, lsApi, mapRows, range, sfxLine, sfxRows, span } from './helpers';
import {
  A, answer, B, C, callsIn, clipboards, D, flush, hostHooks, lastResult, LIB, lines, logged, NOTICE, open, results, rowLines, textOf,
  undoables, View, waitFor, world,
} from './hostHarness';

// A cart that holds the sprites, flags and map of the memory, after the code given.
const cartOf = (memory: Uint8Array, lua: string[] = []) =>
  cartText([['__lua__', lua], ['__gfx__', gfxRows(memory)], ['__gff__', gffRows(memory)], ['__map__', mapRows(memory)]]);
// A target in CRLF with every row of the three sections, so that each edit of its sprites, flags or map replaces whole
// row lines.
const target = (memory: Uint8Array, lua: string[] = []) => cartOf(memory, lua).replace(/\n/g, '\r\n');

// a.p8, the source of Task 5: sprites 3, 32, 33, 48 and 49, and the region R of 4 × 2 cells at 4, 6.
const R: Rect = { x: 4, y: 6, w: 4, h: 2 };
const SOURCE = cartOf(withCells(sheet({ 3: 1, 32: 2, 33: 3, 48: 4, 49: 5 }), R, [[3, 32, 33, 0], [0, 48, 49, 3]]));
const REGION: ArtTarget = { tab: 'map', rect: R };
// The tree, the 2 × 2 block of sprites 32, 33, 48 and 49.
const TREE: ArtTarget = { tab: 'sprites', rect: { x: 0, y: 2, w: 2, h: 2 } };
const BLANK = target(blankMemory());

// Sprites 1–127 painted and 128–255 empty: a block finds room only where the shared memory holds sprites (Task 6).
const LOW_FULL = others(...span(1, 127));

const uriOf = (uri: typeof B) => uri as unknown as vscode.Uri;

// Opens a view of the source, a.p8 unless given, and copies the target there.
async function copyFrom(deps: CartViewDeps, what: ArtTarget, uri = A, text = SOURCE): Promise<View> {
  const view = open(deps, uri, text);
  await flush();
  await view.act({ type: 'copyArt', target: what });
  return view;
}

describe('the art tools in the host', () => {
  hostHooks();

  it('copies a region in one view and pastes it in another as one edit of the target\'s rows, which Undo reverses', async () => {
    const { deps } = world();
    const a = open(deps, A, SOURCE);
    const b = open(deps, B, BLANK);
    await flush();
    await a.act({ type: 'copyArt', target: REGION });
    await flush();
    const copied = lastResult(a.posted)!;
    assert.deepStrictEqual([copied.summary, copied.tab], ['Copied the map region', 'map']);
    assert.equal(host.clipboardText, 'PICO-8 Toolbox: 4 x 2 map cells at 4,6 from a.p8');
    const holds = { id: copied.id, kind: 'map', w: 4, h: 2, file: 'a.p8' };
    assert.deepStrictEqual([clipboards(a.posted).at(-1), clipboards(b.posted).at(-1)], [holds, holds]);

    // Two pastes sent at once from the version that B shows: the second has its turn after the edit of the first, and
    // does nothing.
    const paste = { type: 'paste', tab: 'map', replace: false, version: b.document.version } as const;
    await Promise.all([b.act(paste), b.act(paste)]);
    assert.equal(host.workspaceEdits.length, 1);
    const rows = rowLines(BLANK, ['gfx', 'gff', 'map']);
    const entries = host.workspaceEdits[0].entries();
    assert.deepStrictEqual(entries.map(([uri]) => uri.toString()), [B.toString()]);
    for (const { range } of entries[0][1]) {
      assert.ok(range.start.line === range.end.line && range.start.character === 0 && rows.has(range.start.line), `${JSON.stringify(range)} is no row`);
      assert.equal(range.end.character, BLANK.split('\r\n')[range.start.line].length);
    }
    const pasted = lastResult(b.posted)!;
    assert.deepStrictEqual([results(b.posted).length, pasted.tab, pasted.select, pasted.version], [1, 'map', REGION, b.document.version]);
    assert.equal(undoables(b.posted).at(-1), pasted.id);
    await flush();
    assert.equal(host.notifications.filter(n => n.message === NOTICE).length, 1);

    await b.act({ type: 'undo', id: pasted.id });
    assert.equal(b.document.getText(), BLANK);
  });

  it('copies sprites with the line of Call 7', async () => {
    const { deps } = world();
    const a = await copyFrom(deps, TREE);
    await flush();
    assert.equal(host.clipboardText, 'PICO-8 Toolbox: 4 sprites at 32 from a.p8');
    assert.deepStrictEqual(clipboards(a.posted).at(-1), { id: lastResult(a.posted)!.id, kind: 'sprites', sprites: [32, 33, 48, 49], file: 'a.p8' });
    await a.act({ type: 'copyArt', target: { tab: 'sprites', rect: { x: 0, y: 2, w: 1, h: 1 } } });
    assert.equal(host.clipboardText, 'PICO-8 Toolbox: sprite 32 from a.p8');
  });

  it('pastes what the clipboard holds on any tab', async () => {
    const { deps } = world();
    const b = open(deps, B, BLANK);
    await copyFrom(deps, TREE);
    await b.act({ type: 'paste', tab: 'sfx', replace: false });
    const sprites = lastResult(b.posted)!;
    assert.deepStrictEqual([lines(sprites)[0], sprites.tab], ['Pasted spr(32, x, y, 2, 2)', 'sprites']);

    const d = open(deps, D, cartText([['__sfx__', sfxRows({ 8: sfxLine('00100000', ['18050']) })]]));
    await flush();
    await d.act({ type: 'copySound', target: { tab: 'sfx', sfx: [8] } });
    await b.act({ type: 'paste', tab: 'sprites', replace: false });
    const sfx = lastResult(b.posted)!;
    assert.deepStrictEqual([lines(sfx)[0], sfx.tab, host.workspaceEdits.length], ['Pasted the SFX sfx(8)', 'sfx', 2]);
  });

  it('pastes nothing once the system clipboard holds other text', async () => {
    const { deps } = world();
    await copyFrom(deps, REGION);
    const b = open(deps, B, BLANK);
    await flush();
    assert.equal(clipboards(b.posted).at(-1)?.kind, 'map');
    host.clipboardText = 'x';
    await b.act({ type: 'paste', tab: 'map', replace: false });
    assert.deepStrictEqual([host.workspaceEdits.length, results(b.posted), clipboards(b.posted).at(-1)], [0, [], null]);
  });

  it('stops before cells with content and goes on from the button', async () => {
    const { deps } = world();
    await copyFrom(deps, REGION);
    // Cell 5, 6, in R's own place, names sprite 10.
    const b = open(deps, B, target(withCells(blankMemory(), { x: 5, y: 6 }, [[10]])));
    await flush();
    await b.act({ type: 'paste', tab: 'map', replace: false });
    const stopped = lastResult(b.posted)!;
    assert.deepStrictEqual([stopped.outcome, stopped.tab, lines(stopped)[0], stopped.notes, host.workspaceEdits.length],
      ['refused', 'map', 'Can\'t paste: the target cells have content', [{ kind: 'fix', text: 'Replace These Cells', id: stopped.id }], 0]);
    await b.act({ type: 'fix', id: stopped.id });
    const replaced = lastResult(b.posted)!;
    assert.deepStrictEqual([replaced.outcome, lines(replaced)[0], host.workspaceEdits.length], ['done', 'Replaced map(4, 6, x, y, 4, 2)', 1]);
  });

  it('asks one question at a time', async () => {
    const { deps } = world();
    await copyFrom(deps, REGION);
    // Cell 4, 6, in R's own place, names sprite 10, and the only free sprites, 1, 2, 4, 5 and 6, cannot keep the
    // arrangement of R's sprites.
    const free = [1, 2, 4, 5, 6];
    const b = open(deps, B, target(withCells(others(...span(1, 255).filter(sprite => !free.includes(sprite))), R, [[10]])));
    await deps.shared.set(uriOf(B), 'sprites');
    await flush();
    await b.act({ type: 'paste', tab: 'map', replace: false });
    const content = lastResult(b.posted)!;
    await b.act({ type: 'fix', id: content.id });
    const arrangement = lastResult(b.posted)!;
    assert.notEqual(arrangement.id, content.id);
    assert.deepStrictEqual([lines(arrangement)[0], arrangement.notes, host.workspaceEdits.length],
      ['Can\'t replace: the sprites it uses cannot keep their arrangement', [{ kind: 'fix', text: 'Place the Sprites One by One', id: arrangement.id }], 0]);
    // The first button does nothing once the next question is asked.
    await b.act({ type: 'fix', id: content.id });
    assert.deepStrictEqual([host.workspaceEdits.length, results(b.posted).length], [0, 2]);
    await b.act({ type: 'fix', id: arrangement.id });
    const replaced = lastResult(b.posted)!;
    assert.deepStrictEqual([replaced.outcome, lines(replaced)[0], host.workspaceEdits.length], ['done', 'Replaced map(4, 6, x, y, 4, 2)', 1]);
    await b.act({ type: 'fix', id: content.id });
    assert.deepStrictEqual([host.workspaceEdits.length, results(b.posted).length], [1, 3]);
  });

  it('saves the use that a button names, then pastes', async () => {
    const { deps } = world();
    const text = target(LOW_FULL);
    const b = open(deps, B, text);
    await copyFrom(deps, TREE);
    await b.act({ type: 'paste', tab: 'sprites', replace: false });
    const asked = lastResult(b.posted)!;
    assert.deepStrictEqual([asked.outcome, lines(asked)[2]], ['refused', 'Use as Sprites and Paste']);
    // The use that the setting holds when the edit is made.
    const atEdit: SharedRegion[] = [];
    host.changed.event(event => { if (event.document === b.document) atEdit.push(deps.shared.get(uriOf(B))); });
    await b.act({ type: 'fix', id: asked.id });
    const pasted = lastResult(b.posted)!;
    assert.deepStrictEqual([deps.shared.get(uriOf(B)), atEdit, host.workspaceEdits.length], ['sprites', ['sprites'], 1]);
    assert.ok(lines(pasted)[1].startsWith('shared memory set to Sprites'), lines(pasted)[1]);
    // Worded under the use it ran under, the sprites it added in 128–255 are links that select them.
    assert.deepStrictEqual(pasted.changed, [{ kind: 'text', text: 'shared memory set to Sprites' }, {
      kind: 'list', template: 'added sprites {0}',
      items: [{ text: '128–129', target: { tab: 'sprites', sprite: 128, w: 2, h: 1 } }, { text: '144–145', target: { tab: 'sprites', sprite: 144, w: 2, h: 1 } }],
    }]);
    await b.act({ type: 'undo', id: pasted.id });
    assert.deepStrictEqual([b.document.getText(), deps.shared.get(uriOf(B))], [text, 'sprites']);

    // Of two buttons the second saves its own use. Byte 0x1000 is cell 0, 32, which names sprite 9 under the map use only.
    const nine = blankMemory();
    nine[SHARED] = 9;
    const d = open(deps, D, target(nine));
    await copyFrom(deps, { tab: 'sprites', rect: { x: 9, y: 0, w: 1, h: 1 } }, C, cartOf(sheet({ 9: 5 })));
    await d.act({ type: 'paste', tab: 'sprites', replace: false });
    const two = lastResult(d.posted)!;
    assert.equal(lines(two)[2], 'Use as Sprites and Paste · Use as Map and Paste');
    await d.act({ type: 'fix', id: two.id, option: 1 });
    const onMap = lastResult(d.posted)!;
    assert.deepStrictEqual([deps.shared.get(uriOf(D)), lines(onMap).slice(0, 2)], ['map', ['Pasted spr(1, x, y)', 'shared memory set to Map · added sprite 1']]);
  });

  it('runs under the use that the code shows while the setting is not set', async () => {
    installLs(lsApi({ cartCode: async () => answer([B], callsIn(B, textOf(B), ['spr'])) }));
    const { deps } = world();
    const b = open(deps, B, target(LOW_FULL, ['spr(200, 0, 0)']));
    await copyFrom(deps, TREE);
    await b.act({ type: 'paste', tab: 'sprites', replace: false });
    const pasted = lastResult(b.posted)!;
    assert.deepStrictEqual([pasted.outcome, lines(pasted)[0], results(b.posted).length, deps.shared.get(uriOf(B))],
      ['done', 'Pasted spr(128, x, y, 2, 2)', 1, 'undecided']);
  });

  it('gives no sprite that a call in code uses', async () => {
    installLs(lsApi({ cartCode: async () => answer([B], callsIn(B, textOf(B), ['spr'])) }));
    const { deps } = world();
    // The tree's own place is taken, and the call draws sprites 1, 2, 17 and 18.
    const b = open(deps, B, target(others(32), ['spr(1, 0, 0, 2, 2)']));
    await copyFrom(deps, TREE);
    await b.act({ type: 'paste', tab: 'sprites', replace: false });
    const pasted = lastResult(b.posted)!;
    assert.deepStrictEqual([lines(pasted)[0], pasted.select], ['Pasted spr(3, x, y, 2, 2)', { tab: 'sprites', rect: { x: 3, y: 0, w: 2, h: 2 } }]);
  });

  it('asks before clearing sprites that are in use, and lists their uses', async () => {
    // Sprites 32, 33 and 34 have content; cells 0, 0 and 1, 0 name 32, cell 2, 0 names 33, and code draws 33.
    const text = target(withCells(others(32, 33, 34), { x: 0, y: 0 }, [[32, 32, 33]]), ['spr(33, 0, 0)']);
    installLs(lsApi({ cartCode: async () => answer([B], callsIn(B, textOf(B), ['spr'])) }));
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    const modals = () => host.notifications.filter(n => n.modal);
    const asked = {
      kind: 'warning', message: 'Sprites 32–33 are still in use. Clear them?', modal: true, items: ['Clear'], detail: '3 map cells · 1 place in code',
    };
    const sprites: ArtTarget = { tab: 'sprites', rect: { x: 0, y: 2, w: 3, h: 1 } };
    await b.act({ type: 'clearArt', target: sprites });
    assert.deepStrictEqual([modals(), host.workspaceEdits.length, results(b.posted)], [[asked], 0, []]);
    host.answer = (message, items) => items[0];
    await b.act({ type: 'clearArt', target: sprites });
    const cleared = lastResult(b.posted)!;
    assert.deepStrictEqual([modals(), host.workspaceEdits.length, lines(cleared)], [[asked, asked], 1,
      ['Cleared 3 sprites', 'pixels and flags of sprites 32–34', 'affected: 3 map cells · 1 place in code']]);
    // Empty sprites leave nothing to clear.
    await b.act({ type: 'clearArt', target: { tab: 'sprites', rect: { x: 4, y: 6, w: 2, h: 1 } } });
    assert.deepStrictEqual([modals().length, host.workspaceEdits.length, results(b.posted).length], [2, 1, 1]);
    await b.act({ type: 'clearArt', target: { tab: 'map', rect: { x: 0, y: 0, w: 3, h: 1 } } });
    assert.deepStrictEqual([modals().length, host.workspaceEdits.length, lines(lastResult(b.posted)!)[0]], [2, 2, 'Cleared the map region']);
  });

  it('lists the places in code that use replaced sprites', async () => {
    // The tree's sprites hold other pixels, and code draws 32 and 49.
    const text = target(others(32, 33, 48, 49), ['spr(32, 0, 0)', 'spr(49, 8, 8)']);
    installLs(lsApi({ cartCode: async () => answer([B], callsIn(B, textOf(B), ['spr'])) }));
    const { deps } = world();
    const b = open(deps, B, text);
    await copyFrom(deps, TREE);
    await b.act({ type: 'paste', tab: 'sprites', at: { tab: 'sprites', rect: { x: 0, y: 2, w: 1, h: 1 } }, replace: true });
    const replaced = lastResult(b.posted)!;
    assert.deepStrictEqual([lines(replaced)[0], lines(replaced)[2]], ['Replaced spr(32, x, y, 2, 2)', 'affected: 2 places in code']);
    await b.act({ type: 'showPlaces', id: replaced.id });
    const [{ items, options }] = host.quickPicks;
    assert.deepStrictEqual([(items as { label: string }[]).map(item => item.label), options],
      [['b.p8, line 4', 'b.p8, line 5'], { title: 'Places in code that use these sprites' }]);
  });

  it('notes what it could not check in code', async () => {
    const { deps } = world();
    const b = open(deps, B, BLANK);
    await copyFrom(deps, TREE);
    await b.act({ type: 'paste', tab: 'sprites', replace: false });
    const pasted = lastResult(b.posted)!;
    assert.deepStrictEqual([pasted.outcome, lines(pasted)[2], pasted.notes.at(-1)],
      ['done', 'same numbers as in the source cart · numbers in code not checked · Install PICO-8-LS', { kind: 'install', text: 'Install PICO-8-LS' }]);

    // A call whose sprite has no value.
    installLs(lsApi({ cartCode: async () => answer([D], callsIn(D, textOf(D), ['spr'])) }));
    const d = open(deps, D, target(blankMemory(), ['spr(n, x, y)']));
    await flush();
    await d.act({ type: 'paste', tab: 'sprites', replace: false });
    assert.equal(lines(lastResult(d.posted)!)[2], 'same numbers as in the source cart · Not checked: 1 call with an argument that is not a number');
  });

  it('copies to another cart through the pick', async () => {
    const { deps } = world();
    const a = open(deps, A, SOURCE);
    await flush();
    host.files = [C];
    host.pick = items => (items as vscode.QuickPickItem[]).find(item => item.label === 'c.p8');
    // VS Code opens the view while it runs vscode.openWith, and the view then sends ready.
    let c: View | undefined;
    host.execute = command => { if (command === 'vscode.openWith') c = open(deps, C, BLANK); };
    await a.act({ type: 'copyToCart', target: TREE });
    const pasted = await waitFor(() => (c === undefined ? undefined : lastResult(c.posted)));
    assert.deepStrictEqual([lines(pasted)[0], pasted.tab], ['Pasted spr(32, x, y, 2, 2)', 'sprites']);
    assert.notEqual(c!.document.getText(), BLANK);
    assert.deepStrictEqual([host.clipboard, host.clipboardText, results(a.posted)], [[], '', []]);
  });

  it('copies from a .p8.png and changes nothing there', async () => {
    const image = stubUri('/carts/a.p8.png');
    const { deps } = world();
    const a = open(deps, image, SOURCE, { format: 'p8png' });
    await flush();
    await a.act({ type: 'copyArt', target: TREE });
    assert.deepStrictEqual([lines(lastResult(a.posted)!)[0], host.clipboardText], ['Copied 4 sprites', 'PICO-8 Toolbox: 4 sprites at 32 from a.p8.png']);
    for (const message of [{ type: 'paste', tab: 'sprites', replace: false }, { type: 'clearArt', target: TREE }] as ViewMessage[]) {
      assert.equal(await a.act(message), true);
    }
    assert.deepStrictEqual([results(a.posted).length, host.workspaceEdits.length], [1, 0]);
  });

  it('refuses when the sprite and map data cannot be read', async () => {
    const { deps } = world();
    await copyFrom(deps, REGION);
    // The first row of __gfx__ has 127 digits.
    const b = open(deps, B, BLANK.replace('__gfx__\r\n' + '0'.repeat(128), '__gfx__\r\n' + '0'.repeat(127)));
    await flush();
    await b.act({ type: 'paste', tab: 'map', replace: false });
    await b.act({ type: 'clearArt', target: TREE });
    await b.act({ type: 'copyArt', target: TREE });
    assert.deepStrictEqual(results(b.posted).map(r => [r.tab, r.outcome, lines(r)[0]]), [
      ['map', 'refused', 'Can\'t paste: the sprite and map data of this cart cannot be read'],
      ['sprites', 'refused', 'Can\'t clear: the sprite and map data of this cart cannot be read'],
      ['sprites', 'refused', 'Can\'t copy: the sprite and map data of this cart cannot be read']]);
    assert.equal(host.workspaceEdits.length, 0);

    // The row of __sfx__ has 167 digits.
    const d = open(deps, D, BLANK + '__sfx__\r\n' + '0'.repeat(167) + '\r\n');
    await flush();
    await d.act({ type: 'paste', tab: 'map', replace: false });
    assert.deepStrictEqual([lines(lastResult(d.posted)!)[0], host.workspaceEdits.length], ['Pasted map(4, 6, x, y, 4, 2)', 1]);
  });

  it('says that an operation failed unexpectedly, on its tab, and logs the error', async () => {
    // Cell 0, 0 names sprite 32, so that its clear asks first, and the question fails.
    const text = target(withCells(others(32), { x: 0, y: 0 }, [[32]]));
    const { deps } = world();
    const b = open(deps, B, text);
    await flush();
    host.answer = () => { throw new Error('no dialog'); };
    await b.act({ type: 'clearArt', target: { tab: 'sprites', rect: { x: 0, y: 2, w: 1, h: 1 } } });
    assert.deepStrictEqual(host.notifications.filter(n => n.modal).map(n => n.message), ['Sprite 32 is still in use. Clear it?']);
    const refused = lastResult(b.posted)!;
    assert.deepStrictEqual([lines(refused), refused.outcome, refused.tab], [['Can\'t change the cart: an unexpected error occurred', '', ''], 'refused', 'sprites']);
    assert.deepStrictEqual([logged.map(args => args.map(String)), host.workspaceEdits.length, b.document.getText()],
      [[['An operation failed:', 'Error: no dialog']], 0, text]);
    logged.length = 0;
  });

  it('says that a button\'s operation failed unexpectedly, on the tab of its stop', async () => {
    const { deps } = world();
    await copyFrom(deps, REGION);
    // Cell 5, 6, in R's own place, names sprite 10, so that the paste asked on the SFX tab stops there with a button.
    const text = target(withCells(blankMemory(), { x: 5, y: 6 }, [[10]]));
    const b = open(deps, B, text);
    await flush();
    await b.act({ type: 'paste', tab: 'sfx', replace: false });
    const stopped = lastResult(b.posted)!;
    assert.deepStrictEqual([stopped.outcome, stopped.tab, stopped.notes.map(part => part.kind)], ['refused', 'sfx', ['fix']]);
    // The edit of the button's operation fails.
    const workspace = vscode.workspace as { applyEdit: typeof vscode.workspace.applyEdit };
    const applyEdit = workspace.applyEdit;
    workspace.applyEdit = async () => { throw new Error('edit failed'); };
    try {
      await b.act({ type: 'fix', id: stopped.id });
    } finally {
      workspace.applyEdit = applyEdit;
    }
    const refused = lastResult(b.posted)!;
    assert.deepStrictEqual([lines(refused), refused.outcome, refused.tab], [['Can\'t change the cart: an unexpected error occurred', '', ''], 'refused', 'sfx']);
    assert.deepStrictEqual([logged.map(args => args.map(String)), host.workspaceEdits.length, b.document.getText()],
      [[['An operation failed:', 'Error: edit failed']], 0, text]);
    logged.length = 0;
  });

  it('pastes a block at the selected free sprite only when asked on the Sprites tab', async () => {
    const { deps } = world();
    const b = open(deps, B, BLANK);
    await copyFrom(deps, TREE);
    const at: ArtTarget = { tab: 'sprites', rect: { x: 4, y: 6, w: 1, h: 1 } };
    await b.act({ type: 'paste', tab: 'sprites', at, replace: false });
    const placed = lastResult(b.posted)!;
    assert.deepStrictEqual([lines(placed)[0], placed.select], ['Pasted spr(100, x, y, 2, 2)', { tab: 'sprites', rect: { x: 4, y: 6, w: 2, h: 2 } }]);
    await b.act({ type: 'undo', id: placed.id });
    // Sent with a paste asked on the Map tab, the selection is no place, and the block keeps its own.
    await b.act({ type: 'paste', tab: 'map', at, replace: false });
    assert.equal(lines(lastResult(b.posted)!)[0], 'Pasted spr(32, x, y, 2, 2)');
  });

  it('says where to select first when a replace comes without a place for the copy', async () => {
    const { deps } = world();
    const a = open(deps, A, SOURCE);
    const b = open(deps, B, BLANK);
    await flush();
    const before = undoables(b.posted);
    await a.act({ type: 'copyArt', target: TREE });
    await b.act({ type: 'paste', tab: 'sprites', replace: true });
    await b.act({ type: 'paste', tab: 'music', replace: true });
    await a.act({ type: 'copyArt', target: REGION });
    await b.act({ type: 'paste', tab: 'map', replace: true });
    // A selection of sfx is no place for map cells.
    await b.act({ type: 'paste', tab: 'sfx', at: { tab: 'sfx', sfx: [3] }, replace: true });
    const sprites = ['To replace sprites, select the place on the Sprites tab first', '', ''];
    const cells = ['To replace map cells, select the place on the Map tab first', '', ''];
    assert.deepStrictEqual(results(b.posted).map(r => [r.tab, r.outcome, r.undo, lines(r)]), [
      ['sprites', 'refused', false, sprites], ['music', 'refused', false, sprites], ['map', 'refused', false, cells], ['sfx', 'refused', false, cells]]);
    assert.deepStrictEqual([host.workspaceEdits.length, b.document.getText(), undoables(b.posted)], [0, BLANK, before]);
  });

  it('ignores a map target past the rows that the view shows', async () => {
    // Cell 0, 31 names sprite 5.
    const { deps } = world();
    await copyFrom(deps, REGION);
    const b = open(deps, B, target(withCells(blankMemory(), { x: 0, y: 31 }, [[5]])));
    await deps.shared.set(uriOf(B), 'sprites');
    await flush();
    const reaching: ArtTarget = { tab: 'map', rect: { x: 0, y: 31, w: 1, h: 2 } };
    await b.act({ type: 'clearArt', target: reaching });
    await b.act({ type: 'copyArt', target: reaching });
    await b.act({ type: 'paste', tab: 'map', at: reaching, replace: false });
    assert.deepStrictEqual([host.workspaceEdits.length, results(b.posted), host.clipboardText], [0, [], 'PICO-8 Toolbox: 4 x 2 map cells at 4,6 from a.p8']);
    await deps.shared.set(uriOf(B), 'map');
    await flush();
    await b.act({ type: 'clearArt', target: reaching });
    assert.deepStrictEqual([host.workspaceEdits.length, lines(lastResult(b.posted)!)[0]], [1, 'Cleared the map region']);
  });

  it('copies no sprites past those that the view shows under the map use, and refuses to clear them', async () => {
    // Cells 0, 32 and 1, 32 hold 7: under the sprites use they are the first pixels of sprite 128.
    const { deps } = world();
    const text = target(withCells(blankMemory(), { x: 0, y: 32 }, [[7, 7]]));
    const b = open(deps, B, text);
    await deps.shared.set(uriOf(B), 'map');
    await flush();
    const shared: ArtTarget = { tab: 'sprites', rect: { x: 0, y: 8, w: 1, h: 1 } };
    await b.act({ type: 'copyArt', target: shared });
    await b.act({ type: 'copyToCart', target: shared });
    assert.deepStrictEqual([results(b.posted), host.clipboardText, host.quickPicks], [[], '', []]);
    await b.act({ type: 'clearArt', target: shared });
    assert.deepStrictEqual([lines(lastResult(b.posted)!)[0], b.document.getText()], ['Can\'t clear: this cart uses sprites 128–255 as map rows', text]);
    await deps.shared.set(uriOf(B), 'sprites');
    await flush();
    await b.act({ type: 'copyArt', target: shared });
    assert.deepStrictEqual([lines(lastResult(b.posted)!)[0], host.clipboardText], ['Copied sprite 128', 'PICO-8 Toolbox: sprite 128 from b.p8']);
  });
});

describe('the move of sprites in the host', () => {
  hostHooks();

  // c.p8 holds the tree painted, cell 2, 1 naming 32 and cell 3, 1 naming 49. Moved to sprite 36, the tree takes the
  // place of the empty block there, which goes to 32; the cells name the tree where it is after the move, or where it was.
  const treeCart = () => withCells(sheet({ 32: 2, 33: 3, 48: 4, 49: 5 }), { x: 2, y: 1 }, [[32, 49]]);
  const movedTree = (cells: number[]) => withCells(sheet({ 36: 2, 37: 3, 52: 4, 53: 5 }), { x: 2, y: 1 }, [cells]);
  const CODE = ['spr(32, x, y, 2, 2)', 'mset(1, 1, 33)'];
  // A call that draws the tree and the two sprites to its right, which stay.
  const PARTLY = 'spr(32, x, y, 3, 2)';
  const moveTree = (to: number) => ({ type: 'moveSprites' as const, rect: TREE.rect, to });

  // PICO-8-LS gives the spr and mset calls of each cart, with the ranges of their arguments in its text as it is now.
  const answerCalls = () => installLs(lsApi({
    cartCode: async (cart: string) => {
      const uri = stubUri(cart.slice('file://'.length));
      return answer([uri], callsIn(uri, textOf(uri), ['spr', 'mset']));
    },
  }));
  const memoryIn = (view: View) => {
    const read = readP8(view.document.getText());
    return read.kind === 'cart' ? read.cart.memory : assert.fail('not a cart');
  };
  const luaOf = (view: View) => {
    const all = view.document.getText().split('\r\n');
    return all.slice(all.indexOf('__lua__') + 1, all.indexOf('__gfx__'));
  };
  const picked = () => host.quickPicks.map(({ items, options }) => [(items as vscode.QuickPickItem[]).map(item => [item.label, item.kind]), options]);
  const SEPARATOR = vscode.QuickPickItemKind.Separator;
  const modals = () => host.notifications.filter(n => n.modal);

  it('moves sprites as one edit of the cart\'s rows and of the literals in code, which Undo reverses', async () => {
    answerCalls();
    const { deps } = world();
    const text = target(treeCart(), CODE);
    const c = open(deps, C, text);
    await flush();
    await c.act(moveTree(36));
    assert.equal(host.workspaceEdits.length, 1);
    assert.deepStrictEqual([luaOf(c), firstDiff(memoryIn(c), movedTree([36, 53]))], [['spr(36, x, y, 2, 2)', 'mset(1, 1, 37)'], undefined]);
    const moved = lastResult(c.posted)!;
    assert.deepStrictEqual([lines(moved), moved.select, moved.version],
      [['Moved 4 sprites to sprite 36', '2 map cells · 2 places in code', ''], { tab: 'sprites', rect: { x: 4, y: 2, w: 2, h: 2 } }, c.document.version]);
    await c.act({ type: 'showPlaces', id: moved.id });
    assert.deepStrictEqual(picked(), [[[['c.p8, line 4', undefined], ['c.p8, line 5', undefined]], { title: 'Places in code that changed' }]]);
    await c.act({ type: 'undo', id: moved.id });
    assert.equal(c.document.getText(), text);
  });

  it('rewrites a literal in an included file in the same edit', async () => {
    const lib = 'spr(32, x, y, 2, 2)\n';
    disk.set(LIB.toString(), Buffer.from(lib));
    installLs(lsApi({ cartCode: async () => answer([C, LIB], [...callsIn(C, textOf(C), ['mset']), ...callsIn(LIB, lib, ['spr'])]) }));
    const { deps } = world();
    const text = target(treeCart(), ['#include lib.lua', 'mset(1, 1, 33)']);
    const c = open(deps, C, text);
    await flush();
    await c.act(moveTree(36));
    assert.deepStrictEqual(host.workspaceEdits.map(edit => edit.entries().map(([uri]) => uri.toString())), [[C.toString(), LIB.toString()]]);
    assert.deepStrictEqual([luaOf(c), textOf(LIB)], [['#include lib.lua', 'mset(1, 1, 37)'], 'spr(36, x, y, 2, 2)\n']);
    await c.act({ type: 'undo', id: lastResult(c.posted)!.id });
    assert.deepStrictEqual([c.document.getText(), textOf(LIB)], [text, lib]);
  });

  it('asks before a move that leaves a call whose rectangle does not move as a whole, and lists those calls', async () => {
    answerCalls();
    const { deps } = world();
    const text = target(treeCart(), [...CODE, PARTLY]);
    const c = open(deps, C, text);
    await flush();
    const asked = {
      kind: 'warning', message: '1 call in code draws a rectangle that does not move as a whole. Its picture will change. Move anyway?', modal: true, items: ['Move'],
      detail: 'c.p8, line 6',
    };
    await c.act(moveTree(36));
    assert.deepStrictEqual([modals(), host.workspaceEdits.length, results(c.posted), c.document.getText()], [[asked], 0, [], text]);
    host.answer = (message, items) => items[0];
    await c.act(moveTree(36));
    const moved = lastResult(c.posted)!;
    assert.deepStrictEqual([modals(), host.workspaceEdits.length, luaOf(c)], [[asked, asked], 1, ['spr(36, x, y, 2, 2)', 'mset(1, 1, 37)', PARTLY]]);
    assert.deepStrictEqual([lines(moved)[2], moved.notes[0]], ['1 call draws a rectangle that did not move as a whole', { kind: 'code', text: '1 call draws a rectangle that did not move as a whole', id: moved.id }]);
    await c.act({ type: 'showPlaces', id: moved.id });
    assert.deepStrictEqual(picked(), [[[
      ['Calls whose rectangle did not move as a whole', SEPARATOR], ['c.p8, line 6', undefined],
      ['Places in code that changed', SEPARATOR], ['c.p8, line 4', undefined], ['c.p8, line 5', undefined]], { title: 'Places in code' }]]);
  });

  it('lists the calls whose rectangle did not move as a whole alone when no literal changed', async () => {
    answerCalls();
    host.answer = (message, items) => items[0];
    const { deps } = world();
    const c = open(deps, C, target(treeCart(), [PARTLY]));
    await flush();
    await c.act(moveTree(36));
    await c.act({ type: 'showPlaces', id: lastResult(c.posted)!.id });
    assert.deepStrictEqual(picked(), [[[['c.p8, line 4', undefined]], { title: 'Calls whose rectangle did not move as a whole' }]]);
  });

  it('lists a call whose rectangle did not move as a whole where it stands after the edit', async () => {
    answerCalls();
    host.answer = (message, items) => items[0];
    // The second item, the call that draws sprites 9, 10 and 11, which PICO-8-LS gives at characters 13 to 31 of line 4.
    host.pick = items => items[1];
    const { deps } = world();
    const c = open(deps, C, target(treeCart(), ['spr(9, x, y) spr(9, x, y, 3, 1)']));
    await flush();
    await c.act({ type: 'moveSprites', rect: { x: 9, y: 0, w: 1, h: 1 }, to: 10 });
    assert.deepStrictEqual(luaOf(c), ['spr(10, x, y) spr(9, x, y, 3, 1)']);
    await c.act({ type: 'showPlaces', id: lastResult(c.posted)!.id });
    assert.deepStrictEqual(host.shownDocuments.map(({ options }) => options), [{ viewColumn: -2, selection: new Range(3, 14, 3, 32) }]);
  });

  it('asks its own question before the questions about code', async () => {
    const lib = 'spr(32, x, y, 2, 2)\n';
    disk.set(LIB.toString(), Buffer.from(lib));
    // Line 6 of c.p8 holds a syntax error, and lib.lua, where the literal changes, is included by another cart too.
    const error: Incomplete = { kind: 'syntax-error', file: C.toString(), range: range(5, 4, 5), message: 'unexpected symbol' };
    const carts = { [LIB.path]: [C, stubUri('/carts/other.p8')] };
    installLs(lsApi({ cartCode: async () => answer([C, LIB], [...callsIn(C, textOf(C), ['spr']), ...callsIn(LIB, lib, ['spr'])], { incomplete: [error], carts }) }));
    const { deps } = world();
    const text = target(treeCart(), ['#include lib.lua', PARTLY, 'x = = 1']);
    const c = open(deps, C, text);
    await flush();
    const questions = [
      '1 call in code draws a rectangle that does not move as a whole. Its picture will change. Move anyway?',
      'PICO-8-LS could not read all of the code (c.p8, line 6). Calls it could not read will not change. Continue?',
      'These files are also included by other carts: lib.lua. Change their calls too?',
    ];
    // The person goes on past the questions before the one they cancel.
    for (let goOn = 0; goOn < questions.length; goOn++) {
      host.notifications = [];
      let asked = 0;
      host.answer = (message, items) => (asked++ < goOn ? items[0] : undefined);
      await c.act(moveTree(36));
      assert.deepStrictEqual([modals().map(n => n.message), host.workspaceEdits.length, results(c.posted), c.document.getText()],
        [questions.slice(0, goOn + 1), 0, [], text]);
    }
    host.notifications = [];
    host.answer = (message, items) => items[0];
    await c.act(moveTree(36));
    assert.deepStrictEqual([modals().map(n => n.message), host.workspaceEdits.length, textOf(LIB)], [questions, 1, 'spr(36, x, y, 2, 2)\n']);
  });

  it('leaves the map and mset alone while the switch is off', async () => {
    answerCalls();
    const { deps } = world();
    await deps.mapFollows.set(uriOf(C), false);
    const c = open(deps, C, target(treeCart(), CODE));
    await flush();
    await c.act(moveTree(36));
    assert.deepStrictEqual([luaOf(c), firstDiff(memoryIn(c), movedTree([32, 49]))], [['spr(36, x, y, 2, 2)', 'mset(1, 1, 33)'], undefined]);
    assert.equal(lines(lastResult(c.posted)!)[1], '2 map cells not updated · 1 mset call not updated · 1 place in code');
  });

  // Byte 0x1000 is cell 0, 32, which names sprite 32 under the map use only.
  const sharedNamesTree = () => {
    const memory = treeCart();
    memory[SHARED] = 32;
    return memory;
  };

  it('asks for the use when the two uses move differently, and the button saves it', async () => {
    answerCalls();
    const { deps } = world();
    const c = open(deps, C, target(sharedNamesTree(), CODE));
    await flush();
    await c.act(moveTree(36));
    const stopped = lastResult(c.posted)!;
    assert.deepStrictEqual([lines(stopped), stopped.notes.map(part => part.kind), host.workspaceEdits.length], [[
      'Can\'t move: the use of the shared memory is not set', 'the two uses give different results', 'Use as Sprites and Move · Use as Map and Move'], ['fix', 'fix'], 0]);
    await c.act({ type: 'fix', id: stopped.id, option: 1 });
    assert.deepStrictEqual([deps.shared.get(uriOf(C)), lines(lastResult(c.posted)!)[1], memoryIn(c)[SHARED], host.workspaceEdits.length],
      ['map', 'shared memory set to Map · 3 map cells · 2 places in code', 36, 1]);
  });

  it('reads the switch again when a button runs the move', async () => {
    answerCalls();
    const { deps } = world();
    const c = open(deps, C, target(sharedNamesTree(), CODE));
    await flush();
    await c.act(moveTree(36));
    const stopped = lastResult(c.posted)!;
    await deps.mapFollows.set(uriOf(C), false);
    await c.act({ type: 'fix', id: stopped.id, option: 1 });
    const left = movedTree([32, 49]);
    left[SHARED] = 32;
    assert.deepStrictEqual([firstDiff(memoryIn(c), left), luaOf(c), lines(lastResult(c.posted)!)[1]], [undefined, ['spr(36, x, y, 2, 2)', 'mset(1, 1, 33)'],
      'shared memory set to Map · 3 map cells not updated · 1 mset call not updated · 1 place in code']);
  });

  it('answers a move of sprite 0 with its reason', async () => {
    const { deps } = world();
    const c = open(deps, C, target(treeCart(), CODE));
    await flush();
    await c.act({ type: 'moveSprites', rect: { x: 1, y: 0, w: 1, h: 1 }, to: 0 });
    const refused = lastResult(c.posted)!;
    assert.deepStrictEqual([lines(refused), refused.outcome, refused.tab, host.workspaceEdits.length],
      [['Can\'t move: sprite 0 stands for an empty map cell', '', ''], 'refused', 'sprites', 0]);
  });

  it('ignores a move that the view cannot ask for', async () => {
    const { deps } = world();
    const c = open(deps, C, target(treeCart(), CODE));
    const image = open(deps, stubUri('/carts/c.p8.png'), target(treeCart(), CODE), { format: 'p8png' });
    await flush();
    const version = c.document.version;
    // Diagonally onto its own place, past the right edge, onto its own place, a rectangle past the sheet, no sprite, and
    // a version that the view did not show.
    const cannot: ViewMessage[] = [
      { ...moveTree(49), version }, { ...moveTree(47), version }, { ...moveTree(32), version },
      { type: 'moveSprites', rect: { x: 15, y: 2, w: 2, h: 2 }, to: 36, version }, { ...moveTree(256), version }, { ...moveTree(1.5), version }, { ...moveTree(-16), version },
      { ...moveTree(36), version: version + 1 },
    ];
    for (const message of cannot) await c.act(message);
    await image.act(moveTree(36));
    assert.deepStrictEqual([host.workspaceEdits.length, results(c.posted), results(image.posted)], [0, [], []]);
    // Two moves sent from one show: the second has its turn after the edit of the first, and does nothing.
    await Promise.all([c.act({ ...moveTree(36), version }), c.act({ ...moveTree(36), version })]);
    assert.deepStrictEqual([host.workspaceEdits.length, results(c.posted).length], [1, 1]);
  });

  it('notes what it could not check in code', async () => {
    const { deps } = world();
    const c = open(deps, C, target(treeCart(), CODE));
    await flush();
    await c.act(moveTree(36));
    const unchecked = lastResult(c.posted)!;
    assert.deepStrictEqual([host.workspaceEdits.length, luaOf(c), lines(unchecked)[2], unchecked.notes.at(-1)],
      [1, CODE, 'numbers in code not checked · Install PICO-8-LS', { kind: 'install', text: 'Install PICO-8-LS' }]);

    // A spr whose sprite has no value, and an mset whose sprite has none, while the switch is on and while it is off.
    answerCalls();
    const views = [open(deps, A, target(treeCart(), ['spr(n, x, y)'])), open(deps, B, target(treeCart(), ['mset(1, 1, v)'])),
      open(deps, D, target(treeCart(), ['mset(1, 1, v)']))];
    await deps.mapFollows.set(uriOf(D), false);
    await flush();
    for (const view of views) await view.act(moveTree(36));
    const notChecked = 'Not checked: 1 call with an argument that is not a number';
    assert.deepStrictEqual(views.map(view => lines(lastResult(view.posted)!)[2]), [notChecked, notChecked, '']);
  });

  it('says that a move failed unexpectedly, on the Sprites tab', async () => {
    answerCalls();
    const { deps } = world();
    const text = target(treeCart(), [PARTLY]);
    const c = open(deps, C, text);
    await flush();
    host.answer = () => { throw new Error('no dialog'); };
    await c.act(moveTree(36));
    const refused = lastResult(c.posted)!;
    assert.deepStrictEqual([lines(refused), refused.outcome, refused.tab], [['Can\'t change the cart: an unexpected error occurred', '', ''], 'refused', 'sprites']);
    assert.deepStrictEqual([logged.map(args => args.map(String)), host.workspaceEdits.length, c.document.getText()],
      [[['An operation failed:', 'Error: no dialog']], 0, text]);
    logged.length = 0;
  });
});
