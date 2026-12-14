import { memento } from './vscodeStub';
import * as assert from 'assert';
import type * as vscode from 'vscode';
import { movedToGlobal } from '../src/view/cartState';
import { fakeClock, settle } from './helpers';

// Two settings that each cart keeps, and two carts.
const USES = 'uses:', FOLLOWS = 'follows:', PREFIXES = [USES, FOLLOWS];
const A = 'file:///carts/a.p8', B = 'file:///carts/b.p8';

describe('moving the settings of carts from the workspace state to the global state', () => {
  const clock = fakeClock();
  beforeEach(clock.install);
  afterEach(clock.uninstall);

  // A whole move, with the 2.1 s from a copy to the look at it.
  async function move(workspace: vscode.Memento, global: vscode.Memento): Promise<void> {
    const moving = movedToGlobal(workspace, global, PREFIXES);
    await clock.tick(2100);
    await moving;
  }

  it('copies a value under a prefix and then deletes it from the workspace state, and leaves a key under no prefix', async () => {
    const workspace = memento({ [USES + A]: ['map'], ['fonts:' + A]: ['a.bdf'], [FOLLOWS + B]: false }), global = memento({ presets: [null] });
    await move(workspace.state, global.state);
    assert.deepStrictEqual([[...workspace.stored], [...global.stored]],
      [[['fonts:' + A, ['a.bdf']]], [['presets', [null]], [USES + A, ['map']], [FOLLOWS + B, false]]]);
  });

  it('keeps the value that the global state has for a key, false among them, and deletes that of the workspace state', async () => {
    const workspace = memento({ [USES + A]: ['map'], [FOLLOWS + A]: true, [USES + B]: ['map'] });
    const global = memento({ [USES + A]: ['other'], [FOLLOWS + A]: false });
    await move(workspace.state, global.state);
    assert.deepStrictEqual([[...workspace.stored], [...global.stored]], [[], [[USES + A, ['other']], [FOLLOWS + A, false], [USES + B, ['map']]]]);
  });

  it('starts every copy at once, so that the global state gives each value right after the call, and deletes none before its copy is stored', async () => {
    const workspace = memento({ [USES + A]: ['map'], [FOLLOWS + A]: false, [USES + B]: ['other'] }), global = memento();
    const held = [...workspace.stored];
    let store = () => {};
    const storing = new Promise<void>(resolve => { store = resolve; });
    const slow: vscode.Memento = { ...global.state, update: (key, value) => global.state.update(key, value).then(() => storing) };
    const moving = movedToGlobal(workspace.state, slow, PREFIXES);
    const atOnce = [...global.stored];
    await clock.tick(60000);
    const whileStoring = [...workspace.stored];
    store();
    await clock.tick(2100);
    await moving;
    assert.deepStrictEqual([atOnce, whileStoring, [...workspace.stored]], [held, held, []]);
  });

  it('copies again what the write of another window, started at the same time, has taken out of the global state, and keeps what that window brought', async () => {
    const workspace = memento({ [USES + A]: ['map'], [FOLLOWS + A]: false }), global = memento();
    const moving = movedToGlobal(workspace.state, global.state, PREFIXES);
    await settle();
    // A window writes the global state whole, as it knows it: without the copies, and with a setting of its own for A.
    global.stored.clear();
    global.stored.set(FOLLOWS + A, true);
    await clock.tick(2100);
    const again = [[...workspace.stored], [...global.stored]];
    await clock.tick(2100);
    await moving;
    const both = [[FOLLOWS + A, true], [USES + A, ['map']]];
    assert.deepStrictEqual([again, [...workspace.stored], [...global.stored]], [[[[USES + A, ['map']]], both], [], both]);
  });

  it('copies again also where the host was busy until the 2 s were over, and the news of the other window still waited in its queue', async () => {
    const workspace = memento({ [USES + A]: ['map'] }), global = memento();
    const held = [...workspace.stored];
    const moving = movedToGlobal(workspace.state, global.state, PREFIXES);
    await settle();
    // Once the host is free again, Node runs the timers that are overdue before it takes up what waits in its queue, so
    // the news comes after the end of any one wait, also one of 2.1 s, and before that of a second.
    setTimeout(() => global.stored.clear(), 2100);
    await clock.tick(4200);
    await moving;
    assert.deepStrictEqual([[...workspace.stored], [...global.stored]], [[], held]);
  });

  it('leaves out of the global state what the workspace state has lost while its copy was to last, as a try that was reverted', async () => {
    const workspace = memento({ [USES + A]: ['map'], [FOLLOWS + A]: false }), global = memento();
    const moving = movedToGlobal(workspace.state, global.state, PREFIXES);
    await clock.tick(800);
    await global.state.update(USES + A, undefined);
    await workspace.state.update(USES + A, undefined);
    await clock.tick(10000);
    assert.deepStrictEqual([[...workspace.stored], [...global.stored]], [[], [[FOLLOWS + A, false]]]);
    await moving;
  });

  it('leaves a value whose copy fails, goes on with the next and rejects with the failure, and moves the value the next time', async () => {
    const workspace = memento({ [USES + A]: ['map'], [FOLLOWS + A]: false, [USES + B]: ['other'] }), global = memento();
    let full = true;
    const failing: vscode.Memento = {
      ...global.state,
      update: async (key, value) => {
        if (full && key === USES + A) throw new Error('storage full');
        await global.state.update(key, value);
      },
    };
    const rejected = assert.rejects(movedToGlobal(workspace.state, failing, PREFIXES), { message: 'storage full' });
    await clock.tick(2100);
    await rejected;
    const failed = [[...workspace.stored], [...global.stored]];
    full = false;
    await move(workspace.state, failing);
    const others = [[FOLLOWS + A, false], [USES + B, ['other']]];
    assert.deepStrictEqual([failed, [...workspace.stored], [...global.stored]], [[[[USES + A, ['map']]], others], [], [...others, [USES + A, ['map']]]]);
  });

  it('changes nothing on a second run', async () => {
    const workspace = memento({ [USES + A]: ['map'], ['fonts:' + A]: ['a.bdf'] }), global = memento();
    await move(workspace.state, global.state);
    const updates: string[] = [];
    const watched = (state: vscode.Memento): vscode.Memento => ({ ...state, update: (key, value) => { updates.push(key); return state.update(key, value); } });
    await move(watched(workspace.state), watched(global.state));
    assert.deepStrictEqual([updates, [...workspace.stored], [...global.stored]], [[], [['fonts:' + A, ['a.bdf']]], [[USES + A, ['map']]]]);
  });
});
