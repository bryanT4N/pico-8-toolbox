import type { Action, EditRefusal } from '../cart/refusal';
import type { Entry } from './playback';

export type { Action } from '../cart/refusal';

// Why an operation on sound was not done, with the numbers that its result names, or why its edit was not made.
export type Refusal =
  | { kind: 'instrumentLeaves'; sfx: number; usedBy: number[] }          // move: an instrument would leave 0–7
  | { kind: 'pastEnd'; action: 'move' | 'replace'; what: 'sfx' | 'pattern' }   // past SFX 63 or pattern 63
  | { kind: 'patternsTaken'; patterns: [number, number] }                // move song onto patterns not free
  // design 3.4. cause: an entry of the cart would play differently, which entry names, but for a paste, which tries
  // many places; or copy, the placed song would not play as in its cart. at: a selected start.
  | { kind: 'playsDifferently'; action: Action; cause: 'entry' | 'copy'; entry?: Entry; at?: number }
  | { kind: 'noInstrumentRoom'; instruments: number[]; notInstruments: number[]; fix?: [number, number][] }
  | { kind: 'noSfxRoom'; need: number; free: number; from?: number; unused: number[] }
  // longest: the longest free run that the song met; left: the songs of the paste placed before it took part of the free
  // runs of the target, and longest is what they left.
  | { kind: 'noPatternRoom'; need: number; from?: number; longest?: [number, number]; left?: true }
  | { kind: 'replaceNeedsSong' } | { kind: 'replaceNeedsSfx' } | { kind: 'replaceOneSong'; songs: number }
  | { kind: 'replaceLonger'; more: number; after: number }
  | EditRefusal;
