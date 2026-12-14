// The bytes that a cart's code takes in PICO-8's compressed form, worked out from the format alone (m7 flow Call 7), a port
// of the prototype codesize.js. For the code of real carts over 12,000 bytes it is at most 0.9% under and 0.7% over what
// PICO-8 0.2.7 gives; code of the same few lines over and over, which no game has, comes out a tenth too small (findings
// 45). In the format a bit 1 starts a character, given by its place in a list whose last used come first. A bit 0 starts a
// match, which repeats 3 bytes or more from at most 32,768 back, or a block of plain bytes, which a byte 0 ends and which
// data in strings takes. Code that this does not make smaller is stored as it is.

// What PICO-8 exports at most: the bytes of the compressed code, and the characters of the code.
export const CODE_BYTES = 15616, CODE_CHARACTERS = 65535;
// The most tokens of a program that PICO-8 runs. It exports one with more without a word (findings 59).
export const CODE_TOKENS = 8192;

const REACH = 32768;
// The places with the same hash of three bytes that are tried for a match, the last first.
const TRIES = 400;
const matchBits = (back: number, size: number) => 1 + (back <= 32 ? 7 : back <= 1024 ? 12 : 16) + 3 * (Math.floor((size - 3) / 7) + 1);
// A place is given by its group, of 16, 32, 64 or the rest, and the place in the group.
const characterBits = (place: number) => (place < 16 ? 6 : place < 48 ? 8 : place < 112 ? 10 : 12);
// The bits that start a block of plain bytes, and the byte 0 that ends it.
const OPEN = 13, CLOSE = 8;
const HEADER_BYTES = 8;

// gain: the bits that the match saves against its bytes as they are.
interface Match { size: number; bits: number; gain: number }
const NONE: Match = { size: 0, bits: 0, gain: 0 };

function toFront(list: Uint8Array, place: number): void {
  const character = list[place];
  list.copyWithin(1, 0, place);
  list[0] = character;
}

export function codeSize(bytes: ArrayLike<number>): number {
  const length = bytes.length;
  // The last place so far of each hash of three bytes, and for each place the one before it of the same hash.
  const heads = new Int32Array(1 << 15).fill(-1), before = new Int32Array(length);
  const hashAt = (i: number) => (bytes[i] * 7 + bytes[i + 1] * 1503 + bytes[i + 2] * 51717) & 32767;
  const note = (i: number) => {
    if (i + 2 >= length) return;
    const hash = hashAt(i);
    before[i] = heads[hash];
    heads[hash] = i;
  };
  const matchAt = (i: number): Match => {
    let best = NONE;
    if (i + 2 >= length) return best;
    for (let j = heads[hashAt(i)], tries = 0; j >= 0 && i - j <= REACH && tries < TRIES; j = before[j], tries++) {
      // A place further back costs no fewer bits, so it is better only with a longer match.
      if (bytes[j + best.size] !== bytes[i + best.size]) continue;
      let size = 0;
      while (i + size < length && bytes[j + size] === bytes[i + size]) size++;
      if (size < 3) continue;
      const bits = matchBits(i - j, size), gain = size * 8 - bits;
      if (gain > best.gain) best = { size, bits, gain };
    }
    return best;
  };
  const list = Uint8Array.from({ length: 256 }, (_, character) => character);
  // The bits of the bytes from i written as characters.
  const asCharacters = (i: number, size: number) => {
    const own = list.slice();
    let bits = 0;
    for (let k = 0; k < size; k++) {
      const place = own.indexOf(bytes[i + k]);
      bits += characterBits(place);
      toFront(own, place);
    }
    return bits;
  };
  // The fewest bits up to here where the code stands in no block of plain bytes, and where it stands in one, which holds
  // no 0.
  let outside = 0, inside = Infinity;
  const step = (bits: number, from: number, to: number) => {
    let plain = 0;
    for (let i = from; i < to; i++) plain += bytes[i] === 0 ? Infinity : 8;
    [outside, inside] = [Math.min(outside, inside + CLOSE) + bits, Math.min(inside, outside + OPEN) + plain];
  };
  for (let i = 0; i < length;) {
    const place = list.indexOf(bytes[i]);
    let match = matchAt(i);
    // A short match stands only where it takes fewer bits than its characters, and none where the next byte starts a better
    // one.
    if (match.size > 0 && match.size <= 12 && match.bits >= asCharacters(i, match.size)) match = NONE;
    if (match.size > 0 && matchAt(i + 1).gain + 8 - characterBits(place) > match.gain) match = NONE;
    const matched = match.size > 0, size = matched ? match.size : 1;
    step(matched ? match.bits : characterBits(place), i, i + size);
    // A match leaves the list as it is.
    if (!matched) toFront(list, place);
    for (let k = 0; k < size; k++) note(i + k);
    i += size;
  }
  return Math.min(length, HEADER_BYTES + Math.ceil(Math.min(outside, inside + CLOSE) / 8));
}
