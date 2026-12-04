import { firstUnreadable, P8Layout, SectionName, SOUND_SECTIONS } from './cart';
import { MEMORY_SIZE, MUSIC, SFX, SFX_SIZE } from './memory';
import { readP8, rowShape } from './p8';

// Offsets into the text; end is exclusive, and start === end inserts.
export interface TextReplace { start: number; end: number; text: string }

export type SoundWrite = { kind: 'edits'; edits: TextReplace[] } | { kind: 'refused'; reason: 'slides' };

type SoundSection = 'sfx' | 'music';
type Rows = Record<SoundSection, number[]>;

const hex = (byte: number) => byte.toString(16).padStart(2, '0');

// A note is two pitch digits, then the waveform, volume and effect digits. Note bit 15 adds 8 to the waveform
// digit, as PICO-8 0.2.7 writes it (M1 fact 5).
export function sfxRow(memory: Uint8Array, sfx: number): string {
  const base = SFX + sfx * SFX_SIZE;
  let row = Array.from(memory.subarray(base + 64, base + 68), hex).join('');
  for (let k = 0; k < 32; k++) {
    const note = memory[base + 2 * k] | memory[base + 2 * k + 1] << 8;
    const digits = [((note >> 6) & 7) | ((note >> 12) & 8), (note >> 9) & 7, (note >> 12) & 7];
    row += hex(note & 0x3f) + digits.map(d => d.toString(16)).join('');
  }
  return row;
}

// Flag bit i is bit 7 of channel byte i, which the channel digits leave out (M1 fact 6).
export function musicRow(memory: Uint8Array, pattern: number): string {
  const bytes = memory.subarray(MUSIC + pattern * 4, MUSIC + pattern * 4 + 4);
  const flags = bytes.reduce((f, b, i) => f | (b >> 7) << i, 0);
  return hex(flags) + ' ' + Array.from(bytes, b => hex(b & 0x7f)).join('');
}

// An insert goes before a replacement that starts where it is, and inserts at one place keep their order.
const byPlace = (a: TextReplace, b: TextReplace) => a.start - b.start || a.end - b.end;

export function applyReplaces(text: string, edits: readonly TextReplace[]): string {
  let out = '', at = 0;
  for (const edit of [...edits].sort(byPlace)) {
    if (edit.end < edit.start) throw new Error('A replacement ends before it starts.');
    if (edit.start < 0 || edit.end > text.length) throw new Error('A replacement lies outside the text.');
    if (edit.start < at) throw new Error('The replacements overlap.');
    out += text.slice(at, edit.start) + edit.text;
    at = edit.end;
  }
  return out + text.slice(at);
}

const ROW_TEXT: Record<SoundSection, (memory: Uint8Array, row: number) => string> = { sfx: sfxRow, music: musicRow };
const ROW_BYTES: Record<SoundSection, [number, number]> = { sfx: [SFX, SFX_SIZE], music: [MUSIC, 4] };
const HEADER: Record<SoundSection, string> = { sfx: '__sfx__', music: '__music__' };

// PICO-8 0.2.7 saves the sections in this order (test/fixtures/basic.pico8.p8). A missing section goes before the
// first section that follows it in this order, else before the first change mask, meta or ##end_p8 line, else at
// the end (design 6.1).
const SAVE_ORDER: readonly SectionName[] = ['lua', 'gfx', 'label', 'gff', 'map', 'sfx', 'music'];
const TAIL: readonly SectionName[] = ['changeMask', 'meta', 'end'];

function differingRows(a: Uint8Array, b: Uint8Array, section: SoundSection): number[] {
  const [start, size] = ROW_BYTES[section];
  const rows: number[] = [];
  for (let r = 0; r < rowShape(section).capacity; r++) {
    const base = start + r * size;
    if (a.subarray(base, base + size).some((byte, i) => byte !== b[base + i])) rows.push(r);
  }
  return rows;
}

const soundRows = (a: Uint8Array, b: Uint8Array): Rows => ({ sfx: differingRows(a, b, 'sfx'), music: differingRows(a, b, 'music') });

function insertBefore(layout: P8Layout, index: number, lines: string[]): TextReplace {
  const start = layout.lines[index].start;
  return { start, end: start, text: lines.map(l => l + layout.eol).join('') };
}

// New lines after a line, with a break first when that line is the last one and has none.
function insertAfter(layout: P8Layout, index: number, lines: string[]): TextReplace {
  const line = layout.lines[index];
  const text = line.next > line.end ? lines.map(l => l + layout.eol).join('') : layout.eol + lines.join(layout.eol);
  return { start: line.next, end: line.next, text };
}

function newSection(layout: P8Layout, section: SoundSection, rows: string[]): TextReplace {
  const lines = [HEADER[section], ...rows];
  const later = SAVE_ORDER.slice(SAVE_ORDER.indexOf(section) + 1);
  const before = layout.sections.find(s => later.includes(s.name)) ?? layout.sections.find(s => TAIL.includes(s.name));
  if (before) return insertBefore(layout, before.header, lines);
  // PICO-8 0.2.7 reads section names from the third line on (M1 fact 4), so a cart of one line gets a blank
  // second line.
  if (layout.lines.length < 2) lines.unshift('');
  return insertAfter(layout, layout.lines.length - 1, lines);
}

