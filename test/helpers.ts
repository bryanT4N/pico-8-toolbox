import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import { Cart } from '../src/cart/cart';
import { blankMemory, FLAGS, MAP, MUSIC, SFX, SFX_SIZE, spriteRowAddress } from '../src/cart/memory';
import { readP8 } from '../src/cart/p8';
import { gffRow, gfxRow, mapRow } from '../src/cart/write';
import type { Call, CartCode, Incomplete, LsRange } from '../src/code/ls';
import type { PlayListener } from '../src/pico8/player';
import type { PlayItem } from '../src/sound/playable';
import { wanted } from '../src/text/characters';
import { readFont } from '../src/text/font';
import type { PixelFont, Unpack } from '../src/text/font';
import { beside, inCode, readForm } from '../src/text/forms';
import type { TextCode } from '../src/text/forms';
import { generate } from '../src/text/generate';
import type { FontInput } from '../src/text/generate';
import { dataCart, dataName, fileText, recordLine } from '../src/text/generated';
import { literal, read, textOf } from '../src/text/p8scii';
import type { AuditionPlayer } from '../src/view/audition';

const ROOT = path.resolve(__dirname, '..', '..');

export function fixture(name: string): string {
  return path.join(ROOT, 'test', 'fixtures', name);
}

// Node's zlib as readFont takes it, without a limit.
export const unpack: Unpack = { inflate: zlib.inflateSync, brotli: zlib.brotliDecompressSync, gunzip: zlib.gunzipSync };

// The font of a file of test/fixtures/text/, read as Add Font reads it; a file that it refuses fails the test.
export function fontOf(name: string): PixelFont {
  const font = readFont(new Uint8Array(fs.readFileSync(fixture(`text/${name}`))), unpack);
  if ('refusal' in font) throw new Error(`${name} refused as ${font.refusal}`);
  return font;
}

// What generate gives for the fonts, the default first, and the string literals of a code, as they are written.
export const generateFor = (fonts: readonly FontInput[], literals: readonly string[]) => generate(fonts, wanted(literals, fonts.map(({ code }) => code)));

// The text of a case of test/fixtures/text/golden/, read from its code.
export function goldenText(name: string): TextCode {
  const text = readForm(fs.readFileSync(fixture(`text/golden/${name}.lua`), 'utf8'));
  if (text === undefined) throw new Error(`${name} is no generated code`);
  return text;
}

// The generated file <stem>.text.lua of a text, with its data in its code or in data files beside it, <stem>.text.p8 the first,
// by their paths from the cart's folder. reloads: as beside takes it.
export function generatedFiles(stem: string, text: TextCode, form: 'code' | 'beside', reloads = false): Record<string, string> {
  const record = recordLine({ fonts: [{ code: 1, file: 'fonts/a.bdf', id: '0123abcd' }], default: 1 });
  const name = `${stem}.text.lua`;
  if (form === 'code') return { [name]: fileText(record, inCode(text), '\n') };
  const { code, memories } = beside(text, number => dataName(name, number), reloads);
  return { [name]: fileText(record, code, '\n'), ...Object.fromEntries(memories.map((memory, k) => [dataName(name, k + 1), dataCart(memory)])) };
}

// The code of a stream that one data file does not take as version 0.2.0 wrote it, with the rest in the code. name: that of the
// data file, whose memory is the first that beside gives.
export const withRest = ({ stream, before, after }: TextCode, name: string): string => [
  `${before}if (reload(0,0,17152,"${name}")<17152) cls() stop"${name} not found.\\nto export, use the commands\\nof pico-8 toolbox"`,
  'local n,d,p,r,c,m={},"",1,1>>>16,0,split"0,12544,12800,4352"', 'for i=1,#m,2 do d..=chr(peek(m[i],m[i+1])) end',
  `d..=${literal(stream.subarray(12544 + 4352))}`, 'reload(0,0,17152)', after,
].join('\n');

// What PICO-8 writes for a text: every character by its bytes, each byte from 0x80 up as PICO-8's own character.
export const asSaved = (text: string) => read(text).map(item => (item.bytes.length > 1 ? textOf(item.bytes) : item.text)).join('');

export function repoFile(...parts: string[]): string {
  return path.join(ROOT, ...parts);
}

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

