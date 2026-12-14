import { createHash } from 'crypto';
import * as os from 'os';
import * as path from 'path';
import type * as vscode from 'vscode';
import { digestOf, isSameBytes } from './cartDisk';
import type { CartDisk, Written } from './cartDisk';
import { keyOf } from './cartFiles';
import { isTemp, TEMP_MS } from './ownFiles';

// How long a version is kept, how much all versions may take, and how long a window waits before it prunes them again (m7 flow
// Task 10).
const KEPT_MS = 30 * 24 * 60 * 60 * 1000, KEPT_BYTES = 100 * 1024 * 1024, PRUNE_MS = 60 * 60 * 1000;
// No write of a window takes longer, so that an older entry is left, whatever process has its number now (m7 flow Ruling 81).
const WRITE_MS = 60 * 1000;
// How often a write is tried where the file changes between its reading and the write.
const TRIES = 5;
// The pages that a disk writes whole or not at all.
const PAGE = 4096;
// When the process of this window began.
const STARTED = Date.now() - process.uptime() * 1000;

const hex = (data: string | Uint8Array) => createHash('sha1').update(data).digest('hex');
const VERSION = /^[0-9a-f]{40}-[0-9a-f]{40}$/;

// A version of a cart that a write replaced, by the name of its file, and when it was kept last, in milliseconds.
export interface KeptVersion { name: string; time: number }

// What a write-back came to: what the write on the disk gave, or refused by the check, which runs before the lock.
export type WriteBack = Written | 'refused';

// What an open entry holds: the cart, when the write began, the bytes that it replaces and those that it is to leave there.
interface Entry { cart: string; time: number; kept: Uint8Array; next: Uint8Array }

// A line with the cart, the time, and the length and digest of each part, then the bytes of both parts.
function entryBytes(cart: string, time: number, kept: Uint8Array, next: Uint8Array): Uint8Array {
  const header = JSON.stringify({ cart, time, kept: [kept.length, digestOf(kept)], next: [next.length, digestOf(next)] });
  return Buffer.concat([new TextEncoder().encode(`${header}\n`), kept, next]);
}

// undefined for an entry that is not whole, which a write left that never opened its cart: the entry is on the disk first.
function entryOf(bytes: Uint8Array): Entry | undefined {
  const at = bytes.indexOf(0x0a);
  if (at < 0) return undefined;
  try {
    const { cart, time, kept: [keptLength, keptDigest], next: [nextLength, nextDigest] } = JSON.parse(new TextDecoder().decode(bytes.subarray(0, at)));
    if (typeof cart !== 'string' || typeof time !== 'number' || typeof keptLength !== 'number' || typeof nextLength !== 'number') return undefined;
    const kept = bytes.subarray(at + 1, at + 1 + keptLength), next = bytes.subarray(at + 1 + keptLength);
    const isWhole = kept.length === keptLength && digestOf(kept) === keptDigest && next.length === nextLength && digestOf(next) === nextDigest;
    return isWhole ? { cart, time, kept, next } : undefined;
  } catch {
    return undefined;
  }
}

// The process of an entry and when it began, as its name gives them.
function ownerOf(entry: string): { pid: number; time: number } {
  const [, pid, stamp = ''] = entry.split('.');
  return { pid: Number(pid), time: Number(stamp.split('-')[0]) };
}

// Whether a process runs; one of another user answers too, with EPERM.
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// A file that a cut write left (m7 flow Ruling 79), at the length of either: the intended bytes up to an offset and the kept
// bytes from there, as a write that ended there leaves it; or pages each of the intended bytes, of the kept bytes or of NUL,
// as a power loss leaves pages that never reached the disk. A file that another program wrote is neither, unless it differs
// from one of the two in no more than a cut can leave.
export function isCut(file: Uint8Array, kept: Uint8Array, intended: Uint8Array): boolean {
  if (file.length !== kept.length && file.length !== intended.length) return false;
  let at = 0;
  for (const most = Math.min(file.length, intended.length); at < most && file[at] === intended[at];) at++;
  const isPrefix = at === file.length || (file.length <= kept.length && isSameBytes(file.subarray(at), kept.subarray(at, file.length)));
  return isPrefix || isPages(file, kept, intended);
}

