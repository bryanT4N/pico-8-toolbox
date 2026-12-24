import type { Song } from '../analysis/music';
import type { SoundAnalysis } from '../analysis/usage';
import { allChannelsOff, freeOnCart, patternAt } from '../analysis/music';

// Where each sfx goes when the selected sfx, in order, are dragged to start at to (design 4.1): they land there on
// consecutive numbers, and the sfx they land on that are not selected go, in their order, to the places that the
// selected ones leave, in theirs. Two runs apart swap; a run that overlaps where it lands moves as one, and the sfx it
// pushes aside fill in at its other end; scattered sfx gather.
export function sfxMoves(selected: readonly number[], to: number): Map<number, number> {
  const n = selected.length, moves = new Map<number, number>();
  const chosen = new Set(selected), landing = new Set(Array.from({ length: n }, (_, i) => to + i));
  selected.forEach((sfx, i) => moves.set(sfx, to + i));
  const pushed = [...landing].filter(p => !chosen.has(p));
  const freed = selected.filter(p => !landing.has(p));
  pushed.forEach((p, i) => moves.set(p, freed[i]));
  return moves;
}

// The first sfx of the move, dragged or pushed aside, that some note plays as an instrument and that would leave 0–7,
// where a note's instrument number cannot reach it (design 3.3, m3 §6), with the sfx that play it.
export function instrumentLeaving(sound: SoundAnalysis, selected: readonly number[], to: number): { sfx: number; usedBy: number[] } | undefined {
  for (const [from, at] of sfxMoves(selected, to)) {
    const usedBy = sound.sfx[from].usedAsInstrumentBy;
    if (at > 7 && usedBy.length > 0) return { sfx: from, usedBy };
  }
  return undefined;
}

// Whether some of the sfx is not empty, so that a move of them moves something.
export const holdsSfx = (sound: SoundAnalysis, sfx: readonly number[]) => sfx.some(n => sound.sfx[n].state !== 'empty');

// What a drag checks on the cart alone; the host checks the code too once the sfx are dropped. No sfx that plays as an
// instrument may leave 0–7, and the sfx must stay inside 0–63. The waveform flag does not limit a move (design 3.3).
export function sfxMoveAllowed(sound: SoundAnalysis, selected: readonly number[], to: number): boolean {
  return to >= 0 && to + selected.length <= 64 && instrumentLeaving(sound, selected, to) === undefined;
}

// A song can land where each pattern is an empty one that no song spans, or one of its own, and where it does not follow
// a pattern that plays on into it. Its own patterns count as empty once it leaves. Where it would play on into a pattern
// after it, its last pattern takes the stop flag (stopRunOn in arrange.ts), so that it ends as it did.
export function songMoveAllowed(memory: Uint8Array, sound: SoundAnalysis, song: number, to: number): boolean {
  const { first, last } = sound.songs[song], n = last - first + 1;
  if (to < 0 || to + n > 64) return false;
  const own = (p: number) => p >= first && p <= last;
  for (let p = to; p < to + n; p++) {
    if (!own(p) && !freeOnCart(memory, sound.songs, p)) return false;
  }
  const before = to - 1;
  if (before < 0 || own(before) || allChannelsOff(memory, before)) return true;
  const { stop, loopEnd } = patternAt(memory, before);
  return stop || loopEnd;
}

// The colour of each song, 0–5: its first pattern mod 6, or the next colour where that is the colour of the song before
// it, so that two songs side by side never read as one band (design 7.7, Call 28). A song's colour follows from its own
// first pattern and the colour of the song before it alone, so a song pasted or deleted changes the colour of the song
// right after it only where that song took the next colour before or takes it now, and of each later song only where
// the song before it changed and it, too, took or takes the next colour; every other song keeps its colour.
export function songColours(songs: readonly Song[]): number[] {
  const colours: number[] = [];
  for (const { first } of songs) {
    const colour = first % 6;
    colours.push(colour === colours.at(-1) ? (colour + 1) % 6 : colour);
  }
  return colours;
}

// The pairs of a mapping from source to target, in the order of their sources, as runs for a result to name: sources
// in a row that map to targets in a row make one run, and any other pair is a run of its own.
export function mappingRuns(pairs: Iterable<readonly [number, number]>): { from: [number, number]; to: [number, number] }[] {
  const runs: { from: [number, number]; to: [number, number] }[] = [];
  for (const [from, to] of [...pairs].sort((a, b) => a[0] - b[0])) {
    const run = runs.at(-1);
    if (run && from === run.from[1] + 1 && to === run.to[1] + 1) {
      run.from[1] = from;
      run.to[1] = to;
    } else {
      runs.push({ from: [from, from], to: [to, to] });
    }
  }
  return runs;
}