// The address and both values of the first byte where two memories differ.
export function firstDiff(actual: Uint8Array, expected: Uint8Array): string | undefined {
  const i = expected.findIndex((b, k) => actual[k] !== b);
  return i < 0 ? undefined : `byte 0x${i.toString(16)} reads 0x${actual[i].toString(16)}, expected 0x${expected[i].toString(16)}`;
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

// The exports of PICO-8-LS with version 1 of the interface, as 0.8.2 gives it, unless a test names another version; its
// answers hold no file, call or cart unless a test overrides them.
export function lsApi(overrides: object = {}) {
  return { apiVersion: 1, cartCode: async () => codeOf([]), cartsIncluding: async () => [], ...overrides };
}

export const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Every promise that can settle has settled: what the stub of VS Code and the glue await settles in microtasks, which
// run before an immediate.
export async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn++) await new Promise(resolve => setImmediate(resolve));
}

// A clock that stands in for setTimeout and clearTimeout from install to uninstall; mocha keeps the real ones for its
// own time limits. tick moves the time on by ms, running each timer that falls due in the order of its time, with what
// it starts settled before the next.
export function fakeClock() {
  const real = { setTimeout: global.setTimeout, clearTimeout: global.clearTimeout };
  const timers = new Map<number, { at: number; run: () => void }>();
  let now = 0, last = 0;
  const fakeSet = (run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) => {
    timers.set(++last, { at: now + ms, run: () => run(...args) });
    return last;
  };
  const fakeClear = (id: unknown) => { if (typeof id === 'number') timers.delete(id); };
  return {
    install: () => {
      global.setTimeout = fakeSet as unknown as typeof setTimeout;
      global.clearTimeout = fakeClear as unknown as typeof clearTimeout;
    },
    uninstall: () => {
      global.setTimeout = real.setTimeout;
      global.clearTimeout = real.clearTimeout;
      timers.clear();
    },
    tick: async (ms: number) => {
      const end = now + ms;
      for (;;) {
        await settle();
        const [id, due] = [...timers].filter(([, timer]) => timer.at <= end).sort(([a, x], [b, y]) => x.at - y.at || a - b)[0] ?? [];
        if (due === undefined) break;
        timers.delete(id!);
        now = due.at;
        due.run();
      }
      now = end;
    },
  };
}

// The whole numbers from first to last.
export const span = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, i) => first + i);

// mulberry32: a small generator whose seed makes every case of a failure come again.
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// below gives a whole number from 0 up to n - 1, and chance gives true with the chance p.
export type Random = { below: (n: number) => number; chance: (p: number) => boolean };

// A Random whose below and chance are both drawn from mulberry32 with this seed.
export function randomOf(seed: number): Random {
  const next = mulberry32(seed);
  return { below: n => Math.floor(next() * n), chance: p => next() < p };
}

// So many letters and digits in an order that nothing shortens, which take some 0.9 compressed bytes each in a cart's code,
// others for another seed.
export function lettersOf(count: number, seed = 1): string {
  const random = randomOf(seed);
  return Array.from({ length: count }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[random.below(36)]).join('');
}

// The value check gives once it gives one, looked at every 5 ms, or an error naming what was waited for after ms.
export async function until<T>(what: string, check: () => T | undefined, ms = 3000): Promise<T> {
  const end = performance.now() + ms;
  for (;;) {
    const value = check();
    if (value !== undefined) return value;
    if (performance.now() > end) throw new Error(`Timed out after ${ms} ms waiting for ${what}.`);
    await delay(5);
  }
}

// Whether the process runs; one that runs under another user still answers, with EPERM.
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export type PlayerCall =
  | { call: 'open' | 'close' | 'stop'; view: object }
  | { call: 'play'; view: object; pico8: string; memory: Uint8Array; items: readonly PlayItem[] };

