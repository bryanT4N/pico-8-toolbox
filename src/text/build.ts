// The stream of glyphs and the code that draws text from it (m7 Call 4), a port of build of the prototype v3.js.
// - A glyph starts with a cell: a blank native character as wide as the glyph's advance and as high as the font's
//   line. PICO-8 wraps, delays and fills a character at a time, and the cell is the character it meets for the whole
//   glyph. The cursor is at the top left of the font's line before a glyph and after it.
// - Several fonts. \^f and a font's code, a digit from 1 to 9 that the font keeps for as long as the cart has it,
//   chooses the font for what follows in a text; \^f0 chooses PICO-8's own. A text starts in the first font. A font
//   draws every character it has a glyph for, PICO-8's own letters, digits and symbols included; what it lacks is
//   PICO-8's if PICO-8 has it. Fonts stand on one baseline, and the one drawn whose baseline lies lowest in its
//   line has its top at the text's y. In the generated code a font is a number from 1 up in the order of that depth,
//   so the greatest number drawn is that font, and one string leads from a code to the number. Where the cursor goes
//   from one font's line to another's it moves up before it moves down: print returns the largest y the cursor
//   reached, and the other order reaches under the line that follows when it leaves a font far taller than the next.
// - A text is the font's if it holds a character that only a font draws, a kana of PICO-8's set that a font has
//   (TRIGGER), or a font code. Any other text is handed to PICO-8 as it came.
// - styled: what PICO-8 does with a character at a time also holds for glyphs: delay, underline, solid background,
//   invert, outline. The pieces are then windows of 8 by 8 over the font's band, so that PICO-8's own invert fills
//   the band and leaves the ink out; the cell takes the background; print repeats after each glyph the codes that
//   the glyph switched off. scaled, a styled code that also holds for wide, tall and pinball print: print doubles the
//   moves of what it hands on where the text scales it (SCALED).
// - print is set by rawset, which PICO-8-LS does not take for a definition of the cart: in the developer's code the hover,
//   the arguments and Go to Definition of print stay those of PICO-8's own.
// The stops below cannot be met by a font that readFont gives (m7 Call 4): a glyph that advances by less than 1 or more
// than 16 counts as lacking, ink outside a glyph's cell is cut, and a line is 16 rows at most.
import { cell, PixelFont } from './font';
import type { TextCode } from './forms';
import { read, sameBytes, TEXT } from './p8scii';
import { decode, encode } from './rangeCoder';

// chars: the characters wanted of the font, each one code point or one of PICO-8's own; code: from 1 to 9, each once.
export interface FontChars { font: PixelFont; chars: readonly string[]; code: number }
// text: the stream and the code that reads it. For each font in the order given: its count of glyphs, the characters wanted
// of it that it has no glyph for in the order wanted, and its share of the stream, the bytes by which the stream grew over
// its glyphs; the shares add up to the stream.
export interface Built { text: TextCode; glyphs: number[]; missing: string[][]; shares: number[] }

const PARAM = '0123456789abcdefghijklmnopqrstuvwxyz';
function p(n: number): string {
  if (!(n >= 0 && n <= 35)) throw new Error(`no parameter for ${n}`);
  return PARAM[n];
}

// The shortest text of a cursor move, empty for none.
function move(dx: number, dy: number): string {
  let s = '';
  while (dx || dy) {
    const x = Math.max(-16, Math.min(19, dx)), y = Math.max(-16, Math.min(19, dy));
    s += y === 0 ? `\\-${p(x + 16)}` : x === 0 ? `\\|${p(y + 16)}` : `\\+${p(x + 16)}${p(y + 16)}`;
    dx -= x;
    dy -= y;
  }
  return s;
}

// A move as a move across and then one down, which the scaled code doubles each on its own.
const axes = (dx: number, dy: number) => move(dx, 0) + move(0, dy);

const UTF8 = new TextEncoder();
// The bytes PICO-8 holds for a character, as one number: one of its own from 16 up is its byte, any other character
// its UTF-8. One of its own under 16 is a control code, which print never looks up.
function keyOf(ch: string): number {
  const items = read(ch);
  const bytes = items.length === 1 && items[0].own && items[0].bytes[0] >= 16 ? items[0].bytes : [...UTF8.encode(ch)];
  return bytes.reduce((k, b) => k * 256 + b, 0);
}

function keyBytes(key: number): number[] {
  const bytes: number[] = [];
  for (let k = key; k > 0; k = Math.floor(k / 256)) bytes.unshift(k % 256);
  return bytes;
}

// The characters of PICO-8's own set that make a text the font's: its kana. Its corner brackets, comma, full stop, sound
// marks and ellipsis do not, so that an English text with … stays PICO-8's; in a text of the font they are the font's as
// any other character (m7 review F8).
const TRIGGER = (b: number) => b >= 154 && b <= 253;
// A styled glyph's string starts with HEAD bytes that draw the cell; its blank is the bytes BLANK.
const HEAD = 24, BLANK = [10, 13];

