// The stub goes first, so that the glue below finds it in place of the vscode module.
import { host, installLs, resetHost, StubUri, stubUri, textDocument } from './vscodeStub';
import * as assert from 'assert';
import type * as vscode from 'vscode';
import type { Call, CartCode, Incomplete } from '../src/code/ls';
import { readPalette } from '../src/code/palette';
import type { CodePalette } from '../src/code/palette';
import { CodePalettes } from '../src/view/codePalettes';
import { delay, lsApi, range } from './helpers';
import { A, answer, B, flush, LIB, MAIN, waitFor } from './hostHarness';
import { GARDEN, lit, pal, tbl } from './paletteHelpers';

const NEEDS_LS: CodePalette = { kind: 'needsLs' };
const UNREADABLE: CodePalette = { kind: 'unreadable' };

const a = A as unknown as vscode.Uri, b = B as unknown as vscode.Uri;

// pal(1, value, 1) on line 1 of A.
const entry = (value: number) => pal(1, lit(1), lit(value), lit(1));
// The reading of a whole answer for A that holds these calls.
const readingOf = (...calls: Call[]) => readPalette(answer([A], calls));

// PICO-8-LS with version 2 of the interface, whose answer for a cart is what answerFor gives. It gives the carts that it
// was asked for, in order.
function answering(answerFor: (cart: string) => CartCode | Promise<CartCode>): string[] {
  const asked: string[] = [];
  installLs(lsApi({ apiVersion: 2, cartCode: async (cart: string) => { asked.push(cart); return answerFor(cart); } }));
  return asked;
}

// A change of the text of the file in an editor.
const change = (file: StubUri) => host.changed.fire({ document: textDocument(file, ''), contentChanges: [] });

