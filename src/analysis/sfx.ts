import { SFX, SFX_SIZE } from '../cart/memory';

export interface Note { pitch: number; waveform: number; volume: number; effect: number; custom: boolean }

export interface SfxHeader { editor: number; speed: number; loopStart: number; loopEnd: number; waveform: boolean }

export type SfxLoop = { kind: 'none' } | { kind: 'loop'; start: number; end: number } | { kind: 'length'; notes: number };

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

// colour is an index into the palette.
export interface GraphMark { x: number; y: number; width: number; height: number; colour: number }

// The cart view draws an sfx in the layout of milestone 1's 64 × 40 graph, scaled to a box of width × height device
// pixels: 32 note columns; the pitch of a note in the top 32/40 at row 31 - (pitch >> 1); a gap of 1/40; its volume as
// a bar up from the bottom, in the bottom 7/40, in the left half of its column. In a box under 64 × 40 neighbouring
// pitches may share a row of pixels, but every audible note keeps a pixel of pitch and of volume in its own column, as
// long as the box is at least 32 pixels wide; a narrower one lets neighbouring notes share columns.
export function sfxGraphMarks(memory: Uint8Array, sfx: number, width: number, height: number): GraphMark[] {
  const pitchArea = Math.floor(height * 32 / 40), volumeArea = Math.floor(height * 7 / 40);
  const marks: GraphMark[] = [];
  for (let n = 0; n < 32; n++) {
    const note = noteAt(memory, sfx, n);
    if (note.volume === 0) continue;
    const left = Math.floor(n * width / 32), right = Math.max(left + 1, Math.floor((n + 1) * width / 32));
    const row = 31 - (note.pitch >> 1);
    const top = Math.floor(row * pitchArea / 32), bottom = Math.max(top + 1, Math.floor((row + 1) * pitchArea / 32));
    const bar = Math.max(1, Math.round(note.volume * volumeArea / 7));
    marks.push(
      { x: left, y: top, width: right - left, height: bottom - top, colour: pitchColour(note) },
      { x: left, y: height - bar, width: Math.max(1, Math.floor((right - left) / 2)), height: bar, colour: SFX_GRAPH_COLOURS.volume },
    );
  }
  return marks;
}

// In PICO-8 0.2.7, bit 7 of byte 66 is the waveform flag and its other 7 bits are the loop start. A note that uses an
// sfx 0–7 with the flag as an instrument plays its 64 note bytes as samples (m3 §6), and the bit also changes how sfx(n)
// plays the sfx, in any slot (m3 §6.1). The instrument rewrite skips every sfx with the flag (design 3.3); the analysis
// reads the flag in every slot as well, so that it agrees with the rewrite and with sfxKey.
export function sfxHeader(memory: Uint8Array, sfx: number): SfxHeader {
  const at = SFX + sfx * SFX_SIZE + 64;
  return {
    editor: memory[at],
    speed: memory[at + 1],
    loopStart: memory[at + 2] & 0x7f,
    loopEnd: memory[at + 3],
    waveform: (memory[at + 2] & 0x80) !== 0,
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