interface Band { kind: 'P' | 'E'; d: number; left: number; top: number; bottom: number }
interface Coded { ch: string; key: number; rows: number[] }
interface Group { advance: number; keyBytes: number; trigger: boolean; ink: boolean; list: Coded[] }
interface Measure { nat: number; height: number; top0: number; band: Band; groups: Map<string, Group>; missing: string[] }
interface Box { advance: number; keyBytes: number; trigger: boolean; ink: boolean; w: number; h: number; x0: number; y0: number }
interface Pieces {
  oc: number; mask: number; t0: number; t1: number; tx: number; r0: number; r1: number; ry: number;
  first: string; gap: string; mid: string; post: string;
}
interface GlyphClass extends Box, Pieces { pre: string; glyphs: Coded[] }
type FontSet = Measure & { classes: GlyphClass[] };
interface Placed { code: number; id: number; set: FontSet }
type StreamClass = GlyphClass & { font: number };
interface Around { before: string[]; after: string[] }

// The lines of a font and, styled, its band: what a solid background and an invert fill for a glyph.
// A line has `height` rows, 8 at least, which the windows of the styled form need and the plain form shares, so that
// a text keeps its lines when it takes a style; the font's cell starts top0 rows under the line's top and PICO-8's own
// characters stand nat rows under it. A glyph that advances by less than 1 or more than 16 is left out, as one the
// font lacks. The band is PICO-8's own where the font leaves room for it: the cell and one more column on its left
// (kind P), with one more row under it (d = 1) or over it (d = 0) on the side where fewer glyphs have ink in the cell's
// outer row. A font that is 16 wide or high, or whose glyphs mostly reach their last column, gets the cell alone
// (kind E), so that no glyph's fill covers the ink of the one before.
function measure(font: PixelFont, chars: readonly string[]): Measure {
  const ascent = Math.max(font.ascent, 5), nat = ascent - 5, height = ascent + Math.max(font.descent, 1, 8 - ascent), top0 = ascent - font.ascent;
  const groups = new Map<string, Group>(), missing: string[] = [], keys = new Set<number>();
  let inked = 0, lastCol = 0, row0 = 0, lastRow = 0, widest = 0;
  for (const ch of new Set(chars)) {
    const glyph = font.glyph(ch.codePointAt(0) ?? -1);
    if (!glyph) {
      missing.push(ch);
      continue;
    }
    const c = cell(font, glyph), key = keyOf(ch), bytes = keyBytes(key);
    if (c.width < 1 || c.width > 16) {
      missing.push(ch);
      continue;
    }
    // A character that PICO-8 holds as the bytes of one before it (A and U+1D622) is drawn by that one's glyph, and
    // U+0000 is a control code that no glyph draws; a key of 0, or a key coded twice in a class, breaks the stream.
    if (key === 0 || keys.has(key)) continue;
    keys.add(key);
    const ink = c.rows.some(b => b !== 0), trigger = bytes.length === 1 && TRIGGER(bytes[0]);
    const id = [bytes.length, trigger ? 1 : 0, ink ? 1 : 0, String(c.width).padStart(2, '0')].join(' ');
    let group = groups.get(id);
    if (!group) groups.set(id, group = { advance: c.width, keyBytes: bytes.length, trigger, ink, list: [] });
    group.list.push({ ch, key, rows: c.rows });
    widest = Math.max(widest, c.width);
    if (ink) {
      inked++;
      if (c.rows.some(b => (b >>> (c.width - 1)) & 1)) lastCol++;
      if (top0 === 0 && c.rows[0]) row0++;
      if (c.rows[height - 1 - top0]) lastRow++;
    }
  }
  const d = row0 > lastRow ? 0 : 1;
  const band: Band = height <= 15 && widest <= 15 && lastCol * 2 <= inked
    ? { kind: 'P', d, left: 1, top: d - 1, bottom: d - 1 + height }
    : { kind: 'E', d: 0, left: 0, top: 0, bottom: height - 1 };
  return { nat, height, top0, band, groups, missing };
}

