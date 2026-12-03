// The stub goes first, so that the glue below finds it in place of the vscode module.
import { installLs, resetHost } from './vscodeStub';
import * as assert from 'assert';
import * as vscode from 'vscode';
import { Call, lsCartCode, lsCartsIncluding } from '../src/code/ls';
import { codeOf, lsApi } from './helpers';

describe('PICO-8-LS', () => {
  afterEach(resetHost);
  const lua = vscode.Uri.file('/ws/lib/game.lua');
  const RANGE = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };

  it('finds no PICO-8-LS when it is not installed, has no interface as in 0.8.1, fails to activate or has another interface', async () => {
    assert.equal(await lsCartsIncluding(lua), undefined);
    for (const exports of [undefined, {}, lsApi({ apiVersion: 0 }), lsApi({ cartsIncluding: undefined }), lsApi({ apiVersion: '1' })]) {
      installLs(exports);
      assert.equal(await lsCartsIncluding(lua), undefined, JSON.stringify(exports));
    }
    installLs(lsApi({ cartsIncluding: async () => ['file:///ws/a.p8'] }), { failActivate: true });
    assert.equal(await lsCartsIncluding(lua), undefined);
  });
  it('activates PICO-8-LS when it is asked, takes a later version of the interface, and gives the carts as file paths', async () => {
    const ls = installLs(lsApi({ apiVersion: 2, cartsIncluding: async () => ['file:///ws/a.p8', 'file:///ws/b/c.p8'] }), { active: false });
    assert.deepEqual([await lsCartsIncluding(lua), ls.activations], [['/ws/a.p8', '/ws/b/c.p8'], 1]);
  });
  it('gives no answer when a request fails or its answer has another shape', async () => {
    const answers = [async () => { throw new Error('the server is restarting'); }, async () => [1], async () => 'file:///ws/a.p8'];
    for (const cartsIncluding of answers) {
      installLs(lsApi({ cartsIncluding }));
      assert.equal(await lsCartsIncluding(lua), undefined);
    }
    for (const answer of [{ complete: true }, { ...codeOf([]), calls: [{ name: 'print' }] }, { ...codeOf([]), files: [{ uri: 1 }] },
      { ...codeOf([]), complete: false, incomplete: [{ kind: 'missing-include', file: 'file:///ws/a.p8', range: RANGE }] },
      { ...codeOf([]), files: [{ uri: 'file:///ws/a.p8', version: '1', carts: ['file:///ws/a.p8'] }] }]) {
      installLs(lsApi({ cartCode: async () => answer }));
      assert.equal(await lsCartCode(vscode.Uri.file('/ws/a.p8')), undefined, JSON.stringify(answer));
    }
    installLs(lsApi({ cartCode: async () => { throw new Error('the server is restarting'); } }));
    assert.equal(await lsCartCode(vscode.Uri.file('/ws/a.p8')), undefined);
  });
  it('gives no answer when an answer holds a file that VS Code cannot parse or that is not a file URI', async () => {
    const call: Call = { name: 'spr', file: 'untitled:Untitled-1', range: RANGE, certain: true, args: [] };
    const answers = [
      codeOf(['file:///ws/a.p8', 'a b:x']),
      { ...codeOf([]), files: [{ uri: 'file:///ws/a.p8', version: null, carts: ['a b:x'] }] },
      codeOf(['file:///ws/a.p8'], [call]),
      codeOf(['file:///ws/a.p8'], [], [{ kind: 'syntax-error', file: 'a b:x', range: RANGE, message: 'x' }]),
      codeOf(['file:///ws/a.p8'], [], [{ kind: 'missing-include', file: 'a b:x', range: RANGE, name: 'b.lua' }]),
    ];
    for (const answer of answers) {
      installLs(lsApi({ cartCode: async () => answer }));
      assert.equal(await lsCartCode(vscode.Uri.file('/ws/a.p8')), undefined, JSON.stringify(answer));
    }
    for (const answer of [['file:///ws/a.p8', 'a b:x'], ['untitled:Untitled-1']]) {
      installLs(lsApi({ cartsIncluding: async () => answer }));
      assert.equal(await lsCartsIncluding(lua), undefined, JSON.stringify(answer));
    }
  });
  it('gives the cart code of the declared shape as it is', async () => {
    const code = codeOf(['file:///ws/a.p8'], [{ name: 'spr', file: 'file:///ws/a.p8', range: RANGE, certain: true, args: [{ range: RANGE, value: 1 }] }]);
    installLs(lsApi({ cartCode: async () => code }));
    assert.deepEqual(await lsCartCode(vscode.Uri.file('/ws/a.p8')), code);
  });
});
