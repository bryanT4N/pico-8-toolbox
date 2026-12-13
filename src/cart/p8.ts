import { Cart, DataSection, P8Layout, SectionName, SectionSpan, TextLine, Unreadable } from './cart';
import { blankMemory, clearSilentSlides, FLAGS, LABEL_DIGITS, MAP, MUSIC, SFX, SFX_SIZE } from './memory';

export type P8Read = { kind: 'cart'; cart: Cart } | { kind: 'notCart' };

// The section names of PICO-8 0.2.7. It reads no data from the rows of a change mask section.
const HEADERS: readonly [string, SectionName][] = [
  ['__lua__', 'lua'], ['__gfx__', 'gfx'], ['__gff__', 'gff'], ['__label__', 'label'], ['__map__', 'map'],
  ['__sfx__', 'sfx'], ['__music__', 'music'], ['__change_mask__', 'changeMask'], ['__meta:', 'meta'],
];

interface RowFormat {
  width: number;
  capacity: number;
  charset: RegExp;
  decode(target: Uint8Array, row: number, line: string): void;
}

const HEX = /^[0-9a-f]+$/;

const hexAt = (line: string, at: number, digits: number) => parseInt(line.slice(at, at + digits), 16);

function decodePairs(target: Uint8Array, base: number, line: string): void {
  for (let c = 0; c < line.length / 2; c++) target[base + c] = hexAt(line, 2 * c, 2);
}

const FORMATS: Record<DataSection, RowFormat> = {
  gfx: {
    width: 128, capacity: 128, charset: HEX,
    decode(memory, row, line) {
      for (let x = 0; x < 128; x += 2) memory[row * 64 + x / 2] = hexAt(line, x, 1) | hexAt(line, x + 1, 1) << 4;
    },
  },
  gff: { width: 256, capacity: 2, charset: HEX, decode: (memory, row, line) => decodePairs(memory, FLAGS + row * 128, line) },
  map: { width: 256, capacity: 32, charset: HEX, decode: (memory, row, line) => decodePairs(memory, MAP + row * 128, line) },
  sfx: {
    width: 168, capacity: 64, charset: HEX,
    decode(memory, row, line) {
      const base = SFX + row * SFX_SIZE;
      for (let c = 0; c < 4; c++) memory[base + 64 + c] = hexAt(line, 2 * c, 2);
      for (let k = 0; k < 32; k++) {
        const at = 8 + 5 * k;
        const pitch = hexAt(line, at, 2), wave = hexAt(line, at + 2, 1);
        const volume = hexAt(line, at + 3, 1), effect = hexAt(line, at + 4, 1);
        // PICO-8 0.2.7 stores waveform digits 8–f as waveforms 0–7 with bit 15 set, and the top bit of an
        // effect digit also lands in bit 15.
        const note = (pitch & 0x3f) | (wave & 7) << 6 | (volume & 7) << 9 | effect << 12 | (wave & 8) << 12;
        memory[base + 2 * k] = note & 0xff;
        memory[base + 2 * k + 1] = note >> 8;
      }
    },
  },
  music: {
    width: 11, capacity: 64, charset: /^[0-9a-f]{2} [0-9a-f]{8}$/,
    decode(memory, row, line) {
      // PICO-8 0.2.7 puts flag bit i in bit 7 of channel byte i, drops bit 7 of each channel and ignores flag bits 4–7.
      const flags = hexAt(line, 0, 2);
      for (let i = 0; i < 4; i++) memory[MUSIC + row * 4 + i] = (hexAt(line, 3 + 2 * i, 2) & 0x7f) | ((flags >> i) & 1) << 7;
    },
  },
  label: {
    width: 128, capacity: 128, charset: /^[0-9a-v]+$/,
    decode(label, row, line) {
      for (let x = 0; x < 128; x++) label[row * 128 + x] = LABEL_DIGITS.indexOf(line[x]);
    },
  },
};

// width is the length of a row line and capacity the number of rows of the section.
export function rowShape(section: DataSection): { width: number; capacity: number } {
  const { width, capacity } = FORMATS[section];
  return { width, capacity };
}

function lineMap(text: string, from: number): TextLine[] {
  const lines: TextLine[] = [];
  let i = from;
  for (;;) {
    const j = text.indexOf('\n', i);
    if (j < 0) {
      if (i < text.length) lines.push({ start: i, end: text.length, next: text.length });
      return lines;
    }
    lines.push({ start: i, end: j > i && text[j - 1] === '\r' ? j - 1 : j, next: j + 1 });
    i = j + 1;
  }
}

// PICO-8 0.2.7 reads the header from the first p of the first line: it loads "xx pico-8 cartridge" and a
// UTF-8 BOM read as bytes, and refuses "PICO-8 cartridge" and "p pico-8 cartridge".
function isCartHeader(first: string): boolean {
  const p = first.indexOf('p');
  return p >= 0 && first.startsWith('pico-8 cartridge', p);
}

