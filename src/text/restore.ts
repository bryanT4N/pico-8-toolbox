// The way back from a save by PICO-8 (m7 Call 14). PICO-8 writes every byte from 0x80 up as a character of its own set,
// so a character that it holds as UTF-8, as Chinese, comes back as two to four of its own. merge takes the text before
// the save, restore the bytes alone (q9e.js, q9c.js, findings 32). Both keep the bytes of the text they are given, by
// construction: a line whose result would hold other bytes is left as given. Five of PICO-8's characters are two code
// points, an arrow or U+1F17E and U+FE0F, so an arrow brought back before a U+FE0F would read as one byte.

import { bytesOf, read } from './p8scii';
import type { Item } from './p8scii';

// A pair of lines whose byte counts multiply to more than this, and texts whose line counts do, are not paired by a
// longest common subsequence (findings 32).
const MOST = 4_000_000;

const UTF8 = new TextDecoder();

function sameBytes(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, k) => value === b[k]);
}

// The length of the UTF-8 sequence that starts at bytes[0], 0 where there is none: shortest form only, no surrogates,
// nothing over U+10FFFF.
function utf8Length(bytes: readonly number[]): number {
  const c = bytes[0], next = (k: number) => bytes[k] ?? 0, cont = (k: number) => next(k) >> 6 === 2;
  if (c >= 0xc2 && c <= 0xdf) return cont(1) ? 2 : 0;
  if (c >= 0xe0 && c <= 0xef) return cont(1) && cont(2) && !(c === 0xe0 && next(1) < 0xa0) && !(c === 0xed && next(1) > 0x9f) ? 3 : 0;
  if (c >= 0xf0 && c <= 0xf4) return cont(1) && cont(2) && cont(3) && !(c === 0xf0 && next(1) < 0x90) && !(c === 0xf4 && next(1) > 0x8f) ? 4 : 0;
  return 0;
}

// Every run of PICO-8's own characters in the line whose bytes are the UTF-8 of a character that PICO-8 holds as those
// same bytes becomes that character. Kana of PICO-8's set and binary data whose bytes happen to be such UTF-8 become it
// too: the bytes alone cannot tell them (q9c.js).
function restoreLine(line: string): string {
  const items = read(line);
  let out = '';
  for (let i = 0; i < items.length;) {
    // A character that is not PICO-8's own ends a run: its byte here is 0, which no UTF-8 sequence holds.
    const run = items.slice(i, i + 4).map(item => (item.own ? item.bytes[0] : 0));
    const length = utf8Length(run);
    if (length > 0) {
      const bytes = run.slice(0, length), char = UTF8.decode(new Uint8Array(bytes));
      if (sameBytes(bytesOf(char), bytes)) {
        out += char;
        i += length;
        continue;
      }
    }
    out += items[i].text;
    i++;
  }
  return sameBytes(bytesOf(out), items.flatMap(item => item.bytes)) ? out : line;
}

// Line by line, as a character of PICO-8's set never spans a line feed.
export function restore(text: string): string {
  return text.split('\n').map(restoreLine).join('\n');
}

// The pairs of a longest common subsequence of two lists, after the common start and end are set aside. The table of
// the lengths is one array of (n + 1) × (m + 1), at most 16 MB within the bounds.
function pairs<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): [number, number][] {
  let s = 0, ea = a.length, eb = b.length;
  while (s < ea && s < eb && same(a[s], b[s])) s++;
  while (ea > s && eb > s && same(a[ea - 1], b[eb - 1])) {
    ea--;
    eb--;
  }
  const n = ea - s, m = eb - s, out: [number, number][] = [];
  for (let i = 0; i < s; i++) out.push([i, i]);
  if (n > 0 && m > 0) {
    const width = m + 1, t = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        t[i * width + j] = same(a[s + i], b[s + j]) ? t[(i + 1) * width + j + 1] + 1 : Math.max(t[(i + 1) * width + j], t[i * width + j + 1]);
      }
    }
    for (let i = 0, j = 0; i < n && j < m;) {
      if (same(a[s + i], b[s + j])) {
        out.push([s + i, s + j]);
        i++;
        j++;
      } else if (t[(i + 1) * width + j] >= t[i * width + j + 1]) i++;
      else j++;
    }
  }
  for (let k = 0; ea + k < a.length; k++) out.push([ea + k, eb + k]);
  return out;
}

