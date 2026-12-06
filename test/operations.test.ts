// The stub goes first, so that the glue below finds it in place of the vscode module.
import { host } from './vscodeStub';
import * as assert from 'assert';
import { GRAPHICS_SECTIONS } from '../src/cart/cart';
import { Operations } from '../src/view/operations';
import type { HostMessage } from '../src/view/protocol';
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
});
