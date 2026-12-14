import { createHash } from 'crypto';
import * as path from 'path';
import type * as vscode from 'vscode';
import { digestOf } from './cartDisk';
import type { CartDisk, Written } from './cartDisk';
import { keyOf } from './cartFiles';

// How long a version is kept, how much all versions may take, and how long a window waits before it prunes them again (m7 flow
// Task 10).
const KEPT_MS = 30 * 24 * 60 * 60 * 1000, KEPT_BYTES = 100 * 1024 * 1024, PRUNE_MS = 60 * 60 * 1000;
// A temporary file that is older was left by a window that ended while it wrote.
const TEMP_MS = 60 * 1000;
// How often a write is tried where the file changes between its reading and the write.
const TRIES = 5;

const hex = (data: string | Uint8Array) => createHash('sha1').update(data).digest('hex');
const isTemp = (name: string) => name.endsWith('.tmp');
const VERSION = /^[0-9a-f]{40}-[0-9a-f]{40}$/;
const isSame = (a: Uint8Array, b: Uint8Array) => Buffer.from(a.buffer, a.byteOffset, a.length).equals(b);

// A version of a cart that a write replaced, by the name of its file, and when it was kept last, in milliseconds.
export interface KeptVersion { name: string; time: number }

// What an open entry holds: the cart, when the write began, and the bytes that it was to leave there.
interface Entry { cart: string; time: number; bytes: Uint8Array }