// One line: where a longest common subsequence pairs bytes of now with the bytes of a character of before that is not
// one of PICO-8's own, and that whole character lies on whole characters of now, it is written as before wrote it.
// Nothing else of before is taken: a text that now writes with a character where before had PICO-8's, as after a
// restoration by hand, stays as now has it. Nothing can be taken where before holds no such character, or where now
// holds none of PICO-8's own characters from 0x80 up, so those pairs are answered before any pairing, and no result
// changes by it. A pair of lines too long to compare, and a line whose merged text would hold other bytes, as where an
// arrow carried over comes to stand before a U+FE0F, are left as now has them.
function mergeLine(before: string, now: string): string {
  if (before === now) return now;
  const a = read(before), b = read(now);
  if (!a.some(item => item.bytes.length > 1) || !b.some(item => item.own && item.bytes[0] >= 0x80)) return now;
  const aBytes = a.flatMap(item => item.bytes), bBytes = b.flatMap(item => item.bytes);
  if (aBytes.length * bBytes.length > MOST) return now;
  // The byte of before that each byte of now is paired with, or -1.
  const toA = new Array<number>(bBytes.length).fill(-1);
  for (const [i, j] of pairs(aBytes, bBytes, (x, y) => x === y)) toA[j] = i;
  const startsA = new Map<number, Item>(), startsB = new Set<number>();
  let at = 0;
  for (const item of a) {
    startsA.set(at, item);
    at += item.bytes.length;
  }
  at = 0;
  for (const item of b) {
    startsB.add(at);
    at += item.bytes.length;
  }
  startsB.add(at);
  let out = '', j = 0, k = 0;
  while (k < b.length) {
    const i = toA[j], item = i >= 0 ? startsA.get(i) : undefined;
    const length = item?.bytes.length ?? 0;
    if (item !== undefined && length > 1 && startsB.has(j + length) && item.bytes.every((_, d) => toA[j + d] === i + d)) {
      out += item.text;
      for (const end = j + length; j < end; k++) j += b[k].bytes.length;
    } else {
      out += b[k].text;
      j += b[k].bytes.length;
      k++;
    }
  }
  return sameBytes(bytesOf(out), bBytes) ? out : now;
}

// The whole text, line by line: a line is merged with the line of the same bytes that a longest common subsequence of
// the lines pairs it with, and a run of changed lines with the run it replaced, each line with the one at its place.
// Texts too long to pair by their lines are merged each line with the one at its place.
export function merge(before: string, now: string): string {
  const a = before.split('\n'), b = now.split('\n');
  const aKeys = a.map(line => bytesOf(line).join(',')), bKeys = b.map(line => bytesOf(line).join(','));
  const out = b.slice();
  let pa = 0, pb = 0;
  const between = (ea: number, eb: number) => {
    for (let d = 0; pa + d < ea && pb + d < eb; d++) out[pb + d] = mergeLine(a[pa + d], b[pb + d]);
  };
  // Lines that all keep their bytes and their places pair whatever their count, as the common start takes them all.
  const paired = a.length * b.length > MOST && !aKeys.every((key, i) => key === bKeys[i]) ? [] : pairs(aKeys, bKeys, (x, y) => x === y);
  for (const [i, j] of [...paired, [a.length, b.length]]) {
    between(i, j);
    if (j < b.length) out[j] = mergeLine(a[i], b[j]);
    pa = i + 1;
    pb = j + 1;
  }
  return out.join('\n');
}
