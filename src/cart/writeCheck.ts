// The check of every write-back, on the reading that its text was made of, before the cart is locked (m7 flow Task 10, Ruling
// 83). It reads both texts anew from their bytes and shares no code with the restoration of the text, so that an error there
// cannot pass it by the same route: a write-back changes only which characters a line of __lua__ shows for the bytes that
// PICO-8 holds, and puts in, renames or takes out the #include line that a held mark puts back or takes out.
import { bytesOf, sameBytes } from '../text/p8scii';

// The #include line that a held mark puts in (on) or takes out, told by its text. was: the line that it puts in takes the place
// of the lines of the name that the tool renamed, as for the file of a copy's own (m7 review F2).
export interface IncludeChange { on: boolean; isLine(row: string): boolean; was?(row: string): boolean }

// PICO-8 0.2.7 starts a section from the third line on at any line that begins with one of these, and reads nothing from a
// line that begins with ##end_p8 on.
const HEADERS = ['__lua__', '__gfx__', '__gff__', '__label__', '__map__', '__sfx__', '__music__', '__change_mask__', '__meta:'];
const END = '##end_p8';

// A line of a text with the line break after it, CR LF or LF, empty for the last one; isCode: a row of __lua__.
interface Line { text: string; end: string; isCode: boolean }

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function textOf(bytes: Uint8Array): string | undefined {
  try {
    return utf8.decode(bytes);
  } catch {
    return undefined;
  }
}

function linesOf(whole: string): Line[] {
  const parts = whole.split('\n');
  let inCode = false, isOver = false;
  return parts.map((part, i) => {
    const isBroken = i < parts.length - 1, hasCr = isBroken && part.endsWith('\r');
    const text = hasCr ? part.slice(0, -1) : part, end = hasCr ? '\r\n' : isBroken ? '\n' : '';
    if (i >= 2 && !isOver) {
      isOver = text.startsWith(END);
      const header = HEADERS.find(name => text.startsWith(name));
      if (header === undefined && !isOver) return { text, end, isCode: inCode };
      inCode = header === '__lua__';
    }
    return { text, end, isCode: false };
  });
}

// Two lines are the same where every byte is, but for a row of __lua__ that shows the same bytes of PICO-8 otherwise. A header
// is a line like any other, so that texts of the same lines have the same sections in the same order.
function isSame(a: Line, b: Line): boolean {
  if (a.isCode !== b.isCode || a.end !== b.end) return false;
  return a.text === b.text || (a.isCode && sameBytes(bytesOf(a.text), bytesOf(b.text)));
}

const isSameAll = (a: readonly Line[], b: readonly Line[]) => a.length === b.length && a.every((line, i) => isSame(line, b[i]));

// Whether next may be written over current: both are exact UTF-8, and they are the same line for line as isSame has it, but
// for the #include line of the change, where there is one: the one line that next has more, or that next has in the place of
// each line of the name that it had, or those that next has less.
export function allowsWrite(current: Uint8Array, next: Uint8Array, include?: IncludeChange): boolean {
  const was = textOf(current), now = textOf(next);
  if (was === undefined || now === undefined) return false;
  const before = linesOf(was), after = linesOf(now);
  if (include === undefined) return isSameAll(before, after);
  const isMarked = ({ text, isCode }: Line) => isCode && include.isLine(text);
  const isRenamed = (line: Line, i: number) => line.isCode && include.was?.(line.text) === true && isMarked(after[i]) && line.end === after[i].end;
  if (include.on && before.length === after.length && before.some(isRenamed)) return before.every((line, i) => isRenamed(line, i) || isSame(line, after[i]));
  if (include.on) return after.some((line, k) => isMarked(line) && isSameAll(before, after.filter((_, i) => i !== k)));
  const kept = before.filter(line => !isMarked(line));
  return kept.length < before.length && isSameAll(kept, after);
}
