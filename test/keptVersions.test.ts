// The stub goes first, so that the glue below finds it in place of the vscode module.
import { cartDisk, disk, host, resetHost } from './vscodeStub';
import * as assert from 'assert';
import { createHash } from 'crypto';
import { KeptVersions } from '../src/view/keptVersions';
import type { KeptVersion } from '../src/view/keptVersions';

const CART = '/ws/a.p8', OTHER = '/elsewhere/b.p8', THIRD = '/ws/c.p8', KEPT = '/storage/kept';
const DAY = 24 * 60 * 60 * 1000, MB = 1024 * 1024;
const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array | undefined) => bytes && new TextDecoder().decode(bytes);
const put = (file: string, text: string | Uint8Array) => disk.set(`file://${file}`, typeof text === 'string' ? encode(text) : text);
const at = (file: string) => decode(disk.get(`file://${file}`));
// The files of a folder of the stub's disk, by their names.
const filesIn = (folder: string) => [...disk.keys()].filter(key => key.startsWith(`file://${folder}/`)).map(key => key.slice(`file://${folder}/`.length))
  .filter(name => !name.includes('/'));
// A process that runs, and the number of one that does not.
const RUNNING = process.ppid, ENDED = 2_147_483_645;

describe('the versions that the writes of carts replace (m7 flow Task 10)', () => {
  const logged: string[] = [], cuts: [string, KeptVersion][] = [];
  const line = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
  const store = () => new KeptVersions(cartDisk, KEPT, { error: line, warn: line }, (cart, version) => cuts.push([cart, version]));
  beforeEach(() => {
    logged.length = cuts.length = 0;
  });
  afterEach(resetHost);

  // A write of the cart from was to next that a crash cut off as it left the cart so; the entry stays open, of this process.
  async function cutOff(was: string, next: string, left: string | Uint8Array, cart = CART): Promise<void> {
    put(cart, was);
    host.cartWriting = () => {
      put(cart, left);
      throw new Error('the process ended');
    };
    await assert.rejects(store().write(cart, encode(was), encode(next)), /the process ended/);
    host.cartWriting = () => undefined;
  }
  // The open entries are those of another process, which runs or not.
  function ownedBy(pid: number): void {
    for (const name of filesIn(`${KEPT}/open`)) {
      const bytes = disk.get(`file://${KEPT}/open/${name}`)!;
      disk.delete(`file://${KEPT}/open/${name}`);
      put(`${KEPT}/open/${name.replace(/\.\d+\.(\d+)$/, `.${pid}.$1`)}`, bytes);
    }
  }

  it('keeps the bytes that a write replaces and opens its entry before it writes the cart, closes the entry after, and keeps the same bytes once', async () => {
    put(CART, 'as PICO-8 saved it');
    const kept = store(), open: string[][] = [];
    host.cartWriting = () => { open.push(filesIn(`${KEPT}/open`)); };
    const first = await kept.write(CART, encode('as PICO-8 saved it'), encode('restored'));
    const calls = host.diskCalls.splice(0);
    put(CART, 'as PICO-8 saved it');
    const again = await kept.write(CART, encode('as PICO-8 saved it'), encode('restored'));
    const [version] = await kept.versions(CART), named = (call: string) => call.replace(`${KEPT}/open/${version.name}`, 'entry ').replace(/entry \.\d+\.\d+$/, 'entry')
      .replace(`${KEPT}/${version.name}`, 'version').replace(CART, 'cart');
    assert.deepStrictEqual([first, again, at(CART), (await kept.versions(CART)).length, decode(await kept.bytesOf(version.name)), filesIn(`${KEPT}/open`)],
      ['written', 'written', 'restored', 1, 'as PICO-8 saved it', []]);
    assert.deepStrictEqual([calls.map(named), host.diskCalls.map(named), open.map(names => names.length)], [
      ['touch version', 'save version', 'save entry', 'write cart', 'remove entry'], ['touch version', 'save entry', 'write cart', 'remove entry'], [1, 1]]);
  });

  it('writes nothing where the version cannot be kept, and rejects', async () => {
    put(CART, 'as PICO-8 saved it');
    host.saving = () => { throw new Error('the disk is full'); };
    await assert.rejects(store().write(CART, encode('as PICO-8 saved it'), encode('restored')), /the disk is full/);
    assert.deepStrictEqual([at(CART), host.cartWrites, filesIn(`${KEPT}/open`)], ['as PICO-8 saved it', [], []]);
  });

  it('closes an entry, and changes nothing, where nothing was written: the file had changed, or the check refused it', async () => {
    put(CART, 'saved again');
    const kept = store(), results = [await kept.write(CART, encode('as PICO-8 saved it'), encode('restored'))];
    results.push(await kept.write(CART, encode('saved again'), encode('restored'), () => false));
    assert.deepStrictEqual([results, at(CART), filesIn(`${KEPT}/open`), logged], [['changed', 'refused'], 'saved again', [], []]);
  });

  it('closes an entry left open whose cart holds the bytes after the write or before it, or is gone', async () => {
    for (const [left, then] of [['restored', 'restored'], ['before', 'before'], ['before', undefined]] as const) {
      await cutOff('before', 'restored', left);
      if (then === undefined) disk.delete(`file://${CART}`);
      assert.deepStrictEqual([await store().settle(CART), at(CART), filesIn(`${KEPT}/open`), cuts, logged], [false, then, [], [], []]);
    }
  });

  it('puts a cart back as it was before a write that was cut off, in every shape that the cut can leave, and says so in the log alone', async () => {
    const page = (fill: string) => fill.repeat(4096), before = page('a') + page('b') + page('c') + 'end of the save\n', after = page('A') + page('B') + 'restored\n';
    const shapes: [string, string | Uint8Array][] = [
      // The write went to its end, and the cut came before the truncate.
      ['a prefix of the write and the tail of the save', after + before.slice(after.length)],
      ['part of the write and the rest of the save', after.slice(0, 5000) + before.slice(5000)],
      // Power loss after the size was cut and before the bytes came.
      ['the save cut to the length of the write', before.slice(0, after.length)],
      ['pages of the one and of the other', page('a') + page('B') + before.slice(2 * 4096)],
      ['pages that never reached the disk', new Uint8Array([...encode(page('A')), ...new Uint8Array(4096), ...encode(before.slice(2 * 4096))])],
      ['a file of the length of the write that never reached the disk', new Uint8Array(after.length)],
    ];
    for (const [shape, left] of shapes) {
      await cutOff(before, after, left);
      logged.length = 0;
      assert.deepStrictEqual([await store().settle(CART), at(CART) === before, filesIn(`${KEPT}/open`), cuts, logged],
        [true, true, [], [], [`Writing back the text of ${CART} was cut off; the file is as it was before.`]], shape);
    }
  });

  it('keeps the version, and tells once, where another program has written the cart since the write was cut off', async () => {
    await cutOff('before', 'restored', 'restor');
    const time = Date.now();
    put(CART, 'saved since');
    const kept = store(), settled = [await kept.settle(CART), await store().settle(CART)];
    assert.deepStrictEqual([settled, at(CART), filesIn(`${KEPT}/open`), cuts.map(([cart, { name }]) => [cart, name]), decode(await kept.bytesOf(cuts[0][1].name))],
      [[false, false], 'saved since', [], [[CART, (await kept.versions(CART))[0].name]], 'before']);
    assert.ok(Math.abs(cuts[0][1].time - time) < 1000);
    assert.deepStrictEqual(logged, [`Writing back the text of ${CART} was cut off, and the file has changed since; the version before it is kept.`]);
  });

  it('leaves the entry of another window that still runs, and settles that of one that ended', async () => {
    await cutOff('before', 'restored', 'restor');
    ownedBy(RUNNING);
    const whileRuns = [await store().settle(CART), at(CART), filesIn(`${KEPT}/open`).length];
    ownedBy(ENDED);
    assert.deepStrictEqual([whileRuns, await store().settle(CART), at(CART), filesIn(`${KEPT}/open`)], [[false, 'restor', 1], true, 'before', []]);
    logged.length = 0;
  });

  it('settles at the start of a window the entries of every cart, also of one that no window has at hand, and gives the carts put back', async () => {
    await cutOff('before', 'restored', 'restor');
    await cutOff('b before', 'b restored', 'b restor', OTHER);
    await cutOff('c', 'c restored', 'c restored', THIRD);
    // An entry that a crash left before it was whole.
    const [name] = filesIn(`${KEPT}/open`);
    put(`${KEPT}/open/${name.replace(/\.\d+$/, '.99')}`, 'not whole');
    const back = await store().settleAll();
    assert.deepStrictEqual([back.sort(), at(CART), at(OTHER), at(THIRD), filesIn(`${KEPT}/open`)], [[OTHER, CART].sort(), 'before', 'b before', 'c restored', []]);
    logged.length = 0;
  });

  it('keeps for 30 days and 100 MB in all, the oldest going first, but every version that an open entry holds, and removes what a window left', async () => {
    const now = Date.now(), kept = store();
    const versions: [string, number, number][] = [['a', 60 * MB, now - 1000], ['b', 30 * MB, now - DAY], ['c', 20 * MB, now - 2 * DAY], ['d', 1, now - 3 * DAY],
      ['e', 1, now - 31 * DAY], ['f', 50 * MB, now - 40 * DAY]];
    for (const [name, size, time] of versions) {
      const key = `file://${KEPT}/${'0'.repeat(40)}-${name.repeat(40)}`;
      disk.set(key, encode(name));
      host.sizes.set(key, size);
      host.mtimes.set(key, time);
    }
    // An entry holds f; a write left a temporary file a while ago, and another writes one now.
    put(`${KEPT}/open/${'0'.repeat(40)}-${'f'.repeat(40)}.${RUNNING}.1`, 'entry');
    for (const [name, time] of [['x.1-1.tmp', now - 2 * 60 * 1000], ['y.1-2.tmp', now]] as const) {
      put(`${KEPT}/${name}`, 'temp');
      host.mtimes.set(`file://${KEPT}/${name}`, time);
    }
    await kept.prune();
    assert.deepStrictEqual(filesIn(KEPT).map(name => name.slice(41, 42) || name).sort(), ['a', 'b', 'f', 'y.1-2.tmp'].sort());
  });

  it('lists the versions of a cart, the one kept last first, and writes one over the cart, as another program would, keeping the cart as it was', async () => {
    const kept = store();
    for (const [was, time] of [['first', 1000], ['second', 2000]] as const) {
      put(CART, was);
      await kept.write(CART, encode(was), encode('restored'));
      host.mtimes.set([...disk.keys()].find(key => key.endsWith(`-${createHash('sha1').update(was).digest('hex')}`))!, time);
    }
    const listed = await kept.versions(CART), restored = await kept.restore(CART, listed[1].name), now = await kept.versions(CART);
    assert.deepStrictEqual([listed.map(({ name }) => decode(disk.get(`file://${KEPT}/${name}`))), restored, at(CART), now.length, decode(await kept.bytesOf(now[0].name))],
      [['second', 'first'], true, 'first', 3, 'restored']);
    assert.deepStrictEqual([await kept.restore(CART, 'not a version'), await kept.bytesOf('../a.p8'), await kept.versions(OTHER)], [false, undefined, []]);
  });
});