// Where the pieces of a class go, from the cell's end on the line's top and back to it. Plain: against the right
// and the bottom of the ink box, so that the cursor never passes the cell. Styled: windows over the band, the last
// of a row and of a column set against the band's end; a window wider than the band has the bits before the band
// set in the copy that is drawn inverted, so that nothing is filled there. Scaled, the moves go across and down apart.
function pieces(c: Box, m: Measure, styled: boolean, scaled: boolean): Pieces {
  const { advance, x0, y0, w, h } = c;
  let lefts: number[], tops: number[], oc = 46, mask = 0;   // lefts in columns of the cell, tops in rows of the line
  if (!styled) {
    if (!c.ink) return { oc, mask, t0: 16, t1: 16, tx: -8, r0: 1, r1: 0, ry: 8, first: '', gap: '', mid: '', post: '' };
    const cols = Math.ceil(w / 8), rws = Math.ceil(h / 8);
    lefts = Array.from({ length: cols }, (_, i) => x0 + w - 8 * cols + 8 * i);
    tops = Array.from({ length: rws }, (_, j) => m.top0 + y0 + h - 8 * rws + 8 * j);
  } else {
    const B = m.band, left = -B.left, right = advance - 1, bw = right - left + 1, bh = B.bottom - B.top + 1;
    if (x0 < 0 || x0 + w > advance) throw new Error('ink outside the cell');
    if (bw > 16 || bh > 16) throw new Error('a band over 16 does not fit');
    if (B.kind === 'P' && bw === 9 && bh === 9 && m.top0 + y0 > B.top) {
      lefts = [0];   // one padded one-off character is the whole band
      tops = [B.top + 1];
      oc = 44;
    } else {
      lefts = bw <= 8 ? [right - 7] : [left, right - 7];
      tops = bh <= 8 ? [B.bottom - 7] : [B.top, B.bottom - 7];
      if (bw < 8) mask = (1 << (8 - bw)) - 1;
    }
  }
  const shifts = lefts.map(l => 16 - (l - x0)), rows = tops.map(t => t - m.top0 - y0 + 1);
  const gapX = lefts.length > 1 ? lefts[1] - lefts[0] - 8 : 0, endX = lefts[lefts.length - 1] + 8 + gapX;
  const stepY = tops.length > 1 ? tops[1] - tops[0] : 8, go = scaled ? axes : move;
  return {
    oc, mask, t0: shifts[0], t1: shifts[shifts.length - 1], tx: shifts.length > 1 ? shifts[1] - shifts[0] : -8,
    r0: rows[0], r1: rows[rows.length - 1], ry: stepY,
    first: go(lefts[0] - advance, tops[0]), gap: go(gapX, 0),
    mid: tops.length > 1 ? go(lefts[0] - endX, stepY) : '', post: go(advance - endX, -tops[tops.length - 1]),
  };
}

// What draws the cell. Styled, it is HEAD bytes whatever the font: invert and underline off, the way to the cell's
// row or the border off, the blank, the way back or the border on, background and delay off. The way to the row is a \+
// that goes down alone, which sc of the scaled code takes as a move down.
function head(advance: number, m: Measure, styled: boolean): string {
  const blank = `\\^x${p(advance)} \\^x4`;
  if (!styled) return blank;
  const B = m.band, [before, after] = B.kind === 'E' ? ['\\^-b', '\\^b'] : [`\\+g${p(16 + B.d)}`, `\\|${p(16 - B.d)}`];
  return `\\^-i\\^-u${before}${blank}${after}\\^-#\\^d0`;
}

// A class is the glyphs of one length of key, one advance, with or without ink, that do or do not make a text the
// font's, cut to the box that holds the ink of all of them; its glyphs are sorted by key.
function classesOf(font: PixelFont, chars: readonly string[], styled: boolean, scaled: boolean): FontSet {
  const m = measure(font, chars);
  const classes: GlyphClass[] = [];
  for (const [, group] of [...m.groups].sort((a, b) => a[0] < b[0] ? -1 : 1)) {
    const { advance, list } = group;
    let x0 = 99, x1 = -1, y0 = 99, y1 = -1;
    for (const g of list) {
      g.rows.forEach((bits, r) => {
        if (!bits) return;
        y0 = Math.min(y0, r);
        y1 = Math.max(y1, r);
        for (let x = 0; x < 32; x++) {
          if (bits >>> x & 1) {
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
          }
        }
      });
    }
    if (x1 < 0) x0 = y0 = x1 = y1 = 0;
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w > 16 || h > 16) throw new Error(`a box of ${w} by ${h} does not fit`);
    if (advance > 35) throw new Error(`an advance of ${advance} does not fit`);
    const box: Box = { advance, keyBytes: group.keyBytes, trigger: group.trigger, ink: group.ink, w, h, x0, y0 };
    list.sort((a, b) => a.key - b.key);
    classes.push({
      ...box, ...pieces(box, m, styled, scaled), pre: head(advance, m, styled),
      glyphs: list.map(g => ({ ch: g.ch, key: g.key, rows: g.rows.slice(y0, y1 + 1).map(b => (b >>> x0) & ((1 << w) - 1)) })),
    });
  }
  return { ...m, classes };
}