// A player that records what the cart views ask of it, and whose listeners a test tells what PICO-8 does. A view that
// closes hears nothing more, as from the real player.
export class FakePlayer implements AuditionPlayer {
  readonly calls: PlayerCall[] = [];
  readonly listeners = new Map<object, PlayListener>();
  open(view: object, listener: PlayListener): void {
    this.calls.push({ call: 'open', view });
    this.listeners.set(view, listener);
  }
  close(view: object): void {
    this.calls.push({ call: 'close', view });
    this.listeners.delete(view);
  }
  play(view: object, pico8: string, memory: Uint8Array, items: readonly PlayItem[]): void {
    this.calls.push({ call: 'play', view, pico8, memory, items });
  }
  stop(view: object): void {
    this.calls.push({ call: 'stop', view });
  }
}

// The code of the cart uris[0], whose files are uris, each included by that cart alone.
export function codeOf(uris: string[], calls: Call[] = [], incomplete: Incomplete[] = []): CartCode {
  return { complete: incomplete.length === 0, incomplete, files: uris.map(uri => ({ uri, version: null, carts: [uris[0]] })), calls };
}

// The range of a line from character start to character end.
export const range = (line: number, start: number, end: number): LsRange =>
  ({ start: { line, character: start }, end: { line, character: end } });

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

// Every row of __gfx__, __gff__ and __map__ that holds the memory, as PICO-8 writes them.
const rowsOf = (count: number, row: (memory: Uint8Array, row: number) => string) => (memory: Uint8Array) =>
  Array.from({ length: count }, (_, r) => row(memory, r));
export const gfxRows = rowsOf(128, gfxRow);
export const gffRows = rowsOf(2, gffRow);
export const mapRows = rowsOf(32, mapRow);

// The sprites, map cells, sfx and patterns of the demo cart that the design of the cart view shows.
export function designCart(): Cart {
  const m = blankMemory();
  for (const sprite of [3, 18, 32, 33, 48, 49]) m[spriteRowAddress(sprite, 0)] = 7;
  m[FLAGS + 3] = 4;
  m[FLAGS + 18] = 1;
  m[MAP + 8 * 128 + 10] = 3;
  m[MAP + 7 * 128 + 15] = 3;
  m[MAP + 20 * 128 + 0] = 18;

  // A note is two bytes, low byte first: the pitch in bits 0–5, the waveform in 6–8 and the volume in 9–11; bit 15
  // makes the waveform an instrument number.
  const note = (pitch: number, waveform: number, volume: number, instrument = false) =>
    pitch | waveform << 6 | volume << 9 | (instrument ? 0x8000 : 0);
  const sfx = (n: number, speed: number, notes: number[]) => {
    const base = SFX + n * SFX_SIZE;
    m[base + 65] = speed;
    notes.forEach((value, i) => { m[base + 2 * i] = value & 0xff; m[base + 2 * i + 1] = value >> 8; });
  };
  sfx(0, 6, [note(24, 0, 5)]);
  sfx(6, 2, [7, 6, 5, 4, 3, 2, 1].map(volume => note(24, 4, volume)));
  for (const [n, speed] of [[8, 16], [10, 16], [11, 16], [14, 12], [12, 20], [13, 20]]) sfx(n, speed, [note(24, 0, 5)]);
  sfx(9, 16, Array(15).fill(note(36, 6, 5, true)));

  // Bit 7 of the first three channel bytes of a pattern holds its loop start, loop end and stop flags.
  const NONE = [0, 0, 0, 0], LOOP_START = [0x80, 0, 0, 0], LOOP_END = [0, 0x80, 0, 0], STOP = [0, 0, 0x80, 0];
  const pattern = (p: number, channels: number[], flags = NONE) =>
    channels.forEach((channel, i) => { m[MUSIC + p * 4 + i] = channel | flags[i]; });
  pattern(0, [8, 9, 10, 0x40 | 11], LOOP_START);
  pattern(1, [8, 9, 10, 0x40 | 11]);
  pattern(2, [8, 9, 10, 11]);
  pattern(3, [8, 9, 10, 11], LOOP_END);
  pattern(4, [14, 0x40 | 14, 0x40 | 14, 0x40 | 14], STOP);
  pattern(8, [12, 13, 10, 0x40 | 11], LOOP_START);
  pattern(9, [12, 13, 10, 0x40 | 11]);
  pattern(10, [12, 13, 10, 11]);
  pattern(11, [12, 13, 10, 11], LOOP_END);
  return { format: 'p8', memory: m, label: undefined, hasLabel: false, unreadable: [], layout: undefined };
}
