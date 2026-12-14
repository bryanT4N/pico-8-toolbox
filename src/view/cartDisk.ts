import { execFile } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type * as vscode from 'vscode';

// No cart file is larger; a larger file is not read (m7 Call 14).
const MAX_BYTES = 1_048_576;
// How long git is given to answer, and how often the lock of a repository that git writes is looked for.
const GIT_MS = 10_000, LOCK_MS = 100;

// A cart's file at one time, by which it is told whether it is another one since, or the same one written again: its id, and the
// digest of its bytes.
export interface FileState { id: string; digest: string }

// What git tells of a file: whether it tracks it; or, where git is still writing its repository, as in a pull, a checkout or a
// clone, or does not answer in time, a wait after which it is asked again (m7 flow Ruling 71).
export type Tracked = boolean | { again: Promise<void> };

// The disk as the services that answer a save by PICO-8 need it (m7 flow Call 8): a file with the id by which one written in
// place is told from another under its name, a write in place, a watch that tells a change before VS Code looks at the file,
// and whether git tracks a file. workspace.fs has none of the four. Every file is named by its whole path.
export interface CartDisk {
  // undefined where there is no such file, or one larger than any cart. A read that fails otherwise rejects.
  read(file: string): Promise<{ bytes: Uint8Array; id: string } | undefined>;
  // Over the file that is there, which keeps its id. Rejects where there is none.
  write(file: string, bytes: Uint8Array): Promise<void>;
  // changed: a file in the folder, or with recursive anywhere below it, was changed, made or deleted; undefined where the
  // system lost its name. ended: the watch could not begin, failed, or its folder is gone; it tells nothing more. Neither
  // comes before watch returns, or after the watch is disposed.
  watch(folder: string, recursive: boolean, changed: (file: string | undefined) => void, ended: () => void): vscode.Disposable;
  // false also without git or a repository, and where git fails. Never rejects.
  tracks(file: string): Promise<Tracked>;
}

// By which the bytes of a file are told from others.
export const digestOf = (bytes: Uint8Array): string => createHash('sha1').update(bytes).digest('base64');

const isMissing = (error: unknown) => ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '');
const isThere = (file: string) => fs.promises.access(file).then(() => true, () => false);
const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

// The ends of git's writing, by the path of its lock, which the carts of one pull share.
const unlocks = new Map<string, Promise<void>>();
function unlocked(lock: string): Promise<void> {
  let wait = unlocks.get(lock);
  if (wait === undefined) {
    wait = (async () => { while (await isThere(lock)) await delay(LOCK_MS); })().finally(() => unlocks.delete(lock));
    unlocks.set(lock, wait);
  }
  return wait;
}

// git: the executable that tells whether git tracks a file, undefined where there is none. gitMs: how long it is given.
export const nodeDisk = (git: () => Promise<string | undefined>, gitMs = GIT_MS): CartDisk => ({
  async read(file) {
    let handle: fs.promises.FileHandle;
    try {
      handle = await fs.promises.open(file, 'r');
    } catch (error) {
      // Windows refuses to open a folder, with the error that it gives for a file that may not be read.
      if (isMissing(error) || await fs.promises.stat(file).then(stat => !stat.isFile(), isMissing)) return undefined;
      throw error;
    }
    try {
      // As numbers of JavaScript two file ids of Windows can be one.
      const stat = await handle.stat({ bigint: true });
      if (!stat.isFile() || stat.size > MAX_BYTES) return undefined;
      const bytes = new Uint8Array(Number(stat.size));
      let length = 0;
      for (let read = -1; length < bytes.length && read !== 0; length += read) {
        read = (await handle.read(bytes, length, bytes.length - length, length)).bytesRead;
      }
      return { bytes: bytes.subarray(0, length), id: `${stat.ino}-${stat.birthtimeMs}` };
    } finally {
      await handle.close();
    }
  },

  // The bytes go over the old ones, and the file is cut to their length after that, so that it is never empty, not even where
  // the write fails midway.
  async write(file, bytes) {
    const handle = await fs.promises.open(file, 'r+');
    try {
      for (let at = 0; at < bytes.length;) at += (await handle.write(bytes, at, bytes.length - at, at)).bytesWritten;
      await handle.truncate(bytes.length);
    } finally {
      await handle.close();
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
