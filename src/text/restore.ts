// The way back from a save by PICO-8 (m7 Call 14). PICO-8 writes every byte from 0x80 up as a character of its own set,
// so a character that it holds as UTF-8, as Chinese, comes back as two to four of its own. merge takes the text before
// the save, restore the bytes alone (q9e.js, q9c.js, findings 32). Both keep the bytes of the text they are given, by
// construction: a line whose result would hold other bytes is left as given. Five of PICO-8's characters are two code
// points, an arrow or U+1F17E and U+FE0F, so an arrow brought back before a U+FE0F would read as one byte. merge pairs
// characters, not bytes: a byte of a character taken out in PICO-8's editor can equal the first byte of the character
// after it, and paired with it would leave that character as PICO-8 wrote it (Ruling 24).

import { bytesOf, read } from './p8scii';
import type { Item } from './p8scii';

// The pairing of two lists sets their common start and end aside and pairs what is left between them, n by m items, by
// the table of a longest common subsequence where n × m is at most this, and else by the search for the shortest edit
// script, which gives up past this many comparisons or numbers kept; so both ways are bounded by it in time and in
// memory, and a list that changed at a few places pairs whatever its length (final review, Important 1, Ruling 23).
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

// A piece of a text: its text and its bytes, key those bytes as one string; char: it is one character outside
// PICO-8's set.
interface Piece { text: string; bytes: number[]; key: string; char: boolean }

// The pieces of a text, the cut that restore and merge both walk (Ruling 24): each character that is not one of
// PICO-8's own from 0x80 up is a piece, and a run of PICO-8's own from 0x80 up is cut into the UTF-8 sequences that its
// bytes form, one byte where they form none. So a character that PICO-8 rewrote is one piece with the bytes of the
// character that it was, and what is left of one that was cut in PICO-8's editor is pieces of its own.
function pieces(items: readonly Item[]): Piece[] {
  const high = (item: Item | undefined) => item !== undefined && item.own && item.bytes[0] >= 0x80;
  const out: Piece[] = [];
  for (let i = 0; i < items.length;) {
    // Any other character ends a run: its byte here is 0, which no UTF-8 sequence holds.
    const run = high(items[i]) ? items.slice(i, i + 4).map(item => (high(item) ? item.bytes[0] : 0)) : undefined;
    const length = run === undefined ? 1 : utf8Length(run) || 1;
    const part = items.slice(i, i + length), bytes = part.flatMap(item => item.bytes);
    out.push({ text: part.map(item => item.text).join(''), bytes, key: bytes.join(','), char: run === undefined && bytes.length > 1 });
    i += length;
  }
  return out;
}

// Every piece of PICO-8's own characters whose bytes are the UTF-8 of a character that PICO-8 holds as those same bytes
// becomes that character. Kana of PICO-8's set and binary data whose bytes happen to be such UTF-8 become it too: the
// bytes alone cannot tell them (q9c.js).
function restoreLine(line: string): string {
  const items = read(line);
  const out = pieces(items).map(piece => {
    if (piece.char || piece.bytes.length === 1) return piece.text;
    const char = UTF8.decode(new Uint8Array(piece.bytes));
    return sameBytes(bytesOf(char), piece.bytes) ? char : piece.text;
  }).join('');
  return sameBytes(bytesOf(out), items.flatMap(item => item.bytes)) ? out : line;
}

// Line by line, as a character of PICO-8's set never spans a line feed.
export function restore(text: string): string {
  return text.split('\n').map(restoreLine).join('\n');
}

// The pairs of a longest common subsequence of n items of a and m items of b from s, by its table of lengths, one array
// of (n + 1) × (m + 1) numbers.
function table<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean, s: number, n: number, m: number): [number, number][] {
  const width = m + 1, t = new Uint32Array((n + 1) * width), out: [number, number][] = [];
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
  return out;
}

// The x at which round d of the search starts on diagonal k = 2i - d, from the furthest points of round d - 1 (last,
// whose index i - 1 is diagonal k - 1 and index i diagonal k + 1): right, one step along a from k - 1, and down, one
// step along b from k + 1, each -1 where it would leave the lists or its diagonal was not reached.
function steps(last: Int32Array, d: number, i: number, n: number, m: number): { right: number; down: number } {
  const k = 2 * i - d, from = (index: number) => (index >= 0 && index < d ? last[index] : -1);
  const left = from(i - 1), above = from(i);
  return { right: left >= 0 && left < n ? left + 1 : -1, down: above >= 0 && above - (k + 1) < m ? above : -1 };
}

// The pairs of a shortest edit script of n items of a and m items of b from s, by the greedy search of Myers ("An O(ND)
// Difference Algorithm and Its Variations", 1986, figure 2): round d keeps, for each diagonal k = x - y from -d to d of
// the parity of d, the furthest x that d changes reach on it, -1 where none does, and the pairs are the snakes of the
// way back from the end. None once it has called same more than MOST times or would keep more than MOST numbers.
function searched<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean, s: number, n: number, m: number): [number, number][] {
  const rounds: Int32Array[] = [];
  let calls = 0, kept = 0;
  for (let d = 0; ; d++) {
    kept += d + 1;
    if (kept > MOST) return [];
    const furthest = new Int32Array(d + 1).fill(-1);
    rounds.push(furthest);
    for (let i = 0; i <= d; i++) {
      const k = 2 * i - d, step = d === 0 ? { right: -1, down: 0 } : steps(rounds[d - 1], d, i, n, m);
      let x = Math.max(step.right, step.down);
      if (x < 0) continue;
      let y = x - k;
      while (x < n && y < m) {
        if (++calls > MOST) return [];
        if (!same(a[s + x], b[s + y])) break;
        x++;
        y++;
      }
      furthest[i] = x;
      if (x === n && y === m) return wayBack(rounds, s, n, m);
    }
  }
}

