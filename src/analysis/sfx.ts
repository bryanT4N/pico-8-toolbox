import { SFX, SFX_SIZE } from '../cart/memory';

export interface Note { pitch: number; waveform: number; volume: number; effect: number; custom: boolean }

export interface SfxHeader { editor: number; speed: number; loopStart: number; loopEnd: number; waveform: boolean }

export type SfxLoop = { kind: 'none' } | { kind: 'loop'; start: number; end: number } | { kind: 'length'; notes: number };

// Only sfx 0–7 can be instruments: a note with bit 15 set plays the sfx that its waveform bits number.
const INSTRUMENTS = 8;

export function noteAt(memory: Uint8Array, sfx: number, note: number): Note {
  const at = SFX + sfx * SFX_SIZE + note * 2;
  const value = memory[at] | memory[at + 1] << 8;
  return {
    pitch: value & 0x3f,
    waveform: (value >> 6) & 7,
    volume: (value >> 9) & 7,
    effect: (value >> 12) & 7,
    custom: (value & 0x8000) !== 0,
  };
}

// The hover and the cart view draw an sfx in the same colours, so that a preview and its card read alike. Built-in
// waveforms take colours 8–15. Custom instruments are white, so the notes that play another sfx stand out.
export const SFX_GRAPH_COLOURS = { background: 0, volume: 6 } as const;

export function pitchColour(note: Note): number {
  return note.custom ? 7 : 8 + note.waveform;
}

// In PICO-8 0.2.7, bit 7 of byte 66 of sfx 0–7 makes the sfx a waveform instrument: a note that uses it as an
// instrument plays its 64 note bytes as samples.
export function sfxHeader(memory: Uint8Array, sfx: number): SfxHeader {
  const at = SFX + sfx * SFX_SIZE + 64;
  const canBeWaveform = sfx < INSTRUMENTS;
  return {
    editor: memory[at],
    speed: memory[at + 1],
    loopStart: canBeWaveform ? memory[at + 2] & 0x7f : memory[at + 2],
    loopEnd: memory[at + 3],
    waveform: canBeWaveform && (memory[at + 2] & 0x80) !== 0,
  };
}

// The PICO-8 manual: a loop start with a loop end of 0 is the number of notes to play, and looping is off when
// the start index is at or after the end index.
export function sfxLoop(header: SfxHeader): SfxLoop {
  if (header.loopEnd === 0 && header.loopStart > 0) return { kind: 'length', notes: header.loopStart };
  if (header.loopStart < header.loopEnd) return { kind: 'loop', start: header.loopStart, end: header.loopEnd };
  return { kind: 'none' };
}

// PICO-8 0.2.7 reads a missing sfx 0 row with speed 1 and any other missing sfx row with speed 16.
export function isEmptySfx(memory: Uint8Array, sfx: number): boolean {
  const at = SFX + sfx * SFX_SIZE;
  for (let k = 0; k < 64; k++) if (memory[at + k] !== 0) return false;
  const speed = memory[at + 65];
  const defaultSpeed = speed === 0 || speed === 16 || (sfx === 0 && speed === 1);
  return memory[at + 64] === 0 && defaultSpeed && memory[at + 66] === 0 && memory[at + 67] === 0;
}

// A silent note still names its instrument, which plays as soon as the note's volume goes up.
export function instrumentsOf(memory: Uint8Array, sfx: number): number[] {
  if (sfxHeader(memory, sfx).waveform) return [];
  const found = new Set<number>();
  for (let n = 0; n < 32; n++) {
    const note = noteAt(memory, sfx, n);
    if (note.custom) found.add(note.waveform);
  }
  return [...found].sort((a, b) => a - b);
}

export function instrumentClosure(memory: Uint8Array, roots: readonly number[]): number[] {
  const reached = new Set<number>();
  const queue = roots.flatMap(root => instrumentsOf(memory, root));
  for (let i = 0; i < queue.length; i++) {
    if (reached.has(queue[i])) continue;
    reached.add(queue[i]);
    queue.push(...instrumentsOf(memory, queue[i]));
  }
  return [...reached].sort((a, b) => a - b);
}
