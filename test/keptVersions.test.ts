// The stub goes first, so that the glue below finds it in place of the vscode module.
import { cartDisk, disk, host, resetHost } from './vscodeStub';
import * as assert from 'assert';
import { createHash } from 'crypto';
import os = require('os');
import { digestOf } from '../src/view/cartDisk';
import { keyOf } from '../src/view/cartFiles';
import { isCut, KeptVersions } from '../src/view/keptVersions';
import type { KeptVersion } from '../src/view/keptVersions';
import { asSaved, cartText } from './helpers';

const CART = '/ws/a.p8', OTHER = '/elsewhere/b.p8', THIRD = '/ws/c.p8', AWAY = '/drive/d.p8', KEPT = '/storage/kept';
const MINUTE = 60 * 1000, DAY = 24 * 60 * MINUTE, MB = 1024 * 1024;
const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array | undefined) => bytes && new TextDecoder().decode(bytes);
const hex = (data: string | Uint8Array) => createHash('sha1').update(data).digest('hex');
const put = (file: string, text: string | Uint8Array) => disk.set(`file://${file}`, typeof text === 'string' ? encode(text) : text);
const at = (file: string) => decode(disk.get(`file://${file}`));
// The files of a folder of the stub's disk, by their names.
const filesIn = (folder: string) => [...disk.keys()].filter(key => key.startsWith(`file://${folder}/`)).map(key => key.slice(`file://${folder}/`.length))
  .filter(name => !name.includes('/'));
// The name of the version of the bytes of a cart.
const versionOf = (cart: string, bytes: string | Uint8Array) => `${hex(keyOf(cart))}-${hex(bytes)}`;
// A process that runs, and the number of one that does not.
const RUNNING = process.ppid, ENDED = 2_147_483_645;
// A game in Chinese with a sprite sheet and sounds, as the text is to be and as PICO-8 saves it.
const GAME = cartText([['__lua__', ['-- 云雀', 'function _draw() cls() end', ...Array.from({ length: 12 }, (_, i) => `say("森のおくへ，你好世界${i}",${i})`)]],
  ['__gfx__', Array.from({ length: 16 }, (_, row) => Array.from({ length: 128 }, (_, x) => '0077c1a9'[(row * 7 + x * 3) % 8]).join(''))],
  ['__sfx__', Array.from({ length: 4 }, (_, i) => `0110000${i}${'0123456789abcdef'.repeat(10)}`)]]);
