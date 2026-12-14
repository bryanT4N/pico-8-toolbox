import { FLAGS, MEMORY_SIZE, SFX, SFX_SIZE } from './memory';

// A stretch of a cart's memory.
export interface Run { address: number; length: number }

// The fewest zeros that make a blank part of the sheet or the map, and the bytes that an sfx's 32 notes take.
const SHORTEST = 32;
export const NOTES = 64;

// The blank parts of a memory (m7 flow Call 11): the runs of zeros of the sheet and the map, which lie one after the other,
// and the notes of each sfx without one, whatever its speed and its loop. The flags take no data, so that the bars of the
// Text page show every part that an export fills (m7 room). The longest first, so that data lies in few runs, then by
// address. Which of a cart's can be written, roomIn of blank.ts says. The view bundles this module, so it imports only from
// ./memory.
export function blankRuns(memory: Uint8Array): Run[] {
  const runs: Run[] = [];
  for (let address = 0, end = 0; address < FLAGS; address = end + 1) {
    end = address;
    while (end < FLAGS && memory[end] === 0) end++;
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
