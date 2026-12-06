import type { Entry } from './playback';

// What the user asked for when an operation was refused; the result opens with it ("Can't move: …").
export type Action = 'move' | 'paste' | 'replace' | 'change' | 'copy' | 'clear';

// Why an operation on sound was not done, with the numbers that its result names.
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
  | { kind: 'soundUnreadable' }
  | { kind: 'slides' }                                                   // writer, Call 26
  | { kind: 'staleCode'; file: string }                                  // Call 18
  | { kind: 'notApplied' }                                               // VS Code refused the WorkspaceEdit
  | { kind: 'changedMeanwhile'; file: string }                           // a document kept changing before the edit
  | { kind: 'fileUnavailable'; file: string }                            // a code file of the edit could not be opened
  | { kind: 'unexpected' };                                              // an operation that writes threw
