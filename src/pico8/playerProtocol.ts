import { musicRow, sfxRow } from '../cart/write';
import type { PlayItem } from '../sound/playable';

export const REQUEST_FILE = 'req.p8';

export type PlayerLine =
  | { kind: 'ready' }
  | { kind: 'frame'; seq: number; channels: { sfx: number; note: number }[]; pattern: number | null }
  | { kind: 'end'; seq: number };

const KIND = { sfx: 1, music: 2 } as const;
const MAX_ITEMS = 64;

const within = (low: number, high: number) => (n: number) => Number.isInteger(n) && n >= low && n <= high;
const isSeq = within(1, 255);

// The player holds 0 before any request, so the numbers run from 1 to 255 and then from 1 again (Call 2).
export function nextSeq(seq: number): number {
  return seq % 255 + 1;
}

// The first bytes of __gfx__, each written low nibble first, are the number, the kind (0 nothing, 1 sfx, 2 music),
// the count and the sfx or pattern numbers (Call 1). Version 43 keeps PICO-8 from taking slides off silent notes,
// so the rows load as the bytes they were made from (m3 §7).
export function requestCart(seq: number, items: readonly PlayItem[], memory: Uint8Array): string {
  if (!isSeq(seq)) throw new RangeError(`A request number runs from 1 to 255, not ${seq}.`);
  if (items.length > MAX_ITEMS) throw new RangeError(`A request holds at most ${MAX_ITEMS} items, not ${items.length}.`);
  if (items.some(item => item.kind !== items[0].kind)) throw new RangeError('A request plays either sfx or music.');
  const numbers = items.map(item => item.kind === 'sfx' ? item.sfx : item.pattern);
  if (!numbers.every(within(0, 63))) throw new RangeError('An sfx or pattern number runs from 0 to 63.');

  const head = new Uint8Array(128);
  head.set([seq, items.length === 0 ? 0 : KIND[items[0].kind], items.length, ...numbers]);
  const gfx = [0, 64].map(at => Array.from(head.subarray(at, at + 64), b => (b & 15).toString(16) + (b >> 4).toString(16)).join(''));
  return [
    'pico-8 cartridge // http://www.pico-8.com', 'version 43',
    '__gfx__', ...gfx,
    '__sfx__', ...Array.from({ length: 64 }, (_, s) => sfxRow(memory, s)),
    '__music__', ...Array.from({ length: 64 }, (_, p) => musicRow(memory, p)),
  ].join('\n') + '\n';
}

const FRAME = new RegExp(`^frame${' (-1|[0-9]+)'.repeat(10)}$`);
const END = /^end ([0-9]+)$/;

// The player cart writes its lines to PICO-8's stdout with serial(0x805), as they are (m3 §10). PICO-8 prints a line
// of printh with INFO: before it (m3 §1), and the cart never calls printh, so such a line is never one of the
// player's.
// A frame line holds the sequence number, then stat(46)–stat(49), the sfx on each channel, stat(50)–stat(53), the
// note each plays, and stat(54), the pattern (Call 4); each is -1 where there is none (m3 §3).
export function parseLine(line: string): PlayerLine | undefined {
  if (line === 'ready') return { kind: 'ready' };
  const end = END.exec(line);
  if (end) {
    const seq = Number(end[1]);
    return isSeq(seq) ? { kind: 'end', seq } : undefined;
  }
  const frame = FRAME.exec(line);
  if (!frame) return undefined;
  const [seq, ...stats] = frame.slice(1).map(Number);
  const sfx = stats.slice(0, 4), notes = stats.slice(4, 8), pattern = stats[8];
  if (!isSeq(seq) || !sfx.every(within(-1, 63)) || !notes.every(within(-1, 31)) || !within(-1, 63)(pattern)) return undefined;
  return {
    kind: 'frame',
    seq,
    channels: sfx.flatMap((s, i) => s < 0 ? [] : [{ sfx: s, note: notes[i] }]),
    pattern: pattern < 0 ? null : pattern,
  };
}

export class LineSplitter {
  private rest = '';

  push(chunk: string): string[] {
    const lines = (this.rest + chunk).split('\n');
    this.rest = lines.pop()!;
    return lines.map(line => line.endsWith('\r') ? line.slice(0, -1) : line);
  }
}