function isPages(file: Uint8Array, kept: Uint8Array, intended: Uint8Array): boolean {
  for (let at = 0; at < file.length; at += PAGE) {
    const end = Math.min(at + PAGE, file.length), page = file.subarray(at, end);
    const isOf = (source: Uint8Array) => end <= source.length && isSameBytes(page, source.subarray(at, end));
    if (!isOf(intended) && !isOf(kept) && !page.every(byte => byte === 0)) return false;
  }
  return true;
}

// The versions of the carts that the tool's writes replaced, in kept/ of the extension's global storage (m7 flow Task 10). A
// version is a file named by the SHA-1 of the cart's path key and of its bytes, so that the same bytes of a cart are kept once,
// with the time of the write that kept them last. Before a write opens the cart, an entry is written and flushed in
// kept/open/, under a name of its own: the version, the process of the window and the time. It holds the cart's path and both
// the bytes that the write replaces and those that it leaves. Once the cart is written and flushed, the version is made of it
// and the entry is deleted (m7 flow Ruling 80). An entry left open is a write that was cut off, as by a crash or power loss:
// it is settled at the start of a window and at each look at its cart, by any window but that of a write in progress.
export class KeptVersions {
  private readonly open: string;
  private entries = 0;
  // What is done for each cart, by its path key, one after the other.
  private readonly works = new Map<string, Promise<void>>();
  private pruned = 0;
  private pruning?: Promise<void>;

  // cut: an entry was found whose file another program has changed since the write was cut off, with its version, kept anew.
  // Told once, by one window.
  constructor(private readonly disk: CartDisk, private readonly folder: string, private readonly log: Pick<vscode.LogOutputChannel, 'error' | 'warn'>,
    private readonly cut: (cart: string, version: KeptVersion) => void) {
    this.open = path.join(folder, 'open');
  }

  // The bytes over the cart through the safe write, once the entry that keeps what they replace is on the disk. allows: the
  // check, which runs on was while the entry is flushed: a write that it refuses takes no lock. Rejects, and writes nothing,
  // where the entry cannot be stored.
  write(cart: string, was: Uint8Array, next: Uint8Array, allows?: (current: Uint8Array) => boolean): Promise<WriteBack> {
    return this.serial(cart, () => this.replace(cart, was, next, allows));
  }

  // A version over the cart through the safe write, as another program's save, once the bytes that it replaces are kept. false
  // where the version or the cart is gone or the cart could not be written.
  restore(cart: string, name: string): Promise<boolean> {
    return this.serial(cart, async () => {
      const bytes = await this.bytesOf(name);
      for (let tries = 0; bytes !== undefined && tries < TRIES; tries++) {
        const now = await this.disk.read(cart);
        if (now === undefined) return false;
        if (isSameBytes(now.bytes, bytes)) return true;
        const written = await this.replace(cart, now.bytes, bytes);
        if (written !== 'changed') return written === 'written';
      }
      return false;
    });
  }

  // The versions kept of the cart, the one kept last first.
  async versions(cart: string): Promise<KeptVersion[]> {
    const prefix = `${hex(keyOf(cart))}-`;
    return (await this.disk.list(this.folder, name => name.startsWith(prefix) && VERSION.test(name)))
      .sort((a, b) => b.time - a.time).map(({ name, time }) => ({ name, time }));
  }

  // undefined where the version is gone.
  async bytesOf(name: string): Promise<Uint8Array | undefined> {
    return VERSION.test(name) ? (await this.disk.read(path.join(this.folder, name)))?.bytes : undefined;
  }