// undefined for an entry that is not whole.
function entryOf(bytes: Uint8Array): Entry | undefined {
  const at = bytes.indexOf(0x0a);
  if (at < 0) return undefined;
  try {
    const { cart, time, length, digest } = JSON.parse(new TextDecoder().decode(bytes.subarray(0, at)));
    const intended = bytes.subarray(at + 1);
    const isWhole = typeof cart === 'string' && typeof time === 'number' && intended.length === length && digestOf(intended) === digest;
    return isWhole ? { cart, time, bytes: intended } : undefined;
  } catch {
    return undefined;
  }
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

// A file that a cut write left: as long as the one or the other, and each byte that of the one or the other at its place, or 0,
// where the page that held it never reached the disk.
function isMix(file: Uint8Array, kept: Uint8Array, intended: Uint8Array): boolean {
  if (file.length !== kept.length && file.length !== intended.length) return false;
  return file.every((byte, i) => byte === 0 || byte === kept[i] || byte === intended[i]);
}

// The versions of the carts that the tool's writes replaced, in kept/ of the extension's global storage (m7 flow Task 10). A
// version is a file named by the SHA-1 of the cart's path key and of its bytes, so that the same bytes of a cart are kept once,
// with the time of the write that kept them last. Before a write touches the cart, an entry is opened in kept/open/: a file named
// by the version, the process of the window and a number, which holds the cart's path, the time and the bytes to be written. It
// is closed, by its deletion, once the cart is flushed, or where nothing was written. An entry left open is a write that was cut
// off, as by a crash or power loss: it is settled at the start of a window and before each look at its cart, by any window but
// while the one of its process still runs.
export class KeptVersions {
  private readonly open: string;
  private entries = 0;
  // What is done for each cart, by its path key, one after the other.
  private readonly works = new Map<string, Promise<void>>();
  private pruned = 0;
  private pruning?: Promise<void>;

  // cut: an entry was found whose file another program has changed since the write was cut off. Told once, by one window.
  constructor(private readonly disk: CartDisk, private readonly folder: string, private readonly log: Pick<vscode.LogOutputChannel, 'error' | 'warn'>,
    private readonly cut: (cart: string, version: KeptVersion) => void) {
    this.open = path.join(folder, 'open');
  }

  // The bytes over the cart through the safe write, once the bytes that they replace are kept and the entry is open. Rejects,
  // and writes nothing, where those cannot be kept.
  write(cart: string, was: Uint8Array, next: Uint8Array, allows?: (current: Uint8Array) => boolean): Promise<Written> {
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
        if (isSame(now.bytes, bytes)) return true;
        const written = await this.replace(cart, now.bytes, bytes);
        if (written !== 'changed') return written === 'written';
      }
      return false;
    });
  }

  // The versions kept of the cart, the one kept last first.
  async versions(cart: string): Promise<KeptVersion[]> {
    const prefix = `${hex(keyOf(cart))}-`;
    return (await this.disk.list(this.folder)).filter(({ name }) => name.startsWith(prefix) && VERSION.test(name))
      .sort((a, b) => b.time - a.time).map(({ name, time }) => ({ name, time }));
  }

  // undefined where the version is gone.
  async bytesOf(name: string): Promise<Uint8Array | undefined> {
    return VERSION.test(name) ? (await this.disk.read(path.join(this.folder, name)))?.bytes : undefined;
  }

  // Settles the entries of the cart that are left open; true where the cart was put back as it was before the write.
  settle(cart: string): Promise<boolean> {
    return this.serial(cart, async () => {
      const prefix = `${hex(keyOf(cart))}-`;
      let isBack = false;
      for (const { name } of await this.disk.list(this.open)) {
        if (name.startsWith(prefix) && this.isLeft(name)) isBack = await this.settleEntry(cart, name) || isBack;
      }
      return isBack;
    });
  }

  // Settles every entry left open, of a cart at hand or not, and gives the carts that were put back.
  async settleAll(): Promise<string[]> {
    const carts = new Map<string, string>();
    for (const { name } of await this.disk.list(this.open)) {
      if (!this.isLeft(name)) continue;
      const read = await this.disk.read(path.join(this.open, name)), entry = read && entryOf(read.bytes);
      if (entry === undefined) await this.close(name);
      else carts.set(keyOf(entry.cart), entry.cart);
    }
    const back: string[] = [];
    for (const cart of carts.values()) if (await this.settle(cart)) back.push(cart);
    void this.prune();
    return back;
  }

  // Removes the versions kept longer than KEPT_MS and, where they take more than KEPT_BYTES in all, the oldest, but never one
  // that an open entry holds; and the temporary files that a window left.
  prune(): Promise<void> {
    return this.pruning ??= (async () => {
      const now = this.pruned = Date.now(), [versions, entries] = await Promise.all([this.disk.list(this.folder), this.disk.list(this.open)]);
      const held = new Set(entries.map(({ name }) => name.slice(0, name.indexOf('.'))));
      for (const { name, time } of entries) if (isTemp(name) && now - time > TEMP_MS) await this.disk.remove(path.join(this.open, name));
      let total = 0, isFull = false;
      for (const { name, size, time } of versions.sort((a, b) => b.time - a.time)) {
        if (isTemp(name)) {
          if (now - time > TEMP_MS) await this.disk.remove(path.join(this.folder, name));
        } else if (held.has(name)) total += size;
        else {
          isFull ||= total + size > KEPT_BYTES;
          if (isFull || now - time > KEPT_MS) await this.disk.remove(path.join(this.folder, name));
          else total += size;
        }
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

  // A write that rejects leaves its entry open, as it may have touched the cart.
  private async replace(cart: string, was: Uint8Array, next: Uint8Array, allows?: (current: Uint8Array) => boolean): Promise<Written> {
    const entry = await this.keep(cart, was, next), written = await this.disk.write(cart, was, next, allows);
    await this.close(entry);
    return written;
  }

  // The bytes that the write replaces and the entry, side by side, as the first save by PICO-8 is to be answered before VS Code
  // reads the file: both are on the disk before the cart is opened. Gives the entry's name.
  private async keep(cart: string, was: Uint8Array, next: Uint8Array): Promise<string> {
    const version = `${hex(keyOf(cart))}-${hex(was)}`, file = path.join(this.folder, version), entry = `${version}.${process.pid}.${++this.entries}`;
    const header = new TextEncoder().encode(`${JSON.stringify({ cart, time: Date.now(), length: next.length, digest: digestOf(next) })}\n`);
    const isNew = !await this.disk.touch(file);
    await Promise.all([isNew && this.disk.save(file, was), this.disk.save(path.join(this.open, entry), Buffer.concat([header, next]))]);
    if (isNew && Date.now() - this.pruned >= PRUNE_MS) void this.prune();
    return entry;
  }

  // An entry that was not closed may be one of a window that ended, unless that window's process still runs.
  private isLeft(entry: string): boolean {
    if (isTemp(entry)) return false;
    const owner = Number(entry.split('.')[1]);
    return owner === process.pid || !isRunning(owner);
  }

  private async close(entry: string): Promise<boolean> {
    try {
      return await this.disk.remove(path.join(this.open, entry));
    } catch (error) {
      this.log.error(`${path.join(this.open, entry)} could not be deleted:`, error);
      return false;
    }
  }

  // An entry whose cart holds the bytes before or after the write is closed, as is one that is not whole, or whose cart or
  // version is gone: then nothing can be put back. A mix of the two is put back as it was before, as cut off; anything else is
  // a file that another program has written since, which stays as it is, while the version stays as one kept.
  private async settleEntry(cart: string, name: string): Promise<boolean> {
    const version = name.slice(0, name.indexOf('.'));
    for (let tries = 0; tries < TRIES; tries++) {
      const [read, kept, now] = await Promise.all([path.join(this.open, name), path.join(this.folder, version), cart].map(file => this.disk.read(file)));
      const entry = read && entryOf(read.bytes);
      if (entry === undefined || kept === undefined || now === undefined || isSame(now.bytes, entry.bytes) || isSame(now.bytes, kept.bytes)) {
        await this.close(name);
        return false;
      }
      if (!isMix(now.bytes, kept.bytes, entry.bytes)) {
        if (await this.close(name)) {
          this.log.warn(`Writing back the text of ${cart} was cut off, and the file has changed since; the version before it is kept.`);
          this.cut(cart, { name: version, time: entry.time });
        }
        return false;
      }
      const written = await this.disk.write(cart, now.bytes, kept.bytes);
      if (written === 'changed') continue;
      if (written !== 'written') return false;
      await this.close(name);
      this.log.warn(`Writing back the text of ${cart} was cut off; the file is as it was before.`);
      return true;
    }
    return false;
  }
}
