// The stub goes first, so that the glue below finds it in place of the vscode module.
import { host, installLs, StubUri, stubUri, textDocument } from './vscodeStub';
import * as assert from 'assert';
import type * as vscode from 'vscode';
import { HIDDEN_COLOURS, STANDARD_PALETTE } from '../src/cart/palette';
import type { Incomplete } from '../src/code/ls';
import type { CartViewDeps } from '../src/view/cartView';
import { cartText, delay, lsApi, range } from './helpers';
import {
  A, answer, B, C, clipboards, D, flush, hostHooks, lastResult, LIB, lines, open, palCallsIn, palettes, results, textOf, View, ViewOptions, waitFor,
  world,
} from './hostHarness';
import { GARDEN } from './paletteHelpers';

// The palette tried unless a test names another: GARDEN with entry 11 at 138.
const TRIED = GARDEN.map((value, colour) => (colour === 11 ? 138 : value));
// The call that sets GARDEN; that of TRIED, which a write makes of it in place and Copy pal Call copies; and line 2 of
// such a write, the entry call of the one colour that it changes.
const TABLE = 'pal({[0]=0,129,2,131,4,5,6,7,8,9,10,139,12,13,14,15},1)';
const WRITTEN = 'pal({[0]=0,129,2,131,4,5,6,7,8,9,10,138,12,13,14,15},1)';
const ELEVEN = 'pal(11,138,1)';
// A cart whose code holds these lines, the first of them line 4 of the file, counted from 1.
const cartWith = (...lua: string[]) => cartText([['__lua__', lua]]);
// garden.p8 of the storyboard, whose line 6 sets GARDEN by one table call.
const GARDEN_TEXT = cartWith('-- garden', 'function _init()', ` ${TABLE}`, 'end');

const uriOf = (uri: StubUri) => uri as unknown as vscode.Uri;

// PICO-8-LS of version 3. It answers for a cart with the open documents of the cart and of the files that includes
// gives, each with the pal calls of its text as it is then; carts gives the carts that include a file, and incomplete
// what it could not read. asked counts its answers.
function answering(options: { includes?: StubUri[]; carts?: Record<string, StubUri[]>; incomplete?: Incomplete[] } = {}) {
  const ls = { asked: 0 };
  installLs(lsApi({
    apiVersion: 3,
    cartCode: async (cart: string) => {
      ls.asked++;
      const files = [stubUri(cart.slice('file://'.length)), ...(options.includes ?? [])];
      return answer(files, files.flatMap(file => palCallsIn(file, textOf(file))), options);
    },
  }));
  return ls;
}

// A view of the cart, with the palette tried stored for it unless it is null, once it has shown the cart.
async function viewOf(deps: CartViewDeps, uri: StubUri, text: string, tried: readonly number[] | null = TRIED, options: ViewOptions = {}) {
  if (tried !== null) await deps.palette.set(uriOf(uri), [...tried]);
  const view = open(deps, uri, text, options);
  await waitFor(() => palettes(view.posted).length > 0 || undefined);
  return view;
}

