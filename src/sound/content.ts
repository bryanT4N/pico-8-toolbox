import { SFX, SFX_SIZE } from '../cart/memory';
import { patternAt, channelOn, channelSfx } from '../analysis/music';
import { instrumentClosure } from '../analysis/sfx';
import type { SoundAnalysis } from '../analysis/usage';

// Marker used as the key of an sfx that is part of a cycle among instruments, to end recursion without
// overflowing (Call 5). The null bytes make it unambiguous as a key fragment.
const CYCLE_MARKER = '\x00cycle\x00';

// True when byte 66 of the sfx has bit 7 set, which makes it a waveform instrument for any slot (design 3.3).
export function hasWaveformFlag(memory: Uint8Array, sfx: number): boolean {
  return (memory[SFX + sfx * SFX_SIZE + 66] & 0x80) !== 0;
}

// The content key of an sfx: its 68 bytes with each instrument note's instrument number replaced by the
// instrument's key (Call 5). An sfx with the waveform flag keys as its raw 68 bytes. A cycle keys as a
// fixed marker. Memoises within this call only.
export function sfxKey(memory: Uint8Array, sfx: number): string {
  const memo = new Map<number, string>();
  const visiting = new Set<number>();
  return keyOf(sfx);

  function keyOf(s: number): string {
    const cached = memo.get(s);
    if (cached !== undefined) return cached;
    if (visiting.has(s)) return CYCLE_MARKER;
    visiting.add(s);
    const key = computeKey(s);
    visiting.delete(s);
    memo.set(s, key);
    return key;
  }

  function computeKey(s: number): string {
    if (hasWaveformFlag(memory, s)) return rawHex(SFX + s * SFX_SIZE, SFX_SIZE);
    const parts: string[] = [];
    // Notes: 32 notes × 2 bytes = 64 bytes.
    for (let n = 0; n < 32; n++) {
      const at = SFX + s * SFX_SIZE + n * 2;
      const lo = memory[at], hi = memory[at + 1];
      const value = lo | hi << 8;
      if ((value & 0x8000) !== 0) {
        // Instrument note: embed the recursive key of the instrument sfx (bits 6–8 of the value).
        const instNum = (value >> 6) & 7;
        const pitch = value & 0x3f;
        const volume = (value >> 9) & 7;
        const effect = (value >> 12) & 7;
        parts.push(`C${pitch.toString(16).padStart(2, '0')}${volume.toString(16)}${effect.toString(16)}[${keyOf(instNum)}]`);
      } else {
        parts.push(lo.toString(16).padStart(2, '0') + hi.toString(16).padStart(2, '0'));
      }
    }
    // Header bytes 64–67.
    for (let k = 64; k < 68; k++) parts.push(memory[SFX + s * SFX_SIZE + k].toString(16).padStart(2, '0'));
    return parts.join('');
  }

  function rawHex(start: number, len: number): string {
    return Array.from(memory.subarray(start, start + len), b => b.toString(16).padStart(2, '0')).join('');
  }
}

export interface Contents { patterns: number[]; sfx: number[]; instruments: number[] }

// Collects the sfx that the patterns of the given songs refer to (channels that are on and muted
// references, but not placeholders under design 3.1) as the raw set, then separates it into sfx
// (not in the instrument closure) and instruments (the closure). Source numbers, ascending.
function collectAndSeparate(memory: Uint8Array, patternList: number[]): { sfx: number[]; instruments: number[] } {
  const rawSfx = new Set<number>();
  for (const p of patternList) {
    const channels = patternAt(memory, p).channels;
    for (let i = 0; i < 4; i++) {
      const ch = channels[i];
      if (channelOn(ch)) {
        rawSfx.add(channelSfx(ch));
      } else if (channelSfx(ch) !== i + 1) {
        // Off channel whose number is not i+1 is a muted reference, not a placeholder (design 3.1).
        rawSfx.add(channelSfx(ch));
      }
    }
  }
  return separateInstruments(memory, rawSfx);
}

// Splits rawSfx into sfx (not used as instruments by any item in rawSfx) and instruments (the closure).
// An sfx in rawSfx that the instrument closure also contains counts as an instrument (Call 6).
function separateInstruments(memory: Uint8Array, rawSfx: ReadonlySet<number>): { sfx: number[]; instruments: number[] } {
  const closure = new Set(instrumentClosure(memory, [...rawSfx]));
  const sfxArr: number[] = [];
  for (const s of rawSfx) {
    if (!closure.has(s)) sfxArr.push(s);
  }
  return {
    sfx: sfxArr.sort((a, b) => a - b),
    instruments: [...closure].sort((a, b) => a - b),
  };
}

// What copying the given songs carries (Call 6): the patterns of each song's range, the sfx those
// patterns refer to (on channels + muted refs, no placeholders), and the instrument closure of all.
// songs is a list of indexes into sound.songs.
export function songContents(memory: Uint8Array, sound: SoundAnalysis, songs: readonly number[]): Contents {
  const patternSet = new Set<number>();
  for (const idx of songs) {
    const song = sound.songs[idx];
    if (song === undefined) continue;
    for (let p = song.first; p <= song.last; p++) patternSet.add(p);
  }
  const patternsArr = [...patternSet].sort((a, b) => a - b);
  const { sfx, instruments } = collectAndSeparate(memory, patternsArr);
  return { patterns: patternsArr, sfx, instruments };
}

// What copying the selected sfx carries (Call 6): patterns is always [], sfx is the selected sfx
// that are not in the instrument closure, instruments is the closure of all selected sfx.
export function sfxContents(memory: Uint8Array, selected: readonly number[]): Contents {
  const { sfx, instruments } = separateInstruments(memory, new Set(selected));
  return { patterns: [], sfx, instruments };
}
