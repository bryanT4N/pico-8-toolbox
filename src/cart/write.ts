import { DataSection, firstUnreadable, GRAPHICS_SECTIONS, P8Layout, SectionName, SOUND_SECTIONS } from './cart';
import { blankMemory, FLAGS, MAP, MEMORY_SIZE, MUSIC, SFX, SFX_SIZE } from './memory';
import { readP8, rowShape, sectionRows } from './p8';

// Offsets into the text; end is exclusive, and start === end inserts.
export interface TextReplace { start: number; end: number; text: string }

export type SoundWrite = { kind: 'edits'; edits: TextReplace[] } | { kind: 'refused'; reason: 'slides' };

// The sections whose rows are bytes of memory; the label's are not.
type RowSection = Exclude<DataSection, 'label'>;
const inMemory = (section: DataSection): section is RowSection => section !== 'label';

// Row numbers by section.
type Rows = Map<RowSection, number[]>;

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

// Digit x of a row is pixel x, and a byte holds its left pixel in the low four bits (m4 §3).
export function gfxRow(memory: Uint8Array, row: number): string {
  return Array.from(memory.subarray(row * 64, row * 64 + 64), b => (b & 15).toString(16) + (b >> 4).toString(16)).join('');
}

export function gffRow(memory: Uint8Array, row: number): string {
  return Array.from(memory.subarray(FLAGS + row * 128, FLAGS + row * 128 + 128), hex).join('');
}

