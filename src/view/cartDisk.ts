import { execFile } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type * as vscode from 'vscode';
import { delay, renamed } from './ownFiles';

// No cart file is larger; a larger file is not read (m7 Call 14).
const MAX_BYTES = 1_048_576;
// How long git is given to answer, and how often the lock of a repository that git writes is looked for.
const GIT_MS = 10_000, GIT_LOCK_MS = 100;
// libuv's UV_FS_O_EXLOCK: Windows opens the file with a share mode of 0, so that no other program opens it while the handle is
// held, and refuses it while another program has it open (m7 flow Task 10). Such an open is tried again at once for SPIN_MS,
// as a program that reads the file holds it for less than a millisecond, and then every OPEN_MS, for BUSY_MS in all: a timer of
// Windows wakes at the same ticks in every program, so that one that reads the file at each tick would meet every try made
// by a timer alone. Other systems have no such lock.
const EXLOCK = 0x10000000, SPIN_MS = 2, OPEN_MS = 2, BUSY_MS = 2000, LOCKS = process.platform === 'win32';

// A cart's file at one time, by which it is told whether it is another one since, or the same one written again: its id, and the
// digest of its bytes.
export interface FileState { id: string; digest: string }

// What git tells of a file: whether it tracks it; or, where git is still writing its repository, as in a pull, a checkout or a
// clone, or does not answer in time, a wait after which it is asked again (m7 flow Ruling 71).
export type Tracked = boolean | { again: Promise<void> };

// What a write of a cart came to: written; changed, where the file is not the reading that the bytes were made from, or is
// gone; busy, where another program kept the file open for BUSY_MS.
export type Written = 'written' | 'changed' | 'busy';

// A file of a folder, its size, and when it was written last, in milliseconds.
export interface Listed { name: string; size: number; time: number }

// The disk as the services that answer a save by PICO-8 need it (m7 flow Call 8): a file with the id by which one written in
// place is told from another under its name, the one write of a cart, the tool's own files that are on the disk once written,
// a watch that tells a change before VS Code looks at the file, and whether git tracks a file. workspace.fs has none of these.
// Every file is named by its whole path.
export interface CartDisk {
  // Whether a write holds the cart under a lock that no other program passes, so that the file cannot change between the
  // reading under the lock and the write: Windows alone has one.
  readonly locks: boolean;
  // undefined where there is no such file, or one larger than any cart. A read that fails otherwise rejects.
  read(file: string): Promise<{ bytes: Uint8Array; id: string } | undefined>;
  // The one way the tool writes a cart, in place, so that it keeps its id (m7 flow Task 10). Through one handle, on Windows
  // opened under the lock, it reads the file, writes nothing where it is not was, and else writes the bytes over it and cuts it
  // to their length, and closes it; nothing more is done while the lock is held. A write that does not shorten the file then
  // touches its time, as only a shorter file gives a change event at the close. Rejects where reading or writing fails.
  write(file: string, was: Uint8Array, bytes: Uint8Array): Promise<Written>;
  // The data of the file on the disk, through a handle that does not lock it; nothing where the file is gone.
  flush(file: string): Promise<void>;
  // A new file of the tool's own, under a name that no file has, written and flushed; its folder is made. On other systems
  // than Windows the folder is flushed too, as they keep a new name on the disk only so. meanwhile runs while the file is
  // flushed. Rejects where a file of the name is there.
  create(file: string, bytes: Uint8Array, meanwhile?: () => void): Promise<void>;
  // A file of the tool's own, there whole or not at all: written beside under a name of its own, flushed and renamed into its
  // place, where the folder is flushed too but on Windows, which has no flush of a folder. Its folder is made.
  save(file: string, bytes: Uint8Array): Promise<void>;
  // The files of a folder whose names accepts takes; none where there is no folder.
  list(folder: string, accepts?: (name: string) => boolean): Promise<Listed[]>;
  // Whether there is a file or a folder at the path.
  isThere(file: string): Promise<boolean>;
  // A file of the tool's own over the place of another in one step, as renamed in ownFiles.ts does it.
  rename(from: string, to: string): Promise<void>;
  // The file has the time of now; false where there is none.
  touch(file: string): Promise<boolean>;
  // false where the file is gone already.
  remove(file: string): Promise<boolean>;
  // changed: a file in the folder, or with recursive anywhere below it, was changed, made or deleted; undefined where the
  // system lost its name. ended: the watch could not begin, failed, or its folder is gone; it tells nothing more. Neither
  // comes before watch returns, or after the watch is disposed.
  watch(folder: string, recursive: boolean, changed: (file: string | undefined) => void, ended: () => void): vscode.Disposable;
  // false also without git or a repository, and where git fails. Never rejects.
  tracks(file: string): Promise<Tracked>;
}

