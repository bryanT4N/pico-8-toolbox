// The way back from a save by PICO-8 (m7 Call 14). PICO-8 writes every byte from 0x80 up as a character of its own set,
// so a character that it holds as UTF-8, as Chinese, comes back as two to four of its own. merge takes the text before
// the save, restore the bytes alone (q9e.js, q9c.js, findings 32). Both keep the bytes of the text they are given, by
// construction: a line whose result would hold other bytes is left as given. Five of PICO-8's characters are two code
// points, an arrow or U+1F17E and U+FE0F, so an arrow brought back before a U+FE0F would read as one byte. merge pairs
// the lines by their bytes and brings back pieces, not bytes: what is left of a character cut in PICO-8's editor is
// pieces of its own and never takes a byte of the character after it (Ruling 24), and what PICO-8 left alone comes back
// wherever the editor moved or copied it (Ruling 26).

import { bytesOf, read, sameBytes } from './p8scii';
import type { Item } from './p8scii';

// The pairing of the lines of two texts sets their common start and end aside and pairs what is left, n by m lines, by
// the table of a longest common subsequence where n × m is at most this, and else by the search for the shortest edit
// script, which gives up past this many comparisons or numbers kept; so both ways are bounded by it in time and in
// memory, and a text that changed at a few places pairs whatever its length (final review, Important 1, Ruling 23).
const MOST = 4_000_000;

const UTF8 = new TextDecoder();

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

// A line of now as a line of before with the same bytes wrote it: the two are cut into the same pieces, and each piece
// that before wrote as a character outside PICO-8's set is written so. Where the cuts differ the line stays as now has
// it, and so does a character of now where before had PICO-8's, as after a restoration by hand.
function asPartner(before: string, now: string): string {
  if (before === now) return now;
  const pa = pieces(read(before)), pb = pieces(read(now));
  if (pa.length !== pb.length || pa.some((piece, k) => piece.key !== pb[k].key)) return now;
  return pb.map((piece, k) => (pa[k].char ? pa[k].text : piece.text)).join('');
}

// The characters outside PICO-8's set that the lines hold, by their bytes. Of two with the same bytes, which only a lone
// surrogate and U+FFFD have, the first.
function charactersOf(lines: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of lines) for (const piece of pieces(read(line))) if (piece.char && !out.has(piece.key)) out.set(piece.key, piece.text);
  return out;
}

// A changed line, each piece of it that is not a character outside PICO-8's set but has the bytes of one of the
// characters written as that character.
function withCharacters(line: string, characters: ReadonlyMap<string, string>): string {
  if (characters.size === 0) return line;
  return pieces(read(line)).map(piece => (piece.char ? piece.text : characters.get(piece.key) ?? piece.text)).join('');
}

// The text before the save and the text that PICO-8 saved (Ruling 26). Their lines are paired by their bytes. A paired
// line is written as its partner wrote it. A line that no pair holds but that has the bytes of a line of before, as one
// that PICO-8's editor moved or copied, is written as the first line of before with those bytes that no pair holds and
// no earlier line took, else as the first line of before with those bytes. Every other line is a changed line: the lines
// of now between two neighbouring pairs, or the start or the end of the text, replaced all the lines of before between
// them, and a piece of a changed line with the bytes of a character outside PICO-8's set that those lines hold is written
// as that character, wherever it stands. So what PICO-8 left alone comes back wherever it stands and whatever the
// pairing of the lines did, also where the pairing gives up, as in a text replaced by another, in linear time once the
// lines are paired. A sequence typed in PICO-8 with the bytes of such a character comes back as it too, which PICO-8 and
// the generated code read the same. A line whose text would hold other bytes than the line given, as where an arrow
// comes to stand before a U+FE0F, is left as given.
export function merge(before: string, now: string): string {
  if (before === now) return now;
  const a = before.split('\n'), b = now.split('\n');
  const aKeys = a.map(line => bytesOf(line).join(',')), bKeys = b.map(line => bytesOf(line).join(','));
  const paired = pairs(aKeys, bKeys, (x, y) => x === y), inPair = new Uint8Array(a.length);
  for (const [i] of paired) inPair[i] = 1;
  // The lines of before by their bytes: the first, and those that no pair holds, in their order, from taken on.
  const first = new Map<string, number>(), free = new Map<string, { lines: number[]; taken: number }>();
  aKeys.forEach((key, i) => {
    if (!first.has(key)) first.set(key, i);
    if (inPair[i]) return;
    const same = free.get(key);
    if (same === undefined) free.set(key, { lines: [i], taken: 0 });
    else same.lines.push(i);
  });
  const out = b.slice();
  let pa = 0, pb = 0;
  for (const [i, j] of [...paired, [a.length, b.length] as [number, number]]) {
    let characters: Map<string, string> | undefined;
    for (let k = pb; k < j; k++) {
      const same = free.get(bKeys[k]), at = first.get(bKeys[k]);
      if (same !== undefined && same.taken < same.lines.length) out[k] = asPartner(a[same.lines[same.taken++]], b[k]);
      else if (at !== undefined) out[k] = asPartner(a[at], b[k]);
      else out[k] = withCharacters(b[k], characters ??= charactersOf(a.slice(pa, i)));
    }
    if (j < b.length) out[j] = asPartner(a[i], b[j]);
    pa = i + 1;
    pb = j + 1;
  }
  return out.map((line, k) => (line === b[k] || sameBytes(bytesOf(line), bytesOf(b[k])) ? line : b[k])).join('\n');
}