// The way back of searched from the end: in each round, the snake on the diagonal walked, then the step that led to it,
// down where it reaches as far as right does, as figure 2 takes it.
function wayBack(rounds: readonly Int32Array[], s: number, n: number, m: number): [number, number][] {
  const out: [number, number][] = [];
  let x = n, y = m;
  for (let d = rounds.length - 1; d > 0; d--) {
    const k = x - y, i = (k + d) / 2, last = rounds[d - 1], { right, down } = steps(last, d, i, n, m);
    const fromAbove = down >= right;
    for (const begin = fromAbove ? down : right; x > begin;) {
      x--;
      y--;
      out.push([s + x, s + y]);
    }
    x = fromAbove ? last[i] : last[i - 1];
    y = x - (fromAbove ? k + 1 : k - 1);
  }
  while (x > 0) {
    x--;
    y--;
    out.push([s + x, s + y]);
  }
  return out.reverse();
}

// The pairs of two lists. Their common start and end are set aside; what is left between them is paired by the table
// where its two lengths multiply to at most MOST, and else by the search, which pairs nothing of it once it is over MOST.
function pairs<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): [number, number][] {
  let s = 0, ea = a.length, eb = b.length;
  while (s < ea && s < eb && same(a[s], b[s])) s++;
  while (ea > s && eb > s && same(a[ea - 1], b[eb - 1])) {
    ea--;
    eb--;
  }
  const n = ea - s, m = eb - s, out: [number, number][] = [];
  for (let i = 0; i < s; i++) out.push([i, i]);
  const between = n === 0 || m === 0 ? [] : n * m <= MOST ? table(a, b, same, s, n, m) : searched(a, b, same, s, n, m);
  for (const pair of between) out.push(pair);
  for (let k = 0; ea + k < a.length; k++) out.push([ea + k, eb + k]);
  return out;
}

// Lines of now against the text of before that they stand for, one line or a run of lines joined by line feeds (Rulings
// 24 and 25): where the pieces of the two are paired, a piece paired with a character of before outside PICO-8's set is
// written as before wrote it. Characters are paired, not bytes, as the head of this file says. A line feed is a piece
// of its own, so the lines stay those of now, and a line cut in two or two lines joined pair as one text. Nothing else
// of before is taken: a text that now writes with a character where before had PICO-8's, as after a restoration by
// hand, stays as now has it. Nothing can be taken where before holds no character outside PICO-8's set, or where now
// holds none of PICO-8's own characters from 0x80 up, so those are answered before any pairing, and no result changes
// by it. A line whose merged text would hold other bytes than the line given, as where an arrow carried over comes to
// stand before a U+FE0F, is left as given.
function mergeLines(before: string, nowLines: readonly string[]): string[] {
  const now = nowLines.join('\n');
  if (before === now) return [...nowLines];
  const a = read(before), b = read(now);
  if (!a.some(item => item.bytes.length > 1) || !b.some(item => item.own && item.bytes[0] >= 0x80)) return [...nowLines];
  const pa = pieces(a), pb = pieces(b), out = pb.map(piece => piece.text);
  for (const [i, j] of pairs(pa.map(piece => piece.key), pb.map(piece => piece.key), (x, y) => x === y)) if (pa[i].char) out[j] = pa[i].text;
  return out.join('').split('\n').map((line, k) => (sameBytes(bytesOf(line), bytesOf(nowLines[k])) ? line : nowLines[k]));
}

// The whole text: a line is merged with the line of the same bytes that the pairing of the lines pairs it with, and a run
// of changed lines between two such pairs, as one text, with the run of before that it replaced, so that a line cut in
// two, two lines joined, and a line changed beside one that was put in or taken out pair by their characters all the
// same (Ruling 25). Lines of a run whose pairing gives up, as in a text replaced by another, stay as now has them.
export function merge(before: string, now: string): string {
  if (before === now) return now;
  const a = before.split('\n'), b = now.split('\n');
  const aKeys = a.map(line => bytesOf(line).join(',')), bKeys = b.map(line => bytesOf(line).join(','));
  const out = b.slice();
  let pa = 0, pb = 0;
  const run = (ea: number, eb: number) => {
    if (ea > pa && eb > pb) mergeLines(a.slice(pa, ea).join('\n'), b.slice(pb, eb)).forEach((line, d) => { out[pb + d] = line; });
  };
  for (const [i, j] of [...pairs(aKeys, bKeys, (x, y) => x === y), [a.length, b.length]]) {
    run(i, j);
    if (j < b.length) out[j] = mergeLines(a[i], [b[j]])[0];
    pa = i + 1;
    pb = j + 1;
  }
  return out.join('\n');
}
