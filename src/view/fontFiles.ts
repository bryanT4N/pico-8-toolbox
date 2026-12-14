import * as vscode from 'vscode';
import * as zlib from 'zlib';
import { pathKey } from '../code/includes';
import { readFont } from '../text/font';
import type { FontRefusal, PixelFont, Unpack } from '../text/font';

// A font file of more bytes is refused unread (m7 Call 8), and what is packed in one unpacks to no more, so that a small
// file cannot take the memory of the extension host.
export const MAX_FONT_BYTES = 64 * 1024 * 1024;

// Node's zlib for the reading of one font, which gives so many bytes in all. A limit for each call would not do: a WOFF
// inflates its tables one by one, and any number of them can stand for the same few bytes of the file.
function unpackWithin(bytes: number): Unpack {
  let left = bytes;
  const limited = (unpack: (data: Uint8Array, options: { maxOutputLength: number }) => Uint8Array) => (data: Uint8Array) => {
    const unpacked = unpack(data, { maxOutputLength: left });
    left -= unpacked.length;
    return unpacked;
  };
  return { inflate: limited(zlib.inflateSync), brotli: limited(zlib.brotliDecompressSync), gunzip: limited(zlib.gunzipSync) };
}

// The font of a file, or why it is not one: a refusal of the reader, a file over MAX_FONT_BYTES, or no file at the path.
export type FontRead = PixelFont | { refusal: FontRefusal | 'tooLarge' | 'notFound' };
// The state of a font of a cart: its font, or the problem of its file (m7 Call 8).
export type FontState = PixelFont | 'notFound' | 'unreadable';

// The fonts of the files that carts name, read when asked for and kept by path, size and modification time, so that a
// file changed on the disk is read again (m7 Call 8).
export class FontFiles {
  private readonly kept = new Map<string, { size: number; mtime: number; read: FontRead }>();

  async read(file: string): Promise<FontRead> {
    const uri = vscode.Uri.file(file), key = pathKey(file, process.platform);
    let stat: vscode.FileStat;
    try {
      stat = await vscode.workspace.fs.stat(uri);
    } catch {
      this.kept.delete(key);
      return { refusal: 'notFound' };
    }
    const kept = this.kept.get(key);
    if (kept !== undefined && kept.size === stat.size && kept.mtime === stat.mtime) return kept.read;
    if (stat.size > MAX_FONT_BYTES) return { refusal: 'tooLarge' };
    let bytes: Uint8Array;
    try {
      bytes = await vscode.workspace.fs.readFile(uri);
    } catch {
      // A file that cannot be read now, as one locked by another program, may be read later.
      return { refusal: 'unreadable' };
    }
    // The file can have grown since its size was asked for.
    const read: FontRead = bytes.length > MAX_FONT_BYTES ? { refusal: 'tooLarge' } : readFont(bytes, unpackWithin(MAX_FONT_BYTES));
    this.kept.set(key, { size: stat.size, mtime: stat.mtime, read });
    return read;
  }

  async state(file: string): Promise<FontState> {
    const read = await this.read(file);
    if (!('refusal' in read)) return read;
    return read.refusal === 'notFound' ? 'notFound' : 'unreadable';
  }
}