const SAVED = asSaved(GAME);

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
  // The open entries are those of another process, which runs or not, and began at the time given or at their own.
  function ownedBy(pid: number, time?: number): void {
    for (const name of filesIn(`${KEPT}/open`)) {
      const bytes = disk.get(`file://${KEPT}/open/${name}`)!;
      disk.delete(`file://${KEPT}/open/${name}`);
      put(`${KEPT}/open/${name.replace(/\.\d+\.(\d+)-(\d+)$/, (_, began: string, n: string) => `.${pid}.${time ?? began}-${n}`)}`, bytes);
    }
  }
  // The versions of a cart, by their bytes.
  const versionsOf = async (kept: KeptVersions, cart = CART) => Promise.all((await kept.versions(cart)).map(async ({ name }) => decode(await kept.bytesOf(name))));

  it('writes and flushes an entry with the bytes that a write replaces and those that it leaves before it writes the cart, and makes the version of the first after the cart is flushed, once for the same bytes, before it closes the entry', async () => {
    put(CART, 'as PICO-8 saved it');
    const kept = store(), entries: string[][] = [];
    host.cartWriting = () => { entries.push(filesIn(`${KEPT}/open`).map(name => decode(disk.get(`file://${KEPT}/open/${name}`))!)); };
    const first = await kept.write(CART, encode('as PICO-8 saved it'), encode('restored'));
    const calls = host.diskCalls.splice(0);
    put(CART, 'as PICO-8 saved it');
    const again = await kept.write(CART, encode('as PICO-8 saved it'), encode('restored'));
    const [version] = await kept.versions(CART), named = (call: string) => call.replace(`${KEPT}/open/${version.name}`, 'entry ').replace(/entry \.\d+\.\d+-\d+$/, 'entry')
      .replace(`${KEPT}/${version.name}`, 'version').replace(CART, 'cart');
    assert.deepStrictEqual([first, again, at(CART), (await kept.versions(CART)).length, decode(await kept.bytesOf(version.name)), filesIn(`${KEPT}/open`)],
      ['written', 'written', 'restored', 1, 'as PICO-8 saved it', []]);
    assert.deepStrictEqual([calls.map(named), host.diskCalls.map(named)], [
      ['create entry', 'write cart', 'flush cart', 'touch version', 'save version', 'remove entry'], ['create entry', 'write cart', 'flush cart', 'touch version', 'remove entry']]);
    const [[entry]] = entries, header = JSON.parse(entry.slice(0, entry.indexOf('\n')));
    assert.deepStrictEqual([entries.map(names => names.length), { ...header, time: 0 }, entry.slice(entry.indexOf('\n') + 1)], [[1, 1],
      { cart: CART, time: 0, kept: [18, digestOf(encode('as PICO-8 saved it'))], next: [8, digestOf(encode('restored'))] }, 'as PICO-8 saved itrestored']);
    assert.ok(Math.abs(header.time - Date.now()) < 1000);
  });

  it('writes nothing where the entry cannot be stored, and rejects', async () => {
    put(CART, 'as PICO-8 saved it');
    host.saving = () => { throw new Error('the disk is full'); };
    await assert.rejects(store().write(CART, encode('as PICO-8 saved it'), encode('restored')), /the disk is full/);
    assert.deepStrictEqual([at(CART), host.cartWrites, filesIn(`${KEPT}/open`)], ['as PICO-8 saved it', [], []]);
  });

  it('leaves the entry open where the version cannot be kept after the write, says so in the log, and the next look at the cart makes it', async () => {
    put(CART, 'as PICO-8 saved it');
    host.saving = uri => { if (!uri.path.includes('/open/')) throw new Error('the disk is full'); };
    const kept = store(), written = await kept.write(CART, encode('as PICO-8 saved it'), encode('restored'));
    const open = filesIn(`${KEPT}/open`).length, said = logged.splice(0);
    host.saving = () => undefined;
    assert.deepStrictEqual([written, at(CART), open, said, await kept.settle(CART), await versionsOf(kept), filesIn(`${KEPT}/open`), cuts, logged],
      ['written', 'restored', 1, [`The version of ${CART} that a write replaced could not be kept: Error: the disk is full`], false, ['as PICO-8 saved it'], [], [], []]);
  });

  it('checks the bytes before it takes the lock, on the reading they were made of while the entry is flushed, and closes the entry where nothing was written', async () => {
    put(CART, 'saved again');
    const kept = store(), checked: [string | undefined, number][] = [];
    const results = [await kept.write(CART, encode('as PICO-8 saved it'), encode('restored'))];
    host.diskCalls.length = 0;
    results.push(await kept.write(CART, encode('saved again'), encode('restored'), current => {
      checked.push([decode(current), filesIn(`${KEPT}/open`).length]);
      return false;
    }));
    const calls = host.diskCalls.map(call => call.replace(/ \/storage\/kept\/open\/.*$/, ' entry'));
    assert.deepStrictEqual([results, checked, calls, at(CART), filesIn(`${KEPT}/open`), logged],
      [['changed', 'refused'], [['saved again', 1]], ['create entry', 'remove entry'], 'saved again', [], []]);
  });

  it('closes an entry left open whose cart holds the bytes after the write or before it, or is gone from a folder that is there, and keeps it while the folder is not there', async () => {
    const outcomes = [];
    for (const left of ['restored', 'before', undefined]) {
      await cutOff('before', 'restored', left ?? 'restor');
      if (left === undefined) {
        disk.delete(`file://${CART}`);
        put('/ws/other.p8', 'another cart');
      }
      const kept = store();
      outcomes.push([await kept.settle(CART), at(CART), filesIn(`${KEPT}/open`), await versionsOf(kept)]);
      disk.clear();
    }
    // The cart is on a drive that is away, and then back.
    await cutOff('before', 'restored', 'restor', AWAY);
    ownedBy(ENDED);
    disk.delete(`file://${AWAY}`);
    const away = [await store().settleAll(), await store().settle(AWAY), filesIn(`${KEPT}/open`).length];
    put(AWAY, 'restor');
    assert.deepStrictEqual([outcomes, cuts, logged.splice(0), away, await store().settleAll(), at(AWAY)], [[
      [false, 'restored', [], ['before']], [false, 'before', [], []], [false, undefined, [], ['before']],
    ], [], [], [[], false, 1], [AWAY], 'before']);
  });

  it('puts a cart back as it was before a write that was cut off, in every shape that the cut can leave, keeping what it finds as a version first, and says so in the log alone', async () => {
    const page = (fill: string) => fill.repeat(4096), nul = (length: number) => new Uint8Array(length);
    const join = (...parts: (string | Uint8Array)[]) => new Uint8Array(parts.flatMap(part => [...(typeof part === 'string' ? encode(part) : part)]));
    const longer = page('a') + page('b') + page('c') + 'end of the save\n', shorter = page('A') + page('B') + 'restored\n';
    const cases: [string, string, string, string | Uint8Array][] = [
      // The write went to its end, and the cut came before the truncate.
      ['a write of all its bytes', longer, shorter, shorter + longer.slice(shorter.length)],
      ['part of the write and the rest of the save', longer, shorter, shorter.slice(0, 5000) + longer.slice(5000)],
      // Power loss after the size was cut and before the bytes came.
      ['the save cut to the length of the write', longer, shorter, longer.slice(0, shorter.length)],
      ['pages of the one and of the other', longer, shorter, page('a') + page('B') + longer.slice(2 * 4096)],
      ['pages that never reached the disk', longer, shorter, join(page('A'), nul(4096), longer.slice(2 * 4096))],
      ['a file of the length of the write that never reached the disk', longer, shorter, nul(shorter.length)],
      // A write that makes the cart longer, as the #include line put back does.
      ['part of a longer write over the save', shorter, longer, longer.slice(0, 5000) + shorter.slice(5000)],
      ['a longer write whose last pages never reached the disk', shorter, longer, join(longer.slice(0, 4096), nul(longer.length - 4096))],
      ['a longer write of which only the size reached the disk', shorter, longer, join(shorter.slice(0, 2 * 4096), nul(longer.length - 2 * 4096))],
    ];
    for (const [shape, was, next, left] of cases) {
      await cutOff(was, next, left);
      logged.length = 0;
      const kept = store(), isBack = await kept.settle(CART), versions = await Promise.all((await kept.versions(CART)).map(({ name }) => kept.bytesOf(name)));
      assert.deepStrictEqual([isBack, at(CART) === was, versions.some(bytes => bytes !== undefined && Buffer.from(bytes).equals(typeof left === 'string' ? encode(left) : left)),
        filesIn(`${KEPT}/open`), cuts, logged], [true, true, true, [], [], [`Writing back the text of ${CART} was cut off; the file is as it was before.`]], shape);
      disk.clear();
    }
  });

  it('takes a file that is no shape of a cut for another program\'s save, which stays, keeps the version anew, and tells once', async () => {
    // An older write kept the same bytes 20 days ago.
    put(`${KEPT}/${versionOf(CART, 'before')}`, 'before');
    host.mtimes.set(`file://${KEPT}/${versionOf(CART, 'before')}`, Date.now() - 20 * DAY);
    await cutOff('before', 'restored', 'restor');
    put(CART, 'saved since');
    const kept = store(), settled = [await kept.settle(CART), await store().settle(CART)];
    assert.deepStrictEqual([settled, at(CART), filesIn(`${KEPT}/open`), cuts.map(([cart, { name }]) => [cart, name]), await versionsOf(kept)],
      [[false, false], 'saved since', [], [[CART, versionOf(CART, 'before')]], ['before']]);
    assert.ok(Math.abs(cuts[0][1].time - Date.now()) < 1000 && Math.abs(host.mtimes.get(`file://${KEPT}/${versionOf(CART, 'before')}`)! - Date.now()) < 1000);
    assert.deepStrictEqual(logged, [`Writing back the text of ${CART} was cut off, and the file has changed since; the version before it is kept.`]);
  });

  it('leaves a save by PICO-8 after a write that was cut off as it is, though it changes one digit of the sprites to what the write had there', async () => {
    const saved = encode(SAVED), game = encode(GAME), sheet = SAVED.indexOf('__gfx__\n') + 8;
    const isDigit = (byte: number) => /[0-9a-f]/.test(String.fromCharCode(byte));
    const pixel = saved.findIndex((byte, i) => i >= sheet && isDigit(byte) && isDigit(game[i]) && game[i] !== byte);
    const later = saved.slice();
    later[pixel] = game[pixel];
    await cutOff(SAVED, GAME, later);
    const kept = store();
    assert.deepStrictEqual([await kept.settle(CART), Buffer.from(disk.get(`file://${CART}`)!).equals(later), cuts.length, await versionsOf(kept)], [false, true, 1, [SAVED]]);
  });

  it('takes none of the changes of one digit of the data of a save for a cut write', () => {
    const saved = encode(SAVED), game = encode(GAME), data = SAVED.indexOf('__gfx__\n');
    const file = saved.slice();
    let changes = 0, cut = 0;
    for (let i = data; i < file.length; i++) {
      const was = file[i];
      if (!/[0-9a-f]/.test(String.fromCharCode(was))) continue;
      for (const digit of encode('0123456789abcdef')) {
        if (digit === was) continue;
        file[i] = digit;
        changes++;
        if (isCut(file, saved, game)) cut++;
      }
      file[i] = was;
    }
    assert.deepStrictEqual([changes > 30_000, cut], [true, 0]);
  });

  it('leaves the entry of another window while its write may run: its process runs, it began since the computer started, and less than a minute ago', async () => {
    const outcomes = [], { uptime } = os;
    for (const [pid, age, booted] of [[RUNNING, 0, uptime()], [RUNNING, 2 * MINUTE, uptime()], [RUNNING, MINUTE / 2, 10], [ENDED, 0, uptime()]]) {
      await cutOff('before', 'restored', 'restor');
      ownedBy(pid, Date.now() - age);
      os.uptime = () => booted;
      try {
        outcomes.push([await store().settle(CART), at(CART), filesIn(`${KEPT}/open`).length]);
      } finally {
        os.uptime = uptime;
      }
      disk.clear();
    }
    assert.deepStrictEqual(outcomes, [[false, 'restor', 1], [true, 'before', 0], [true, 'before', 0], [true, 'before', 0]]);
  });

  it('settles at the start of a window the entries of every cart of other windows, also of one that no window has at hand, and gives the carts put back', async () => {
    await cutOff('before', 'restored', 'restor');
    await cutOff('b before', 'b restored', 'b restor', OTHER);
    await cutOff('c', 'c restored', 'c restored', THIRD);
    // An entry that a crash left before it was whole.
    const [name] = filesIn(`${KEPT}/open`);
    put(`${KEPT}/open/${name.replace(/-\d+$/, '-99')}`, 'not whole');
    ownedBy(ENDED);
    // A write of this window that is under way.
    await cutOff('mine', 'mine restored', 'mine resto', '/ws/e.p8');
    const back = await store().settleAll();
    assert.deepStrictEqual([back.sort(), at(CART), at(OTHER), at(THIRD), filesIn(`${KEPT}/open`).length, at('/ws/e.p8')],
      [[OTHER, CART].sort(), 'before', 'b before', 'c restored', 1, 'mine resto']);
    logged.length = 0;
  });

  it('keeps for 30 days and 100 MB in all, the oldest going first, but the newest of each cart and every version that an open entry holds, and puts a temporary version that a window left in place where it is whole', async () => {
    const now = Date.now(), kept = store(), owner = (n: number) => String(n).repeat(40);
    const versions: [number, string, number, number][] = [[0, 'a', 60 * MB, now - 1000], [0, 'b', 30 * MB, now - DAY], [0, 'c', 20 * MB, now - 2 * DAY],
      [0, 'd', 1, now - 3 * DAY], [1, 'a', 40 * MB, now - 5 * DAY], [0, 'e', 1, now - 31 * DAY], [2, 'b', 1, now - 35 * DAY], [0, 'f', 50 * MB, now - 40 * DAY]];
    for (const [cart, name, size, time] of versions) {
      const key = `file://${KEPT}/${owner(cart)}-${name.repeat(40)}`;
      disk.set(key, encode(name));
      host.sizes.set(key, size);
      host.mtimes.set(key, time);
    }
    // An entry holds f. Windows left temporary versions a while ago, one whole and one not, and another writes one now.
    put(`${KEPT}/open/${owner(0)}-${'f'.repeat(40)}.${RUNNING}.${now}-1`, 'entry');
    for (const [name, bytes, time] of [[`${owner(3)}-${hex('whole')}.1-1.tmp`, 'whole', now - 2 * MINUTE], [`${owner(3)}-${hex('cut')}.1-2.tmp`, 'cu', now - 2 * MINUTE],
      [`${owner(3)}-${hex('new')}.1-3.tmp`, 'ne', now]] as const) {
      put(`${KEPT}/${name}`, bytes);
      host.mtimes.set(`file://${KEPT}/${name}`, time);
    }
    await kept.prune();
    assert.deepStrictEqual(filesIn(KEPT).sort(), [`${owner(0)}-${'a'.repeat(40)}`, `${owner(0)}-${'b'.repeat(40)}`, `${owner(0)}-${'f'.repeat(40)}`,
      `${owner(1)}-${'a'.repeat(40)}`, `${owner(3)}-${hex('whole')}`, `${owner(3)}-${hex('new')}.1-3.tmp`].sort());
  });

  it('lists the versions of a cart, the one kept last first, and writes one over the cart, as another program would, keeping the cart as it was', async () => {
    const kept = store();
    for (const [was, time] of [['first', 1000], ['second', 2000]] as const) {
      put(CART, was);
      await kept.write(CART, encode(was), encode('restored'));
      host.mtimes.set(`file://${KEPT}/${versionOf(CART, was)}`, time);
    }
    const listed = await kept.versions(CART), restored = await kept.restore(CART, listed[1].name), now = await kept.versions(CART);
    assert.deepStrictEqual([listed.map(({ name }) => decode(disk.get(`file://${KEPT}/${name}`))), restored, at(CART), now.length, decode(await kept.bytesOf(now[0].name))],
      [['second', 'first'], true, 'first', 3, 'restored']);
    assert.deepStrictEqual([await kept.restore(CART, 'not a version'), await kept.bytesOf('../a.p8'), await kept.versions(OTHER)], [false, undefined, []]);
  });
});