// By which the bytes of a file are told from others.
export const digestOf = (bytes: Uint8Array): string => createHash('sha1').update(bytes).digest('base64');

const codeOf = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code ?? '';
const isMissing = (error: unknown) => ['ENOENT', 'ENOTDIR'].includes(codeOf(error));
const isThere = (file: string) => fs.promises.access(file).then(() => true, () => false);
export const isSameBytes = (a: Uint8Array, b: Uint8Array): boolean => Buffer.from(a.buffer, a.byteOffset, a.length).equals(b);

// The ends of git's writing, by the path of its lock, which the carts of one pull share.
const unlocks = new Map<string, Promise<void>>();
function unlocked(lock: string): Promise<void> {
  let wait = unlocks.get(lock);
  if (wait === undefined) {
    wait = (async () => { while (await isThere(lock)) await delay(GIT_LOCK_MS); })().finally(() => unlocks.delete(lock));
    unlocks.set(lock, wait);
  }
  return wait;
}

// An open that Windows refuses while another program holds the file in a way that this one may not share, as the tool's own
// write in another window does, is tried again for BUSY_MS; then it rejects with EBUSY.
async function opened(file: string, flags: string | number): Promise<fs.promises.FileHandle> {
  for (const end = performance.now() + BUSY_MS; ;) {
    for (const spin = performance.now() + SPIN_MS; ;) {
      try {
        return await fs.promises.open(file, flags);
      } catch (error) {
        if (codeOf(error) !== 'EBUSY' || performance.now() >= end) throw error;
      }
      if (performance.now() >= spin) break;
      await new Promise(resolve => setImmediate(resolve));
    }
    await delay(OPEN_MS);
  }
}

// The whole file through the handle, from its start.
async function readAll(handle: fs.promises.FileHandle, size: number): Promise<Uint8Array> {
  const bytes = new Uint8Array(size);
  let length = 0;
  for (let read = -1; length < size && read !== 0; length += read) read = (await handle.read(bytes, length, size - length, length)).bytesRead;
  return bytes.subarray(0, length);
}

async function writeAll(handle: fs.promises.FileHandle, bytes: Uint8Array): Promise<void> {
  for (let at = 0; at < bytes.length;) at += (await handle.write(bytes, at, bytes.length - at, at)).bytesWritten;
}

// The bytes into a file opened so, its folder made where it is missing, and flushed; meanwhile runs during the flush.
async function written(file: string, bytes: Uint8Array, flags: string, meanwhile?: () => void): Promise<void> {
  const handle = await fs.promises.open(file, flags).catch(async error => {
    if (codeOf(error) !== 'ENOENT') throw error;
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    return fs.promises.open(file, flags);
  });
  try {
    await writeAll(handle, bytes);
    const flushing = handle.sync();
    try {
      meanwhile?.();
    } finally {
      await flushing;
    }
  } finally {
    await handle.close();
  }
}