// What stands before and after one of PICO-8's own characters in a text of the font: the way down to the baseline
// and back. Styled there are thirteen of each. Twelve are for a character 4 wide and one 8 wide: plain, under a
// solid background and inverted, then the same six under an underline. Under a background a blank on the band's
// row takes the fill and the character is drawn without one. Inverted, a blank gives the line its height and takes
// the background, inverted blanks fill the band's rows over and under the character's own box, and the character
// is inverted at a height that ends with the band. An underline hangs under a character by the character's height,
// 8 at most, so an underlined character is drawn at the height that puts the line right under the band, and the
// blanks are drawn without it. The first blank is the one a delay holds: the rest and the character follow without
// one, and print repeats the text's codes after the character. The thirteenth pair stands around the blank that
// underlines a glyph. Scaled, the moves go across and down apart.
function around(m: Measure, styled: boolean, scaled: boolean): Around {
  const down = move(0, m.nat), up = move(0, -m.nat), go = scaled ? axes : move;
  if (!styled) return { before: [down], after: [up] };
  const B = m.band, exact = B.kind === 'E', on = exact ? '\\^-b' : '', off = exact ? '\\^b' : '', pad = exact ? 0 : 1;
  const line = `\\^y${p(m.height)}`, hc = Math.min(8, B.bottom - m.nat + 1), low = `\\^y${p(hc)}`;
  if (hc < 6) throw new Error(`PICO-8's characters do not fit the band: ${hc} rows`);
  // Inverted blanks w wide, the cursor starting w right of the band's left on `row`: a blank on row r of height h
  // fills r - pad to r + h - 1. Over the character they fill from the band's top to the row over the character's
  // own; under it, where the band goes on past the character's box, from the box's rows without ink to the band's
  // bottom.
  const blanks = (rows: [number, number][], w: number, blank: string, row: number): [string, number] => {
    let s = '';
    for (const [r, h] of rows) {
      s += `\\^y${p(h)}${go(-w, r - row)}${blank}`;
      row = r;
    }
    return [s, row];
  };
  const over: [number, number][] = [], under0: [number, number][] = [];
  if (m.nat - pad > B.top) {
    const r = B.top + pad, h = Math.min(8, m.nat - r);
    over.push([r, h]);
    if (r + h < m.nat - pad) over.push([m.nat - 8, 8]);
  }
  if (m.nat + hc <= B.bottom) {
    const r = m.nat + 6 + pad;
    under0.push([r, B.bottom - r + 1]);
  }
  const make = (under: boolean): Around => {
    const u0 = under ? '\\^-u' : '', u1 = under ? low + '\\^u' : '', u2 = under ? line : '';
    const before: string[] = [], after: string[] = [];
    for (const wide of [false, true]) {
      const w = wide ? 8 : 4, blank = wide ? '\\^x8 \\^x4' : ' ';
      before.push(under ? `${u0}${blank}\\^d0${go(-w, m.nat)}${u1}` : down);
      after.push(u2 + up);
    }
    for (const wide of [false, true]) {
      const w = wide ? 8 : 4, blank = wide ? '\\^x8 \\^x4' : ' ';
      // Without the border PICO-8 underlines a character 8 wide one column to the right, so such a character, which
      // has no fill of its own here, is drawn with the border back on.
      const edge = under && wide;
      before.push(`${u0}${on}${move(0, B.d)}${blank}\\^d0${go(-w, m.nat - B.d)}\\^-#${edge ? off : ''}${u1}`);
      after.push(`${u2}\\^#${edge ? '' : off}${up}`);
    }
    for (const wide of [false, true]) {
      const w = wide ? 8 : 4, blank = wide ? '\\^x8 \\^x4' : ' ';
      const [above, row] = blanks(over, w, blank, B.d);
      const [below, last] = blanks(under0, w, blank, m.nat);
      // An inverted character keeps the border off, or its fill would pass the band. Where the band is the cell alone,
      // the line under a character 8 wide is therefore drawn after it, under a blank with the border on and nothing
      // else switched on; print repeats the text's codes after the character.
      const apart = under && wide && exact;
      before.push(`${u0}${on}${move(0, B.d)}\\^-i${blank}\\^d0\\^i${above}${low}${go(-w, m.nat - row)}${under && !apart ? '\\^u' : ''}`);
      after.push(apart ? `${below}\\^-i\\^-#${off}${go(-w, m.nat - last)}\\^u${blank}\\^-u${line}${up}`
        : `${under && below ? '\\^-u' : ''}${below}${under && below ? '\\^u' : ''}${line}${off}${move(0, -last)}`);
    }
    return { before, after };
  };
  const a = make(false), b = make(true);
  return { before: [...a.before, ...b.before, `${down}${low}\\^u`], after: [...a.after, ...b.after, `\\^x4\\^-u${line}${up}`] };
}

// Where a key of one byte is also the first byte of longer keys (kana of PICO-8's set beside kanji), the short key
// is tried when the long one is not there, before anything is left out.
function needsFallback(classes: readonly StreamClass[]): boolean {
  const lead = new Set(classes.filter(c => c.keyBytes > 1).flatMap(c => c.glyphs.map(g => Math.floor(g.key / 256 ** (c.keyBytes - 1)))));
  return classes.some(c => c.keyBytes === 1 && c.glyphs.some(g => lead.has(g.key)));
}

