// The stub goes first, so that the glue below finds it in place of the vscode module.
import { host, memento } from './vscodeStub';
import * as assert from 'assert';
import { HIDDEN_COLOURS, STANDARD_PALETTE } from '../src/cart/palette';
import { PresetStore } from '../src/view/presets';
import type { HostMessage, ViewMessage } from '../src/view/protocol';
import { sheet } from './artHelpers';
import { cartText, gffRows, gfxRows, mapRows } from './helpers';
import { A, B, flush, hostHooks, lastResult, lines, logged, open, results, undoables, View, waitFor, world } from './hostHarness';
import { GARDEN } from './paletteHelpers';

const KEY = 'pico-8-toolbox.palettePresets';
const EMPTY = [null, null, null, null];
const STANDARD = [...STANDARD_PALETTE], HIDDEN = [...HIDDEN_COLOURS], GARDEN_VALUES = [...GARDEN];
// A cart with sprite 3 painted, in CRLF with every row of the sections of the art, so that a clear of sprite 3 is an edit
// of the cart that Undo can undo.
const TEXT = cartText([['__lua__', []], ['__gfx__', gfxRows(sheet({ 3: 1 }))], ['__gff__', gffRows(sheet({}))], ['__map__', mapRows(sheet({}))]])
  .replace(/\n/g, '\r\n');
const SPRITE_3 = { tab: 'sprites', rect: { x: 3, y: 0, w: 1, h: 1 } } as const;

// The presets of each show that the view got.
const presetsShown = (posted: HostMessage[]) => posted.flatMap(m => (m.type === 'show' ? [m.data.presets] : []));
// Line 1 of the last result and whether it offers Undo.
const said = (view: View) => {
  const result = lastResult(view.posted);
  return result && [lines(result)[0], result.undo, result.tab];
};

// Views that have shown their carts, with nothing posted since.
async function shown(...views: View[]): Promise<View[]> {
  await waitFor(() => views.every(view => view.posted.some(m => m.type === 'show')) || undefined);
  views.forEach(view => { view.posted.length = 0; });
  return views;
}

