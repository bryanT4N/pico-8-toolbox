// Font files as the tests write them.
import * as zlib from 'zlib';
import { readTables } from '../src/text/sfnt';
import type { Tables } from '../src/text/sfnt';
import { unpack } from './helpers';

export const ascii = (text: string) => [...text].map(c => c.charCodeAt(0));
// The bytes of a number, the high one first.
export const uint16 = (v: number) => [v >> 8 & 255, v & 255];
export const uint32 = (v: number) => [...uint16(v >>> 16), ...uint16(v)];

// A table as a WOFF 2 file holds it: with transformed, in the form of its own that its tag has there.
export interface Stored { tag: string; data: Uint8Array; transformed?: boolean }

// The tables of a TrueType, an OpenType or a WOFF 1 file.
export const storedTables = (bytes: Uint8Array): Stored[] => [...readTables(bytes, unpack.inflate) as Tables]
  .map(([tag, view]) => ({ tag, data: new Uint8Array(view.buffer, view.byteOffset, view.byteLength) }));

// A WOFF 2 file that names every table in full, with so many bytes after the last one.
export function woff2File(tables: Stored[], extra = 0): Uint8Array {
  const base128 = (v: number) => {
    const bytes = [v & 127];
    for (let rest = v >>> 7; rest > 0; rest >>>= 7) bytes.unshift(128 | rest & 127);
    return bytes;
  };
  const directory = tables.flatMap(({ tag, data, transformed = false }) => {
    const outlines = tag === 'glyf' || tag === 'loca', version = outlines === transformed ? 0 : outlines ? 3 : 1;
    return [version << 6 | 63, ...ascii(tag), ...base128(data.length), ...(transformed ? base128(data.length) : [])];
  });
  const stream = zlib.brotliCompressSync(Buffer.concat([...tables.map(({ data }) => data), new Uint8Array(extra)]),
    { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1 } });
  const header = [...ascii('wOF2'), 0, 1, 0, 0, ...uint32(48 + directory.length + stream.length), ...uint16(tables.length), 0, 0, 0, 0, 0, 0,
    ...uint32(stream.length), ...new Array(24).fill(0)];
  return Uint8Array.from([...header, ...directory, ...stream]);
}
