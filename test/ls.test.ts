// The stub goes first, so that the glue below finds it in place of the vscode module.
import { installLs, resetHost } from './vscodeStub';
import * as assert from 'assert';
import * as vscode from 'vscode';
import { Arg, Call, CartString, CartStrings, Incomplete, lsApiVersion, lsCartCode, lsCartsIncluding, lsCartStrings } from '../src/code/ls';
import { codeSprites, unreadSpriteCalls } from '../src/code/spriteCalls';
import { codeSlots } from '../src/sound/slots';
import { codeOf, lsApi } from './helpers';

describe('PICO-8-LS', () => {
  afterEach(resetHost);
  const lua = vscode.Uri.file('/ws/lib/game.lua');
  const R = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };
  const A = 'file:///ws/a.p8';
  const pal = (args: Arg[]): Call => ({ name: 'pal', file: A, range: R, certain: true, args });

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
    // The code of a.p8 with one pal call, whose arguments may be of any shape.
    const palWith = (...args: unknown[]) => ({ ...codeOf([A]), calls: [{ name: 'pal', file: A, range: R, certain: true, args }] });
    for (const answer of [{ complete: true }, { ...codeOf([]), files: [{ uri: 1 }] },
      { ...codeOf([]), complete: false, incomplete: [{ kind: 'missing-include', file: 'file:///ws/a.p8', range: R }] },
      { ...codeOf([]), files: [{ uri: 'file:///ws/a.p8', version: '1', carts: ['file:///ws/a.p8'] }] },
      { ...codeOf([A]), calls: [1] }, { ...codeOf([A]), calls: [{}] }, { ...codeOf([A]), calls: [{ name: 7 }] },
      { ...codeOf([A]), calls: [{ name: 'spr', file: A, range: R, certain: true }] },
      palWith({ range: R, value: 1, table: [] }),
      palWith({ range: R, table: [], split: { separator: ',', items: [] } }),
      palWith({ range: R, table: [{ range: R, value: 1 }] }),
      palWith({ range: R, table: [{ positional: false, key: '1', range: R, value: 1 }] }),
      palWith({ range: R, split: { items: [] } }),
      palWith({ range: R, split: { separator: ',', items: [{ value: 1 }] } }),
      palWith({ range: R, spreads: false })]) {
      installLs(lsApi({ apiVersion: 2, cartCode: async () => answer }));
      assert.equal(await lsCartCode(vscode.Uri.file('/ws/a.p8')), undefined, JSON.stringify(answer));
    }
    installLs(lsApi({ cartCode: async () => { throw new Error('the server is restarting'); } }));
    assert.equal(await lsCartCode(vscode.Uri.file('/ws/a.p8')), undefined);
  });
  it('gives no answer when an answer holds a file that VS Code cannot parse or that is not a file URI', async () => {
    const call: Call = { name: 'spr', file: 'untitled:Untitled-1', range: R, certain: true, args: [] };
    const answers = [
      codeOf(['file:///ws/a.p8', 'a b:x']),
      { ...codeOf([]), files: [{ uri: 'file:///ws/a.p8', version: null, carts: ['a b:x'] }] },
      codeOf(['file:///ws/a.p8'], [call]),
      codeOf(['file:///ws/a.p8'], [], [{ kind: 'syntax-error', file: 'a b:x', range: R, message: 'x' }]),
      codeOf(['file:///ws/a.p8'], [], [{ kind: 'missing-include', file: 'a b:x', range: R, name: 'b.lua' }]),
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
    const code = codeOf(['file:///ws/a.p8'], [{ name: 'spr', file: 'file:///ws/a.p8', range: R, certain: true, args: [{ range: R, value: 1 }] }]);
    installLs(lsApi({ cartCode: async () => code }));
    assert.deepEqual(await lsCartCode(vscode.Uri.file('/ws/a.p8')), code);
  });
  it('leaves out a call whose name it does not know and keeps the rest', async () => {
    // Sprite 5 is one that no reading of the pal calls below as calls of sprites could name, so such a reading shows.
    const spr: Call = { name: 'spr', file: A, range: R, certain: true, args: [{ range: R, value: 5 }] };
    const withoutPal = codeOf([A], [spr]);
    // pal(1,129,1), and pal(x,129,1), whose first argument has no value.
    for (const first of [{ range: R, value: 1 }, { range: R }]) {
      const palCall = pal([first, { range: R, value: 129 }, { range: R, value: 1 }]);
      installLs(lsApi({ apiVersion: 2, cartCode: async () => ({ ...codeOf([A]), calls: [spr, { name: 'print', anything: 1 }, palCall] }) }));
      const code = await lsCartCode(vscode.Uri.file('/ws/a.p8'));
      assert.deepEqual(code, codeOf([A], [spr, palCall]), JSON.stringify(first));
      assert.deepEqual([codeSprites(code), codeSlots(code), unreadSpriteCalls(code!)],
        [codeSprites(withoutPal), codeSlots(withoutPal), unreadSpriteCalls(withoutPal)], JSON.stringify(first));
    }
  });
  it('takes the pal calls of version 2 as they are', async () => {
    const table: Arg = { range: R, table: [
      { positional: true, key: 1, range: R, value: 129 }, { positional: false, key: 0, range: R, value: 0 }, { positional: false, range: R },
    ] };
    const split: Arg = { range: R, split: { separator: ',', items: [{ range: R, value: 129 }, { range: R }] } };
    for (const call of [pal([table, { range: R, value: 1 }]), pal([split, { range: R, value: 1 }]), pal([{ range: R, spreads: true }])]) {
      const code = codeOf([A], [call]);
      installLs(lsApi({ apiVersion: 2, cartCode: async () => code }));
      assert.deepEqual(await lsCartCode(vscode.Uri.file('/ws/a.p8')), code, JSON.stringify(call));
    }
  });
  it('takes the palt calls of version 3 as they are, with the truths of their arguments, and rejects a truth that is no boolean', async () => {
    // palt(14,true), palt(3,nil), palt(-1) and palt(c,false) (m6 Call 1).
    const palt = (...args: Arg[]): Call => ({ name: 'palt', file: A, range: R, certain: true, args });
    const calls = [palt({ range: R, value: 14 }, { range: R, truth: true }), palt({ range: R, value: 3 }, { range: R, truth: false }), palt({ range: R, value: -1 }),
      palt({ range: R }, { range: R, truth: false })];
    const code = codeOf([A], calls);
    installLs(lsApi({ apiVersion: 3, cartCode: async () => code }));
    assert.deepEqual(await lsCartCode(vscode.Uri.file('/ws/a.p8')), code);
    for (const truth of [1, 'true', null]) {
      installLs(lsApi({ apiVersion: 3, cartCode: async () => ({ ...codeOf([A]), calls: [{ ...calls[0], args: [{ range: R, value: 14 }, { range: R, truth }] }] }) }));
      assert.equal(await lsCartCode(vscode.Uri.file('/ws/a.p8')), undefined, JSON.stringify(truth));
    }
  });
  describe('the strings of version 4', () => {
    const cart = vscode.Uri.file('/ws/a.p8');
    const LIB = 'file:///ws/lib.lua';
    // The strings of a.p8, whose files are uris, with what cartCode gives besides its calls.
    const stringsOf = (uris: string[], strings: CartString[], incomplete: Incomplete[] = []): CartStrings => {
      const { calls, ...reading } = codeOf(uris, [], incomplete);
      return { ...reading, strings };
    };
    const S: CartString = { file: A, range: R, raw: '"\\^i"', value: '⁶i' };

    it('gives the strings of the declared shape as they are, also of a later version', async () => {
      const answer = stringsOf([A, LIB], [S, { file: LIB, range: R, raw: '[[你]]', value: 'ノやき' }],
        [{ kind: 'syntax-error', file: LIB, range: R, message: 'x' }]);
      for (const apiVersion of [4, 5]) {
        installLs(lsApi({ apiVersion, cartStrings: async (uri: string) => (uri === cart.toString() ? answer : undefined) }));
        assert.deepEqual(await lsCartStrings(cart), answer, String(apiVersion));
      }
    });
    it('gives no strings when the request fails or its answer has another shape, as a string whose raw is not a string', async () => {
      const { strings, ...reading } = stringsOf([A], [S]);
      const answers = [{ ...reading }, { ...reading, strings: S }, { ...reading, strings: [1] }, { ...reading, strings: [{ ...S, raw: 1 }] },
        { ...reading, strings: [{ ...S, raw: undefined }] }, { ...reading, strings: [{ ...S, value: null }] }, { ...reading, strings: [{ ...S, file: 1 }] },
        { ...reading, strings: [{ ...S, range: { start: R.start } }] }, { ...reading, strings: [S], complete: 'yes' },
        { ...reading, strings: [S], files: [{ uri: A }] }, { ...reading, strings: [S], incomplete: [{ kind: 'syntax-error', file: A }] },
        stringsOf([A], [{ ...S, file: 'a b:x' }]), stringsOf([A], [{ ...S, file: 'untitled:Untitled-1' }]), stringsOf([A, 'a b:x'], [S]),
        stringsOf([A], [S], [{ kind: 'missing-include', file: 'untitled:Untitled-1', range: R, name: 'b.lua' }])];
      for (const answer of answers) {
        installLs(lsApi({ apiVersion: 4, cartStrings: async () => answer }));
        assert.equal(await lsCartStrings(cart), undefined, JSON.stringify(answer));
      }
      installLs(lsApi({ apiVersion: 4, cartStrings: async () => { throw new Error('the server is restarting'); } }));
      assert.equal(await lsCartStrings(cart), undefined);
    });
    it('asks for no strings where PICO-8-LS is absent or gives an interface under version 4, or one without the request', async () => {
      assert.equal(await lsCartStrings(cart), undefined);
      let asked = 0;
      installLs(lsApi({ apiVersion: 3, cartStrings: async () => { asked++; return stringsOf([A], [S]); } }));
      assert.deepEqual([await lsCartStrings(cart), asked], [undefined, 0]);
      installLs(lsApi({ apiVersion: 4 }));
      assert.equal(await lsCartStrings(cart), undefined);
    });
  });
  it('tells the version of the interface', async () => {
    assert.equal(await lsApiVersion(), undefined);
    installLs({});
    assert.equal(await lsApiVersion(), undefined);
    installLs(lsApi({ apiVersion: 2 }), { failActivate: true });
    assert.equal(await lsApiVersion(), undefined);
    installLs(lsApi());
    assert.equal(await lsApiVersion(), 1);
    installLs(lsApi({ apiVersion: 2 }));
    assert.equal(await lsApiVersion(), 2);
  });
});