describe('the palette presets', () => {
  hostHooks();

  // m6 Call 15.
  it('reads what is stored as four slots of 16 palette values or none, and anything else as four empty slots', () => {
    const read = (stored: unknown) => new PresetStore(memento(stored === undefined ? {} : { [KEY]: stored }).state).get();
    const saved = [STANDARD, null, null, HIDDEN];
    assert.deepStrictEqual(read(saved), saved);
    const others = [
      undefined, 'presets', [STANDARD, null, null], [STANDARD, null, null, null, null], [STANDARD.slice(1), null, null, null],
      [[...STANDARD.slice(1), 16], null, null, null], [STANDARD, undefined, null, null], [STANDARD, 'x', null, null],
    ];
    assert.deepStrictEqual(others.map(read), others.map(() => EMPTY));
  });
  it('saves the current palette to an empty slot and replaces a saved one, for every cart, with a result that Undo undoes', async () => {
    const { deps, stored } = world();
    const [a, b] = await shown(open(deps, A, TEXT), open(deps, B, TEXT));
    await a.act({ type: 'savePreset', slot: 1 });
    await flush();
    const saved = [stored.get(KEY), said(a), undoables(a.posted).at(-1) === lastResult(a.posted)!.id, presetsShown(b.posted).at(-1)];
    a.receive.fire({ type: 'tryAll', hidden: true });
    await flush();
    await a.act({ type: 'savePreset', slot: 1 });
    const replaced = [stored.get(KEY), said(a)];
    await a.act({ type: 'undo', id: lastResult(a.posted)!.id });
    await flush();
    assert.deepStrictEqual([saved, replaced, [stored.get(KEY), said(a), undoables(a.posted).at(-1), presetsShown(b.posted).at(-1)]], [
      [[null, STANDARD, null, null], ['Saved the current palette to Preset 2', true, 'sprites'], true, [null, STANDARD, null, null]],
      [[null, HIDDEN, null, null], ['Replaced Preset 2 with the current palette', true, 'sprites']],
      [[null, STANDARD, null, null], ['Undid the change', false, 'sprites'], null, [null, STANDARD, null, null]],
    ]);
    assert.deepStrictEqual(results(a.posted).map(result => result.select), [undefined, undefined, undefined]);
  });
  it('clears a slot with a result that Undo undoes, and offers no Undo for a save or a clear that changes nothing', async () => {
    const { deps, stored } = world();
    await deps.presets.set([GARDEN_VALUES, STANDARD, null, null]);
    const [a] = await shown(open(deps, A, TEXT));
    await a.act({ type: 'clearPreset', slot: 0 });
    const cleared = [stored.get(KEY), said(a)];
    await a.act({ type: 'undo', id: lastResult(a.posted)!.id });
    await flush();
    const undone = [stored.get(KEY), said(a)];
    a.posted.length = 0;
    // Slot 1 holds the current palette, the standard one, already, and slot 2 nothing.
    await a.act({ type: 'savePreset', slot: 1 });
    const same = said(a);
    await a.act({ type: 'clearPreset', slot: 2 });
    await flush();
    assert.deepStrictEqual([cleared, undone, same, said(a), stored.get(KEY), presetsShown(a.posted), undoables(a.posted)], [
      [[null, STANDARD, null, null], ['Cleared Preset 1', true, 'sprites']],
      [[GARDEN_VALUES, STANDARD, null, null], ['Undid the change', false, 'sprites']],
      ['Replaced Preset 2 with the current palette', false, 'sprites'], ['Cleared Preset 3', false, 'sprites'],
      [GARDEN_VALUES, STANDARD, null, null], [], [],
    ]);
  });
  it('tries the colours of a saved preset as the palette, as Apply All tries a group, and nothing for an empty slot', async () => {
    const { deps } = world();
    await deps.presets.set([GARDEN_VALUES, null, null, null]);
    const [a] = await shown(open(deps, A, TEXT));
    a.receive.fire({ type: 'tryPreset', slot: 1 });
    await flush();
    const empty = deps.palette.get(A as never);
    a.receive.fire({ type: 'tryPreset', slot: 0 });
    await flush();
    const palettes = a.posted.flatMap(m => (m.type === 'show' ? [[m.data.palette.current, m.data.palette.tried]] : []));
    assert.deepStrictEqual([empty, deps.palette.get(A as never), palettes, results(a.posted)], [undefined, GARDEN_VALUES, [[GARDEN_VALUES, true]], []]);
  });
  it('ignores a preset message that names no slot', async () => {
    const { deps, stored } = world();
    await deps.presets.set([GARDEN_VALUES, null, null, null]);
    const [a] = await shown(open(deps, A, TEXT));
    for (const type of ['savePreset', 'clearPreset', 'tryPreset']) {
      for (const slot of [4, -1, 0.5, '0', undefined]) a.receive.fire({ type, slot } as unknown as ViewMessage);
    }
    await flush();
    await flush();
    assert.deepStrictEqual([stored.get(KEY), deps.palette.get(A as never), a.posted], [[GARDEN_VALUES, null, null, null], undefined, []]);
  });

  // m6 Call 16, Review Focus 5: the four ways in which a preset change meets other changes.
  it('ends the Undo of a preset change at a later edit of the cart by the view, and not at a change typed in the text', async () => {
    const { deps, stored } = world();
    const [a] = await shown(open(deps, A, TEXT));
    await a.act({ type: 'savePreset', slot: 0 });
    const preset = lastResult(a.posted)!.id;
    // A change typed in the text shows the cart again and leaves the preset's Undo, as presets do not depend on the cart.
    a.document.setText!(a.document.getText().replace('__lua__\r\n', '__lua__\r\n-- typed\r\n'));
    host.changed.fire({ document: a.document, contentChanges: [] });
    await waitFor(() => a.posted.some(m => m.type === 'show') || undefined);
    const typed = undoables(a.posted).at(-1);
    await a.act({ type: 'clearArt', target: SPRITE_3, version: a.document.version });
    const clear = lastResult(a.posted)!, cleared = said(a);
    a.posted.length = 0;
    await a.act({ type: 'undo', id: preset });
    assert.deepStrictEqual([typed, cleared, results(a.posted), undoables(a.posted), stored.get(KEY)],
      [preset, ['Cleared sprite 3', true, 'sprites'], [], [clear.id], [STANDARD, null, null, null]]);
  });
  it('ends the Undo of a preset change at a later preset change of the view', async () => {
    const { deps, stored } = world();
    const [a] = await shown(open(deps, A, TEXT));
    await a.act({ type: 'savePreset', slot: 0 });
    const first = lastResult(a.posted)!.id;
    await a.act({ type: 'savePreset', slot: 3 });
    const second = lastResult(a.posted)!.id;
    a.posted.length = 0;
    await a.act({ type: 'undo', id: first });
    assert.deepStrictEqual([results(a.posted), undoables(a.posted), stored.get(KEY)], [[], [second], [STANDARD, null, null, STANDARD]]);
  });
  it('ends the Undo of a preset change where another view changes the same slot, and keeps it where another changes another slot', async () => {
    const { deps, stored } = world();
    const [a, b] = await shown(open(deps, A, TEXT), open(deps, B, TEXT));
    await a.act({ type: 'savePreset', slot: 0 });
    const id = lastResult(a.posted)!.id;
    a.posted.length = 0;
    await b.act({ type: 'savePreset', slot: 2 });
    await waitFor(() => a.posted.some(m => m.type === 'undoable') || undefined);
    const other = undoables(a.posted);
    a.posted.length = 0;
    b.receive.fire({ type: 'tryAll', hidden: true });
    await flush();
    await b.act({ type: 'savePreset', slot: 0 });
    await waitFor(() => a.posted.some(m => m.type === 'undoable') || undefined);
    const same = undoables(a.posted);
    a.posted.length = 0;
    await a.act({ type: 'undo', id });
    assert.deepStrictEqual([other, same, results(a.posted), undoables(a.posted), stored.get(KEY)], [[id], [null], [], [null], [HIDDEN, null, STANDARD, null]]);
  });
  it('undoes a preset change in the view of a .p8.png, which takes no edit of its cart', async () => {
    const { deps, stored } = world();
    const [png] = await shown(open(deps, A, TEXT, { format: 'p8png' }));
    await png.act({ type: 'savePreset', slot: 2 });
    const saved = [stored.get(KEY), said(png)];
    await png.act({ type: 'undo', id: lastResult(png.posted)!.id });
    await flush();
    assert.deepStrictEqual([saved, stored.get(KEY), said(png), undoables(png.posted).at(-1)], [
      [[null, null, STANDARD, null], ['Saved the current palette to Preset 3', true, 'sprites']], EMPTY, ['Undid the change', false, 'sprites'], null,
    ]);
  });
  // A store of the global state that fails is a failure that no operation expects: it is written to the log, as the
  // failure of any other setting's store is, and the presets stay as they are stored.
  it('logs a preset change that cannot be stored, which changes nothing, and keeps the Undo of one whose Undo cannot be stored', async () => {
    const { deps, stored, failing } = world();
    const [a] = await shown(open(deps, A, TEXT));
    await a.act({ type: 'savePreset', slot: 0 });
    const id = lastResult(a.posted)!.id;
    a.posted.length = 0;
    failing.failUpdate = true;
    await a.act({ type: 'undo', id });
    await a.act({ type: 'clearPreset', slot: 0 });
    await flush();
    const failed = [[...a.posted], stored.get(KEY), logged.map(args => String(args[1]))];
    logged.length = 0;
    failing.failUpdate = false;
    await a.act({ type: 'undo', id });
    await flush();
    assert.deepStrictEqual([failed, said(a), stored.get(KEY)], [
      [[], [STANDARD, null, null, null], ['Error: storage full', 'Error: storage full']], ['Undid the change', false, 'sprites'], EMPTY,
    ]);
  });
});
