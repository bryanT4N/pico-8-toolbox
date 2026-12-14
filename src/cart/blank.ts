import { firstUnreadable, GRAPHICS_SECTIONS, SOUND_SECTIONS } from './cart';
import { MEMORY_SIZE, MUSIC, SFX, SFX_SIZE } from './memory';
import { readP8 } from './p8';
import { writeSound } from './write';

// A stretch of a cart's memory.
export interface Run { address: number; length: number }

// The fewest zeros that make a blank part of the sheet, the map or the flags, and the bytes that an sfx's 32 notes take.
const SHORTEST = 32, NOTES = 64;

// The blank parts of a memory (m7 flow Call 11): the runs of zeros of the sheet, the map and the flags, which lie one after
// the other, and the notes of each sfx without one, whatever its speed and its loop. The longest first, so that data lies
// in few runs, then by address. Which of a cart's can be written, roomIn says.
export function blankRuns(memory: Uint8Array): Run[] {
  const runs: Run[] = [];
  for (let address = 0, end = 0; address < MUSIC; address = end + 1) {
    end = address;
    while (end < MUSIC && memory[end] === 0) end++;
    if (end - address >= SHORTEST) runs.push({ address, length: end - address });
  }
  for (let address = SFX; address < MEMORY_SIZE; address += SFX_SIZE) {
    if (memory.subarray(address, address + NOTES).every(byte => byte === 0)) runs.push({ address, length: NOTES });
  }
  return runs.sort((a, b) => b.length - a.length || a.address - b.address);
}

// The first of the runs that take that many bytes, the last of them as far as it is needed; all of them where they take
// fewer.
export function place(runs: readonly Run[], length: number): Run[] {
  const placed: Run[] = [];
  let left = length;
  for (const run of runs) {
    if (left <= 0) break;
    placed.push({ address: run.address, length: Math.min(run.length, left) });
    left -= run.length;
  }
  return placed;
}

// A copy of the memory with the bytes in the runs in their order, as many of them as the runs take.
export function fill(memory: Uint8Array, runs: readonly Run[], bytes: Uint8Array): Uint8Array {
  // Not memory.slice(), which of a Buffer gives a view of the same bytes.
  const filled = new Uint8Array(memory);
  let at = 0;
  for (const { address, length } of runs) {
    filled.set(bytes.subarray(at, at + length), address);
    at += length;
  }
  return filled;
}

// The memory of a cart and those of its blank parts into which an export can write any bytes (m7 flow Call 11); undefined
// for a text that is no cart.
// stores: the cart's code names cstore. Such a cart gives no blank part: PICO-8's manual tells developers to keep saves of
// more than 256 bytes in free space of the cart's own data, which is these parts, and a save there and the glyph data would
// destroy each other.
// The memory shows a section that cannot be read as blank. The sheet, the map and the flags have one writer, which throws
// where one of them is such a section, and so have the sfx and the music: then none of a writer's parts is given, and it is
// not to be called.
export function roomIn(text: string, stores: boolean): { memory: Uint8Array; runs: Run[] } | undefined {
  const read = readP8(text);
  if (read.kind !== 'cart') return undefined;
  const { memory } = read.cart;
  if (stores) return { memory, runs: [] };
  const runs = blankRuns(memory), notes = runs.filter(run => run.address >= SFX);
  const graphics = firstUnreadable(read.cart, GRAPHICS_SECTIONS) === undefined;
  const sound = firstUnreadable(read.cart, SOUND_SECTIONS) === undefined && takesAny(text, memory, notes);
  return { memory, runs: runs.filter(run => (run.address < MUSIC ? graphics : sound)) };
}

// Whether the writer takes any bytes in these notes of a cart. PICO-8 takes the slide off every silent note of a cart of
// version 10 or older, unless another note or a byte of an sfx keeps it from that (clearSilentSlides). So the writer is
// asked with silent notes that slide and nothing else: a cart that keeps these keeps whatever is written there. It throws
// where new rows would change what another part reads as: the line break before them makes a last line that ends in a lone
// CR, and cannot be read so, a row of the sheet, the flags or the map.
function takesAny(text: string, memory: Uint8Array, notes: readonly Run[]): boolean {
  const slides = Uint8Array.from({ length: notes.length * NOTES }, (_, k) => (k % 2 === 0 ? 0 : 0x10));
  try {
    return writeSound(text, fill(memory, notes, slides)).kind === 'edits';
  } catch {
    return false;
  }
}