// Row r replaces the r-th row line across the spans of the section, a blank one included. The blank lines that end
// the last span stay where they end the section, as PICO-8 ends __music__ with one (M1 fact 7), so new rows, from
// the first of those blank lines or the first missing row on, go before them or after the last row of the last span
// (M1 fact 14). Each new row takes its value in memory, which for a missing sfx 0 has speed 1 (M1 fact 1,
// design 6.1).
function sectionEdits(layout: P8Layout, next: Uint8Array, section: SoundSection, rows: number[]): TextReplace[] {
  if (rows.length === 0) return [];
  const rowsFrom = (from: number) =>
    Array.from({ length: Math.max(0, Math.max(...rows) + 1 - from) }, (_, k) => ROW_TEXT[section](next, from + k));
  const spans = layout.sections.filter(s => s.name === section);
  if (spans.length === 0) return [newSection(layout, section, rowsFrom(0))];
  const rowLines = spans.flatMap(s => s.rows);
  const last = spans[spans.length - 1];
  const blank = (line: number) => layout.lines[line].start === layout.lines[line].end;
  let inPlace = rowLines.length;
  for (let k = last.rows.length - 1; k >= 0 && blank(last.rows[k]); k--) inPlace--;
  const edits = rows.filter(r => r < inPlace).map(r => {
    const { start, end } = layout.lines[rowLines[r]];
    return { start, end, text: ROW_TEXT[section](next, r) };
  });
  const added = rowsFrom(inPlace);
  if (added.length > 0) {
    edits.push(inPlace < rowLines.length
      ? insertBefore(layout, rowLines[inPlace], added)
      : insertAfter(layout, last.rows.at(-1) ?? last.header, added));
  }
  return edits;
}

// Edits that meet are joined into one, so that new lines of both sections at one place cannot be applied in the
// wrong order.
function soundEdits(layout: P8Layout, next: Uint8Array, rows: Rows): TextReplace[] {
  const edits = [...sectionEdits(layout, next, 'sfx', rows.sfx), ...sectionEdits(layout, next, 'music', rows.music)]
    .sort(byPlace);
  const joined: TextReplace[] = [];
  for (const edit of edits) {
    const last = joined.at(-1);
    if (last && last.end === edit.start) joined[joined.length - 1] = { start: last.start, end: edit.end, text: last.text + edit.text };
    else joined.push(edit);
  }
  return joined;
}

// The sound rows that the edited text reads differently from next.
function misread(text: string, edits: TextReplace[], next: Uint8Array): Rows {
  const read = readP8(applyReplaces(text, edits));
  if (read.kind !== 'cart') throw new Error('The written text is not a .p8 cart.');
  if (firstUnreadable(read.cart, SOUND_SECTIONS)) throw new Error('The sound of the written cart cannot be read.');
  if (read.cart.memory.subarray(0, MUSIC).some((b, i) => b !== next[i]))
    throw new Error('The written cart reads differently outside its sound.');
  return soundRows(read.cart.memory, next);
}

const none = (rows: Rows) => rows.sfx.length === 0 && rows.music.length === 0;
const union = (a: number[], b: number[]) => [...new Set([...a, ...b])].sort((x, y) => x - y);

// The replacements that make the cart's text read as next, which differs from the text's memory in its sound only.
export function writeSound(text: string, next: Uint8Array): SoundWrite {
  const read = readP8(text);
  if (read.kind !== 'cart') throw new Error('The text is not a .p8 cart.');
  const { memory, layout } = read.cart;
  if (firstUnreadable(read.cart, SOUND_SECTIONS)) throw new Error('The sound of the cart cannot be read.');
  if (next.length !== MEMORY_SIZE) throw new Error(`The new memory holds ${next.length} bytes instead of ${MEMORY_SIZE}.`);
  if (next.subarray(0, MUSIC).some((b, i) => b !== memory[i])) throw new Error('The new memory differs outside the sound.');

  const changed = soundRows(memory, next);
  const edits = soundEdits(layout!, next, changed);
  const wrong = misread(text, edits, next);
  if (none(wrong)) return { kind: 'edits', edits };
  // In a cart of version 10 or older, or with no version, the first note with bit 15 or the first byte 66 or 67 of
  // 0x40 or more turns off PICO-8's removal of slides from silent notes, so rows whose text holds such slides now read
  // them; they are written from memory. Removing the last such byte turns the removal on, which no text of the rows
  // can undo (M1 fact 15).
  const rewritten = soundEdits(layout!, next, { sfx: union(changed.sfx, wrong.sfx), music: union(changed.music, wrong.music) });
  return none(misread(text, rewritten, next)) ? { kind: 'edits', edits: rewritten } : { kind: 'refused', reason: 'slides' };
}