// A font's id is its place among the fonts by how far PICO-8's own characters stand under the top of its line, from 1 on.
function idsOf(fonts: readonly PixelFont[]): number[] {
  const byDepth = [...fonts.keys()].sort((a, b) => Math.max(fonts[a].ascent, 5) - Math.max(fonts[b].ascent, 5));
  return fonts.map((_, k) => byDepth.indexOf(k) + 1);
}

// A power of two as the split list holds it: a whole number, or a hex fraction that PICO-8 reads exactly.
const hex = (v: number) => Number.isInteger(v) ? String(v) : '0x.' + Math.round(v * 65536).toString(16).padStart(4, '0');
// A class in the list the code splits: its box and count of glyphs, the bit over its last column in the word of the
// row above, the first shift of a key's bytes, the shifts, rows and steps of its pieces, the command of its one-off
// characters, its cell and moves, a half on its keys' length where they make a text the font's, the mask of its
// inverted copy, and its font's id where there are several.
const row = (c: StreamClass, id: number | undefined) => [c.w, c.h, c.glyphs.length, hex(2 ** (c.w + 3 - 16)), 24 - 8 * c.keyBytes, c.t0, c.t1, c.tx,
  c.r0, c.r1, c.ry, c.oc, c.pre + c.first, c.gap, c.mid, c.post, c.trigger ? '.5' : 0, c.mask, ...(id === undefined ? [] : [id])].join(',');
// That list as it stands in the code, and the count of its values for each class.
const LIST = /^local q=split"([^"\n]*)"\nfor i=1,#q,(18|19) do\n/m;
// PICO-8 counts the bytes of a string in a number, which ends at 32,767. The code of a stream that is longer than that lets the
// bytes go that it has read each time that it has read as many as this.
const LONG_STREAM = 32767, READ_BYTES = 30000;
// The most glyphs of a code that are read. PICO-8 counts the glyphs of a class in a number, which ends at 32,767, and its
// 2 MiB of memory, at some 100 bytes a glyph (findings 13), hold fewer than that in all.
const MOST_GLYPHS = 32767;
const CHARACTERS = new TextDecoder('utf-8', { ignoreBOM: true });

// The keys of the glyphs of each class that the list of a code names, with the id of the class's font, which only the list of
// a code of several fonts names. Undefined where the list or the stream is seen to be damaged, or the two not to belong
// together.
function classesIn(text: TextCode): { id: number | undefined; keys: number[] }[] | undefined {
  const list = LIST.exec(text.after);
  if (list === null) return undefined;
  const values = list[1].split(',').map(Number), each = Number(list[2]);
  const classes: { w: number; h: number; count: number; id: number | undefined }[] = [];
  const isCount = (value: number, most: number) => Number.isInteger(value) && value >= 1 && value <= most;
  let left = MOST_GLYPHS;
  for (let i = 0; i < values.length; i += each) {
    const [w, h, count] = values.slice(i, i + 3);
    if (!isCount(w, 16) || !isCount(h, 16) || !isCount(count, left)) return undefined;
    left -= count;
    classes.push({ w, h, count, id: each === 19 ? values[i + 18] : undefined });
  }
  return decode(text.stream, classes)?.map((keys, k) => ({ id: classes[k].id, keys }));
}

// The character of a key: PICO-8's own of one byte, or one outside its set; undefined where the bytes are no character's.
function charOf(key: number): string | undefined {
  const bytes = keyBytes(key);
  if (bytes.length === 1) return TEXT[bytes[0]];
  const char = CHARACTERS.decode(Uint8Array.from(bytes)), items = read(char);
  return items.length === 1 && sameBytes(items[0].bytes, bytes) ? char : undefined;
}

// The characters outside PICO-8's set that have a glyph in the stream, so that the restoration knows them from the generated
// file alone, as after a clone on another computer (m7 flow Call 8). None where the code is damaged: wrong bits read as
// characters too, and the restoration would turn a developer's kana into those.
export function heldBy(text: TextCode): Set<string> {
  const outside = classesIn(text)?.flatMap(({ keys }) => keys).filter(key => key > 255) ?? [];
  return new Set(outside.map(charOf).filter(char => char !== undefined));
}

// The characters, PICO-8's own among them, that a code draws from any font; none where the code is damaged.
export function drawnBy(text: TextCode): string[] {
  const keys = classesIn(text)?.flatMap(({ keys }) => keys) ?? [];
  return keys.map(charOf).filter(char => char !== undefined);
}

