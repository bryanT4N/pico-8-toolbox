// The stub goes first, so that the glue below finds it in place of the vscode module.
import { host, Range, StubUri, textDocument } from './vscodeStub';
import * as assert from 'assert';
import * as vscode from 'vscode';
import { GRAPHICS_SECTIONS } from '../src/cart/cart';
import type { CodeEdit } from '../src/code/codeEdit';
import { nextId, Operations } from '../src/view/operations';
import type { EditTab, HostMessage, OperationResult } from '../src/view/protocol';
import { cartText } from './helpers';
import { B, cartSource, hostHooks, lastResult, LIB, lines, world } from './hostHarness';

describe('the operations of a cart view', () => {
  hostHooks();

  it('refuses by the first section of its spec that cannot be read', async () => {
    // The row of __gfx__ has 127 digits.
    const text = cartText([['__gfx__', ['0'.repeat(127)]]]);
    const { deps } = world();
    const { source } = cartSource(B, text);
    const posted: HostMessage[] = [];
    const operations = new Operations(source, deps, message => { posted.push(message); });
    let planned = 0;
    const refused = await operations.edit<never>({
      tab: 'sprites', action: 'paste', sections: GRAPHICS_SECTIONS,
      write: () => [],
      plan: async () => { planned++; return undefined; },
      refused: () => assert.fail('the plan gave no refusal'),
    });
    operations.dispose();
    const result = lastResult(posted)!;
    assert.deepStrictEqual([lines(result), result.outcome, result.tab, result.undo],
      [['Can\'t paste: the sprite and map data of this cart cannot be read', '', ''], 'refused', 'sprites', false]);
    assert.deepStrictEqual([refused, planned, host.workspaceEdits.length], [{ id: result.id, refusal: { kind: 'graphicsUnreadable' } }, 0, 0]);
  });

  // An edit of code is refused where its range runs across a line of a .p8 that starts a section, which the edit would
  // replace, whatever was asked (m5 palette Call 18).
  it('replaces no code that runs across a line that starts a section', async () => {
    const { deps } = world();
    // The lines of a file from line 4 to line 9, counted from 1, whose last three hold a table.
    const code = (eighth: string, ninth: string) => ['a()', 'b()', 'c()', 't = {1,', eighth, ninth];
    // The edit of that table, from its { on line 7 to its } on line 9.
    const table = (file: StubUri, ninth: string): CodeEdit =>
      ({ file: file.toString(), range: { start: { line: 6, character: 4 }, end: { line: 8, character: ninth.indexOf('}') + 1 } }, text: '{1,2,3}' });
    // One edit of code in b.p8, whose text is cart, with lib.lua open where its text is given.
    const run = async (cart: string, edit: CodeEdit, lib?: string) => {
      host.documents = [];
      const { source, document } = cartSource(B, cart);
      const library = lib === undefined ? undefined : textDocument(LIB, lib);
      if (library !== undefined) host.documents.push(library);
      const posted: HostMessage[] = [];
      const operations = new Operations(source, deps, message => { posted.push(message); });
      const ended = await operations.edit<never>({
        tab: 'sprites', action: 'move', sections: [],
        write: () => [],
        plan: async ({ memory }) => ({
          next: memory, edits: [edit], renumbers: false,
          result: id => ({ id, tab: 'sprites', outcome: 'done', summary: 'Moved', changed: [], notes: [], undo: true }),
        }),
        refused: () => assert.fail('the plan gave no refusal'),
      });
      operations.dispose();
      const result = lastResult(posted)!;
      return { ended, result, outcome: [lines(result), result.outcome], cart: document.getText(), lib: library?.getText() };
    };
    const refusal = ['Can\'t change the cart: the code to replace in b.p8, from line 7, holds a section header line', '', ''];
    const edits = host.workspaceEdits;
    for (const [eighth, ninth] of [['__gfx__', '3} d()'], ['2,', '##end_p8 3} d()']]) {
      const cart = cartText([['__lua__', code(eighth, ninth)]]);
      const { ended, result, outcome, cart: after } = await run(cart, table(B, ninth));
      assert.deepStrictEqual([ended, outcome, after, edits.length], [{ id: result.id, refusal: { kind: 'sectionInRange', file: B.toString(), line: 7 } }, [refusal, 'refused'], cart, 0]);
    }
    const plain = await run(cartText([['__lua__', code('2,', '3} d()')]]), table(B, '3} d()'));
    assert.deepStrictEqual([plain.ended, plain.outcome, plain.cart], [undefined, [['Moved', '', ''], 'done'], cartText([['__lua__', ['a()', 'b()', 'c()', 't = {1,2,3} d()']]])]);
    const lib = await run(cartText([['__lua__', ['#include lib.lua']]]), table(LIB, '3} d()'), ['-- lib.lua', '', '', ...code('__gfx__', '3} d()')].join('\n') + '\n');
    assert.deepStrictEqual([lib.ended, lib.outcome, lib.lib], [undefined, [['Moved', '', ''], 'done'], ['-- lib.lua', '', '', 'a()', 'b()', 'c()', 't = {1,2,3} d()'].join('\n') + '\n']);
    const inLine: CodeEdit = { file: B.toString(), range: { start: { line: 7, character: 8 }, end: { line: 7, character: 9 } }, text: '5' };
    const oneLine = await run(cartText([['__lua__', code('__gfx__ 2,', '3} d()')]]), inLine);
    assert.deepStrictEqual([oneLine.ended, oneLine.outcome, oneLine.cart], [undefined, [['Moved', '', ''], 'done'], cartText([['__lua__', code('__gfx__ 5,', '3} d()')]])]);
    assert.equal(edits.length, 3);
  });

  // An edit's text holds no line break, so a place after an edit that runs across lines is found by the lines that the
  // edit removes, and by where its range starts where the place is on the line that the range ends on (m5 palette
  // Call 18).
  it('shows a place of a result where it stands after the edit, whatever lines the edits span', async () => {
    const { deps } = world();
    const { source, document } = cartSource(B, cartText([['__lua__', ['sfx(-', '5) a()', 'b()', 'sspr(8,8,8,8,0,0) c()', 'pal({[0]=0,1,', ' 2,3,', ' 4},1) d()', 'e()']]]));
    const posted: HostMessage[] = [];
    const operations = new Operations(source, deps, message => { posted.push(message); });
    const at = (line: number, start: number, endLine: number, end: number) =>
      ({ file: B.toString(), range: { start: { line, character: start }, end: { line: endLine, character: end } } });
    // The literal whose minus ends line 3 of the file, counted from 0, and whose 5 starts line 4; the first two arguments of
    // sspr; and the table, from its { on line 7 to its } on line 9.
    const edits: CodeEdit[] = [
      { ...at(3, 4, 4, 1), text: '251' }, { ...at(6, 5, 6, 6), text: '16' }, { ...at(6, 7, 6, 8), text: '16' }, { ...at(7, 4, 9, 3), text: '{[0]=0,1,2,3,4}' },
    ];
    // a() to e().
    const uses = [at(4, 3, 4, 6), at(5, 0, 5, 3), at(6, 18, 6, 21), at(9, 7, 9, 10), at(10, 0, 10, 3)];
    await operations.edit<never>({
      tab: 'sprites', action: 'move', sections: [],
      write: () => [],
      plan: async ({ memory }) => ({
        next: memory, edits, renumbers: false, uses: { title: 'Calls', places: uses },
        result: id => ({ id, tab: 'sprites', outcome: 'done', summary: 'Moved', changed: [], notes: [], undo: true }),
      }),
      refused: () => assert.fail('the plan gave no refusal'),
    });
    const after = document.getText().split('\n');
    assert.deepStrictEqual(after.slice(3, 8), ['sfx(251) a()', 'b()', 'sspr(16,16,8,8,0,0) c()', 'pal({[0]=0,1,2,3,4},1) d()', 'e()']);
    // Each of the five places in turn, after the separator that titles their list.
    for (let item = 1; item <= uses.length; item++) {
      host.pick = items => items[item];
      await operations.showPlaces(lastResult(posted)!.id, false);
    }
    operations.dispose();
    const selections = host.shownDocuments.map(({ options }) => (options as vscode.TextDocumentShowOptions).selection!);
    assert.deepStrictEqual(selections, [new Range(3, 9, 3, 12), new Range(4, 0, 4, 3), new Range(5, 20, 5, 23), new Range(6, 23, 6, 26), new Range(7, 0, 7, 3)]);
    assert.deepStrictEqual(selections.map(({ start, end }) => after[start.line].slice(start.character, end.character)), ['a()', 'b()', 'c()', 'd()', 'e()']);
  });

  it('shows one list of places as it is and two under their titles', async () => {
    const { deps } = world();
    const { source } = cartSource(B, cartText([['__lua__', ['spr(1, 0, 0)', 'spr(2, 0, 0)']]]));
    const operations = new Operations(source, deps, () => undefined);
    const at = (line: number) => ({ uri: B as unknown as vscode.Uri, range: new vscode.Range(line, 4, line, 5) });
    const partly = { title: 'Calls whose rectangle did not move as a whole', places: [at(3)] };
    const changed = { title: 'Places in code that changed', places: [at(3), at(4)] };
    const result = (tab: EditTab): OperationResult => ({ id: nextId(), tab, outcome: 'done', summary: 'Done', changed: [], notes: [], undo: true });
    const unchecked = { title: 'Calls that were not checked', places: [at(4)], unchecked: true as const };
    const one = result('sprites'), two = result('map'), three = result('sfx');
    // A list without places is left out.
    operations.show(one, [{ title: 'Calls whose rectangle did not move as a whole', places: [] }, changed]);
    operations.show(two, [partly, changed, unchecked]);
    operations.show(three, [unchecked]);
    await operations.showPlaces(one.id, false);
    await operations.showPlaces(two.id, false);
    // The calls that were not checked have a link of their own, which lists them alone.
    await operations.showPlaces(two.id, true);
    await operations.showPlaces(one.id, true);
    await operations.showPlaces(three.id, false);
    operations.dispose();
    const separator = vscode.QuickPickItemKind.Separator;
    assert.deepStrictEqual(host.quickPicks.map(({ items, options }) => [(items as vscode.QuickPickItem[]).map(item => [item.label, item.kind]), options]), [
      [[['b.p8, line 4', undefined], ['b.p8, line 5', undefined]], { title: 'Places in code that changed' }],
      [[['Calls whose rectangle did not move as a whole', separator], ['b.p8, line 4', undefined],
        ['Places in code that changed', separator], ['b.p8, line 4', undefined], ['b.p8, line 5', undefined]], { title: 'Places in code' }],
      [[['b.p8, line 5', undefined]], { title: 'Calls that were not checked' }],
    ]);
  });
});