  // Settles the entries of the cart that are left open, the newest first, as a repair that was cut off in its turn goes before
  // the write that it repairs. true where the cart was put back as it was before a write.
  settle(cart: string): Promise<boolean> {
    return this.serial(cart, async () => {
      const prefix = `${hex(keyOf(cart))}-`, listed = await this.disk.list(this.open, name => name.startsWith(prefix));
      const names = listed.map(({ name }) => name).filter(name => this.isLeft(name)).sort((a, b) => ownerOf(b).time - ownerOf(a).time);
      let isBack = false;
      for (const name of names) isBack = await this.settleEntry(cart, name) || isBack;
      return isBack;
    });
  }

  // Settles every entry left open, of a cart at hand or not, and gives the carts that were put back. This window's own entries
  // are writes under way, which the looks at their carts settle where they fail.
  async settleAll(): Promise<string[]> {
    const carts = new Map<string, string>();
    for (const { name } of await this.disk.list(this.open)) {
      if (this.isOwn(name) || !this.isLeft(name)) continue;
      const read = await this.disk.read(path.join(this.open, name)), entry = read && entryOf(read.bytes);
      if (entry === undefined) await this.close(name);
      else carts.set(keyOf(entry.cart), entry.cart);
    }
    const back: string[] = [];
    for (const cart of carts.values()) if (await this.settle(cart)) back.push(cart);
    void this.prune();
    return back;
  }

  // Removes the versions kept longer than KEPT_MS and, where they take more than KEPT_BYTES in all, the oldest, but never the
  // newest of a cart, which its age alone takes away (m7 flow Ruling 84), nor one that an entry names. A temporary file of a
  // version that a window left is put in its place where it is whole, as where a power loss took its rename (m7 flow Ruling
  // 80), and removed where it is not.
  prune(): Promise<void> {
    return this.pruning ??= (async () => {
      const now = this.pruned = Date.now(), [files, entries] = await Promise.all([this.disk.list(this.folder), this.disk.list(this.open)]);
      for (const { name, time } of files) if (isTemp(name) && now - time > TEMP_MS) await this.finish(name);
      const held = new Set(entries.map(({ name }) => name.slice(0, name.indexOf('.')))), newest = new Set<string>();
      let total = 0, isFull = false;
      for (const { name, size, time } of files.filter(({ name }) => VERSION.test(name)).sort((a, b) => b.time - a.time)) {
        const owner = name.slice(0, name.indexOf('-')), isNewest = !newest.has(owner);
        newest.add(owner);
        if (!held.has(name) && now - time > KEPT_MS) {
          await this.disk.remove(path.join(this.folder, name));
          continue;
        }
        isFull ||= !held.has(name) && !isNewest && total + size > KEPT_BYTES;
        if (isFull && !held.has(name) && !isNewest) await this.disk.remove(path.join(this.folder, name));
        else total += size;
      }
    })().catch(error => this.log.error('The versions kept of the carts could not be pruned:', error)).finally(() => { this.pruning = undefined; });
  }

  private serial<T>(cart: string, work: () => Promise<T>): Promise<T> {
    const key = keyOf(cart), done = (this.works.get(key) ?? Promise.resolve()).then(work);
    const over = done.then(() => undefined, () => undefined);
    this.works.set(key, over);
    void over.then(() => { if (this.works.get(key) === over) this.works.delete(key); });
    return done;
  }

  // A write that rejects once its entry is on the disk leaves the entry open, as it may have touched the cart.
  private async replace(cart: string, was: Uint8Array, next: Uint8Array, allows?: (current: Uint8Array) => boolean): Promise<WriteBack> {
    const version = `${hex(keyOf(cart))}-${hex(was)}`, time = Date.now(), entry = `${version}.${process.pid}.${time}-${++this.entries}`;
    let isAllowed = true;
    await this.disk.create(path.join(this.open, entry), entryBytes(cart, time, was, next), () => { isAllowed = allows?.(was) ?? true; });
    const written = isAllowed ? await this.disk.write(cart, was, next) : 'refused';
    if (written === 'written') await this.done(cart, entry, version, was);
    else await this.close(entry);
    return written;
  }