// The characters, PICO-8's own among them, that a code draws from each of the fonts that it was built of, in the order in
// which build took them: what the code was made for, as far as its fonts had it (m7 flow Call 6). Undefined where the code
// is damaged or of one font and not of several, or the other way round.
export function drawnFrom(text: TextCode, fonts: readonly PixelFont[]): string[][] | undefined {
  const classes = classesIn(text), ids = idsOf(fonts);
  if (classes === undefined || classes.some(({ id }) => (id === undefined) !== (fonts.length === 1))) return undefined;
  return ids.map(id => classes.filter(c => c.id === undefined || c.id === id).flatMap(({ keys }) => keys.map(charOf).filter(char => char !== undefined)));
}

// The parameters after each control code and each command of \^, as PICO-8 0.2.7 reads them, as one string: the
// character at a code's number plus one, or at a command's character code plus one, is the count as a character
// from '0' ('@' is 16, 'z' the rest of the text). A count under '0' marks a code that print repeats after each
// glyph: '/' none, '.' one, ',' three parameters. print holds such a code in w by its letter, and \^- and a letter clears
// that letter, read as the code's last byte, which is the - itself where a text is cut right after \^-. The scaled code
// marks wide, tall and pinball print so too, and print holds them in w as it holds the styles.
const CODES: Record<string, string> = { 0: 'z', 1: '2', 2: '1', 3: '1', 4: '1', 5: '2', 11: '2', 12: '1' };
const COMMANDS: Record<string, string> = { c: '1', d: '1', f: '1', j: '2', r: '1', s: '1', x: '1', y: '1', '-': '1', o: '3', '.': '8', ',': '8', ':': '@', ';': '@', '@': 'z', '!': 'z' };
const REPEATED: Record<string, string> = { 2: '.', d: '.', x: '.', '-': '.', o: ',', u: '/', i: '/', '#': '/', b: '/' };
function params(styled: boolean, scaled: boolean): string {
  const t = new Array<string>(123).fill('0');
  const set = (k: string, v: string) => { t[/^\d+$/.test(k) ? Number(k) : k.charCodeAt(0)] = v; };
  for (const [k, v] of Object.entries(CODES)) set(k, v);
  for (const [k, v] of Object.entries(COMMANDS)) set(k, v);
  if (styled) for (const [k, v] of Object.entries(REPEATED)) set(k, v);
  if (scaled) for (const k of 'wtp') set(k, '/');
  return t.join('');
}

// Wide, tall and pinball print (m7 review F7). PICO-8 scales what it draws and never a move (findings 62), so sc of the
// scaled code makes each move of what print hands on twice where the text scales it, by the scale m: bit 1 doubles a move
// across, bit 2 a move down. A text is doubled across while wide or pinball is on and down while tall or pinball is on, and
// pinball is a mode of its own, which \^-w and \^-t leave on and \^-p alone turns off (findings 62); print reads m from the
// codes that w holds as on. Only the codes of the text count.
// Glyphs drawn at one height stand on one baseline, the plain one or the plain one doubled from the text's top: a font's
// line lies where it lies in the plain text, twice as far from the top while the text is doubled down. Where a code
// doubles the text down or ends that, print goes from the font's line to that of the font Z at the height before, which is
// the text's top where Z is the deepest font drawn, and back at the height after. Z is at first the font that a text starts
// in; where a text that changes its height has another deepest font, print sets Z to that one and goes back to read the
// text again, and does not call print, which a cart may have made a function of its own around this one.
// SPANS: for each control code from 1 to 5, 4 times the bytes it takes with its parameters plus the bit of m that doubles
// it, the head's \+ going down alone; a one-off character is 40, its 10 bytes doubled by none.
const SPANS = '"\\12\\8\\9\\10\\14"';
const SCALED = `local function sc(k,m)
 if (m<1) return k
 local o,i,c="",1,ord(k)
 while c do
  local v=c==6 and (ord(k,i+1)|2)==46 and 40 or ord(${SPANS},c) or 4
  local t=sub(k,i,i+v\\4-1)
  o..=t
  if ((m&v)>0) o..=t
  i+=v\\4
  c=ord(k,i)
 end
 return o
end
`;
// The way from the line of font b to that of font a at the scale m, of the scaled code of several fonts.
const LINES = 'local function L(a,b,m) return sc(Q[a][1]..P[b][1],m) end\n';

