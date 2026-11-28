import * as fs from 'fs';
import * as path from 'path';
import { Cart } from '../src/cart/cart';
import { readP8 } from '../src/cart/p8';

const ROOT = path.resolve(__dirname, '..', '..');

export function fixture(name: string): string {
  return path.join(ROOT, 'test', 'fixtures', name);
}

export function repoFile(...parts: string[]): string {
  return path.join(ROOT, ...parts);
}

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

export function cartText(sections: [string, string[]][]): string {
  const lines = ['pico-8 cartridge // http://www.pico-8.com', 'version 42'];
  for (const [header, rows] of sections) lines.push(header, ...rows);
  return lines.join('\n') + '\n';
}

export function readDump(file: string): Map<number, string> {
  const dump = new Map<number, string>();
  for (const line of fs.readFileSync(file, 'latin1').split(/\r?\n/)) {
    if (line === '') continue;
    const [address, bytes] = line.split(':');
    dump.set(parseInt(address, 16), bytes);
  }
  return dump;
}

export function memoryOf(sections: [string, string[]][]): Uint8Array {
  const read = readP8(cartText(sections));
  if (read.kind !== 'cart') throw new Error('cartText did not make a cart');
  if (read.cart.unreadable.length > 0) throw new Error('unreadable: ' + JSON.stringify(read.cart.unreadable));
  return read.cart.memory;
}

export function basicCart(): Cart {
  const read = readP8(fs.readFileSync(fixture('basic.p8'), 'latin1'));
  if (read.kind !== 'cart') throw new Error('basic.p8 is not a cart');
  if (read.cart.unreadable.length > 0) throw new Error('unreadable: ' + JSON.stringify(read.cart.unreadable));
  return read.cart;
}

function rowsUpTo(rows: Record<number, string>, missing: string): string[] {
  const count = Math.max(-1, ...Object.keys(rows).map(Number)) + 1;
  return Array.from({ length: count }, (_, r) => rows[r] ?? missing);
}

export function musicRows(rows: Record<number, string>): string[] {
  return rowsUpTo(rows, '00 41424344');
}

export function sfxRows(rows: Record<number, string>): string[] {
  return rowsUpTo(rows, '00100000' + '0'.repeat(160));
}

export function sfxLine(header: string, notes: string[]): string {
  return header + [...notes, ...Array(32 - notes.length).fill('00000')].join('');
}