describe('the palette tools in the host', () => {
  hostHooks();

  it('writes the number of the changed colour in its item of the table, as one edit that Undo reverses', async function () {
    // The reading after Undo comes once the text has stood still for 300 ms (m5 palette Call 6).
    this.timeout(3000);
    answering();
    const { deps } = world();
    const a = await viewOf(deps, A, GARDEN_TEXT);
    await a.act({ type: 'writePalette' });
    const written = lastResult(a.posted)!;
    assert.deepStrictEqual([host.workspaceEdits.length, a.document.getText()], [1, GARDEN_TEXT.replace(TABLE, WRITTEN)]);
    assert.deepStrictEqual([lines(written), written.tab, written.outcome, written.undo], [['Wrote the palette to a.p8, line 6', ELEVEN, ''], 'sprites', 'done', true]);
    a.posted.length = 0;
    await a.act({ type: 'undo', id: written.id });
    assert.deepStrictEqual([a.document.getText(), lines(lastResult(a.posted)!)], [GARDEN_TEXT, ['Undid the change', '', '']]);
    // The code sets GARDEN again, and nothing is tried (m5 palette Ruling 13).
    const shown = await waitFor(() => palettes(a.posted).find(palette => palette.code.kind === 'set' && palette.code.values.join() === GARDEN.join()), 1000);
    assert.deepStrictEqual([shown.current, shown.tried, deps.palette.get(uriOf(A))], [[...GARDEN], false, undefined]);
  });

  it('keeps the form of a split, and the lines and the comment of a table written over three', async () => {
    answering();
    const { deps } = world();
    const splitText = (eleven: number) => cartWith('-- garden', ` pal(split"129,2,131,4,5,6,7,8,9,10,${eleven},12,13,14,15,0",1)`, 'end');
    // GARDEN over lines 5 to 7, with a comment after its first items.
    const tableText = (eleven: number, thirteen: number) =>
      cartWith('-- garden', ' pal({[0]=0,129,2,131, -- blues', `  4,5,6,7,8,9,10,${eleven},`, `  12,${thirteen},14,15},1)`, 'end');
    const split = await viewOf(deps, A, splitText(139));
    const table = await viewOf(deps, B, tableText(139, 13), TRIED.map((value, colour) => (colour === 13 ? 141 : value)));
    // The split sets GARDEN, colour 0 by its sixteenth item, and so does the table.
    const values = (view: View) => {
      const { code } = palettes(view.posted)[0];
      return code.kind === 'set' ? code.values : code.kind;
    };
    assert.deepStrictEqual([values(split), values(table)], [[...GARDEN], [...GARDEN]]);
    await split.act({ type: 'writePalette' });
    await table.act({ type: 'writePalette' });
    // Only the numbers change: the split is still a split, of as many tokens, and the table keeps its lines and comment.
    assert.deepStrictEqual([split.document.getText(), table.document.getText()], [splitText(138), tableText(138, 141)]);
    // Line 1 names the line of the first colour rewritten, and line 2 each colour as its entry call.
    assert.deepStrictEqual([lines(lastResult(split.posted)!), lines(lastResult(table.posted)!)],
      [['Wrote the palette to a.p8, line 5', ELEVEN, ''], ['Wrote the palette to b.p8, line 6', `${ELEVEN}, pal(13,141,1)`, '']]);
  });

  it('rewrites the second argument of the calls of the changed colours', async () => {
    answering();
    const { deps } = world();
    const text = cartWith('pal(1,129,1)', '-- 5', '-- 6', 'pal(11,139,1)');
    // GARDEN would change colour 3 as well, which no call sets, so the palettes tried are named: the standard one with
    // entry 11 at 138 and entry 1 at one.
    const tried = (one: number) => STANDARD_PALETTE.map((value, colour) => (colour === 1 ? one : colour === 11 ? 138 : value));
    const eleven = await viewOf(deps, A, text, tried(129));
    const both = await viewOf(deps, B, text, tried(130));
    await eleven.act({ type: 'writePalette' });
    await both.act({ type: 'writePalette' });
    assert.deepStrictEqual([eleven.document.getText(), lines(lastResult(eleven.posted)!)],
      [cartWith('pal(1,129,1)', '-- 5', '-- 6', 'pal(11,138,1)'), ['Wrote the palette to a.p8, line 7', 'pal(11,138,1)', '']]);
    assert.deepStrictEqual([both.document.getText(), lines(lastResult(both.posted)!)],
      [cartWith('pal(1,130,1)', '-- 5', '-- 6', 'pal(11,138,1)'), ['Wrote the palette to b.p8, line 4', 'pal(1,130,1), pal(11,138,1)', '']]);
    // Each write is one edit, the second of both literals.
    assert.deepStrictEqual(host.workspaceEdits.map(edit => edit.entries().map(([, replacements]) => replacements.length)), [[1], [2]]);
  });

  it('leaves nothing tried once the code holds the palette', async function () {
    // The test waits 500 ms for a show that must not come.
    this.timeout(3000);
    answering();
    const { deps } = world();
    const a = await viewOf(deps, A, GARDEN_TEXT);
    await a.act({ type: 'writePalette' });
    // Under half the wait of a change, so that no timer of the reading has run (m5 palette Calls 6 and 7).
    const last = await waitFor(() => {
      const palette = palettes(a.posted).at(-1);
      return deps.palette.get(uriOf(A)) === undefined && palette?.tried === false ? palette : undefined;
    }, 150);
    assert.deepStrictEqual([last.current, last.code.kind === 'set' ? last.code.values : last.code], [TRIED, TRIED]);
    // The reading after the wait of the change that the write made is the same.
    const shows = palettes(a.posted).length;
    await delay(500);
    assert.equal(palettes(a.posted).length, shows);
  });

  it('writes into an included file, and asks first where another cart includes it', async () => {
    const lib = textDocument(LIB, `-- lib.lua\n${TABLE}\n`);
    host.documents.push(lib);
    const carts: Record<string, StubUri[]> = { [LIB.path]: [A] };
    answering({ includes: [LIB], carts });
    const { deps } = world();
    const text = cartWith('#include lib.lua');
    const a = await viewOf(deps, A, text);
    const modals = () => host.notifications.filter(n => n.modal).map(n => n.message);
    await a.act({ type: 'writePalette' });
    const written = lastResult(a.posted)!;
    assert.deepStrictEqual([a.document.getText(), lib.getText(), lines(written), modals()],
      [text, `-- lib.lua\n${WRITTEN}\n`, ['Wrote the palette to lib.lua, line 2', ELEVEN, ''], []]);
    // Undone and tried again, where B includes lib.lua as well.
    await a.act({ type: 'undo', id: written.id });
    await deps.palette.set(uriOf(A), [...TRIED]);
    carts[LIB.path] = [A, B];
    a.posted.length = 0;
    await a.act({ type: 'writePalette' });
    const question = 'These files are also included by other carts: lib.lua. Change their calls too?';
    assert.deepStrictEqual([modals(), lib.getText(), results(a.posted)], [[question], `-- lib.lua\n${TABLE}\n`, []]);
    host.answer = (message, items) => items[0];
    await a.act({ type: 'writePalette' });
    assert.deepStrictEqual([modals(), lib.getText(), lines(lastResult(a.posted)!)[0]],
      [[question, question], `-- lib.lua\n${WRITTEN}\n`, 'Wrote the palette to lib.lua, line 2']);
  });

  it('writes nothing where nothing can be rewritten, and reads the code again', async () => {
    const ls = answering();
    const { deps } = world();
    // Two table calls, which both set colour 11; a tried colour, 3, that no call sets, and one that no item of a sparse
    // table sets; nothing tried; and code that a syntax error cuts after the call.
    const two = await viewOf(deps, A, cartWith(` ${TABLE}`, ` ${TABLE}`));
    const noCall = await viewOf(deps, B, cartWith('pal(1,129,1)'));
    const sparse = await viewOf(deps, stubUri('/carts/e.p8'), cartWith('pal({[1]=129,[11]=139},1)'));
    const untried = await viewOf(deps, C, GARDEN_TEXT, null);
    const cut = await viewOf(deps, D, cartWith(` ${TABLE}`, 'x = = 1'));
    // What PICO-8-LS was asked by the time a write had ended: once by the write's plan, and once for the reading after it.
    const asked = async (view: View, answers = ls) => {
      answers.asked = 0;
      await view.act({ type: 'writePalette' });
      return answers.asked;
    };
    const counts = [await asked(two), await asked(noCall), await asked(sparse), await asked(untried)];
    const error: Incomplete = { kind: 'syntax-error', file: D.toString(), range: range(4, 4, 5), message: 'unexpected symbol' };
    counts.push(await asked(cut, answering({ incomplete: [error] })));
    // Nothing is written for code that PICO-8-LS did not read whole, so the question before an edit of such code does not
    // come either (m5 palette Call 5).
    const views = [two, noCall, sparse, untried, cut];
    assert.deepStrictEqual([host.workspaceEdits.length, views.map(view => results(view.posted).length), counts, host.notifications.filter(n => n.modal).map(n => n.message)],
      [0, [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], []]);
  });

  it('refuses a write while PICO-8-LS has not read the latest text', async function () {
    // The operations ask PICO-8-LS again for a second before they refuse.
    this.timeout(3000);
    installLs(lsApi({
      apiVersion: 3,
      cartCode: async () => {
        // The answer gives the version before the document's.
        const code = answer([A], palCallsIn(A, textOf(A)));
        return { ...code, files: code.files.map(file => ({ ...file, version: file.version! - 1 })) };
      },
    }));
    const { deps } = world();
    const a = await viewOf(deps, A, GARDEN_TEXT);
    await a.act({ type: 'writePalette' });
    const refused = lastResult(a.posted)!;
    assert.deepStrictEqual([lines(refused), refused.outcome, refused.tab, host.workspaceEdits.length, a.document.getText()],
      [['Can\'t change the cart: PICO-8-LS has not read the latest text of a.p8', '', ''], 'refused', 'sprites', 0, GARDEN_TEXT]);
  });

  it('ignores writePalette for a .p8.png and from a show of another version', async () => {
    const ls = answering();
    const { deps } = world();
    const png = await viewOf(deps, stubUri('/carts/a.p8.png'), GARDEN_TEXT, TRIED, { format: 'p8png' });
    const a = await viewOf(deps, A, GARDEN_TEXT);
    ls.asked = 0;
    await png.act({ type: 'writePalette' });
    const askedForPng = ls.asked;
    await a.act({ type: 'writePalette', version: a.document.version + 1 });
    assert.deepStrictEqual([host.workspaceEdits.length, results(png.posted), results(a.posted), askedForPng], [0, [], [], 0]);
  });

  it('copies the call of the current palette', async () => {
    const { deps } = world();
    const a = await viewOf(deps, A, GARDEN_TEXT);
    await a.act({ type: 'copyPalCall' });
    const copied = lastResult(a.posted)!;
    assert.deepStrictEqual([host.clipboard, lines(copied), copied.tab, copied.outcome, copied.undo], [[WRITTEN], ['Copied the call', WRITTEN, ''], 'sprites', 'done', false]);
    const png = await viewOf(deps, stubUri('/carts/a.p8.png'), GARDEN_TEXT, HIDDEN_COLOURS, { format: 'p8png' });
    await png.act({ type: 'copyPalCall' });
    assert.equal(host.clipboard.at(-1), 'pal({[0]=128,129,130,131,132,133,134,135,136,137,138,139,140,141,142,143},1)');
  });

  it('tells every view that the clipboard holds no copy once the call is copied', async () => {
    const { deps } = world();
    // Sprite 1 holds a pixel.
    const text = cartText([['__lua__', []], ['__gfx__', [`${'0'.repeat(8)}1${'0'.repeat(119)}`]]]);
    const a = await viewOf(deps, A, text), b = await viewOf(deps, B, text);
    await a.act({ type: 'copyArt', target: { tab: 'sprites', rect: { x: 1, y: 0, w: 1, h: 1 } } });
    await flush();
    const holds = { id: lastResult(a.posted)!.id, kind: 'sprites', sprites: [1], file: 'a.p8' };
    assert.deepStrictEqual([clipboards(a.posted).at(-1), clipboards(b.posted).at(-1)], [holds, holds]);
    await b.act({ type: 'copyPalCall' });
    await flush();
    assert.deepStrictEqual([clipboards(a.posted).at(-1), clipboards(b.posted).at(-1)], [null, null]);
  });
});