// fonts: in the order of their ids, which count from 1; id0 is the font a text starts in. classes: those of all fonts
// in the stream's order, each with its font's id. length: that of the stream. S: styled; D: scaled, which is styled too. The
// code is given in two parts, before and after the Lua that declares the decoder's state and gives d the stream, which each
// form writes in its own way (forms.ts).
function runtime(fonts: readonly Placed[], classes: readonly StreamClass[], id0: number, length: number, S: boolean, D: boolean): { before: string; after: string } {
  const M = fonts.length > 1, MD = M && D;
  const fallback = needsFallback(classes);
  const list = classes.map(c => row(c, M ? c.font : undefined)).join(',');
  const tab = (fn: (m: Measure, a: Around) => string) =>
    M ? `{${fonts.map(f => fn(f.set, around(f.set, S, D))).join(',')}}` : fn(fonts[0].set, around(fonts[0].set, S, D));
  // From the character after \^f to a font: the byte at its number less 47 is the font's id, 255 for PICO-8's own.
  const ids = Array.from({ length: Math.max(...fonts.map(f => f.code)) }, (_, k) => fonts.find(f => f.code === k + 1)?.id ?? 0);
  const codes = `"\\255${ids.map(id => '\\' + id).join('')}"`;
  const strings = (l: string[]) => S ? `split("${l.join('|')}","|",false)` : `"${l[0]}"`;
  const Pz = M ? 'P[z]' : 'P', Qz = M ? 'Q[z]' : 'Q', one = S ? '[1]' : '';
  const look = S ? 'v and g[v..t] or g[t]' : 'g[t]';
  // What print hands on of a glyph or of one of PICO-8's characters, scaled at the text's scale.
  const scaled = (k: string) => D ? `sc(${k},m)` : k;
  const decorate = S
    ? `    k=${scaled(`sub(k,1,${HEAD})..(w[117] and "\\b"..${Pz}[13]..sub(k,${BLANK[0]},${BLANK[1]})..${Qz}[13] or "")..(v or "")..sub(k,${HEAD + 1})..(w[111] and "\\^-o"..sub(k,${HEAD + 1}) or "")..r`)}\n`
    : '';
  // The way from the line of font b to that of font a; scaled, at the scale given.
  const way = (a: string | number, b: string, scale: string) => D ? `L(${a},${b},${scale})` : `Q[${a}]${one}..P[${b}]${one}`;
  const before = `do
local ${M ? `G,u,_p=${tab(() => '{}')}` : 'g,u,_p={}'},{},print
`;
  const after = `local function bit(k)
 while r<128 do r<<=8 c=c<<8|ord(d,p)>>>16 p+=1 end
 local a,b=n[k] or 1,n[k+2048] or 1
 local q=r/(a+b)*a
 if c<q then r=q n[k]=a+1 return 0 end
 c-=q r-=q n[k+2048]=b+1 return 2048
end
local q=split"${list}"
for i=1,#q,${M ? 19 : 18} do
 local w,h,cn,f,kt,t0,t1,tx,r0,r1,ry,oc,pre,gap,mid,post,tr,mk${M ? ',z' : ''}=unpack(q,i)
 local k=0
 oc="\\^"..chr(oc)
 for j=1,cn do
  local rows,o,m,ks,a,b,v={},"","","",f,~0,1>>>16
  for l=5000,5031 do
   if (bit(l)>0) break
   v+=v+(bit(5100)>>>27)
  end
  k+=v
  for y=1,h do
   local cur,e=0,y\\h<<8
   for s=18,19-w,-1 do
    cur|=bit(e+(cur<<s&3)+(a<<s&124)+(b<<s&128))>>>9+s
   end
   rows[y]=cur b=a<<3 a=cur<<2|f
  end
  for y=r0,r1,ry do
   if (y>r0) o..=mid${S ? ' m..=mid' : ''}
   for t=t0,t1,tx do
    o..=oc${S ? ' m..=oc' : ''}
    for l=y,y+7 do
     local e=(rows[l] or 0)<<t&255
     o..=chr(e)${S ? ' m..=chr(e|mk)' : ''}
    end
    o..=gap${S ? ' m..=gap' : ''}
   end
  end
  for t=kt,16,8 do ks..=chr(k<<t&255) end
  ${M ? 'G[z]' : 'g'}[ks]=pre..o..post
${S ? `  if (mk>0) ${M ? 'G[z]' : 'g'}["\\^i"..ks]=pre..m..post\n` : ''}  u[ord(ks)]=#ks+tr
  if (j%64<1) for i,v in pairs(n) do n[i]=v\\2+1 end
${length > LONG_STREAM ? `  if (p>${READ_BYTES}) d=sub(d,p) p=1\n` : ''} end
end
local ${M ? 'g0,' : ''}H,P,Q${MD ? ',Z' : ''}=${M ? `G[${id0}],` : ''}${tab(m => `"\\^y${p(m.height)}"`)},${tab((_, a) => strings(a.before))},${tab((_, a) => strings(a.after))}${MD ? `,${id0}` : ''}
${D ? SCALED : ''}${MD ? LINES : ''}rawset(_ENV,"print",function(...)
${MD ? ' ::a::\n' : ''} local s=...
 local o,i,j,c${M ? ',g,z,q' : ''}${S ? ',r,w' : ''}${D ? ',m' : ''},f,a${MD ? ',V' : ''}="",1,1,ord(s)${M ? `,g0,${id0},0` : ''}${S ? ',"",{}' : ''}${D ? ',0' : ''}
 while c do
  local n,k=u[c]
  if c<16 then
   local e,l=c==6 and ord(s,i+1),0
   n=(ord("${params(S, D)}",(e or c)+1) or 48)-48
   if (e) l=1
${S ? `   if n<0 then
    n=-n-1
    if f then
     local t${MD ? ',d' : ''}=sub(s,i,i+n+l)${MD ? ',m' : ''}
     r..=t
     w[e or 35]=t
     if (e==45) w[ord(t,#t)]=nil
${D ? `     m=(w[119] or w[112]) and 1 or 0
     if (w[116] or w[112]) m+=2
` : ''}${MD ? `     if (d\\2~=m\\2) o..=sub(s,j,i-1)..L(Z,z,d)..L(z,Z,m) j,V=i,1
` : ''}    end
   end
` : ''}   if (n>20) n=#s
   if (c==7) repeat n+=1 until (ord(s,i+n) or 32)==32
   n+=l+1
   if e==102 then
    k=""
${M ? `    local t=ord(${codes},(ord(s,i+2) or 0)-47)
    if f then
     a=t==255
     if (G[t]) k=${way('t', 'z', 'm')}..H[t] g,z=G[t],t
    end
` : `    if (f) a=ord(s,i+2)==48
`}   end
  elseif n and (f or n>1) and (n>=2 or not a) then
   local t${S ? ',v' : ''}=sub(s,i,i+n-1)${S ? ',f and w[105]' : ''}
   k=${look}
${fallback ? `   if not k and n>=2 then
    t=chr(c)
    k=${look}
    if k then
     n=1
     if (a) k=nil
    end
   end
` : ''}${M || S ? `   if k then
${M ? '    q=max(q,z)\n' : ''}${decorate}   elseif n>=2 then
` : `   if not k and n>=2 then
`}    k=""
    n=1
    while n<u[c] and (ord(s,i+n) or 0)\\64==2 do n+=1 end
   end
  end
  if k and not f then
   f,i,j,o${M ? ',q' : ''}${S ? ',r,w' : ''}=1,1,1,""${M ? ',0' : ''}${S ? ',"",{}' : ''}
  else
   if k then
    o..=sub(s,j,i-1)..k
    j=i+n\\1
   elseif f and c>15 then
${S ? `    local t=(w[105] and 5 or w[35] and 3 or 1)+c\\128+(w[117] and 6 or 0)
    o..=sub(s,j,i-1)..${scaled(`${Pz}[t]..chr(c)..${Qz}[t]..r`)}
` : `    o..=sub(s,j,i-1)..${Pz}..chr(c)..${Qz}\n`}    j=i+1
   end
   i+=(n or 1)\\1
  end
  c=ord(s,i)
 end
 if f then
${M ? `  if (q<1) q=z
${D ? '  if (V and Z~=q) Z=q goto a\n' : ''}  return _p(H[${id0}]..${way(id0, 'q', '0')}..o..sub(s,j)..${way('q', 'z', 'm')},select(2,...))
` : `  return _p(H..o..sub(s,j),select(2,...))
`} end
 return _p(...)
end)
end
`;
  return { before, after };
}

// The first font is the one a text starts in. scaled: the code also draws wide, tall and pinball print, and is then styled
// too.
export function build(fonts: readonly FontChars[], styled: boolean, scaled = false): Built {
  styled ||= scaled;
  const ids = idsOf(fonts.map(f => f.font));
  const sets: Placed[] = fonts.map((f, k) => ({ code: f.code, id: ids[k], set: classesOf(f.font, f.chars, styled, scaled) }));
  for (const f of sets) {
    if (!Number.isInteger(f.code) || f.code < 1 || f.code > 9 || sets.some(o => o !== f && o.code === f.code)) throw new Error(`no font code ${f.code}`);
  }
  const missing = sets.map(f => f.set.missing);
  if (sets.every(f => f.set.classes.length === 0)) {
    return { text: { stream: new Uint8Array(0), before: '', after: '' }, glyphs: sets.map(() => 0), missing, shares: sets.map(() => 0) };
  }
  const byDepth = [...sets].sort((a, b) => a.id - b.id);
  // Keys of one byte come first in the stream, so that the length kept for a first byte is the longest key's.
  const classes = sets.flatMap(f => f.set.classes.map(c => ({ ...c, font: f.id }))).sort((a, b) => a.keyBytes - b.keyBytes);
  const { bytes, marks } = encode(classes);
  const shares = sets.map(f => classes.reduce((n, c, k) => n + (c.font === f.id ? marks[k] : 0), 0));
  const glyphs = sets.map(f => f.set.classes.reduce((n, c) => n + c.glyphs.length, 0));
  return { text: { stream: bytes, ...runtime(byDepth, classes, sets[0].id, bytes.length, styled, scaled) }, glyphs, missing, shares };
}
