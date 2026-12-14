import { firstUnreadable, GRAPHICS_SECTIONS, SOUND_SECTIONS } from './cart';
import { SFX } from './memory';
import { readP8 } from './p8';
import { blankRuns, NOTES } from './runs';
import type { Run } from './runs';
import { writeSound } from './write';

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
  return { memory, runs: runs.filter(run => (run.address < SFX ? graphics : sound)) };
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