// PICO-8 0.2.7 reads the version from the second line: "version", optional white space, then an optional sign and
// digits, kept as a 32-bit int that wraps around. "version11" and "version 11x" read as 11, "version 4294967306"
// as 10; " version 11" and "Version 11" have no version.
function versionOf(second: string | undefined): number | undefined {
  const match = second === undefined ? null : /^version[ \t\v\f\r]*([+-]?[0-9]+)/.exec(second);
  return match ? Number(BigInt.asIntN(32, BigInt(match[1]))) : undefined;
}

const END = '##end_p8';

// From the third line on, PICO-8 0.2.7 starts a section at any line that begins with a section name, so
// "__map__x" starts the map, while " __gff__", "__GFF__" and "__foo__" are rows of the section they are in.
// It reads nothing from a line that begins with ##end_p8 on.
function sectionsOf(lineCount: number, lineText: (index: number) => string): SectionSpan[] {
  const sections: SectionSpan[] = [];
  for (let i = 2; i < lineCount; i++) {
    const text = lineText(i);
    if (text.startsWith(END)) {
      sections.push({ name: 'end', header: i, rows: Array.from({ length: lineCount - i - 1 }, (_, k) => i + 1 + k) });
      break;
    }
    const header = HEADERS.find(([prefix]) => text.startsWith(prefix));
    if (header) sections.push({ name: header[1], header: i, rows: [] });
    else sections.at(-1)?.rows.push(i);
  }
  return sections;
}

// A line that starts a section where sectionsOf reads one: it begins with a section name of PICO-8 0.2.7, or with
// ##end_p8, which ends what PICO-8 reads.
export function startsSection(line: string): boolean {
  return line.startsWith(END) || HEADERS.some(([prefix]) => line.startsWith(prefix));
}

// PICO-8 0.2.7 reads every line after a header as the next row and keeps the defaults of a blank one. It fills
// only the bytes of a short line, cuts a long line and reads any other character as 0, so such a line is
// reported instead of read.
function readRows(section: DataSection, rows: number[], lineText: (index: number) => string, target: Uint8Array): Unreadable | undefined {
  const format = FORMATS[section];
  for (let r = 0; r < rows.length; r++) {
    const text = lineText(rows[r]);
    const line = rows[r] + 1;
    if (text === '') continue;
    if (r >= format.capacity) return { section, line, reason: 'extraLine' };
    if (text.length !== format.width) return { section, line, reason: 'length' };
    if (!format.charset.test(text)) return { section, line, reason: 'character' };
    format.decode(target, r, text);
  }
  return undefined;
}

// The lines and sections of a cart's text, read without the rows of its sections, or undefined where the text is not a
// cart.
export function layoutOf(text: string): P8Layout | undefined {
  const bom = text.charCodeAt(0) === 0xfeff;
  const lines = lineMap(text, bom ? 1 : 0);
  const lineText = (index: number) => text.slice(lines[index].start, lines[index].end);
  if (lines.length === 0 || !isCartHeader(lineText(0))) return undefined;
  const broken = lines.find(l => l.next > l.end);
  const eol = broken && broken.next - broken.end === 2 ? '\r\n' : '\n';
  return { bom, eol, lines, sections: sectionsOf(lines.length, lineText) };
}

export function readP8(text: string): P8Read {
  const layout = layoutOf(text);
  if (layout === undefined) return { kind: 'notCart' };
  const { lines, sections } = layout;
  const lineText = (index: number) => text.slice(lines[index].start, lines[index].end);

  const memory = blankMemory();
  let label: Uint8Array | undefined;
  const unreadable: Unreadable[] = [];
  for (const section of Object.keys(FORMATS) as DataSection[]) {
    // PICO-8 0.2.7 reads the rows of a repeated section after the rows of the earlier sections with that name.
    const rows = sections.filter(s => s.name === section).flatMap(s => s.rows);
    if (rows.length === 0) continue;
    const target = section === 'label' ? new Uint8Array(128 * 128) : memory.slice();
    const bad = readRows(section, rows, lineText, target);
    if (bad) unreadable.push(bad);
    else if (section === 'label') label = target;
    else memory.set(target);
  }
  clearSilentSlides(memory, versionOf(lines.length > 1 ? lineText(1) : undefined));
  unreadable.sort((a, b) => a.line - b.line);
  const hasLabel = sections.some(s => s.name === 'label' && s.rows.length > 0);

  return { kind: 'cart', cart: { format: 'p8', memory, label, hasLabel, unreadable, layout } };
}

// The indexes of the lines of every section of the name, in order.
export function sectionRows(layout: P8Layout, name: SectionName): number[] {
  return layout.sections.filter(s => s.name === name).flatMap(s => s.rows);
}

export function sectionLines(text: string, layout: P8Layout, name: SectionName): string[] {
  return sectionRows(layout, name).map(i => text.slice(layout.lines[i].start, layout.lines[i].end));
}

// The code of a cart: the lines of its __lua__ sections joined by a line feed, whatever its line breaks, empty where it
// has none; the restoration of its text remembers it, and the keeping in step of its generated file asks settled of it
// (m7 Calls 11 and 14).
export function luaCode(text: string, layout: P8Layout): string {
  return sectionLines(text, layout, 'lua').join('\n');
}