export function mapRow(memory: Uint8Array, row: number): string {
  return Array.from(memory.subarray(MAP + row * 128, MAP + row * 128 + 128), hex).join('');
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

const ROW_TEXT: Record<RowSection, (memory: Uint8Array, row: number) => string> = {
  gfx: gfxRow, gff: gffRow, map: mapRow, sfx: sfxRow, music: musicRow,
};
// Rows 64–127 of __gfx__ hold sprites 128–255, which are map rows 32–63 too (m4 §3).
const ROW_BYTES: Record<RowSection, [number, number]> = {
  gfx: [0, 64], gff: [FLAGS, 128], map: [MAP, 128], sfx: [SFX, SFX_SIZE], music: [MUSIC, 4],
};
const HEADER: Record<RowSection, string> = { gfx: '__gfx__', gff: '__gff__', map: '__map__', sfx: '__sfx__', music: '__music__' };

// The sections that one writer changes, and the bytes of memory from start to end that their rows hold.
interface Family { name: string; sections: readonly DataSection[]; start: number; end: number }
const SOUND: Family = { name: 'sound', sections: SOUND_SECTIONS, start: MUSIC, end: MEMORY_SIZE };
const GRAPHICS: Family = { name: 'graphics', sections: GRAPHICS_SECTIONS, start: 0, end: MUSIC };

// PICO-8 0.2.7 saves the sections in this order (test/fixtures/basic.pico8.p8). A missing section goes before the
// first section that follows it in this order, else before the first change mask, meta or ##end_p8 line, else at
// the end (design 6.1).
const SAVE_ORDER: readonly SectionName[] = ['lua', 'gfx', 'label', 'gff', 'map', 'sfx', 'music'];
const TAIL: readonly SectionName[] = ['changeMask', 'meta', 'end'];

function differingRows(a: Uint8Array, b: Uint8Array, section: RowSection): number[] {
  const [start, size] = ROW_BYTES[section];
  const rows: number[] = [];
  for (let r = 0; r < rowShape(section).capacity; r++) {
    const base = start + r * size;
    if (a.subarray(base, base + size).some((byte, i) => byte !== b[base + i])) rows.push(r);
  }
  return rows;
}

const differingFamilyRows = (a: Uint8Array, b: Uint8Array, family: Family): Rows =>
  new Map(family.sections.filter(inMemory).map(section => [section, differingRows(a, b, section)]));

// The address of the first byte outside the family's bytes where two memories differ, or -1.
const firstOutside = (a: Uint8Array, b: Uint8Array, family: Family) =>
  a.findIndex((byte, i) => (i < family.start || i >= family.end) && byte !== b[i]);

function insertBefore(layout: P8Layout, index: number, lines: string[]): TextReplace {
  const start = layout.lines[index].start;
  return { start, end: start, text: lines.map(l => l + layout.eol).join('') };
}

// New lines after a line, with a break first when that line is the last one and has none.
export function insertAfter(layout: P8Layout, index: number, lines: string[]): TextReplace {
  const line = layout.lines[index];
  const text = line.next > line.end ? lines.map(l => l + layout.eol).join('') : layout.eol + lines.join(layout.eol);
  return { start: line.next, end: line.next, text };
}

function newSection(layout: P8Layout, section: RowSection, rows: string[]): TextReplace {
  const lines = [HEADER[section], ...rows];
  const later = SAVE_ORDER.slice(SAVE_ORDER.indexOf(section) + 1);
  const before = layout.sections.find(s => later.includes(s.name)) ?? layout.sections.find(s => TAIL.includes(s.name));
  return before ? insertBefore(layout, before.header, lines) : insertAfter(layout, layout.lines.length - 1, lines);
}

// Row r replaces the r-th row line across the spans of the section, a blank one included. The blank lines that end
// the last span stay where they end the section, as PICO-8 ends __music__ with one (M1 fact 7), so new rows, from
// the first of those blank lines or the first missing row on, go before them or after the last row of the last span
// (M1 fact 14). Each new row takes its value in memory, which for a missing sfx 0 has speed 1 (M1 fact 1,
// design 6.1).
function sectionEdits(layout: P8Layout, next: Uint8Array, section: RowSection, rows: number[]): TextReplace[] {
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

// The sections go in PICO-8's order, so that rows added after the last row of one section come before a section
// that is new at the same place, and edits that meet are joined into one, so that they cannot be applied in another
// order.
function rowEdits(layout: P8Layout, next: Uint8Array, rows: Rows): TextReplace[] {
  const edits = [...rows]
    .sort(([a], [b]) => SAVE_ORDER.indexOf(a) - SAVE_ORDER.indexOf(b))
    .flatMap(([section, r]) => sectionEdits(layout, next, section, r))
    .sort(byPlace);
  const joined: TextReplace[] = [];
  for (const edit of edits) {
    const last = joined.at(-1);
    if (last && last.end === edit.start) joined[joined.length - 1] = { start: last.start, end: edit.end, text: last.text + edit.text };
    else joined.push(edit);
  }
  // PICO-8 0.2.7 reads section names from the third line on (M1 fact 4), so a cart of one line, whose sections are
  // all new and joined after that line, gets one blank second line before them.
  if (layout.lines.length < 2 && joined.length > 0) joined[0] = { ...joined[0], text: layout.eol + joined[0].text };
  return joined;
}

// The memory and layout of a cart whose family can be read, given a next that differs from that memory in the
// family's bytes only.
function cartToWrite(text: string, next: Uint8Array, family: Family): { memory: Uint8Array; layout: P8Layout } {
  const read = readP8(text);
  if (read.kind !== 'cart') throw new Error('The text is not a .p8 cart.');
  if (firstUnreadable(read.cart, family.sections)) throw new Error(`The ${family.name} of the cart cannot be read.`);
  if (next.length !== MEMORY_SIZE) throw new Error(`The new memory holds ${next.length} bytes instead of ${MEMORY_SIZE}.`);
  if (firstOutside(read.cart.memory, next, family) >= 0) throw new Error(`The new memory differs outside the ${family.name}.`);
  return { memory: read.cart.memory, layout: read.cart.layout! };
}

// The rows of the family that the edited text reads differently from next. Its errors say where, so that a report
// of one is enough to find the cause.
function misread(text: string, edits: TextReplace[], next: Uint8Array, family: Family): Rows {
  const read = readP8(applyReplaces(text, edits));
  if (read.kind !== 'cart') throw new Error('The written text is not a .p8 cart.');
  const unreadable = firstUnreadable(read.cart, family.sections);
  if (unreadable) {
    throw new Error(`The ${family.name} of the written cart cannot be read at line ${unreadable.line} (${unreadable.reason}).`);
  }
  const outside = firstOutside(read.cart.memory, next, family);
  if (outside >= 0) {
    throw new Error(`The written cart reads differently outside its ${family.name}, at byte 0x${outside.toString(16)}.`);
  }
  return differingFamilyRows(read.cart.memory, next, family);
}

const none = (rows: Rows) => [...rows.values()].every(r => r.length === 0);
// The first row of rows, as "gfx row 70", or undefined when there is none.
function firstRow(rows: Rows): string | undefined {
  for (const [section, r] of rows) if (r.length > 0) return `${section} row ${r[0]}`;
  return undefined;
}
const union = (a: Rows, b: Rows): Rows => new Map([...a].map(([section, rows]) =>
  [section, [...new Set([...rows, ...(b.get(section) ?? [])])].sort((x, y) => x - y)]));

// The replacements that make the cart's text read as next, which differs from the text's memory in its sound only.
export function writeSound(text: string, next: Uint8Array): SoundWrite {
  const { memory, layout } = cartToWrite(text, next, SOUND);
  const changed = differingFamilyRows(memory, next, SOUND);
  const edits = rowEdits(layout, next, changed);
  const wrong = misread(text, edits, next, SOUND);
  if (none(wrong)) return { kind: 'edits', edits };
  // In a cart of version 10 or older, or with no version, the first note with bit 15 or the first byte 66 or 67 of
  // 0x40 or more turns off PICO-8's removal of slides from silent notes, so rows whose text holds such slides now read
  // them; they are written from memory. Removing the last such byte turns the removal on, which no text of the rows
  // can undo (M1 fact 15).
  const rewritten = rowEdits(layout, next, union(changed, wrong));
  return none(misread(text, rewritten, next, SOUND)) ? { kind: 'edits', edits: rewritten } : { kind: 'refused', reason: 'slides' };
}

// The replacements that make the cart's text read as next, which differs from the text's memory in its sprites, map
// and flags only. PICO-8 reads every graphics row as the bytes it was written from, so a text that reads otherwise
// is an error and not a refusal (Call 4).
export function writeGraphics(text: string, next: Uint8Array): TextReplace[] {
  const { memory, layout } = cartToWrite(text, next, GRAPHICS);
  const edits = rowEdits(layout, next, differingFamilyRows(memory, next, GRAPHICS));
  const wrong = firstRow(misread(text, edits, next, GRAPHICS));
  if (wrong) throw new Error(`The written cart reads its graphics differently from the new memory in ${wrong}.`);
  return edits;
}

// The text of each row of a blank cart, by section, made when it is first asked for; a row of the label is 128 pixels of colour 0.
let blankRows: ReadonlyMap<string, readonly string[]> | undefined;
function rowsOf(memory: Uint8Array): Map<string, string[]> {
  const rows = new Map(Object.entries(ROW_TEXT).map(([section, row]) =>
    [section, Array.from({ length: rowShape(section as RowSection).capacity }, (_, r) => row(memory, r))]));
  const { width, capacity } = rowShape('label');
  return rows.set('label', Array<string>(capacity).fill('0'.repeat(width)));
}

// The sections of a cart that PICO-8 writes as it saves it (m7 flow Ruling 68). PICO-8 reads the rows that a section lacks as
// a blank cart's, and it writes nothing of a section of data whose rows all read so, nor a label all of colour 0: so its
// .p8 writer of 0.2.7 did for every case of probes/utf8/q25-sections.js, and its save of the live story rich, a cart with a
// sheet of one row of zeros, had no __gfx__. A row counts as a blank cart's where it is blank or written as such a row, so that
// a section that PICO-8 may write counts as written.
export function savedSections(text: string, layout: P8Layout): SectionName[] {
  const blank = blankRows ??= rowsOf(blankMemory());
  const isBlank = (section: SectionName) => blank.has(section) && sectionRows(layout, section).every((line, r) => {
    const { start, end } = layout.lines[line];
    return start === end || text.slice(start, end) === blank.get(section)![r];
  });
  return [...new Set(layout.sections.map(({ name }) => name))].filter(name => !isBlank(name));
}