describe('the readings of the palette that the code of a cart sets', () => {
  // Every service that a test makes is disposed when the test ends, so that a wait that one test starts asks nothing of
  // the PICO-8-LS of the next.
  const made: CodePalettes[] = [];
  const service = () => {
    const palettes = new CodePalettes();
    made.push(palettes);
    return palettes;
  };
  afterEach(() => { made.splice(0).forEach(palettes => palettes.dispose()); });
  afterEach(resetHost);

  it('needs PICO-8-LS with version 2 of the interface', async () => {
    const palettes = service();
    const without = await palettes.read(a);
    let asked = 0;
    installLs(lsApi({ cartCode: async () => { asked++; return answer([A], [entry(129)]); } }));
    const versionOne = await palettes.read(a);
    assert.deepEqual([without, versionOne, asked], [NEEDS_LS, NEEDS_LS, 0]);
    answering(() => answer([A], [entry(129)]));
    const reading = await palettes.read(a);
    assert.deepEqual([reading.kind, reading, palettes.last(a)], ['set', readingOf(entry(129)), readingOf(entry(129))]);
  });

  it('tells when the reading of a cart is another than before, and not when it is the same', async () => {
    const palettes = service();
    const told: string[] = [];
    palettes.onDidChange(cart => told.push(cart.toString()));
    let calls = [entry(129)];
    let incomplete: Incomplete[] = [];
    answering(() => answer([A], calls, { incomplete }));
    // How many times onDidChange has fired after each read.
    const counts: number[] = [];
    const read = async () => {
      await palettes.read(a);
      counts.push(told.length);
    };
    await read();
    await read();
    calls = [entry(130)];
    await read();
    // The same call on another line, which moves the places of the reading.
    calls = [pal(2, lit(1), lit(130), lit(1))];
    await read();
    const withTarget = palettes.last(a);
    // A syntax error keeps the reading without its target, and the same answer again changes nothing.
    incomplete = [{ kind: 'syntax-error', file: A.toString(), range: range(4, 0, 1), message: 'unexpected symbol near \'=\'' }];
    await read();
    const withoutTarget = palettes.last(a);
    await read();
    const targetOf = (reading: CodePalette | undefined) => (reading?.kind === 'set' ? reading.target?.kind : reading?.kind);
    assert.deepEqual([counts, targetOf(withTarget), targetOf(withoutTarget)], [[1, 1, 2, 3, 4, 4], 'entries', undefined]);
    assert.deepEqual(told, Array(4).fill(A.toString()));
  });

  it('only the latest answer of a cart counts', async () => {
    const palettes = service();
    const answers: ((code: CartCode) => void)[] = [];
    answering(() => new Promise<CartCode>(resolve => { answers.push(resolve); }));
    const first = palettes.read(a), second = palettes.read(a);
    await flush();
    answers[1](answer([A], [entry(130)]));
    await second;
    answers[0](answer([A], [entry(129)]));
    const latest = readingOf(entry(130));
    assert.deepEqual([await first, await second, palettes.last(a)], [latest, latest, latest]);
  });

  it('reads again once the text of the cart\'s code has stood still for 300 ms', async function () {
    this.timeout(5000);
    const palettes = service();
    const asked = answering(cart => (cart === A.toString() ? answer([A, LIB], []) : answer([B], [])));
    const ofA = () => asked.filter(cart => cart === A.toString()).length;
    palettes.watch(a);
    await palettes.read(a);
    // B is read and not watched.
    await palettes.read(b);

    change(A);
    await flush();
    const atOnce = ofA();
    await delay(150);
    assert.deepEqual([atOnce, ofA()], [1, 1]);
    await waitFor(() => ofA() === 2 || undefined);
    await delay(400);
    assert.equal(ofA(), 2);

    // A cart has one wait, which each change of a file of its code starts anew.
    change(A);
    await delay(100);
    change(LIB);
    await delay(100);
    change(A);
    await delay(150);
    assert.equal(ofA(), 2);
    await waitFor(() => ofA() === 3 || undefined);
    await delay(400);
    assert.equal(ofA(), 3);

    // Neither another file, nor a cart read and not watched, nor a document of another scheme at A's path, as the other
    // side of a diff, asks anything.
    change(MAIN);
    change(B);
    change({ ...A, scheme: 'git', toString: () => 'git:/carts/a.p8?%7B%22ref%22%3A%22HEAD%22%7D' });
    await delay(500);
    assert.deepEqual(asked, [A, B, A, A].map(String));
    // A change of a file of its code alone is followed by a read as well.
    change(LIB);
    await waitFor(() => ofA() === 4 || undefined);
  });

  it('ends a wait with the last watch of the cart', async function () {
    this.timeout(5000);
    const palettes = service();
    const asked = answering(() => answer([A], []));
    const only = palettes.watch(a);
    change(A);
    await delay(100);
    only.dispose();
    await delay(500);
    assert.deepEqual(asked, []);

    const [one, other] = [palettes.watch(a), palettes.watch(a)];
    change(A);
    await delay(100);
    one.dispose();
    await waitFor(() => asked.length === 1 || undefined);

    // A change once both are disposed asks nothing of the first service, and a second service, which watches A, is
    // disposed within the wait that the same change starts.
    other.dispose();
    const second = service();
    second.watch(a);
    change(A);
    await delay(100);
    second.dispose();
    await delay(500);
    assert.deepEqual(asked, [A.toString()]);
  });

  it('reads again when a missing include appears', async function () {
    this.timeout(3000);
    const palettes = service();
    const missing: Incomplete = { kind: 'missing-include', file: A.toString(), range: range(3, 0, 18), name: 'tiles.lua' };
    const asked = answering(() => answer([A], [], { incomplete: [missing] }));
    palettes.watch(a);
    await palettes.read(a);
    change(stubUri('/carts/tiles.lua'));
    await delay(150);
    assert.equal(asked.length, 1);
    await waitFor(() => asked.length === 2 || undefined);
  });

  it('reads at once when the extensions change', async () => {
    const palettes = service();
    const told: string[] = [];
    palettes.onDidChange(cart => told.push(cart.toString()));
    palettes.watch(a);
    const without = await palettes.read(a);
    // B is read and not watched.
    await palettes.read(b);
    const asked = answering(() => answer([A], [entry(129)]));
    told.length = 0;
    host.extensionsChanged.fire();
    await flush();
    assert.deepEqual([without, asked, palettes.last(a), told], [NEEDS_LS, [A.toString()], readingOf(entry(129)), [A.toString()]]);
  });

  it('keeps the last reading through a syntax error, without what could be written', async () => {
    const palettes = service();
    const table = pal(1, tbl([0, 0], ...GARDEN.slice(1)), lit(1));
    const error = (file: StubUri): Incomplete => ({ kind: 'syntax-error', file: file.toString(), range: range(2, 0, 1), message: 'unexpected symbol near \'=\'' });
    let incomplete: Incomplete[] = [];
    answering(cart => (cart === A.toString() ? answer([A], [table], { incomplete }) : answer([B], [], { incomplete: [error(B)] })));
    const whole = await palettes.read(a);
    if (whole.kind !== 'set') assert.fail(`read as ${whole.kind}`);
    const { target, ...withoutTarget } = whole;
    incomplete = [error(A)];
    assert.deepEqual([target?.kind, await palettes.read(a), palettes.last(a)], ['table', withoutTarget, withoutTarget]);
    assert.deepEqual(await palettes.read(b), UNREADABLE);
  });

  it('gives the reading soon or the latest one', async function () {
    this.timeout(3000);
    const palettes = service();
    answering(() => answer([A], [entry(129)]));
    const soon = await palettes.soon(a);
    assert.deepEqual(soon, readingOf(entry(129)));

    // Answers that take a second, which the test waits for before it ends.
    const slow: Promise<CartCode>[] = [];
    answering(cart => {
      const later = delay(1000).then(() => answer([cart === A.toString() ? A : B], []));
      slow.push(later);
      return later;
    });
    let settled: (CodePalette | undefined)[] | undefined;
    void Promise.all([palettes.soon(a), palettes.soon(b)]).then(readings => { settled = readings; });
    await delay(200);
    const before = settled;
    await delay(200);
    assert.deepEqual([before, settled], [undefined, [readingOf(entry(129)), undefined]]);
    await Promise.all(slow);
    await flush();
  });
});
