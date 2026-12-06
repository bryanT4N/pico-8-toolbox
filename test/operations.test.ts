// The stub goes first, so that the glue below finds it in place of the vscode module.
import { host } from './vscodeStub';
import * as assert from 'assert';
import * as vscode from 'vscode';
import { GRAPHICS_SECTIONS } from '../src/cart/cart';
import { nextId, Operations } from '../src/view/operations';
import type { EditTab, HostMessage, OperationResult } from '../src/view/protocol';
import { cartText } from './helpers';
import { B, cartSource, hostHooks, lastResult, lines, world } from './hostHarness';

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

  it('shows one list of places as it is and two under their titles', async () => {
    const { deps } = world();
    const { source } = cartSource(B, cartText([['__lua__', ['spr(1, 0, 0)', 'spr(2, 0, 0)']]]));
    const operations = new Operations(source, deps, () => undefined);
    const at = (line: number) => ({ uri: B as unknown as vscode.Uri, range: new vscode.Range(line, 4, line, 5) });
    const partly = { title: 'Calls whose rectangle did not move as a whole', places: [at(3)] };
    const changed = { title: 'Places in code that changed', places: [at(3), at(4)] };
    const result = (tab: EditTab): OperationResult => ({ id: nextId(), tab, outcome: 'done', summary: 'Done', changed: [], notes: [], undo: true });
    const one = result('sprites'), two = result('map');
    // A list without places is left out.
    operations.show(one, [{ title: 'Calls whose rectangle did not move as a whole', places: [] }, changed]);
    operations.show(two, [partly, changed]);
    await operations.showPlaces(one.id);
    await operations.showPlaces(two.id);
    operations.dispose();
    const separator = vscode.QuickPickItemKind.Separator;
    assert.deepStrictEqual(host.quickPicks.map(({ items, options }) => [(items as vscode.QuickPickItem[]).map(item => [item.label, item.kind]), options]), [
      [[['b.p8, line 4', undefined], ['b.p8, line 5', undefined]], { title: 'Places in code that changed' }],
      [[['Calls whose rectangle did not move as a whole', separator], ['b.p8, line 4', undefined],
        ['Places in code that changed', separator], ['b.p8, line 4', undefined], ['b.p8, line 5', undefined]], { title: 'Places in code' }],
    ]);
  });
});
