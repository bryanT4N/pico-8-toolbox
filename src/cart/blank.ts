import { MEMORY_SIZE, MUSIC, SFX, SFX_SIZE } from './memory';

// A stretch of a cart's memory.
export interface Run { address: number; length: number }

// The fewest zeros that make a blank part of the sheet, the map or the flags, and the bytes that an sfx's 32 notes take.
const SHORTEST = 32, NOTES = 64;

// The blank parts of a cart's memory, in which an exported cart can hold data (m7 flow Call 11): the runs of zeros of the
// sheet, the map and the flags, which lie one after the other, and the notes of each sfx without one, whatever its speed
// and its loop. The longest first, so that data lies in few runs, then by address.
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
