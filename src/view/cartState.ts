import type * as vscode from 'vscode';

// How long a copy has to last, in milliseconds. Each window writes the global state of the extension whole, as it knows
// it, and VS Code gives it the writes of the other windows some 200 ms later. So of two windows that start at once, the
// one that writes last takes out what the other has just copied, which is then copied again.
const LASTING = 2000;
// How much longer the look at the copy waits. Where the extension host was busy until then, the write of the other
// window still waits in its queue, and Node runs a timer that is overdue before it takes up the queue.
const QUEUE = 100;

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Moves the settings of carts that the workspace state holds, under these prefixes of their keys, to the global state
// (m7 flow Call 12). Each is copied, where the global state has none under its key, and deleted from the workspace
// state once the copy has lasted. VS Code's state gives a value as soon as update is called with it, so every copy is
// started before anything is awaited, and what reads the global state right after the call finds them all. A setting
// that is taken out of the workspace state meanwhile is moved no further. One whose copy fails stays there, from where
// the next call moves it, and the others go on; the promise then rejects with the failure.
export async function movedToGlobal(workspace: vscode.Memento, global: vscode.Memento, prefixes: readonly string[]): Promise<void> {
  const keys = workspace.keys().filter(key => prefixes.some(prefix => key.startsWith(prefix)));
  const moves = await Promise.allSettled(keys.map(async key => {
    while (global.get(key) === undefined && workspace.get(key) !== undefined) {
      await global.update(key, workspace.get(key));
      await wait(LASTING);
      await wait(QUEUE);
    }
    await workspace.update(key, undefined);
  }));
  const failed = moves.find((move): move is PromiseRejectedResult => move.status === 'rejected');
  if (failed !== undefined) throw failed.reason;
}
