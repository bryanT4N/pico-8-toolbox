import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { nodeDisk as diskWith } from '../src/view/cartDisk';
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

  it('writes a file in place, shorter or longer, and makes none where there is none any more', async () => {
    const file = fileOf('a.p8');
    put(file, 'a longer text');
    const { id } = (await nodeDisk.read(file))!;
    for (const text of ['short', 'a text that is longer than the first', '']) {
      await nodeDisk.write(file, encode(text));
      assert.deepEqual([fs.readFileSync(file, 'utf8'), (await nodeDisk.read(file))!.id], [text, id]);
    }
    fs.unlinkSync(file);
    await assert.rejects(nodeDisk.write(file, encode('x')));
    assert.equal(fs.existsSync(file), false);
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
