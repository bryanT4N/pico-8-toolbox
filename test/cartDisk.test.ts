// The stub goes first, as the store of the versions kept names the carts by their path keys, which the glue makes.
import './vscodeStub';
import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { nodeDisk as diskWith } from '../src/view/cartDisk';
import { KeptVersions } from '../src/view/keptVersions';
import { delay, until } from './helpers';

const encode = (text: string) => new TextEncoder().encode(text);
// The disk without git, and whether this computer has a git for the test that asks one.
const nodeDisk = diskWith(async () => undefined);
const hasGit = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
})();

describe('the files of carts on the disk', () => {
  let folder: string;
  const open: { dispose(): void }[] = [];
  beforeEach(() => { folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cart-disk-')); });
  afterEach(() => {
    open.splice(0).forEach(watch => watch.dispose());
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const fileOf = (...parts: string[]) => path.join(folder, ...parts);
  const put = (file: string, text: string | Uint8Array) => fs.writeFileSync(file, text);

  it('gives the bytes of a file with an id, which stays while the file is written in place and is another one for another file', async () => {
    const file = fileOf('你 a.p8');
    put(file, 'one');
    const first = await nodeDisk.read(file);
    put(file, 'two, longer');
    const second = await nodeDisk.read(file);
    // As git puts another version there: under a name of its own first, or in the place of the deleted one.
    put(fileOf('new'), 'three');
    fs.renameSync(fileOf('new'), file);
    const third = await nodeDisk.read(file);
    await delay(20);
    fs.unlinkSync(file);
    put(file, 'four');
    const fourth = await nodeDisk.read(file);
    assert.deepEqual([first, second, third, fourth].map(read => read && Buffer.from(read.bytes).toString()), ['one', 'two, longer', 'three', 'four']);
    assert.ok(first!.bytes.constructor === Uint8Array);
    // On NTFS a file that is made in the place of a deleted one has the time of birth of that one.
    assert.deepEqual([second!.id === first!.id, third!.id === first!.id, fourth!.id === third!.id], [true, false, false]);
  });

  it('gives nothing for a file that is not there, that is no file, or that is larger than any cart', async () => {
    fs.mkdirSync(fileOf('sub.p8'));
    put(fileOf('most.p8'), new Uint8Array(1_048_576));
    put(fileOf('more.p8'), new Uint8Array(1_048_577));
    put(fileOf('none.p8'), '');
    const read = async (name: string) => (await nodeDisk.read(fileOf(name)))?.bytes.length;
    assert.deepEqual([await read('a.p8'), await read('a/b.p8'), await read('none.p8/b.p8'), await read('more.p8'), await read('most.p8'), await read('none.p8')],
      [undefined, undefined, undefined, undefined, 1_048_576, 0]);
    assert.equal(await nodeDisk.read(fileOf('sub.p8')), undefined);
  });

  it('writes a file in place, shorter or longer, only where it holds what the bytes were made from, and makes none where there is none any more', async () => {
    const file = fileOf('a.p8');
    put(file, 'a longer text');
    const { id } = (await nodeDisk.read(file))!, results: string[] = [];
    let was = 'a longer text';
    for (const text of ['short', 'a text that is longer than the first', '']) {
      results.push(await nodeDisk.write(file, encode(was), encode(text)));
      assert.deepEqual([fs.readFileSync(file, 'utf8'), (await nodeDisk.read(file))!.id], [text, id]);
      was = text;
    }
    put(file, 'another program wrote this');
    // Readings that are empty, of the file's length with other bytes, and the file without its last byte.
    for (const reading of ['', 'another program wrote that', 'another program wrote thi']) results.push(await nodeDisk.write(file, encode(reading), encode('x')));
    const left = fs.readFileSync(file, 'utf8');
    fs.unlinkSync(file);
    results.push(await nodeDisk.write(file, encode(''), encode('x')));
    assert.deepEqual([results, left, fs.existsSync(file)], [['written', 'written', 'written', 'changed', 'changed', 'changed', 'changed'], 'another program wrote this', false]);
  });

  // What the writes do through their handles and to the folders, in order (m7 flow Task 10).
  function recorded() {
    const calls: string[] = [], { open, rename, unlink, utimes } = fs.promises, name = (file: unknown) => path.basename(String(file));
    const wrap = (file: string, handle: fs.promises.FileHandle) => {
      for (const method of ['read', 'write', 'truncate', 'sync', 'datasync', 'close'] as const) {
        const real = (handle[method] as (...args: unknown[]) => Promise<unknown>).bind(handle);
        (handle as unknown as Record<string, unknown>)[method] = async (...args: unknown[]) => {
          calls.push(`${method} ${file}`);
          const result = await real(...args);
          // A read that finds the end of the file.
          if (method === 'read' && (result as fs.promises.FileReadResult<Uint8Array>).bytesRead === 0) calls[calls.length - 1] = `read the end of ${file}`;
          return result;
        };
      }
      return handle;
    };
    // The lock is one of the flags that libuv takes as a number.
    fs.promises.open = (async (file: fs.PathLike, flags?: string | number) => {
      const handle = await open(file, flags);
      calls.push(`open ${name(file)} ${typeof flags === 'string' ? flags : 'locked'}`);
      return wrap(name(file), handle);
    }) as typeof open;
    fs.promises.rename = (async (from: fs.PathLike, to: fs.PathLike) => {
      calls.push(`rename to ${name(to)}`);
      return rename(from, to);
    }) as typeof rename;
    fs.promises.unlink = (async (file: fs.PathLike) => {
      calls.push(`unlink ${name(file)}`);
      return unlink(file);
    }) as typeof unlink;
    fs.promises.utimes = (async (file: fs.PathLike, ...times: [fs.TimeLike, fs.TimeLike]) => {
      calls.push(`utimes ${name(file)}`);
      return utimes(file, ...times);
    }) as typeof utimes;
    return { calls, end: () => Object.assign(fs.promises, { open, rename, unlink, utimes }) };
  }
  // Linux and macOS flush a folder after a name in it is new, and have no lock.
  const folderFlushed = (folder: string) => (process.platform === 'win32' ? [] : [`open ${folder} r`, `sync ${folder}`, `close ${folder}`]);
  const forWrite = process.platform === 'win32' ? 'locked' : 'r+';

  it('writes and flushes the entry with the bytes that a write replaces before it opens the cart, holds the cart for the write alone, and makes the version after the flush of the cart', async () => {
    const cart = fileOf('a.p8'), storage = fileOf('kept'), log = { error: assert.fail, warn: assert.fail };
    put(cart, 'as PICO-8 saved it');
    const kept = new KeptVersions(nodeDisk, storage, log, assert.fail), { calls, end } = recorded();
    let written: string;
    try {
      written = await kept.write(cart, encode('as PICO-8 saved it'), encode('restored'));
    } finally {
      end();
    }
    // The entry is named by the version, the window's process and the time, and the temporary file of the version by the process.
    const version = fs.readdirSync(storage).find(file => file !== 'open')!;
    const steps = calls.map(call => call.replace(version, 'version').replace(/version\.\d+-\d+\.tmp/, 'version temp').replace(/version\.\d+\.\d+-\d+/, 'entry'));
    assert.deepStrictEqual([written, fs.readFileSync(cart, 'utf8'), fs.readFileSync(path.join(storage, version), 'utf8'), fs.readdirSync(path.join(storage, 'open'))],
      ['written', 'restored', 'as PICO-8 saved it', []]);
    assert.deepStrictEqual(steps, [
      'open entry wx', 'write entry', 'sync entry', 'close entry', ...folderFlushed('open'),
      `open a.p8 ${forWrite}`, 'read a.p8', 'read the end of a.p8', 'write a.p8', 'truncate a.p8', 'close a.p8',
      'open a.p8 r+', 'datasync a.p8', 'close a.p8',
      'utimes version', 'open version temp w', 'write version temp', 'sync version temp', 'close version temp', 'rename to version', ...folderFlushed('kept'),
      'unlink entry']);
  });

  it('touches the time of a cart that a write leaves as long or longer once the lock is let go, and not of one that it shortens', async () => {
    const file = fileOf('a.p8');
    put(file, 'one');
    const { calls, end } = recorded();
    try {
      for (const [was, text] of [['one', 'two'], ['two', 'three'], ['three', 'x']]) await nodeDisk.write(file, encode(was), encode(text));
    } finally {
      end();
    }
    const writes = calls.join(', ').split(`open a.p8 ${forWrite}, read a.p8, read the end of a.p8, write a.p8, truncate a.p8, close a.p8`);
    assert.deepStrictEqual(writes, ['', ', utimes a.p8, ', ', utimes a.p8, ', '']);
  });

  // The lock is libuv's UV_FS_O_EXLOCK, which Windows alone has; other systems write through the handle without it.
  (process.platform === 'win32' ? it : it.skip)('writes under a lock that no other open passes, and waits while another handle holds the file, for 2 s at most', async function () {
    this.timeout(10000);
    const file = fileOf('a.p8'), refusals: string[] = [], { open } = fs.promises;
    put(file, 'one');
    // While the write holds the file, as PICO-8 would open it to save it.
    fs.promises.open = (async (...args: Parameters<typeof open>) => {
      const handle = await open(...args);
      if (typeof args[1] === 'number') {
        try {
          fs.closeSync(fs.openSync(file, 'w'));
        } catch (error) {
          refusals.push((error as NodeJS.ErrnoException).code!);
        }
      }
      return handle;
    }) as typeof open;
    try {
      // Another handle holds the file, as PICO-8 does while it saves.
      const held = fs.openSync(file, 'r+'), started = performance.now();
      setTimeout(() => fs.closeSync(held), 200);
      const waited = await nodeDisk.write(file, encode('one'), encode('two')), after = performance.now() - started;
      const holder = fs.openSync(file, 'r+'), began = performance.now(), busy = await nodeDisk.write(file, encode('two'), encode('three'));
      const gave = performance.now() - began;
      fs.closeSync(holder);
      assert.deepStrictEqual([waited, busy, fs.readFileSync(file, 'utf8'), refusals], ['written', 'busy', 'two', ['EBUSY']]);
      assert.ok(after >= 190 && gave >= 1990 && gave < 4000, `${after} ms, ${gave} ms`);
    } finally {
      fs.promises.open = open;
    }
  });

  it('reads a file that another window writes under its lock once the write is done', async function () {
    this.timeout(10000);
    const file = fileOf('a.p8');
    put(file, 'one');
    const locked = process.platform === 'win32' ? fs.openSync(file, fs.constants.O_RDWR | 0x10000000) : undefined;
    setTimeout(() => { if (locked !== undefined) fs.closeSync(locked); }, 100);
    assert.equal(Buffer.from((await nodeDisk.read(file))!.bytes).toString(), 'one');
  });

  // A timer of Windows wakes at the same ticks in every program, so that a write that waited for one alone could meet a program
  // that reads the file at each tick at every try.
  it('tries an open that another program refuses again at once before it waits for the timer, as a reader holds the file for less than a millisecond', async () => {
    const file = fileOf('a.p8'), { open } = fs.promises, { setTimeout: timer } = global, waits: (number | undefined)[] = [];
    put(file, 'one');
    let refusals = 2;
    fs.promises.open = (async (name: fs.PathLike, flags?: string | number) => {
      if (name === file && refusals-- > 0) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
      return open(name, flags);
    }) as typeof open;
    global.setTimeout = ((run: () => void, ms?: number) => {
      waits.push(ms);
      return timer(run, ms);
    }) as typeof setTimeout;
    try {
      assert.deepStrictEqual([await nodeDisk.write(file, encode('one'), encode('two')), fs.readFileSync(file, 'utf8'), waits], ['written', 'two', []]);
    } finally {
      fs.promises.open = open;
      global.setTimeout = timer;
    }
  });

  it('makes a file of its own under a new name only, renames one over another, and flushes a file without a lock', async () => {
    const folder = fileOf('kept', 'open'), file = path.join(folder, 'entry');
    await nodeDisk.create(file, encode('one'));
    await assert.rejects(nodeDisk.create(file, encode('two')), { code: 'EEXIST' });
    put(fileOf('kept', 'b'), 'two');
    await nodeDisk.rename(fileOf('kept', 'b'), file);
    await nodeDisk.flush(file);
    await nodeDisk.flush(fileOf('none.p8'));
    const there = await Promise.all([folder, file, fileOf('none'), fileOf('kept', 'b')].map(name => nodeDisk.isThere(name)));
    assert.deepStrictEqual([fs.readFileSync(file, 'utf8'), there], ['two', [true, true, false, false]]);
  });

  it('saves a file of its own whole or not at all, and lists, touches and removes the files of a folder', async () => {
    const folder = fileOf('kept', 'open'), file = path.join(folder, 'a');
    await nodeDisk.save(file, encode('one'));
    put(path.join(folder, 'b'), 'two');
    const listed = (await nodeDisk.list(folder, name => name !== 'b')).concat(await nodeDisk.list(folder, name => name === 'b')), before = fs.statSync(file).mtimeMs;
    fs.unlinkSync(path.join(folder, 'b'));
    await delay(20);
    const touched = [await nodeDisk.touch(file), await nodeDisk.touch(path.join(folder, 'b'))], after = fs.statSync(file).mtimeMs;
    const { rename } = fs.promises;
    fs.promises.rename = (async () => { throw Object.assign(new Error('the disk is full'), { code: 'ENOSPC' }); }) as typeof rename;
    try {
      await assert.rejects(nodeDisk.save(path.join(folder, 'c'), encode('two')), /the disk is full/);
    } finally {
      fs.promises.rename = rename;
    }
    const removed = [await nodeDisk.remove(file), await nodeDisk.remove(file)];
    assert.deepStrictEqual([listed.map(({ name, size }) => [name, size]), touched, after > before, fs.readdirSync(folder), removed, await nodeDisk.list(fileOf('none'))],
      [[['a', 3], ['b', 3]], [true, false], true, [], [true, false], []]);
  });

  // The paths that a watch tells, and how often it ended.
  function watch(of: string, recursive: boolean) {
    const told: (string | undefined)[] = [], made = { told, ended: 0, dispose: () => undefined as void };
    const running = nodeDisk.watch(of, recursive, file => told.push(file), () => { made.ended++; });
    made.dispose = () => running.dispose();
    open.push(made);
    return made;
  }

  it('tells a change in a folder by the whole path of the file, and nothing more once it is disposed', async function () {
    this.timeout(10000);
    fs.mkdirSync(fileOf('sub'));
    const own = watch(folder, false);
    put(fileOf('ゲーム.p8'), 'one');
    await until('the change of the file', () => (own.told.includes(fileOf('ゲーム.p8')) ? true : undefined));
    own.told.length = 0;
    own.dispose();
    put(fileOf('ゲーム.p8'), 'two');
    await delay(200);
    assert.deepEqual([own.told, own.ended], [[], 0]);
  });

  // The other systems have no watch of everything below a folder that the product begins.
  (process.platform === 'win32' ? it : it.skip)('tells a change anywhere below the folder where it holds all of it', async function () {
    this.timeout(10000);
    fs.mkdirSync(fileOf('a', 'b'), { recursive: true });
    const all = watch(folder, true);
    put(fileOf('a', 'b', 'c.p8'), 'one');
    await until('the change of the file', () => (all.told.includes(fileOf('a', 'b', 'c.p8')) ? true : undefined));
  });

  it('ends once where it cannot begin, after it was given back, and where its folder is deleted', async function () {
    this.timeout(10000);
    const never = watch(fileOf('nowhere'), false), atOnce = never.ended;
    await until('the end of the watch that cannot begin', () => (never.ended > 0 ? true : undefined));
    fs.mkdirSync(fileOf('sub'));
    const own = watch(fileOf('sub'), false);
    await delay(50);
    fs.rmdirSync(fileOf('sub'));
    await until('the end of the watch', () => (own.ended > 0 ? true : undefined));
    await delay(200);
    assert.deepEqual([atOnce, never.ended, own.ended], [0, 1, 1]);
  });

  // A cart that git tracks is held as git put it, any other is written as an open cart is (m7 flow Ruling 64).
  (hasGit ? it : it.skip)('tells whether git tracks a file, by the git given, without changing the repository, and that it does not without git, outside a repository or for a file that git does not track', async function () {
    this.timeout(20000);
    const git = (...args: string[]) => execFileSync('git', ['-C', fileOf('repo'), ...args], { stdio: 'ignore', windowsHide: true });
    fs.mkdirSync(fileOf('repo', 'sub'), { recursive: true });
    git('init', '-q');
    for (const name of ['a b[1].p8', 'new.p8', 'a b1.p8', 'sub/c.p8']) put(fileOf('repo', name), 'x');
    put(fileOf('outside.p8'), 'x');
    // A name that would match the other one as a pattern.
    git('add', '--', 'a b1.p8', 'sub/c.p8');
    const index = fileOf('repo', '.git', 'index'), before = [fs.readFileSync(index), fs.statSync(index).mtimeMs];
    const withGit = diskWith(async () => 'git'), names = [['repo', 'a b1.p8'], ['repo', 'sub', 'c.p8'], ['repo', 'a b[1].p8'], ['repo', 'new.p8'], ['outside.p8']];
    const tracked = [];
    for (const name of names) tracked.push(await withGit.tracks(fileOf(...name)));
    const without = [await nodeDisk.tracks(fileOf('repo', 'a b1.p8')), await diskWith(async () => fileOf('no-git.exe')).tracks(fileOf('repo', 'a b1.p8'))];
    assert.deepStrictEqual([tracked, without], [[true, true, false, false, false], [false, false]]);
    assert.deepStrictEqual([fs.readFileSync(index), fs.statSync(index).mtimeMs], before);
  });

  // git writes the files of a pull, a checkout or a clone first, and its index last, which it holds in the lock meanwhile (m7 flow
  // Ruling 71).
  (hasGit ? it : it.skip)('tells that git is to be asked again while it writes the repository, until the lock is gone, or where it does not answer in time', async function () {
    this.timeout(20000);
    const git = (...args: string[]) => execFileSync('git', ['-C', fileOf('repo'), ...args], { stdio: 'ignore', windowsHide: true });
    fs.mkdirSync(fileOf('repo'));
    git('init', '-q');
    for (const name of ['old.p8', 'new.p8']) put(fileOf('repo', name), 'x');
    git('add', '--', 'old.p8');
    const lock = fileOf('repo', '.git', 'index.lock'), withGit = diskWith(async () => 'git');
    put(lock, '');
    const old = await withGit.tracks(fileOf('repo', 'old.p8')), fresh = await withGit.tracks(fileOf('repo', 'new.p8'));
    let isOver = false;
    const over = typeof fresh === 'boolean' ? undefined : fresh.again.then(() => { isOver = true; });
    await delay(300);
    const whileLocked = isOver;
    fs.unlinkSync(lock);
    await over;
    const late = await diskWith(async () => 'git', 1).tracks(fileOf('repo', 'old.p8'));
    if (typeof late !== 'boolean') await late.again;
    assert.deepStrictEqual([old, typeof fresh, whileLocked, await withGit.tracks(fileOf('repo', 'new.p8')), typeof late], [true, 'object', false, false, 'object']);
  });
});