  // After the write, off the path of the first save: the cart on the disk, then its version, then the entry closed. Where one
  // fails, the entry stays open, and the next look at the cart does what is left.
  private async done(cart: string, entry: string, version: string, was: Uint8Array): Promise<void> {
    try {
      await this.disk.flush(cart);
    } catch (error) {
      this.log.error(`${cart} could not be flushed to the disk:`, error);
      return;
    }
    try {
      await this.keep(version, was);
    } catch (error) {
      this.log.error(`The version of ${cart} that a write replaced could not be kept:`, error);
      return;
    }
    await this.close(entry);
  }

  // The version of these bytes, kept anew where it is there already.
  private async keep(version: string, bytes: Uint8Array): Promise<KeptVersion> {
    const file = path.join(this.folder, version);
    if (!await this.disk.touch(file)) {
      await this.disk.save(file, bytes);
      if (Date.now() - this.pruned >= PRUNE_MS) void this.prune();
    }
    return { name: version, time: Date.now() };
  }

  // An entry that this window's process wrote.
  private isOwn(entry: string): boolean {
    const { pid, time } = ownerOf(entry);
    return pid === process.pid && time >= STARTED;
  }

  // An entry of another window is that of a write in progress only where its process runs, it was written since the computer
  // started, and it is younger than any write takes, as Windows gives a number again to another program (m7 flow Ruling 81).
  // This window's own are left where a look finds them, as its writes of a cart run one after the other.
  private isLeft(entry: string): boolean {
    const { pid, time } = ownerOf(entry), now = Date.now();
    return pid === process.pid || !(isRunning(pid) && time > now - os.uptime() * 1000 && now - time < WRITE_MS);
  }

  private async close(entry: string): Promise<boolean> {
    try {
      return await this.disk.remove(path.join(this.open, entry));
    } catch (error) {
      this.log.error(`${path.join(this.open, entry)} could not be deleted:`, error);
      return false;
    }
  }

  // A temporary file of a version: in its place where its bytes give the version's name, else removed.
  private async finish(name: string): Promise<void> {
    const version = name.slice(0, name.indexOf('.')), file = path.join(this.folder, name);
    const read = VERSION.test(version) ? await this.disk.read(file) : undefined;
    if (read !== undefined && hex(read.bytes) === version.slice(version.indexOf('-') + 1)) await this.disk.rename(file, path.join(this.folder, version));
    else await this.disk.remove(file);
  }

  // An entry that is not whole is closed, as its write never opened the cart. The cart holds the bytes before the write: nothing
  // was replaced. It holds those after: the write was done, and what was left of it is done now. Its folder is not there, as
  // on a drive that is away: it stays open until the drive is back. A file that a cut left is put back as it was before, once
  // its bytes are kept (m7 flow Ruling 79). Anything else is a file that another program has written since, which stays as it
  // is, while the version is kept anew and offered.
  private async settleEntry(cart: string, name: string): Promise<boolean> {
    const version = name.slice(0, name.indexOf('.'));
    for (let tries = 0; tries < TRIES; tries++) {
      const read = await this.disk.read(path.join(this.open, name)), entry = read && entryOf(read.bytes);
      if (entry === undefined) {
        await this.close(name);
        return false;
      }
      const now = await this.disk.read(cart);
      if (now === undefined && !await this.disk.isThere(path.dirname(cart))) return false;
      if (now !== undefined && isSameBytes(now.bytes, entry.kept)) {
        await this.close(name);
        return false;
      }
      if (now === undefined || isSameBytes(now.bytes, entry.next) || !isCut(now.bytes, entry.kept, entry.next)) {
        const kept = await this.keep(version, entry.kept), isChanged = now !== undefined && !isSameBytes(now.bytes, entry.next);
        if (await this.close(name) && isChanged) {
          this.log.warn(`Writing back the text of ${cart} was cut off, and the file has changed since; the version before it is kept.`);
          this.cut(cart, kept);
        }
        return false;
      }
      const written = await this.replace(cart, now.bytes, entry.kept);
      if (written === 'changed') continue;
      if (written !== 'written') return false;
      await this.close(name);
      this.log.warn(`Writing back the text of ${cart} was cut off; the file is as it was before.`);
      return true;
    }
    return false;
  }
}