// Linux and macOS keep a name that is new in a folder on the disk only once the folder is flushed.
async function flushFolder(folder: string): Promise<void> {
  if (LOCKS) return;
  const handle = await fs.promises.open(folder, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

// So that two saves of one window never share a temporary file.
let saves = 0;

// git: the executable that tells whether git tracks a file, undefined where there is none. gitMs: how long it is given.
export const nodeDisk = (git: () => Promise<string | undefined>, gitMs = GIT_MS): CartDisk => ({
  locks: LOCKS,

  async read(file) {
    let handle: fs.promises.FileHandle;
    try {
      handle = await opened(file, 'r');
    } catch (error) {
      // Windows refuses to open a folder, with the error that it gives for a file that may not be read.
      if (isMissing(error) || await fs.promises.stat(file).then(stat => !stat.isFile(), isMissing)) return undefined;
      throw error;
    }
    try {
      // As numbers of JavaScript two file ids of Windows can be one.
      const stat = await handle.stat({ bigint: true });
      if (!stat.isFile() || stat.size > MAX_BYTES) return undefined;
      return { bytes: await readAll(handle, Number(stat.size)), id: `${stat.ino}-${stat.birthtimeMs}` };
    } finally {
      await handle.close();
    }
  },

  // The lock refuses every other reader, VS Code's among them, so it is held for the steps through the handle alone: a save by
  // PICO-8 can neither come between the reading and the write nor be cut by the truncate (m7 flow Ruling 83). The bytes go over
  // the old ones, and the file is cut to their length after that, so that it is never empty, not even where the write fails
  // midway. One byte more than was is read, which tells a file that has grown.
  async write(file, was, bytes) {
    let handle: fs.promises.FileHandle;
    try {
      handle = await opened(file, LOCKS ? fs.constants.O_RDWR | EXLOCK : 'r+');
    } catch (error) {
      if (codeOf(error) === 'EBUSY') return 'busy';
      if (isMissing(error)) return 'changed';
      throw error;
    }
    try {
      if (!isSameBytes(await readAll(handle, was.length + 1), was)) return 'changed';
      await writeAll(handle, bytes);
      await handle.truncate(bytes.length);
    } finally {
      await handle.close();
    }
    // A reader that met the lock reads again at the change event. Where its time cannot be set, the write still stands.
    if (bytes.length >= was.length) {
      const now = new Date();
      await fs.promises.utimes(file, now, now).catch(() => undefined);
    }
    return 'written';
  },

  async flush(file) {
    let handle: fs.promises.FileHandle;
    try {
      handle = await opened(file, 'r+');
    } catch (error) {
      if (isMissing(error)) return;
      throw error;
    }
    try {
      await handle.datasync();
    } finally {
      await handle.close();
    }
  },

  async create(file, bytes, meanwhile) {
    await written(file, bytes, 'wx', meanwhile);
    await flushFolder(path.dirname(file));
  },

  async save(file, bytes) {
    const temp = `${file}.${process.pid}-${++saves}.tmp`;
    try {
      await written(temp, bytes, 'w');
      await renamed(temp, file, fs.promises.rename);
    } catch (error) {
      await fs.promises.rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
    await flushFolder(path.dirname(file));
  },

  async list(folder, accepts = () => true) {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(folder, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
    // A file can go between the listing and its stat.
    const files = await Promise.all(entries.filter(entry => entry.isFile() && accepts(entry.name)).map(({ name }) =>
      fs.promises.stat(path.join(folder, name)).then(({ size, mtimeMs }) => ({ name, size, time: mtimeMs }), () => undefined)));
    return files.filter(file => file !== undefined);
  },

  isThere,
  rename: (from, to) => renamed(from, to, fs.promises.rename),

  async touch(file) {
    const now = new Date();
    try {
      await fs.promises.utimes(file, now, now);
      return true;
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  },

  async remove(file) {
    try {
      await fs.promises.unlink(file);
      return true;
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  },

  watch(folder, recursive, changed, ended) {
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      watcher?.close();
      ended();
    };
    let watcher: fs.FSWatcher | undefined;
    try {
      watcher = fs.watch(folder, { recursive, persistent: false });
      watcher.on('error', end);
      watcher.on('change', (_, name) => {
        if (over) return;
        if (name === null) changed(undefined);
        // Once the folder is deleted, Windows gives its whole path as the name, over and over (findings 51); the other
        // systems give its own name.
        else if (path.isAbsolute(name.toString()) || (name === path.basename(folder) && !fs.existsSync(folder))) end();
        // macOS can give a name with its accents apart, where VS Code's have them joined.
        else changed(path.join(folder, process.platform === 'darwin' ? name.toString().normalize('NFC') : name.toString()));
      });
    } catch {
      setImmediate(end);
    }
    return {
      dispose: () => {
        over = true;
        watcher?.close();
      },
    };
  },

  // git is asked where the lock of the repository lies before ls-files reads its index: while the lock is there, git writes the
  // files of a pull, a checkout or a clone, and the index that names them last; once it is gone, the index names every cart that
  // lay there before (m7 flow Ruling 71). Neither command needs the network or changes anything, not even the index; the name is
  // no pattern for ls-files. A git that did not answer in time is asked again after as long.
  async tracks(file) {
    const exe = await git().catch(() => undefined);
    if (exe === undefined) return false;
    const folder = path.dirname(file);
    // What git wrote; undefined where it failed, as outside a repository, and null where it did not answer in time.
    const run = (...args: string[]) => new Promise<string | undefined | null>(resolve => {
      execFile(exe, args, { cwd: folder, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, timeout: gitMs, windowsHide: true },
        (error, out) => resolve(error === null ? out : error.killed === true ? null : undefined));
    });
    const lock = await run('rev-parse', '--git-path', 'index.lock');
    if (lock === null) return { again: delay(gitMs) };
    if (lock === undefined) return false;
    const at = path.resolve(folder, lock.trim()), isWriting = await isThere(at);
    const listed = await run('--literal-pathspecs', 'ls-files', '-z', '--', path.basename(file));
    if (listed === null) return { again: delay(gitMs) };
    if (listed !== undefined && listed.length > 0) return true;
    return isWriting ? { again: unlocked(at) } : false;
  },
});
